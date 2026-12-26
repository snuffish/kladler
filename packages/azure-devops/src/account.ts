// MoonVane's Azure DevOps sign-in (plan M3, R1): a personal access token, kept encrypted in the profile, or the Azure
// CLI's own sign-in. Main holds it and never hands it to a page. No Electron import: main passes `safeStorage` and
// `fetch` in, and tests fakes of both.

import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { DevOpsRefused, getJson, type Json, SignInRefused, Unreachable } from "./get.js";

/**
 * How MoonVane signs in to Azure DevOps. A token is for one organization. One kept before DO1 has none: it is for *All
 * accessible organizations*, which Microsoft stops on 2027-01-27.
 */
export type DevOpsSignIn = { kind: "token"; token: string; organization?: string } | { kind: "cli" };

/** Who the sign-in is, and the organizations it reaches. */
export type DevOpsAccount = { id: string; name: string; email: string; organizations: string[] };

/** The part of Electron's `safeStorage` the file uses. */
export type Crypt = {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(data: Buffer): Promise<{ shouldReEncrypt: boolean; result: string }>;
};

/** The sign-in kept in `file`: the token encrypted with `crypt`, so the file alone gives nothing away. */
export function signInFile(file: string, crypt: Crypt) {
  return {
    /** The kept sign-in, or null when there is none. Throws on a file that isn't one. */
    async read(): Promise<DevOpsSignIn | null> {
      const data = await readJsonFile(file);
      if (data === undefined) return null;
      if (!isObject(data)) throw new Error(`${file} is not an Azure DevOps sign-in`);
      const { kind, token, organization } = data;
      if (kind === "cli") return { kind };
      if (kind === "token" && typeof token === "string") {
        // The keychain key is named after the app, so a token kept before the rename to MoonVane may not decrypt.
        const { result } = await crypt.decryptStringAsync(Buffer.from(token, "base64")).catch((err: unknown) => {
          throw new Error(
            `The saved Azure DevOps token can't be decrypted (${err instanceof Error ? err.message : String(err)}). Sign in again in Settings › Accounts.`,
          );
        });
        return { kind, token: result, ...(typeof organization === "string" ? { organization } : {}) };
      }
      throw new Error(`${file} is not an Azure DevOps sign-in`);
    },
    async write(signIn: DevOpsSignIn): Promise<void> {
      if (signIn.kind === "token" && !(await crypt.isAsyncEncryptionAvailable())) {
        throw new Error(
          "This system has no keychain MoonVane can keep a token in. Sign in with the Azure CLI instead.",
        );
      }
      const data =
        signIn.kind === "token"
          ? { ...signIn, token: (await crypt.encryptStringAsync(signIn.token)).toString("base64") }
          : { kind: "cli" };
      // Readable by this user only.
      await writeJsonAtomic(file, data, 0o600);
    },
    clear: () => rm(file, { force: true }),
  };
}

/** An organization's name as Azure DevOps allows it: letters, digits and hyphens. */
const ORGANIZATION = /^[a-z0-9][a-z0-9-]*$/i;

/** A sign-in from the Settings page, checked where it enters main. */
export function signInOf(value: unknown): DevOpsSignIn {
  if (typeof value === "object" && value !== null) {
    const { kind, token, organization } = value as Record<string, unknown>;
    if (kind === "cli") return { kind };
    if (kind === "token" && typeof token === "string" && token.trim() !== "" && typeof organization === "string") {
      const name = organization.trim();
      if (!ORGANIZATION.test(name)) {
        throw new Error(`"${name}" isn't an organization's name. Write only the name, as in dev.azure.com/name.`);
      }
      return { kind, token: token.trim(), organization: name };
    }
  }
  throw new Error("A sign-in is a personal access token and its organization, or the Azure CLI's sign-in");
}

/** Azure DevOps' own resource id: the CLI's token for it is the one its REST API takes. */
const DEVOPS_RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798";
/** `az` from a Dock or Finder launch, which has no shell PATH: Homebrew's folders on Apple silicon and Intel. */
const AZ_PATHS = ["az", "/opt/homebrew/bin/az", "/usr/local/bin/az"];

type Run = (file: string, args: string[]) => Promise<string>;

const run: Run = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30_000 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }));
      else resolve(stdout);
    });
  });

/** What the CLI's HTTP library says when it can't reach Microsoft's sign-in to renew a token. */
const NO_NETWORK = /Max retries exceeded|Failed to establish a new connection|Failed to resolve|getaddrinfo failed/i;

/** A token from the Azure CLI's sign-in (`az login`), which lasts about an hour; ask again for each use. */
export async function cliToken(runAz: Run = run): Promise<string> {
  for (const az of AZ_PATHS) {
    try {
      const out = await runAz(az, [
        "account",
        "get-access-token",
        "--resource",
        DEVOPS_RESOURCE,
        "--query",
        "accessToken",
        "--output",
        "tsv",
      ]);
      return out.trim();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
      const said = String((err as { stderr?: unknown }).stderr ?? "").trim();
      if (NO_NETWORK.test(said)) throw new Unreachable();
      throw new Error(`The Azure CLI has no sign-in MoonVane can use. Run az login, then try again. ${said}`.trim());
    }
  }
  throw new Error("MoonVane can't find the Azure CLI (az). Install it and run az login, or sign in with a token.");
}

/** The Authorization header for a sign-in. */
export async function authHeader(signIn: DevOpsSignIn, runAz?: Run): Promise<string> {
  if (signIn.kind === "token") return `Basic ${Buffer.from(`:${signIn.token}`).toString("base64")}`;
  return `Bearer ${await cliToken(runAz)}`;
}

const PROFILE = "https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1";
const ACCOUNTS = "https://app.vssps.visualstudio.com/_apis/accounts";

const RIGHTS =
  "Code (Read & write), Build (Read), Identity (Read), Work Items (Read & write) and Project and Team (Read)";

/** One GET to Azure DevOps, as JSON; `refused` is what to say when it refuses the sign-in. */
async function accountJson(url: string, auth: string, fetcher: typeof fetch, refused: string): Promise<Json> {
  try {
    return await getJson(url, auth, fetcher);
  } catch (err) {
    if (err instanceof SignInRefused) throw new Error(`Azure DevOps refused the sign-in. ${refused}`);
    throw err;
  }
}

/** Who `signIn` is, and the organizations it reaches; `auth` is its Authorization header. */
export function whoAmI(signIn: DevOpsSignIn, auth: string, get: typeof fetch = fetch): Promise<DevOpsAccount> {
  return signIn.kind === "token" && signIn.organization !== undefined
    ? whoIn(signIn.organization, auth, get)
    : whoEverywhere(signIn.kind, auth, get);
}

/** Who a token for one organization signs in as: it is refused outside `dev.azure.com/<organization>`. */
async function whoIn(organization: string, auth: string, get: typeof fetch): Promise<DevOpsAccount> {
  const base = `https://dev.azure.com/${encodeURIComponent(organization)}`;
  const refused = `A token needs to be made for ${organization}, with ${RIGHTS}.`;
  const { authenticatedUser: user } = await accountJson(`${base}/_apis/connectionData`, auth, get, refused).catch(
    (err: unknown) => {
      if (err instanceof DevOpsRefused && err.status === 404) {
        throw new Error(`Azure DevOps has no organization named ${organization}.`);
      }
      throw err;
    },
  );
  if (!isObject(user) || typeof user.id !== "string" || typeof user.providerDisplayName !== "string") {
    throw new Error("Azure DevOps didn't say who the sign-in is");
  }
  const account =
    isObject(user.properties) && isObject(user.properties.Account) ? user.properties.Account.$value : null;
  const projects = await accountJson(`${base}/_apis/projects?$top=1&api-version=7.1`, auth, get, refused);
  return {
    id: user.id,
    name: user.providerDisplayName,
    email: typeof account === "string" ? account : "",
    organizations: [ownSpelling(organization, projects.value)],
  };
}

/**
 * The organization's name as Azure DevOps spells it, from a project's address. It takes any casing, but the
 * repositories Claude may never read, and your votes, are kept by the name.
 */
function ownSpelling(typed: string, projects: unknown): string {
  const first: unknown = Array.isArray(projects) ? projects[0] : null;
  const name = isObject(first) && typeof first.url === "string" ? new URL(first.url).pathname.split("/")[1] : undefined;
  return name?.toLowerCase() === typed.toLowerCase() ? name : typed;
}

/** Who the Azure CLI or a token for every organization signs in as, and the organizations they are in, A to Z. */
async function whoEverywhere(kind: DevOpsSignIn["kind"], auth: string, get: typeof fetch): Promise<DevOpsAccount> {
  const refused =
    kind === "token"
      ? "Tokens for All accessible organizations stop working on 27 January 2027. Put one for a single organization in its place, in Settings under Accounts."
      : "Run az login, then try again.";
  const { id, displayName, emailAddress, publicAlias } = await accountJson(PROFILE, auth, get, refused);
  if (typeof id !== "string" || typeof displayName !== "string" || typeof publicAlias !== "string") {
    throw new Error("Azure DevOps sent a profile without a name");
  }
  const { value } = await accountJson(
    `${ACCOUNTS}?memberId=${encodeURIComponent(publicAlias)}&api-version=7.1`,
    auth,
    get,
    refused,
  );
  if (!Array.isArray(value)) throw new Error("Azure DevOps sent no list of organizations");
  const organizations = value
    .map((a: unknown) => (typeof a === "object" && a !== null ? (a as Record<string, unknown>).accountName : null))
    .filter((n): n is string => typeof n === "string")
    .sort((a, b) => a.localeCompare(b));
  return { id, name: displayName, email: typeof emailAddress === "string" ? emailAddress : "", organizations };
}

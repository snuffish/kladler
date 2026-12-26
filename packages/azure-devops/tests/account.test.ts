import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { authHeader, type Crypt, cliToken, signInFile, signInOf, whoAmI } from "../src/account.js";
import { Unreachable } from "../src/get.js";

// Stands in for safeStorage: reversible, and never the plain text.
const crypt = (available = true): Crypt => ({
  isAsyncEncryptionAvailable: async () => available,
  encryptStringAsync: async (s) => Buffer.from([...s].reverse().join("")),
  decryptStringAsync: async (b) => ({ shouldReEncrypt: false, result: [...b.toString()].reverse().join("") }),
});

const file = () => join(mkdtempSync(join(tmpdir(), "kd-devops-")), "devops.json");

describe("the kept sign-in", () => {
  it("is none until one is written, and none again after Sign out", async () => {
    const kept = signInFile(file(), crypt());
    expect(await kept.read()).toBeNull();
    await kept.write({ kind: "cli" });
    expect(await kept.read()).toEqual({ kind: "cli" });
    await kept.clear();
    expect(await kept.read()).toBeNull();
  });

  it("keeps a token encrypted, readable by this user only", async () => {
    const f = file();
    const kept = signInFile(f, crypt());
    await kept.write({ kind: "token", token: "secret-pat" });
    expect(readFileSync(f, "utf8")).not.toContain("secret-pat");
    expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(await kept.read()).toEqual({ kind: "token", token: "secret-pat" });
  });

  it("keeps the token's organization, and opens a sign-in kept before there was one", async () => {
    const f = file();
    const kept = signInFile(f, crypt());
    await kept.write({ kind: "token", token: "pat", organization: "shop" });
    expect(await kept.read()).toEqual({ kind: "token", token: "pat", organization: "shop" });
    writeFileSync(f, JSON.stringify({ kind: "token", token: Buffer.from("tap").toString("base64") }));
    expect(await kept.read()).toEqual({ kind: "token", token: "pat" });
  });

  it("refuses to keep a token without a keychain", async () => {
    const kept = signInFile(file(), crypt(false));
    await expect(kept.write({ kind: "token", token: "t" })).rejects.toThrow(/no keychain/);
  });

  it("asks to sign in again when the keychain can't decrypt the token", async () => {
    const f = file();
    writeFileSync(f, JSON.stringify({ kind: "token", token: "a2VwdA==" }));
    const failing: Crypt = { ...crypt(), decryptStringAsync: () => Promise.reject(new Error("bad key")) };
    await expect(signInFile(f, failing).read()).rejects.toThrow(
      "The saved Azure DevOps token can't be decrypted (bad key). Sign in again in Settings › Accounts.",
    );
  });

  it("throws on a file that isn't a sign-in", async () => {
    const f = file();
    writeFileSync(f, '{"kind":"token"}');
    await expect(signInFile(f, crypt()).read()).rejects.toThrow(/is not an Azure DevOps sign-in/);
  });
});

it("takes a sign-in from the page only as a token or the CLI", () => {
  expect(signInOf({ kind: "token", token: " abc \n", organization: " my-shop " })).toEqual({
    kind: "token",
    token: "abc",
    organization: "my-shop",
  });
  expect(() => signInOf({ kind: "token", token: "abc" })).toThrow(/and its organization/);
  expect(() => signInOf({ kind: "token", token: "abc", organization: "https://dev.azure.com/shop" })).toThrow(
    /Write only the name/,
  );
  expect(signInOf({ kind: "cli", token: "ignored" })).toEqual({ kind: "cli" });
  expect(() => signInOf({ kind: "token", token: "  ", organization: "shop" })).toThrow(/personal access token/);
  expect(() => signInOf("cli")).toThrow(/personal access token/);
});

describe("the Azure CLI's sign-in", () => {
  const missing = () => Promise.reject(Object.assign(new Error("spawn az ENOENT"), { code: "ENOENT" }));

  it("asks az for a token for Azure DevOps, trying Homebrew's folders when az isn't on the PATH", async () => {
    const tried: string[] = [];
    const token = await cliToken(async (az, args) => {
      tried.push(az);
      if (az !== "/opt/homebrew/bin/az") return missing();
      expect(args).toContain("499b84ac-1321-427f-aa17-267ca6975798");
      return "cli-token\n";
    });
    expect(token).toBe("cli-token");
    expect(tried).toEqual(["az", "/opt/homebrew/bin/az"]);
    expect(await authHeader({ kind: "cli" }, async () => "t")).toBe("Bearer t");
  });

  it("says to run az login when az has no sign-in, and to install it when there is no az", async () => {
    const notSignedIn = () => Promise.reject(Object.assign(new Error("exit 1"), { stderr: "Please run 'az login'" }));
    await expect(cliToken(notSignedIn)).rejects.toThrow("Run az login, then try again. Please run 'az login'");
    await expect(cliToken(missing)).rejects.toThrow(/can't find the Azure CLI/);
  });
});

it("sends a token as Basic with an empty user name", async () => {
  expect(await authHeader({ kind: "token", token: "pat" })).toBe(`Basic ${Buffer.from(":pat").toString("base64")}`);
});

describe("who the sign-in is", () => {
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

  it("reads the profile, then the organizations it is a member of, A to Z", async () => {
    const asked: string[] = [];
    const get = (async (url: string, init: RequestInit) => {
      asked.push(url);
      expect((init.headers as Record<string, string>).Authorization).toBe("Basic x");
      if (url.includes("/profile/"))
        return json({ id: "u-sam", displayName: "Sam", emailAddress: "sam@x.se", publicAlias: "a b" });
      return json({ count: 2, value: [{ accountName: "shop" }, { accountName: "infra" }] });
    }) as typeof fetch;
    expect(await whoAmI({ kind: "cli" }, "Basic x", get)).toEqual({
      id: "u-sam",
      name: "Sam",
      email: "sam@x.se",
      organizations: ["infra", "shop"],
    });
    expect(asked[1]).toContain("memberId=a%20b");
  });

  const one = { kind: "token", token: "pat", organization: "shop" } as const;
  const everywhere = { kind: "token", token: "pat" } as const;

  it("asks only its own organization about a token for one, since that token is refused elsewhere", async () => {
    const asked: string[] = [];
    const get = (async (url: string) => {
      asked.push(url);
      if (url.includes("/_apis/projects?"))
        return json({ value: [{ url: "https://dev.azure.com/shop/_apis/projects/p1" }] });
      return json({
        authenticatedUser: {
          id: "o-sam",
          providerDisplayName: "Sam",
          properties: { Account: { $type: "System.String", $value: "sam@x.se" } },
        },
      });
    }) as typeof fetch;
    expect(await whoAmI(one, "Basic x", get)).toEqual({
      id: "o-sam",
      name: "Sam",
      email: "sam@x.se",
      organizations: ["shop"],
    });
    expect(asked.every((url) => url.startsWith("https://dev.azure.com/shop/"))).toBe(true);
    // Azure DevOps takes any casing; what is kept by the organization's name needs its own.
    expect((await whoAmI({ ...one, organization: "SHOP" }, "Basic x", get)).organizations).toEqual(["shop"]);
  });

  it("says when there is no such organization", async () => {
    const none = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    await expect(whoAmI(one, "Basic x", none)).rejects.toThrow("Azure DevOps has no organization named shop.");
  });

  it("explains a refused sign-in, which Azure DevOps answers with a sign-in page", async () => {
    const page = (async () =>
      new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    await expect(whoAmI(one, "Basic x", page)).rejects.toThrow(
      /refused the sign-in.*made for shop.*Work Items \(Read & write\)/,
    );
    await expect(whoAmI(everywhere, "Basic x", page)).rejects.toThrow(/refused the sign-in.*27 January 2027/);
    await expect(whoAmI({ kind: "cli" }, "Basic x", page)).rejects.toThrow(/refused the sign-in.*az login/);
    const denied = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
    await expect(whoAmI(one, "Basic x", denied)).rejects.toThrow(/refused the sign-in/);
  });

  it("names any other failure", async () => {
    const down = (async () =>
      new Response("", { status: 503, statusText: "Service Unavailable" })) as unknown as typeof fetch;
    await expect(whoAmI(everywhere, "Basic x", down)).rejects.toThrow(
      "Azure DevOps answered 503 Service Unavailable for /_apis/profile/profiles/me",
    );
  });
});

it("says there is no network when the Azure CLI has none, not that its sign-in is gone", async () => {
  const offline = async () => {
    throw Object.assign(new Error("Command failed"), {
      stderr: "ERROR: HTTPSConnectionPool(host='login.microsoftonline.com', port=443): Max retries exceeded with url",
    });
  };
  await expect(cliToken(offline)).rejects.toBeInstanceOf(Unreachable);
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { OpenPlan } from "../../../src/main/plans/plans.js";
import type { CoordinatorHere, SessionFolder, WorktreeOffer } from "../../../src/main/sessions/session-folder.js";
import { FolderDrop } from "../../../src/renderer/home/FolderDrop.js";
import { Home, type HomeProps, useHomeDraft } from "../../../src/renderer/home/Home.js";
import { SetupChecks } from "../../../src/renderer/home/SetupChecks.js";
import { bindKeys } from "../../helpers/bind-keys.js";

afterEach(cleanup);

const NOW = 1_000_000_000;
const KLADLER = "/home/me/Projects/kladler";
const DOTFILES = "/home/me/dotfiles";
const recent = [
  { path: KLADLER, name: "kladler", lastUsed: NOW - 3_600_000, sessions: 1 },
  { path: DOTFILES, name: "dotfiles", lastUsed: NOW - 2 * 86_400_000, sessions: 1 },
];
const folderWith = (title: string): SessionFolder => ({
  ...{ branch: "main", uncommitted: 2, files: ["a.ts", "b.ts"], earlier: 1 },
  last: { sessionId: `past-${title}`, title, at: NOW, result: null, end: "done" },
});

function Held({ onClear, ...props }: Omit<HomeProps, "draft"> & { onClear?: (clear: () => void) => void }) {
  const draft = useHomeDraft();
  onClear?.(draft.clear);
  return <Home {...props} draft={draft} />;
}

async function home(changes: Partial<HomeProps> = {}) {
  const props = {
    ...{ mac: false, lastFolder: null, recent, now: NOW, defaultModel: "Opus 5.5 · high", covered: false },
    pickFolder: vi.fn(async (): Promise<string | null> => "/home/me/elsewhere"),
    readFolder: vi.fn(async (cwd: string) => folderWith(`Last in ${cwd}`)),
    busy: [],
    onStart: vi.fn(async () => undefined),
    onOpenCloud: vi.fn(async () => undefined),
    openPlans: vi.fn(async (): Promise<OpenPlan[]> => []),
    onRunPlan: vi.fn(async () => undefined),
    onNewPlan: vi.fn(),
    onReview: vi.fn(async () => undefined),
    onContinue: vi.fn(async () => undefined),
    onResume: vi.fn(),
    ...changes,
  };
  const view = render(<Held {...props} />);
  await act(async () => undefined);
  return { ...props, rerender: (more: Partial<HomeProps>) => view.rerender(<Held {...props} {...more} />) };
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const write = (value: string) => fireEvent.change(box(), { target: { value } });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const title = () => screen.getByRole("heading", { level: 2 }).textContent;
const press = (key: string, more: object = {}) =>
  act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more }));
/** The folder menu, opened with its key. */
async function folders() {
  await press("o", { ctrlKey: true });
  return screen.findByRole("menu", { name: "Folder" });
}
/** The menu of the model. */
function models() {
  fireEvent.click(button(/^Model/));
  return screen.getByRole("menu", { name: "Model" });
}
const pickModel = (key: string) => fireEvent.keyDown(models(), { key });
/** The menu of where the message goes. */
async function where() {
  fireEvent.click(button(/^Where it runs/));
  await screen.findByRole("menuitem", { name: /^Coordinate/ });
  return screen.getByRole("menu", { name: "Where it runs" });
}
/** Picks Run in cloud with its key, once the folder is read and its row is in the menu. */
async function pickCloud() {
  const menu = await where();
  await within(menu).findByRole("menuitem", { name: /^Run in cloud/ });
  await act(async () => void fireEvent.keyDown(menu, { key: "4" }));
  // The note's own code is loaded with the first pick.
  await waitFor(() => expect(document.querySelector(".kd-home-note")).not.toBeNull());
}
const at = (cwd: string, mode: string | null = null, model: string | null = null) => ({ cwd, mode, model });

describe("home", () => {
  it("opens Settings › Accounts when clicking the not-signed-in setup check", () => {
    const onOpenSettings = vi.fn();
    render(
      <SetupChecks
        checks={[
          {
            ok: false,
            label: "Claude Code found, not signed in",
            detail: "Paste one in Settings › Accounts.",
            settingsFind: "Accounts",
          },
          { ok: true, label: "Session host ready", detail: null },
        ]}
        onOpenSettings={onOpenSettings}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Claude Code found, not signed in/ }));
    expect(onOpenSettings).toHaveBeenCalledWith("Accounts");
    expect(screen.queryByRole("button", { name: /Session host ready/ })).toBeNull();
  });

  it("opens in the folder of the session shown last, else the newest in the history", async () => {
    const readFolder = vi.fn(async () => folderWith("Old work"));
    const { rerender } = await home({ readFolder });
    expect(title()).toBe("What’s next in kladler?");
    await act(async () => rerender({ lastFolder: DOTFILES }));
    expect(title()).toBe("What’s next in dotfiles?");
    expect(readFolder.mock.calls).toEqual([[KLADLER], [DOTFILES]]);
  });

  it("starts with Enter, in the mode and on the model picked, and not before", async () => {
    const { onStart } = await home();
    expect(button(/^Send/).disabled).toBe(true);
    write("  Plan the release  ");
    fireEvent.change(screen.getByRole("combobox", { name: "Mode" }), { target: { value: "plan" } });
    pickModel("3");
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith(
        at(KLADLER, "plan", "sonnet"),
        { text: "Plan the release", images: [] },
        "folder",
      ),
    );
  });

  it("sends to the folder's coordinator once Coordinate is picked, and says when the repository has one", async () => {
    const readFolder = async (cwd: string) => ({
      ...folderWith("Old work"),
      ...(cwd === DOTFILES ? { coordinator: { folder: DOTFILES, running: 0, mode: null, model: null } } : {}),
    });
    const { onStart } = await home({ readFolder });
    write("Do #4211 and #4215");
    const ways = within(await where()).getAllByRole("menuitem");
    expect(ways.map((w) => [w.textContent, w.getAttribute("aria-current")])).toEqual([
      ["This foldera session in ~/Projects/kladler1", "true"],
      ["Coordinatea coordinator splits up the work2", null],
      ["New worktreea folder and a branch of its own3", null],
      ["Run in cloudon claude.ai4", null],
      ["Run as phases…one session per phase of a planP", null],
    ]);
    fireEvent.click(ways[1] as HTMLElement);
    expect(button("Where it runs: Coordinate").title).toBe(
      "Your message goes to a coordinator for this folder, and it answers with a proposal.",
    );
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    expect(button("Where it runs: Coordinate").title).toBe(
      "dotfiles already has a coordinator. Your message goes to it.",
    );
    fireEvent.keyDown(await where(), { key: "1" });
    expect(button("Where it runs: This folder")).toBeTruthy();
    fireEvent.keyDown(await where(), { key: "2" });
    fireEvent.keyDown(box(), { key: "Enter" });
    const first = { text: "Do #4211 and #4215", images: [] };
    await waitFor(() => expect(onStart).toHaveBeenCalledExactlyOnceWith(at(DOTFILES), first, "coordinate"));
  });

  describe("a repository with a coordinator", () => {
    const its = { folder: KLADLER, running: 2, mode: "auto", model: "opus" } as const;
    const reads = (coordinator: CoordinatorHere) => async () => ({ ...folderWith("Old work"), coordinator });
    const coordinate = async () => {
      write("Do #4211");
      await act(async () => void fireEvent.keyDown(await where(), { key: "2" }));
    };
    const mode = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Mode" });
    const pickMode = (value: string) => fireEvent.change(mode(), { target: { value } });
    const send = () => act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    const sent = { text: "Do #4211", images: [] };

    it("shows the mode and model of its sessions, and leaves them as they are unless you pick", async () => {
      const { onStart } = await home({ readFolder: reads(its) });
      expect([mode().value, button(/^Model/).textContent]).toEqual(["", "Opus 5.5 · high▾"]);
      await coordinate();
      expect([mode().value, button(/^Model/).textContent]).toEqual(["auto", "Opus▾"]);
      expect(screen.queryByText(/^The coordinator of/)).toBeNull();
      await send();
      expect(onStart).toHaveBeenCalledExactlyOnceWith(at(KLADLER, "auto", "opus"), sent, "coordinate");
    });

    it("gives them to no session of your own, such as one that reviews the folder", async () => {
      const { onReview } = await home({ readFolder: reads(its) });
      await coordinate();
      await act(async () => void fireEvent.click(button(/^Review/)));
      expect(onReview).toHaveBeenCalledExactlyOnceWith(at(KLADLER));
    });

    it("leaves them as they are for a message sent before the folder was read", async () => {
      let answer = () => {};
      const read = new Promise<void>((resolve) => {
        answer = resolve;
      });
      const readFolder = async () => {
        await read;
        return reads(its)();
      };
      const { onStart } = await home({ readFolder });
      await coordinate();
      pickModel("4");
      await send();
      expect(onStart).not.toHaveBeenCalled();
      await act(async () => answer());
      expect(onStart).toHaveBeenCalledExactlyOnceWith(at(KLADLER, "auto", "haiku"), sent, "coordinate");
    });

    it.each([
      [0, ""],
      [1, " The one that runs keeps its own."],
      [2, " The 2 that run keep theirs."],
    ])("says what another pick changes, with %i running", async (running, keeps) => {
      const { onStart } = await home({ readFolder: reads({ ...its, running }) });
      await coordinate();
      pickMode("");
      const note = await screen.findByText(/^The coordinator of kladler takes this/);
      const says = "The coordinator of kladler takes this. The sessions it starts from now on use";
      expect(note.textContent).toBe(`${says} Default mode and Opus.${keeps}`);
      pickMode("plan");
      pickModel("1");
      expect(note.textContent).toBe(`${says} Plan and Opus 5.5 · high.${keeps}`);
      await send();
      expect(onStart).toHaveBeenCalledExactlyOnceWith(at(KLADLER, "plan"), sent, "coordinate");
    });
  });

  describe("New worktree", () => {
    const offer = {
      always: false,
      beside: [],
      brings: { names: [], more: 0 },
      misses: { names: [".env", "node_modules"], more: 0 },
    };
    const reads = (worktree: WorktreeOffer) => async () => ({ ...folderWith("Old work"), worktree });
    const send = () => act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    const picked = () => button(/^Where it runs/).textContent;
    const CANT = { ...offer, cant: "kladler has no commit to branch from yet." };
    const first = { text: "Round the total", images: [] };

    it("is picked with its key or in the menu, and says what the worktree won't have", async () => {
      const { onStart } = await home({ readFolder: reads(offer) });
      write("Round the total");
      const regions = screen.getAllByRole("status");
      await press("t", { ctrlKey: true });
      expect(picked()).toBe("New worktree▾");
      expect(screen.getByText(/^new worktree of/).textContent).toBe("new worktree of ~/Projects/kladler · from main");
      const lacks = await screen.findByText(/^Not in the worktree/);
      expect(lacks.textContent).toBe(
        "Not in the worktree: 2 files not committed (a.ts and b.ts), .env and node_modules.",
      );
      // Said by a region that was there before, or a screen reader stays silent.
      expect(regions.some((region) => region.contains(lacks))).toBe(true);
      await press("t", { ctrlKey: true });
      expect([picked(), screen.queryByText(/^Not in the worktree/)]).toEqual(["This folder▾", null]);
      fireEvent.keyDown(await where(), { key: "3" });
      await send();
      expect(onStart).toHaveBeenCalledExactlyOnceWith(at(KLADLER), first, "worktree");
    });

    it("says which ignored files come along, and how to bring another", async () => {
      const brings = { names: [".env", "config/local.json", "data/seed.sql"], more: 2 };
      const missing = { ...offer, brings, misses: { names: ["keys", "node_modules"], more: 0 } };
      await home({ readFolder: reads(missing) });
      await press("t", { ctrlKey: true });
      expect(screen.getByText(/^Copied to it/).textContent).toBe(
        "Copied to it, as .worktreeinclude asks: .env, config/local.json, data/seed.sql and 2 more.",
      );
      expect(screen.getByText(/^To bring keys along/)).toBeTruthy();
      cleanup();
      // A package folder takes an install, not a copy.
      await home({ readFolder: reads({ ...offer, misses: { names: ["node_modules"], more: 0 } }) });
      await press("t", { ctrlKey: true });
      expect([screen.queryByText(/^Copied to it/), screen.queryByText(/^To bring/)]).toEqual([null, null]);
    });

    it("is off where it can't be made, and says why", async () => {
      const { onStart } = await home({ readFolder: reads(CANT) });
      const menu = await where();
      const item = within(menu).getByRole("menuitem", { name: /^New worktree/ });
      expect(item.getAttribute("aria-disabled")).toBe("true");
      expect(item.textContent).toContain("not here: kladler has no commit to branch from yet");
      fireEvent.keyDown(menu, { key: "3" });
      expect(picked()).toBe("This folder▾");
      fireEvent.keyDown(menu, { key: "1" });
      await press("t", { ctrlKey: true });
      expect(screen.getByRole("alert").textContent).toContain("No new worktree here: kladler has no commit");
      // Said of the last place you tried, not of the one you pick next.
      fireEvent.keyDown(await where(), { key: "2" });
      expect(screen.queryByRole("alert")).toBeNull();
      fireEvent.keyDown(await where(), { key: "1" });
      write("Round the total");
      await send();
      expect(onStart).toHaveBeenCalledExactlyOnceWith(at(KLADLER), first, "folder");
    });

    it("is what a project starts with that always wants one, unless you pick another place", async () => {
      const always = { ...offer, always: true };
      const { onStart } = await home({ readFolder: reads(always) });
      expect(picked()).toBe("New worktree▾");
      fireEvent.keyDown(await where(), { key: "1" });
      expect(picked()).toBe("This folder▾");
      write("Round the total");
      await send();
      expect(onStart).toHaveBeenCalledExactlyOnceWith(at(KLADLER), first, "folder");
      cleanup();
      await home({ readFolder: reads({ ...CANT, always: true }) });
      expect(picked()).toBe("This folder▾");
      expect(screen.getByText(/^No new worktree here/).textContent).toBe(
        "No new worktree here: kladler has no commit to branch from yet. The session works in kladler itself.",
      );
    });

    it("is what a message sent before the folder was read starts in, when the project always wants one", async () => {
      let answer: (folder: SessionFolder) => void = () => undefined;
      const readFolder = () => new Promise<SessionFolder>((done) => (answer = done));
      const { onStart } = await home({ readFolder });
      write("Round the total");
      await send();
      expect(onStart).not.toHaveBeenCalled();
      await act(async () => answer({ ...folderWith("Old work"), worktree: { ...offer, always: true } }));
      expect(onStart).toHaveBeenCalledExactlyOnceWith(at(KLADLER), first, "worktree");
    });

    it("is suggested, not picked, while a session works in the folder", async () => {
      const busy = [
        { id: "1", name: "Search filters" },
        { id: "2", name: "Elsewhere" },
      ];
      const { rerender } = await home({ readFolder: reads({ ...offer, beside: ["1", "3"] }), busy });
      expect(picked()).toBe("This folder▾");
      expect(screen.getByText(/^Search filters is working in kladler now/)).toBeTruthy();
      await act(async () => rerender({ busy: [] }));
      expect(screen.queryByText(/is working in kladler/)).toBeNull();
      await act(async () => rerender({ busy }));
      fireEvent.click(button(/^New worktree/));
      expect(picked()).toBe("New worktree▾");
      expect(screen.queryByText(/is working in kladler/)).toBeNull();
    });

    it("says that phases run in the folder itself", async () => {
      await home({ readFolder: reads(offer) });
      await press("t", { ctrlKey: true });
      await act(async () => void fireEvent.keyDown(await where(), { key: "p" }));
      expect(screen.getByText(/^Phases run in kladler itself/)).toBeTruthy();
    });
  });

  it("keeps a ! line while Coordinate is picked, and says how to run it", async () => {
    const { onStart } = await home();
    write("! npm test");
    fireEvent.keyDown(await where(), { key: "2" });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toContain("Pick This folder to run this in a session.");
    expect(onStart).not.toHaveBeenCalled();
    expect((box() as HTMLTextAreaElement).value).toBe("! npm test");
  });

  it("opens claude.ai with the task while Run in cloud is on, and says where it runs and what it won't have", async () => {
    const readFolder = async () => ({
      ...folderWith("Old work"),
      cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 2 } },
    });
    const { onStart, onOpenCloud } = await home({ readFolder });
    const path = () => document.querySelector(".kd-sky-path")?.textContent;
    const note = () => document.querySelector(".kd-home-note")?.textContent;
    expect([path(), note()]).toEqual(["~/Projects/kladler on main", undefined]);
    write("Add a CSV export");
    const menu = await where();
    expect(within(menu).getByRole("menuitem", { name: /^Run in cloud/ }).textContent).toBe(
      "Run in cloudon claude.ai, from GitHub4",
    );
    await act(async () => void fireEvent.keyDown(menu, { key: "4" }));
    expect(button("Where it runs: Run in cloud").title).toContain("it goes on with this computer closed");
    // Enter goes to the message, not to the menu again.
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect(path()).toBe("github.com/acme/shop-web at main · runs on claude.ai");
    // The note's own code is loaded with the first pick.
    await waitFor(() => expect(note()).toBeDefined());
    expect(note()).toBe(
      "Opens claude.ai with this task filled in, and you press send there. It starts from main on GitHub." +
        "2 commits and 2 uncommitted files here aren’t in main on GitHub, so the cloud session won’t have them.",
    );
    // claude.ai has its own mode and model.
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(button(/^Open on claude\.ai/));
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(onOpenCloud).toHaveBeenCalledExactlyOnceWith(KLADLER, "Add a CSV export"));
    expect(onStart).not.toHaveBeenCalled();
  });

  it("sends a folder on Azure DevOps to the cloud too, with the token of the environment", async () => {
    const readFolder = async () => ({
      ...folderWith("Old work"),
      cloud: { repository: "dev.azure.com/contoso/shop/shop-web", from: { branch: "main", ahead: 1 } },
    });
    const { onOpenCloud } = await home({ readFolder });
    write("Add a CSV export");
    const menu = await where();
    expect(within(menu).getByRole("menuitem", { name: /^Run in cloud/ }).textContent).toBe(
      "Run in cloudon claude.ai, from Azure DevOps4",
    );
    await act(async () => void fireEvent.keyDown(menu, { key: "4" }));
    expect(document.querySelector(".kd-sky-path")?.textContent).toBe(
      "dev.azure.com/contoso/shop/shop-web at main · runs on claude.ai",
    );
    await waitFor(() =>
      expect([...document.querySelectorAll(".kd-home-note p")].map((p) => p.textContent)).toEqual([
        "Opens claude.ai with this task filled in, and you press send there. Claude clones main from Azure DevOps with the token in your cloud environment.",
        "1 commit and 2 uncommitted files here aren’t in main on Azure DevOps, so the cloud session won’t have them.",
      ]),
    );
    fireEvent.click(button(/^Open on claude\.ai/));
    await waitFor(() => expect(onOpenCloud).toHaveBeenCalledExactlyOnceWith(KLADLER, "Add a CSV export"));
  });

  it("says nothing is left behind when all of the folder is on GitHub, and that it can't tell without a default branch", async () => {
    const readFolder = async (cwd: string) => ({
      ...folderWith("Old work"),
      uncommitted: 0,
      cloud:
        cwd === DOTFILES
          ? { repository: "me/dotfiles", from: null }
          : { repository: "acme/shop-web", from: { branch: "trunk", ahead: 0 } },
    });
    await home({ readFolder });
    await pickCloud();
    const note = () => [...document.querySelectorAll(".kd-home-note p")].map((p) => p.textContent);
    expect(note()).toEqual([
      "Opens claude.ai with this task filled in, and you press send there. It starts from trunk on GitHub.",
    ]);
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    expect(document.querySelector(".kd-sky-path")?.textContent).toBe("github.com/me/dotfiles · runs on claude.ai");
    expect(note()).toEqual([
      "Opens claude.ai with this task filled in, and you press send there. It starts from the repository’s default branch on GitHub.",
      "This clone doesn’t know the default branch, so MoonVane can’t say which commits here it lacks.",
    ]);
  });

  it("keeps Run in cloud from being picked where claude.ai can't clone the folder, and says why in its row", async () => {
    const refused = "A cloud session clones from GitHub or Azure DevOps, and its origin is gitlab.com/acme/shop-api.";
    const readFolder = async (cwd: string) => ({
      ...folderWith("Old work"),
      cloud: cwd === DOTFILES ? { refused } : { repository: "acme/shop-web", from: null },
    });
    const { onStart, onOpenCloud } = await home({ readFolder });
    write("Fix the login redirect loop.");
    await pickCloud();
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    // It was picked for the folder before: the pick doesn't carry over to one that can't go.
    expect(await screen.findByRole("button", { name: "Where it runs: This folder" })).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector(".kd-home-note")?.textContent).toBe(
        `Run in cloud isn’t for this folder: ${refused} It runs on this computer.`,
      ),
    );
    const menu = await where();
    const row = within(menu).getByRole("menuitem", { name: /^Run in cloud/ });
    expect([row.getAttribute("aria-disabled"), row.textContent]).toEqual(["true", `Run in cloud${refused}4`]);
    await act(async () => void fireEvent.keyDown(menu, { key: "4" }));
    await act(async () => void fireEvent.keyDown(menu, { key: "Escape" }));
    expect(button("Where it runs: This folder")).toBeTruthy();
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    expect(onOpenCloud).not.toHaveBeenCalled();
  });

  it("waits for the folder to be read before a message for the cloud goes anywhere", async () => {
    let answer = (_: object) => {};
    const readFolder = (cwd: string) =>
      cwd === DOTFILES
        ? new Promise<ReturnType<typeof folderWith>>((done) => {
            answer = (cloud) => done({ ...folderWith("Old work"), ...cloud });
          })
        : Promise.resolve({ ...folderWith("Old work"), cloud: { repository: "acme/shop-web", from: null } });
    const { onStart, onOpenCloud } = await home({ readFolder });
    write("Add a CSV export");
    await pickCloud();
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    fireEvent.keyDown(box(), { key: "Enter" });
    await act(async () => answer({ cloud: { repository: "me/dotfiles", from: null } }));
    await waitFor(() => expect(onOpenCloud).toHaveBeenCalledExactlyOnceWith(DOTFILES, "Add a CSV export"));
    expect(onStart).not.toHaveBeenCalled();
  });

  it("keeps a ! line and a pasted image out of the cloud, and says how to send them", async () => {
    const readFolder = async () => ({ ...folderWith("Old work"), cloud: { repository: "acme/shop-web", from: null } });
    const { onOpenCloud } = await home({ readFolder });
    await pickCloud();
    write("! npm test");
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Pick This folder to run this here."));
    write("What is on this picture?");
    const png = new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" });
    await act(
      async () => void fireEvent.paste(box(), { clipboardData: { files: [png], items: [], getData: () => "" } }),
    );
    await screen.findByRole("img");
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Remove the images, or pick This folder."),
    );
    expect(onOpenCloud).not.toHaveBeenCalled();
  });

  it("shows why claude.ai didn't open, and keeps the task", async () => {
    const readFolder = async () => ({ ...folderWith("Old work"), cloud: { repository: "acme/shop-web", from: null } });
    const onOpenCloud = vi.fn(async () => Promise.reject(new Error("No browser to open it in")));
    await home({ readFolder, onOpenCloud });
    await pickCloud();
    write("Add a CSV export");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toContain("No browser to open it in");
    expect(box().value).toBe("Add a CSV export");
  });

  it("sends a slash command and a ! line as written, but no ! without a command", async () => {
    const { onStart } = await home();
    write("!  ");
    await press("Enter");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onStart).not.toHaveBeenCalled();
    expect(button(/^Run(?! as| in)/).disabled).toBe(true);
    write("/code-review");
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(onStart).toHaveBeenCalledWith(at(KLADLER), { text: "/code-review", images: [] }, "folder");
  });

  it("names the model a session starts on without a pick, and offers every mode after the user's own", async () => {
    await home();
    const { options } = screen.getByRole<HTMLSelectElement>("combobox", { name: "Mode" });
    expect([...options].map((o) => o.textContent)).toEqual([
      "Default mode",
      "Ask first",
      "Accept edits",
      "Plan",
      "Auto",
    ]);
    const rows = within(models()).getAllByRole("menuitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Opus 5.5 · highfrom your Claude Code settings1",
      ...["Opusfor complex work2", "Sonnetfaster3", "Haikufastest4"],
    ]);
    expect(rows.map((r) => r.getAttribute("aria-current"))).toEqual(["true", null, null, null]);
  });

  it("goes back to the message once a model is picked, and to its button with Esc", async () => {
    await home();
    fireEvent.click(within(models()).getByRole("menuitem", { name: /^Haiku/ }));
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect(screen.queryByRole("menu")).toBeNull();
    // A real click focuses the button.
    button("Model: Haiku").focus();
    const menu = models();
    await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
    await press("Escape");
    await waitFor(() => expect(document.activeElement).toBe(button("Model: Haiku")));
  });

  it("hears a model's number pressed before its menu has the focus", async () => {
    await home();
    models();
    fireEvent.keyDown(document.querySelector("button[aria-label^='Model']") as HTMLElement, { key: "3" });
    expect(button("Model: Sonnet")).toBeTruthy();
  });

  it("waits for a folder when there is none, keeping what is written", async () => {
    const { onStart, readFolder, pickFolder } = await home({ recent: [] });
    expect(title()).toBe("What should Claude work on?");
    expect(box().placeholder).toBe("Describe a task");
    expect(readFolder).not.toHaveBeenCalled();
    write("Fix the build");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect([button(/^Send/).disabled, button(/^Where it runs/).disabled]).toEqual([true, true]);
    // With no folder to list, the key goes straight to the system's picker.
    await press("o", { ctrlKey: true });
    expect(pickFolder).toHaveBeenCalledOnce();
    expect(title()).toBe("What’s next in elsewhere?");
    fireEvent.click(button(/^Send/));
    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith(at("/home/me/elsewhere"), { text: "Fix the build", images: [] }, "folder"),
    );
  });

  it("changes the folder from its menu by click or number, and goes back to the message", async () => {
    await home();
    const menu = await folders();
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual([
      "kladler~/Projects/kladler1h1",
      "dotfiles~/dotfiles2d2",
      "Choose another folder…CtrlO",
      "Resume a CLI session…Ctrl⇧O",
    ]);
    // Ctrl2 is the window's key for a session, not a folder's.
    fireEvent.keyDown(menu, { key: "2", ctrlKey: true });
    expect(title()).toBe("What’s next in kladler?");
    await act(async () => void fireEvent.keyDown(menu, { key: "2" }));
    expect(title()).toBe("What’s next in dotfiles?");
    await waitFor(() => expect(document.activeElement).toBe(box()));
    // Esc picks nothing, and goes back to where the menu was opened from.
    button(/^dotfiles/).focus();
    await act(async () => void fireEvent.keyDown(await folders(), { key: "Escape" }));
    await waitFor(() => expect(document.activeElement).toBe(button(/^dotfiles/)));
    const again = await folders();
    await act(async () => void fireEvent.click(within(again).getByRole("menuitem", { name: /kladler/ })));
    expect(title()).toBe("What’s next in kladler?");
  });

  it("chooses any other folder with the menu's own key, and resumes a CLI session with or without it", async () => {
    const { pickFolder, onResume } = await home();
    await act(async () => void fireEvent.keyDown(await folders(), { key: "o", ctrlKey: true }));
    expect(pickFolder).toHaveBeenCalledOnce();
    expect(title()).toBe("What’s next in elsewhere?");
    await act(async () => void fireEvent.keyDown(await folders(), { key: "O", ctrlKey: true, shiftKey: true }));
    await press("O", { ctrlKey: true, shiftKey: true });
    expect(onResume).toHaveBeenCalledTimes(2);
  });

  it("acts on its shortcuts' changed keys alone, and shows them", async () => {
    bindKeys({ "home.folder": "%", "home.resume": "F2", "home.worktree": "Mod+Alt+U" });
    const none = { names: [], more: 0 };
    const worktree: WorktreeOffer = { always: false, beside: [], brings: none, misses: none };
    const { onResume } = await home({ readFolder: async () => ({ ...folderWith("Old work"), worktree }) });
    const where = () => button(/^Where it runs/).textContent;
    const before = where();
    await press("o", { ctrlKey: true });
    await press("O", { ctrlKey: true, shiftKey: true });
    await press("t", { ctrlKey: true });
    expect([screen.queryByRole("menu"), where()]).toEqual([null, before]);
    expect(onResume).not.toHaveBeenCalled();
    await press("u", { ctrlKey: true, altKey: true, code: "KeyU" });
    expect(where()).toBe("New worktree▾");
    await press("F2");
    expect(onResume).toHaveBeenCalledOnce();
    // A key with no Ctrl or Alt never acts while you type.
    await press("%");
    expect(screen.queryByRole("menu")).toBeNull();
    button(/^kladler/).focus();
    await press("%");
    const menu = await screen.findByRole("menu", { name: "Folder" });
    expect(within(menu).getByRole("menuitem", { name: /^Choose another/ }).textContent).toBe("Choose another folder…%");
    expect(within(menu).getByRole("menuitem", { name: /^Resume a CLI/ }).textContent).toBe("Resume a CLI session…F2");
  });

  it("leaves its keys to a sheet that covers it", async () => {
    const { onResume } = await home({ covered: true });
    await press("o", { ctrlKey: true });
    await press("O", { ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onResume).not.toHaveBeenCalled();
  });

  it("never shows one folder's rows under another's name", async () => {
    let answer: (folder: SessionFolder) => void = () => undefined;
    const readFolder = vi.fn(async (cwd: string) =>
      cwd === KLADLER ? folderWith("Old work") : new Promise<SessionFolder>((done) => (answer = done)),
    );
    await home({ readFolder });
    expect(button("Continue Old work")).toBeTruthy();
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    expect(screen.queryByRole("button", { name: /^Continue/ })).toBeNull();
    await act(async () => answer(folderWith("Shell aliases")));
    expect(button("Continue Shell aliases")).toBeTruthy();
  });

  it("continues the folder's last session, and reviews its uncommitted files in a session", async () => {
    const { onContinue, onReview } = await home();
    fireEvent.click(button(`Continue Last in ${KLADLER}`));
    expect(onContinue).toHaveBeenCalledWith(`past-Last in ${KLADLER}`);
    fireEvent.click(button("Review the files not committed"));
    await waitFor(() => expect(onReview).toHaveBeenCalledWith(at(KLADLER)));
  });

  it("shows why a session didn't start, and keeps the message to send again", async () => {
    const onStart = vi.fn(async () => Promise.reject(new Error("Claude Code isn't signed in")));
    await home({ onStart });
    write("Go");
    fireEvent.click(button(/^Send/));
    expect((await screen.findByRole("alert")).textContent).toBe("Claude Code isn't signed in");
    expect(box().value).toBe("Go");
    expect(button(/^Send/).disabled).toBe(false);
    // The box takes focus in an effect, which React can run just after the alert shows.
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("starts one session however often Send is pressed", async () => {
    const onStart = vi.fn(() => new Promise<void>(() => undefined));
    await home({ onStart });
    write("Go");
    fireEvent.click(button(/^Send/));
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onStart).toHaveBeenCalledOnce();
    // Nor can more be written, since the start clears the box.
    expect(box().disabled).toBe(true);
    fireEvent.click(button(/^Help me debug/));
    expect(box().value).toBe("Go");
  });

  describe("Run as phases", () => {
    const plan = (name: string, number: number): OpenPlan => ({
      ...{ file: `${KLADLER}/docs/plans/${name}.md`, name, phases: 5 },
      next: { number, name: "Order emails" },
    });
    const openPlans = vi.fn(async () => [plan("Checkout rewrite", 3), plan("Move to Node 26", 1)]);
    const menu = async () => {
      fireEvent.keyDown(await where(), { key: "p" });
      await screen.findByRole("menuitem", { name: /^New plan/ });
      return screen.getByRole("menu", { name: "Run as phases" });
    };

    it("lists the folder's unfinished plans and runs the one picked, with the message", async () => {
      const { onRunPlan } = await home({ openPlans });
      write(" Keep the old API working. ");
      const items = within(await menu()).getAllByRole("menuitem");
      expect(items.map((i) => i.textContent)).toEqual([
        "Checkout rewritephase 3 of 5 · Order emails1",
        "Move to Node 26phase 1 of 5 · Order emails2",
        "New plan from what you wrote…N",
        "Choose a plan file…O",
      ]);
      expect(openPlans).toHaveBeenCalledWith(KLADLER);
      fireEvent.click(items[1] as HTMLElement);
      await waitFor(() =>
        expect(onRunPlan).toHaveBeenCalledWith(
          at(KLADLER),
          { text: "Keep the old API working.", images: [] },
          `${KLADLER}/docs/plans/Move to Node 26.md`,
        ),
      );
    });

    it("answers to a plan's number and to O for any other file, and says why a plan can't run", async () => {
      const onRunPlan = vi.fn(async () =>
        Promise.reject(new Error("Error invoking remote method 'plan:run': Error: The plan has no phases")),
      );
      await home({ openPlans, onRunPlan });
      fireEvent.keyDown(await menu(), { key: "1" });
      await waitFor(() => expect(onRunPlan.mock.lastCall?.at(2)).toBe(`${KLADLER}/docs/plans/Checkout rewrite.md`));
      expect((await screen.findByRole("alert")).textContent).toBe("The plan has no phases");
      expect(screen.queryByRole("menu")).toBeNull();
      fireEvent.keyDown(await menu(), { key: "o" });
      await waitFor(() => expect(onRunPlan.mock.lastCall?.at(2)).toBeNull());
    });

    it("opens the New plan sheet with N for the folder, the picks and the message, and leaves home as it was", async () => {
      const { onNewPlan, onRunPlan } = await home({ openPlans });
      write(" Keep the old API working. ");
      pickModel("3");
      fireEvent.keyDown(await menu(), { key: "n" });
      // The message is the plan's goal, so phase 1 doesn't get it a second time.
      const first = { text: "", images: [] };
      expect(onNewPlan).toHaveBeenCalledWith(at(KLADLER, null, "sonnet"), first, "Keep the old API working.");
      expect(onRunPlan).not.toHaveBeenCalled();
      expect(box().value).toBe(" Keep the old API working. ");
      fireEvent.click(within(await menu()).getByRole("menuitem", { name: /^New plan from what you wrote…/ }));
      expect(onNewPlan).toHaveBeenCalledTimes(2);
    });

    it("hears a key pressed before the menu has the focus, or while the plans are read", async () => {
      let read = (_plans: OpenPlan[]) => {};
      const later = vi.fn(() => new Promise<OpenPlan[]>((resolve) => (read = resolve)));
      const { onNewPlan } = await home({ openPlans: later });
      await where();
      // The menu's button still has the focus when P comes, and N is one of the plans' keys.
      fireEvent.keyDown(document.querySelector("button[aria-label^='Where it runs']") as HTMLElement, { key: "p" });
      expect(later).toHaveBeenCalledTimes(1);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "n" });
      expect(onNewPlan).not.toHaveBeenCalled();
      await act(async () => read([plan("Checkout rewrite", 3)]));
      expect(onNewPlan).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("menu")).toBeNull();
    });

    it("opens no menu for a folder left before its plans were read", async () => {
      let read = (_plans: OpenPlan[]) => {};
      await home({ openPlans: vi.fn(() => new Promise<OpenPlan[]>((resolve) => (read = resolve))) });
      fireEvent.click(within(await where()).getByRole("menuitem", { name: /^Run as phases/ }));
      await press("Escape");
      fireEvent.click(await within(await folders()).findByRole("menuitem", { name: /^dotfiles/ }));
      expect(title()).toBe("What’s next in dotfiles?");
      await act(async () => read([plan("Checkout rewrite", 3)]));
      expect(screen.queryByRole("menu", { name: "Run as phases" })).toBeNull();
    });

    it("says when the plans can't be read, and opens no menu", async () => {
      await home({ openPlans: vi.fn(async () => Promise.reject(new Error("EACCES"))) });
      fireEvent.keyDown(await where(), { key: "p" });
      expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the folder's plans: EACCES");
      expect(screen.queryByRole("menu")).toBeNull();
    });
  });

  describe("file attachments, FolderDrop routing, and layerOpen guards", () => {
    it("attaches files from the paperclip button, sends their paths, refuses them in cloud, and clears them on clear()", async () => {
      vi.stubGlobal("moonvane", { filePath: (file: File) => `/work/${file.name}` });
      try {
        let clear = () => {};
        const onStart = vi.fn<HomeProps["onStart"]>(async () => undefined);
        const onOpenCloud = vi.fn<HomeProps["onOpenCloud"]>(async () => undefined);
        const readFolder = async () => ({
          ...folderWith("Old work"),
          cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 2 } },
        });
        render(
          <Held
            mac={false}
            lastFolder={null}
            recent={recent}
            now={NOW}
            defaultModel="Opus 5.5 · high"
            covered={false}
            pickFolder={vi.fn(async () => null)}
            readFolder={readFolder}
            busy={[]}
            onStart={onStart}
            onOpenCloud={onOpenCloud}
            openPlans={vi.fn(async () => [])}
            onRunPlan={vi.fn(async () => undefined)}
            onNewPlan={vi.fn()}
            onReview={vi.fn(async () => undefined)}
            onContinue={vi.fn(async () => undefined)}
            onResume={vi.fn()}
            onClear={(fn) => (clear = fn)}
          />,
        );
        await act(async () => undefined);
        const attach = screen.getByRole("button", { name: "Attach files" });
        expect(attach.textContent).toBe("");
        expect(attach.closest(".kd-composer-lead")).not.toBeNull();

        const picker = screen.getByLabelText("Files to attach") as HTMLInputElement;
        const doc = new File(["hello"], "report.pdf", { type: "application/pdf" });
        fireEvent.change(picker, { target: { files: [doc] } });
        expect(await screen.findByText("report.pdf")).toBeTruthy();

        // Cloud session refuses attached files.
        await pickCloud();
        fireEvent.click(button(/^Open on claude\.ai/));
        expect((await screen.findByRole("alert")).textContent).toContain("Remove the attached files");
        expect(onOpenCloud).not.toHaveBeenCalled();

        // Pick This folder and send a ! line with the attached file: goes as a message with its path.
        fireEvent.click(within(await where()).getByRole("menuitem", { name: /^This folder/ }));
        write("! check this");
        await act(async () => void fireEvent.click(button(/^Send/)));
        expect(onStart).toHaveBeenCalledTimes(1);
        const first = onStart.mock.calls[0]?.[1];
        expect(first?.text).toContain("! check this");
        expect(first?.text).toContain("- /work/report.pdf");
        await act(async () => clear());
        expect(screen.queryByText("report.pdf")).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("keeps FolderDrop quiet over Composer on file drags and routes folder drops to FolderDrop", async () => {
      vi.stubGlobal("moonvane", { filePath: (file: File) => `/work/${file.name}` });
      const onDropFolder = vi.fn();
      try {
        render(
          <FolderDrop onDropFolder={onDropFolder}>
            <Held
              mac={false}
              lastFolder={null}
              recent={recent}
              now={NOW}
              defaultModel="Opus"
              covered={false}
              pickFolder={vi.fn(async () => null)}
              readFolder={vi.fn(async (cwd) => folderWith(cwd))}
              busy={[]}
              onStart={vi.fn(async () => undefined)}
              onOpenCloud={vi.fn(async () => undefined)}
              openPlans={vi.fn(async () => [])}
              onRunPlan={vi.fn(async () => undefined)}
              onNewPlan={vi.fn()}
              onReview={vi.fn(async () => undefined)}
              onContinue={vi.fn(async () => undefined)}
              onResume={vi.fn()}
            />
          </FolderDrop>,
        );
        await act(async () => undefined);
        const composer = document.querySelector(".kd-composer") as HTMLElement;
        const dropZone = document.querySelector(".kd-folder-drop") as HTMLElement;

        const file = new File(["log"], "app.log", { type: "text/plain" });
        fireEvent.dragEnter(composer, {
          dataTransfer: { types: ["Files"], items: [{ kind: "file", type: "text/plain" }], files: [file] },
        });
        expect(dropZone.hasAttribute("data-folder-over")).toBe(false);

        const folder = new File([""], "my-repo", { type: "" });
        fireEvent.drop(composer, {
          dataTransfer: {
            types: ["Files"],
            items: [{ kind: "file", type: "", webkitGetAsEntry: () => ({ isDirectory: true }) }],
            files: [folder],
          },
        });
        expect(onDropFolder).toHaveBeenCalledExactlyOnceWith(folder);
        expect(screen.queryByRole("alert")).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("guards Home shortcuts against open menus and dialogs via layerOpen", async () => {
      const { onResume } = await home();
      const menu = document.body.appendChild(document.createElement("div"));
      menu.setAttribute("role", "menu");
      fireEvent.keyDown(document.body, { key: "O", ctrlKey: true, shiftKey: true });
      fireEvent.keyDown(document.body, { key: "l", ctrlKey: true });
      menu.remove();
      expect(onResume).not.toHaveBeenCalled();
      expect(document.activeElement).not.toBe(box());

      fireEvent.keyDown(document.body, { key: "l", ctrlKey: true });
      expect(document.activeElement).toBe(box());
    });
  });
});

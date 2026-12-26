// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import {
  afterPhase,
  archive,
  backToCli,
  markDone,
  scopeOf,
  stopOwn,
  viewName,
  warnsOfWaiting,
} from "../../../src/renderer/window/actions.js";
import type { Route } from "../../../src/renderer/window/route.js";
import { onSession, routeTo } from "../../helpers/routes.js";

const session: SessionInfo = {
  id: "1",
  cwd: "/work/shop",
  state: "running",
  title: "Payments",
  startedAt: 0,
};
const FILE = "/work/shop/docs/handoffs/rewrite/1-to-2.md";

/** The part of the preload's bridge these call. */
function fakeBridge(fails?: unknown, result: unknown = null) {
  const call = () => vi.fn(async () => (fails === undefined ? result : Promise.reject(fails)));
  const bridge = { archive: call(), markDone: call(), plan: { stop: call() } };
  vi.stubGlobal("moonvane", bridge);
  return bridge;
}

function sheet(open: object | null = null) {
  return { open, start: vi.fn(), edit: vi.fn() };
}

afterEach(() => vi.unstubAllGlobals());

describe("afterPhase", () => {
  const to = (open: object | null = null) => ({
    views: { startedOnItsOwn: vi.fn() },
    handOff: sheet(open),
    started: vi.fn(),
    sendBackground: vi.fn(),
    notice: vi.fn(),
  });

  it("opens the handoff sheet for the session that ended the phase when it is to ask", () => {
    const t = to();
    afterPhase({ step: "ask", from: "1" }, t);
    expect(t.handOff.start).toHaveBeenCalledWith("1");
    expect(t.notice).not.toHaveBeenCalled();
  });

  it("leaves an open sheet alone when it is to ask, and says where to write the handoff instead", () => {
    const t = to({});
    afterPhase({ step: "ask", from: "1" }, t);
    expect(t.handOff.start).not.toHaveBeenCalled();
    expect(t.notice).toHaveBeenCalledWith(
      "A phase is done. Close the open handoff sheet, then write its handoff from its card.",
    );
  });

  it("does not pop the handoff sheet over another view when Ask fires while away (PL8)", () => {
    const t = { ...to(), viewing: () => false };
    afterPhase({ step: "ask", from: "1" }, t);
    expect(t.handOff.start).not.toHaveBeenCalled();
  });

  it("opens a handoff already written when the next phase failed to start", () => {
    const t = to();
    afterPhase({ step: "failed", from: "1", error: "no claude", file: FILE }, t);
    expect(t.handOff.edit).toHaveBeenCalledWith(FILE);
    expect(t.notice).toHaveBeenCalledWith(
      "Couldn't start the next phase on its own: no claude. Start it from the handoff sheet.",
    );
  });

  it("does not pop the handoff sheet on failed auto-advance while viewing another view (PL8)", () => {
    const t = { ...to(), viewing: () => false };
    afterPhase({ step: "failed", from: "1", error: "no claude", file: FILE }, t);
    expect(t.handOff.edit).not.toHaveBeenCalled();
    expect(t.notice).toHaveBeenCalledWith(
      "Couldn't start the next phase on its own: no claude. The Phase done card can still write the handoff.",
    );
  });

  it.each([
    ["no handoff was written", null, null],
    ["a sheet is already open", FILE, {}],
  ])("points to the Phase done card when the start failed and %s", (_why, file, open) => {
    const t = to(open);
    afterPhase({ step: "failed", from: "1", error: "no claude", file }, t);
    expect(t.handOff.edit).not.toHaveBeenCalled();
    expect(t.notice).toHaveBeenCalledWith(
      "Couldn't start the next phase on its own: no claude. The Phase done card can still write the handoff.",
    );
  });

  it("says which open session already runs the next phase, and opens nothing", () => {
    const t = to();
    afterPhase({ step: "taken", from: "1", phase: 3, session: "Release work" }, t);
    expect(t.notice).toHaveBeenCalledWith(
      'Phase 3 already runs in the session "Release work", so no new one started. The handoff is kept.',
    );
    expect(t.handOff.edit).not.toHaveBeenCalled();
    expect(t.started).not.toHaveBeenCalled();
  });

  it("shows the next phase's session, marked as started on its own, with its first message", () => {
    const t = to();
    afterPhase({ step: "started", from: "1", id: "2", message: "Go on" }, t);
    expect(t.views.startedOnItsOwn).toHaveBeenCalledWith("2");
    expect(t.started).toHaveBeenCalledWith("2", "Go on");
    expect(t.notice).not.toHaveBeenCalled();
  });

  it("keeps the current view and sends the first message in the background when viewing another session (PL14)", () => {
    const cases: readonly [{ plan?: string; phase?: number }, string][] = [
      [{ plan: "Checkout rewrite", phase: 3 }, "Checkout rewrite started phase 3 in the background."],
      [{ plan: "Checkout rewrite" }, "Checkout rewrite started the next phase in the background."],
      [{ phase: 3 }, "Started phase 3 in the background."],
      [{}, "Started the next phase in the background."],
    ];
    for (const [extra, expected] of cases) {
      const t = { ...to(), viewing: () => false };
      afterPhase({ step: "started", from: "1", id: "2", message: "Go on", ...extra }, t);
      expect(t.views.startedOnItsOwn).toHaveBeenCalledWith("2");
      expect(t.started).not.toHaveBeenCalled();
      expect(t.sendBackground).toHaveBeenCalledWith("2", "Go on");
      expect(t.notice).toHaveBeenCalledWith(expected);
    }
  });
});

describe("stopOwn", () => {
  const own = (file: string | null) =>
    [{ info: { ...session, id: "2", ...(file ? { handoff: { file } } : {}) } }] as unknown as SessionSnapshot[];

  it.each([
    [FILE, `Stopped the next phase. Its handoff stays in ${FILE}.`],
    [null, "Stopped the next phase. Its handoff stays."],
  ])("stops the session and says where its handoff stays (%s)", async (file, said) => {
    const bridge = fakeBridge();
    const handOff = sheet();
    const notice = vi.fn();
    stopOwn("2", false, own(file), handOff, notice);
    expect(bridge.plan.stop).toHaveBeenCalledWith("2");
    await vi.waitFor(() => expect(notice).toHaveBeenCalledWith(said));
    expect(handOff.edit).not.toHaveBeenCalled();
  });

  it("opens the handoff once the session has stopped, for Edit", async () => {
    fakeBridge();
    const handOff = sheet();
    const notice = vi.fn();
    stopOwn("2", true, own(FILE), handOff, notice);
    expect(handOff.edit).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(handOff.edit).toHaveBeenCalledWith(FILE));
    expect(notice).not.toHaveBeenCalled();
  });

  it("only says it stopped when Edit has no handoff to open", async () => {
    fakeBridge();
    const handOff = sheet();
    const notice = vi.fn();
    stopOwn("2", true, own(null), handOff, notice);
    await vi.waitFor(() => expect(notice).toHaveBeenCalledWith("Stopped the next phase. Its handoff stays."));
    expect(handOff.edit).not.toHaveBeenCalled();
  });

  it("stops nothing for Edit while a sheet is open, but Stop still stops", () => {
    const bridge = fakeBridge();
    const notice = vi.fn();
    stopOwn("2", true, own(FILE), sheet({}), notice);
    expect(bridge.plan.stop).not.toHaveBeenCalled();
    expect(notice).toHaveBeenCalledWith("Close the open handoff sheet first, then Edit.");
    stopOwn("2", false, own(FILE), sheet({}), notice);
    expect(bridge.plan.stop).toHaveBeenCalledWith("2");
  });

  it("says why the session couldn't be stopped, and opens nothing", async () => {
    fakeBridge(new Error("gone"));
    const handOff = sheet();
    const notice = vi.fn();
    stopOwn("2", true, own(FILE), handOff, notice);
    await vi.waitFor(() => expect(notice).toHaveBeenCalledWith("Couldn't stop the session: gone"));
    expect(handOff.edit).not.toHaveBeenCalled();
  });
});

describe("markDone and archive", () => {
  it.each([
    ["a session that isn't done", session, true],
    ["a done session", { ...session, done: true as const }, false],
  ])("flips %s, saying nothing when it works", async (_what, shown, next) => {
    const bridge = fakeBridge();
    const notice = vi.fn();
    markDone(shown, notice);
    expect(bridge.markDone).toHaveBeenCalledWith("1", next);
    await Promise.resolve();
    expect(notice).not.toHaveBeenCalled();
  });

  it("says which session couldn't be marked, and why", async () => {
    fakeBridge(new Error("no such session"));
    const notice = vi.fn();
    markDone(session, notice);
    await vi.waitFor(() => expect(notice).toHaveBeenCalledWith("Couldn't mark Payments: no such session"));
  });

  it("says History can reopen an archived session, with the platform's key", async () => {
    const bridge = fakeBridge();
    const notice = vi.fn();
    archive(session, notice);
    expect(bridge.archive).toHaveBeenCalledWith("1");
    await vi.waitFor(() => expect(notice).toHaveBeenCalledWith("Archived Payments. History (CtrlY) can reopen it."));
  });

  it.each([
    [{ branch: "lanes/4211" }, "Its worktree is removed; its branch lanes/4211 stays."],
    [
      { stays: "2 files not committed, 1 commit not pushed" },
      "Its worktree stays: 2 files not committed, 1 commit not pushed.",
    ],
  ])("says what became of an archived session's worktree: %o", async (end, words) => {
    fakeBridge(undefined, end);
    const notice = vi.fn();
    archive(session, notice);
    await vi.waitFor(() =>
      expect(notice).toHaveBeenCalledWith(`Archived Payments. ${words} History (CtrlY) can reopen it.`),
    );
  });

  it("says which session couldn't be archived, and why, also when the reason isn't an Error", async () => {
    fakeBridge("busy");
    const notice = vi.fn();
    archive(session, notice);
    await vi.waitFor(() => expect(notice).toHaveBeenCalledWith("Couldn't archive Payments: busy"));
  });
});

describe("warnsOfWaiting", () => {
  it("says once for each waiting message that archiving drops it, whatever the session's state", () => {
    const notice = vi.fn();
    const told = new Set<string>();
    const warns = (state: SessionInfo["state"], ids: string[]) =>
      warnsOfWaiting({ ...session, state }, ids, told, notice);
    expect(warns("running", [])).toBe(false);
    expect(notice).not.toHaveBeenCalled();
    expect(warns("running", ["q1"])).toBe(true);
    expect(notice).toHaveBeenCalledExactlyOnceWith(
      "Payments has messages waiting for Claude. Archive it again to drop them.",
    );
    expect(warns("running", ["q1"])).toBe(false);
    expect(warns("starting", ["q1", "q2"])).toBe(true);
    expect(warns("stopped", ["q3"])).toBe(true);
    expect(notice).toHaveBeenCalledTimes(3);
  });
});

describe("backToCli", () => {
  const CONVERSATION = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21";
  const clipboard = (writeText: () => Promise<void>) =>
    vi.stubGlobal("navigator", { userAgent: "Macintosh", clipboard: { writeText } });

  it("copies the command that resumes the conversation, then archives the session", async () => {
    const writeText = vi.fn(async () => undefined);
    const { archive } = fakeBridge();
    clipboard(writeText);
    const notice = vi.fn();
    await backToCli(session, { conversation: CONVERSATION, queued: [] }, notice);
    expect(writeText).toHaveBeenCalledWith(`cd '/work/shop' && claude --resume ${CONVERSATION}`);
    // The command goes to the session's folder, so that has to stay.
    expect(archive).toHaveBeenCalledWith("1", true);
    expect(notice).toHaveBeenCalledExactlyOnceWith(
      "Copied. Paste it in a terminal to go on there. Payments is archived here; History (⌘Y) can reopen it.",
    );
  });

  it("leaves the session as it is without a conversation, with messages queued, or when it can't copy", async () => {
    const writeText = vi.fn(async () => Promise.reject(new Error("Document is not focused.")));
    const { archive } = fakeBridge();
    clipboard(writeText);
    const notice = vi.fn();
    await backToCli(session, { conversation: null, queued: [] }, notice);
    expect(writeText).not.toHaveBeenCalled();
    expect(notice).toHaveBeenLastCalledWith(
      "Payments has no conversation to go on with in a terminal yet. Send it a message first.",
    );
    await backToCli(session, { conversation: CONVERSATION, queued: ["q1"] }, notice);
    expect(writeText).not.toHaveBeenCalled();
    expect(notice).toHaveBeenLastCalledWith(
      "Payments has messages waiting for Claude. Send them now or wait for Claude before you go on in a terminal.",
    );
    await backToCli(session, { conversation: CONVERSATION, queued: [] }, notice);
    expect(notice).toHaveBeenLastCalledWith("Couldn't copy the command: Document is not focused.");
    expect(archive).not.toHaveBeenCalled();
  });

  it("says when the session is still here, so the terminal doesn't write beside it", async () => {
    fakeBridge(new Error("main said no"));
    clipboard(async () => undefined);
    const notice = vi.fn();
    await backToCli(session, { conversation: CONVERSATION, queued: [] }, notice);
    expect(notice).toHaveBeenCalledExactlyOnceWith(
      "Copied, but couldn't archive Payments: main said no. Archive it before you go on in the terminal.",
    );
  });
});

describe("scopeOf", () => {
  it.each<[string, Route, boolean, boolean, boolean, string]>([
    ["Needs you", routeTo({ view: "needs-you" }), false, false, false, "Needs you"],
    ["DevOps", routeTo({ view: "devops" }), false, false, false, "DevOps"],
    ["a pull request's review", routeTo({ view: "pulls" }), true, false, false, "Review"],
    ["Pull requests", routeTo({ view: "pulls" }), false, false, false, "PRs"],
    [
      "your own pull request",
      routeTo({ view: "pulls", open: { key: "contoso/1", asReviewer: false, thread: null } }),
      false,
      false,
      false,
      "Review",
    ],
    ["home", routeTo({ view: "home" }), false, false, false, "Everywhere"],
    ["a session", onSession("1"), false, false, false, "Session"],
    ["a session with a surface stage", onSession("1"), false, false, true, "Surface"],
    ["a coordinator", onSession("1"), false, true, false, "Coordinator"],
    ["its Review tab", onSession("1", "review"), false, false, false, "Review"],
    ["its own pull request", onSession("1", "pull"), false, false, false, "Review"],
    ["a review session", onSession("1"), true, false, false, "Review"],
  ])("puts the keys of %s first", (_, route, pull, coordinator, surface, scope) => {
    expect(scopeOf(route, pull, coordinator, surface)).toBe(scope);
  });
});

describe("viewName", () => {
  it.each<[Route, SessionInfo | undefined, string]>([
    [routeTo({ view: "home" }), undefined, "Home"],
    [routeTo({ view: "needs-you" }), undefined, "Needs you"],
    [routeTo({ view: "pulls" }), undefined, "Pull requests"],
    [routeTo({ view: "devops" }), undefined, "DevOps"],
    [routeTo({ view: "history" }), undefined, "History"],
    [onSession("1"), session, "Session · Payments"],
    [onSession("1", "review"), session, "Review · Payments"],
    [onSession("1", "pull"), session, "Pull request · Payments"],
    [routeTo({ view: "session", id: "1", page: { tab: "Rules" } }), session, "Rules · Payments"],
  ])("names where you are for feedback", (route, shown, name) => {
    expect(viewName(route, shown)).toBe(name);
  });
});

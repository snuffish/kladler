// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Activity, type ComponentProps, useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FEATURE_GROUPS } from "../../../src/renderer/tour/features/index.js";
import { isNoticed } from "../../../src/renderer/tour/marks.js";
import type { PlaceActs } from "../../../src/renderer/tour/open-place.js";
import { TOUR_START } from "../../../src/renderer/tour/place.js";
import { TourView } from "../../../src/renderer/tour/TourView.js";
import { normalKey } from "../../../src/renderer/window/focus.js";
import { moved, START, type To } from "../../../src/renderer/window/route.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import { DEFAULT_SETTINGS, vimOf } from "../../../src/shared/settings.js";
import type { TourMarks } from "../../../src/shared/tour-marks.js";
import { bindKeys } from "../../helpers/bind-keys.js";

/** What main says of the Tour's marks; off unless a test sets it. */
let marks: TourMarks | null = null;
const closed = vi.fn(async (_ids: string[]) => undefined);
const tour = {
  marks: (fn: (marks: TourMarks | null) => void) => {
    fn(marks);
    return () => undefined;
  },
  closed,
};
afterEach(() => {
  cleanup();
  marks = null;
  closed.mockClear();
});
// The example is in example.test.tsx: here its frame only has to stand there.
beforeAll(() => {
  Object.assign(window, { moonvane: { settings: { onChange: () => () => undefined }, tour } });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

const session = (id: string, more: Partial<SessionEntry> = {}): SessionEntry => ({
  ...{ id, name: `Session ${id}`, ring: "idle", status: "Idle", age: "now", path: `~/${id}` },
  ...more,
});

/** The Tour, keeping where you are in it as the window does. */
function Tour({ feature, ...rest }: { feature: string | null } & Omit<ComponentProps<typeof TourView>, "at" | "onAt">) {
  const [at, setAt] = useState({ ...TOUR_START, feature });
  return <TourView {...rest} at={at} onAt={setAt} />;
}

/** Shows the Tour on `feature` in the window's main region, with the window's list keys. */
function show(feature: string | null = null, acts: Partial<PlaceActs> = {}, mac = true) {
  const onBack = vi.fn();
  const onShown = vi.fn();
  const went: To[] = [];
  const its: PlaceActs = {
    go: (to) => {
      const there = typeof to === "function" ? to(START) : to;
      if (there) went.push(there);
    },
    ...{ sessions: [], visited: [], openHome: vi.fn(), setOverlay: vi.fn() },
    ...acts,
  };
  const memory = { lastG: { at: 0 }, typed: { at: 0, field: null } };
  render(
    <main tabIndex={-1} onKeyDown={(e) => normalKey(e.nativeEvent, e.currentTarget, memory, vimOf(DEFAULT_SETTINGS))}>
      <Tour {...{ feature, onBack, onShown, mac }} keys={DEFAULT_KEYS} acts={its} />
    </main>,
  );
  return { onBack, onShown, went, acts: its };
}

const list = () => screen.getByRole("navigation", { name: "Features" });
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
/** The groups that are open. */
const open = () =>
  within(list())
    .getAllByRole("button", { expanded: true })
    .map((b) => b.querySelector(".kd-tour-label")?.textContent);
const fact = (name: string) => screen.queryByText(name, { selector: "dt" })?.nextElementSibling?.textContent;

describe("the Tour", () => {
  it("counts every feature and lists them in groups, one of them open", () => {
    const { onShown } = show();
    const all = FEATURE_GROUPS.flatMap((g) => g.features);
    expect(within(list()).getByText(`${all.length} features`)).toBeTruthy();
    const groups = [...list().querySelectorAll(".kd-tour-group")].map((g) => g.textContent);
    expect(groups).toEqual(FEATURE_GROUPS.map((g) => `${g.name}${g.features.length}`));
    // The first time, the first feature.
    expect([heading(), open()]).toEqual(["New session", ["Starting a session"]]);
    expect(onShown).toHaveBeenLastCalledWith("New session");

    fireEvent.click(within(list()).getByRole("button", { name: /^Coordinator/ }));
    expect([heading(), open()]).toEqual(["New session", ["Coordinator"]]);
    fireEvent.click(within(list()).getByRole("button", { name: "Landing" }));
    expect([heading(), open()]).toEqual(["Landing", ["Coordinator"]]);
    fireEvent.click(within(list()).getByRole("button", { name: /^Coordinator/ }));
    expect(within(list()).queryAllByRole("button", { expanded: true })).toEqual([]);
  });

  it("reaches every feature with the keyboard alone, and each shows its way in", () => {
    show();
    const main = screen.getByRole("main");
    // Each group is opened with ↵, which a button takes for a click, and J goes on from there.
    const enter = () => fireEvent.click(document.activeElement ?? document.body);
    main.focus();
    press("j");
    const seen: string[] = [];
    for (const group of FEATURE_GROUPS) {
      if (document.activeElement?.getAttribute("aria-expanded") === "false") enter();
      for (const feature of group.features) {
        press("j");
        enter();
        seen.push(feature.id);
        expect(document.activeElement?.getAttribute("aria-current"), feature.id).toBe("page");
        expect(fact("Way in") !== undefined, feature.id).toBe(feature.demonstration === undefined);
      }
      press("j");
    }
    expect(seen).toHaveLength(FEATURE_GROUPS.flatMap((g) => g.features).length);
  });

  it("shows a feature's group, keys, sentence and needs, with this computer's keys", () => {
    show("move-an-item");
    expect(document.querySelector(".kd-tour-meta")?.textContent).toBe("Work items · M");
    cleanup();
    show("item-beside-the-list");
    expect(fact("Needs")).toBe("An Azure DevOps sign-in.");
    cleanup();
    show("history", {}, false);
    expect(document.querySelector(".kd-tour-meta")?.textContent).toBe(
      "Finding things and the keyboard · CtrlY · Space Y",
    );
  });

  it("says why what is outside the window has no demonstration, and offers no view for it", () => {
    for (const feature of FEATURE_GROUPS.at(-1)?.features ?? []) {
      show(feature.id);
      expect(document.querySelector(".kd-tour-meta")?.textContent).toMatch(/^Outside the window.* · no demonstration$/);
      expect(fact("Demonstration")).toBe(`None. ${feature.noDemonstration}`);
      expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
      cleanup();
    }
  });

  describe("with a search", () => {
    const field = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Find a feature" });
    const find = (value: string) => fireEvent.change(field(), { target: { value } });
    const count = () => document.querySelector(".kd-tour-count")?.textContent;
    const names = () => [...list().querySelectorAll(".kd-tour-group, .kd-tour-feature")].map((b) => b.textContent);
    const all = FEATURE_GROUPS.flatMap((g) => g.features).length;

    it("leaves only what matches, under its groups, and shows the first", () => {
      show("dock-menu");
      find("undo");
      expect(names()).toEqual([
        ...["Needs you1", "Undo an answer"],
        ...["Coordinator1", "Decided without you, and Take back"],
        ...["On your iPhone1", "Answer a card, with Undo"],
      ]);
      expect([heading(), count()]).toEqual(["Undo an answer", `3 of ${all} features`]);
      // The picked one is where the focus goes on the way out of the field.
      expect(document.querySelector("[data-view-focus]")?.textContent).toBe("Undo an answer");

      find("");
      expect([heading(), count(), open()]).toEqual(["Undo an answer", `${all} features`, ["Needs you"]]);
    });

    it("finds a feature by its key, its group and its way in", () => {
      show();
      find("⌘J");
      expect(heading()).toBe("Go to the next card that waits");
      find("iphone");
      expect(names()[0]).toMatch(/^On your iPhone/);
      find("overview ruler");
      expect(heading()).toBe("Overview ruler");
      cleanup();
      show(null, {}, false);
      find("CtrlJ");
      expect(heading()).toBe("Go to the next card that waits");
    });

    it("says when nothing matches, and keeps the feature you were on", () => {
      show("landing");
      find(" qzx ");
      expect(within(list()).getByText("No feature matches “qzx”.")).toBeTruthy();
      expect([names(), heading(), count()]).toEqual([[], "Landing", `0 of ${all} features`]);
    });

    it("is reached with ⌘F, and Esc empties it, then leaves it, before it leaves the Tour", () => {
      const { onBack } = show();
      fireEvent.keyDown(document.body, { key: "f", metaKey: true });
      expect(document.activeElement).toBe(field());
      find("undo");
      press("Escape");
      expect([field().value, document.activeElement === field()]).toEqual(["", true]);
      press("Escape");
      expect(document.activeElement?.textContent).toBe("Undo an answer");
      expect(onBack).not.toHaveBeenCalled();
      press("Escape");
      expect(onBack).toHaveBeenCalledOnce();
    });
  });

  it("goes back with Esc and its button", () => {
    const { onBack } = show();
    press("Escape");
    fireEvent.click(screen.getByRole("button", { name: /^Back to your sessions/ }));
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});

describe("Open, on a feature's page", () => {
  const button = () => screen.getByRole("button", { name: /^Open .*G$/ }).textContent;

  it("goes to the view with G and does nothing there", () => {
    const { went, acts } = show("undo-an-answer");
    expect(button()).toBe("Open Needs youG");
    press("g");
    expect(went).toEqual([{ view: "needs-you" }]);
    expect(acts.setOverlay).not.toHaveBeenCalled();
  });

  it.each([
    ["%", "%", { key: "%", shiftKey: true }],
    ["Mod+Shift+U", "⇧⌘U", { key: "u", metaKey: true, shiftKey: true }],
  ])("goes there on %s alone when that is its key, and shows it", (key, chip, press) => {
    bindKeys({ "tour.open": key });
    const { went } = show("undo-an-answer");
    expect(screen.getByRole("button", { name: /^Open Needs you/ }).textContent).toBe(`Open Needs you${chip}`);
    fireEvent.keyDown(document.body, { key: "g" });
    expect(went).toEqual([]);
    fireEvent.keyDown(document.body, press);
    expect(went).toEqual([{ view: "needs-you" }]);
  });

  it("shows New session as ⌘N does, with nothing picked in it, for what starts there", () => {
    for (const feature of ["coordinate", "run-in-cloud"]) {
      const { went, acts } = show(feature);
      expect(button()).toBe("Open New sessionG");
      press("g");
      expect(acts.openHome).toHaveBeenCalledOnce();
      expect(went).toEqual([]);
      cleanup();
    }
  });

  it("goes back and opens the palette over your own view", () => {
    const { onBack, acts } = show("palette");
    press("g");
    expect(onBack).toHaveBeenCalledOnce();
    expect(acts.setOverlay).toHaveBeenCalledExactlyOnceWith("palette");
  });

  it("opens History on a filter, over what you searched for there", () => {
    const { went } = show("decisions");
    press("g");
    expect(went).toEqual([{ view: "history", scope: "decisions", query: "", picked: null, asked: 1 }]);
  });

  it("names a section of Settings", () => {
    const { went } = show("hints");
    expect(button()).toBe("Open Settings › VimG");
    press("g");
    expect(went).toEqual([{ view: "settings", section: "vim", query: "" }]);
  });

  it("shows the session of yours you had in front of you last, not a review or a coordinator", () => {
    const sessions = [session("1"), session("2"), session("3", { pull: true }), session("4", { coordinator: true })];
    const { went } = show("message-box", { sessions, visited: ["4", "3", "2", "1"] });
    expect(button()).toBe("Open Session 2G");
    press("g");
    const [to] = went;
    expect(to && moved(START, to).session).toMatchObject({ id: "2", over: null });
    cleanup();

    const review = show("review", { sessions, visited: [] });
    press("g");
    expect(review.went).toEqual([{ view: "session", id: "1", over: "review" }]);
    cleanup();

    const none = show("message-box", { sessions: sessions.slice(2) });
    expect(button()).toBe("Open New sessionG");
    press("g");
    expect(none.acts.openHome).toHaveBeenCalledOnce();
  });

  it("steps through a demonstration with → and ←, and plays it again with ↵ from the feature you picked", () => {
    show("undo-an-answer");
    const example = within(screen.getByRole("region", { name: "Example" }));
    const step = () => example.getByText(/^\d of \d$/).textContent;
    expect(step()).toBe("1 of 3");
    press("ArrowRight");
    press("ArrowRight");
    press("ArrowRight");
    expect(step()).toBe("3 of 3");
    example.getByText("The card folds with Undo while the answer waits. Press U, or let it go.");
    press("ArrowLeft");
    expect(step()).toBe("2 of 3");
    within(list()).getByRole("button", { name: "Undo an answer" }).focus();
    press("Enter");
    expect(step()).toBe("1 of 3");
    press("ArrowRight");
    screen.getByRole("button", { name: /^Open Needs you/ }).focus();
    press("Enter");
    expect(step()).toBe("2 of 3");
    expect(fact("Way in")).toBeUndefined();
  });
});

describe("the Tour's marks", () => {
  const all = FEATURE_GROUPS.flatMap((g) => g.features);
  const count = () => document.querySelector(".kd-tour-count")?.textContent;
  const choose = (name: string) => fireEvent.click(within(list()).getByRole("radio", { name }));
  const rows = () => [...list().querySelectorAll(".kd-tour-feature")].map((b) => b.textContent);

  it("marks what you haven't tried and what is new, and leaves only those when asked", () => {
    const known = all.map((f) => f.id).filter((id) => id !== "zoom" && id !== "earlier");
    marks = { tried: { "the-queue": "2026-12-26", zoom: "2026-12-26" }, known };
    show("undo-an-answer");
    const untried = all.filter((f) => isNoticed(f) && !["the-queue", "zoom"].includes(f.id)).length;
    expect(count()).toBe(`${all.length} features · ${untried} not tried`);
    expect(document.querySelector(".kd-tour-meta")?.textContent).toBe("Needs you · U · you haven't tried it");
    const mark = (name: RegExp) =>
      within(list()).getByRole("button", { name }).querySelector(".kd-tour-tried")?.getAttribute("data-tried");
    expect([mark(/^The queue$/), mark(/^Undo an answer, not tried$/)]).toEqual(["true", "false"]);

    choose("New");
    expect(rows()).toEqual(["Earlier: what left the queue, not triedNew"]);
    expect(count()).toBe(`2 of ${all.length} features · ${untried} not tried`);
    choose("Not tried");
    expect(rows()).not.toContain("The queue");
    expect(count()).toBe(`${untried} of ${all.length} features · ${untried} not tried`);
    choose("All");
    expect(rows()).toContain("The queue");
  });

  it("has nothing new the first time, says so, and knows the whole list once it closes", () => {
    marks = { tried: {}, known: null };
    show();
    choose("New");
    expect(rows()).toEqual([]);
    expect(list().textContent).toContain("Nothing is new since you last closed the Tour.");
    expect(closed).not.toHaveBeenCalled();
    cleanup();
    expect(closed).toHaveBeenCalledExactlyOnceWith(all.map((f) => f.id));
  });

  it("keeps what is new while the Tour waits behind Settings, and says when the switch hides what a search finds", () => {
    marks = { tried: {}, known: [] };
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <Tour
          {...{ feature: null, onBack: vi.fn(), onShown: vi.fn(), mac: true, keys: DEFAULT_KEYS }}
          acts={{ go: vi.fn(), sessions: [], visited: [], openHome: vi.fn(), setOverlay: vi.fn() }}
        />
      </Activity>
    );
    const { rerender, unmount } = render(page("visible"));
    rerender(page("hidden"));
    expect(closed).not.toHaveBeenCalled();
    marks = { tried: {}, known: all.map((f) => f.id) };
    rerender(page("visible"));
    choose("New");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zoom" } });
    expect(list().textContent).toContain("No feature matches “zoom” under New.");
    unmount();
    expect(closed).toHaveBeenCalledOnce();
  });

  it("puts no mark on what nothing can notice", () => {
    marks = { tried: {}, known: null };
    show("empty-states");
    expect(list().querySelector('[aria-current="page"] .kd-tour-tried')?.hasAttribute("data-tried")).toBe(false);
    expect(document.querySelector(".kd-tour-meta")?.textContent).not.toContain("tried");
  });

  it("is as before while Settings has them off", () => {
    show();
    expect(count()).toBe(`${all.length} features`);
    expect(list().querySelector(".kd-tour-tried, [role=radio]")).toBeNull();
  });
});

// The `sandbox` primitive: a page Claude wrote, with its own script, in a frame that is sealed off from the window
// (decision 0095). Main serves it under a policy of its own, and MoonVane and it only send each other messages.

import figtree400 from "@fontsource/figtree/files/figtree-latin-400-normal.woff2?url";
import figtree600 from "@fontsource/figtree/files/figtree-latin-600-normal.woff2?url";
import mono400 from "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url";
import { DRAWING_COLOURS, type DslNode, type EvalScope, type JsonObject, type JsonValue } from "@moonvane/dsl";
import { MessageSquare, Power, RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { DrawingEnd } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { REDUCED } from "./DrawingNode.js";
import { bodyOf, strOf } from "./data-primitives.js";
import { useCodeDrawings, useSurfaceHost } from "./host.js";
import { useTransientPending } from "./primitives.js";
import { Problem } from "./States.js";

const LEAST_HEIGHT = 80;
/** A taller page scrolls inside its frame, so a drawing that grows for ever doesn't take the stage with it. */
const MOST_HEIGHT = 900;
/** An action tells Claude what the user chose, not all that the drawing holds. */
const MOST_PAYLOAD = 2000;
/** More than a page that says its height at each frame needs, and few enough that hearing them doesn't slow the window. */
const MOST_MESSAGES_A_SECOND = 300;
const ACTION_NAME = /^[a-z][\w-]{0,40}$/i;

/** How MoonVane looks where the drawing stands: each role token's colour now, and what the user asked for. */
type Look = { colours: Record<string, string>; scheme: "light" | "dark"; reducedMotion: boolean; monoFont: string };

function lookOf(place: Element): Look {
  const probe = place.appendChild(document.createElement("i"));
  const colourOf = (value: string): string => {
    probe.style.color = value;
    return getComputedStyle(probe).color;
  };
  const colours = Object.fromEntries(DRAWING_COLOURS.map((name) => [`--${name}`, colourOf(`var(--${name})`)]));
  probe.style.fontFamily = "var(--font-mono)";
  const monoFont = getComputedStyle(probe).fontFamily;
  // `color-scheme` reads back as it is written, "light dark", so this asks which of the two is showing.
  const scheme = colourOf("light-dark(white, black)") === colourOf("white") ? "light" : "dark";
  probe.remove();
  return { colours, scheme, reducedMotion: matchMedia(REDUCED).matches, monoFont };
}

/** Runs in the frame, before anything of Claude's. */
function insideFrame(first: Look, mostHeight: number, mostPayload: number, actionName: string): void {
  // The policy asks for this, and it changes nothing for the drawing's own page.
  const same = (text: string) => text;
  const types = (window as unknown as { trustedTypes: { createPolicy(name: string, rules: object): void } })
    .trustedTypes;
  types.createPolicy("default", { createHTML: same, createScript: same, createScriptURL: same });
  const { apply } = Reflect;
  // The clipboard is the user's. A press lets a page copy by `execCommand`, and a page can change what is selected or
  // copied as ⌘C is pressed, so nothing is copied from here. Opening the document anew would drop these listeners.
  for (const name of ["execCommand", "open", "write", "writeln"]) {
    const off = () => {
      throw new Error(`document.${name} doesn't work in a drawing`);
    };
    Object.defineProperty(Document.prototype, name, { value: off, writable: false, configurable: false });
  }
  // Kept from before the page's own script, which can put others in their place.
  const { preventDefault, stopImmediatePropagation } = Event.prototype;
  const copyNothing = (e: Event) => {
    apply(preventDefault, e, []);
    apply(stopImmediatePropagation, e, []);
  };
  // What a canvas or WebGL keeps in the graphics process is in no number of the drawing's own, and fills it for the whole
  // window. So a canvas is kept in the drawing's process, where its memory and work count, and there is nothing but 2d.
  for (const { prototype } of [HTMLCanvasElement, OffscreenCanvas]) {
    const { getContext } = prototype;
    const inOwnProcess = function (this: unknown, type: string, how?: object) {
      if (type !== "2d") return null;
      return apply(getContext, this, [type, { ...how, willReadFrequently: true }]);
    };
    Object.defineProperty(prototype, "getContext", { value: inOwnProcess, writable: false, configurable: false });
  }
  Object.defineProperty(Navigator.prototype, "gpu", { value: undefined, writable: false, configurable: false });
  // Its policy lets no sound or video in, and these need no address.
  // Configurable, or a page that starts with `const AudioContext = window.AudioContext` wouldn't run at all.
  for (const name of ["AudioContext", "webkitAudioContext", "speechSynthesis"])
    Object.defineProperty(window, name, { value: undefined, writable: true, configurable: true });
  Object.defineProperty(HTMLMediaElement.prototype, "srcObject", { value: null, writable: false, configurable: false });
  addEventListener("copy", copyNothing, true);
  addEventListener("cut", copyNothing, true);
  const heard: ((data: unknown) => void)[] = [];
  let data: unknown;
  const moonvane = {
    reducedMotion: first.reducedMotion,
    onData(fn: (data: unknown) => void) {
      heard.push(fn);
      if (data !== undefined) fn(data);
    },
    emit(name: string, payload?: unknown) {
      const said = JSON.stringify(payload) ?? "";
      if (!new RegExp(actionName, "i").test(name))
        throw new Error("moonvane.emit needs a name of letters, digits, - and _");
      if (said.length > mostPayload) throw new Error(`moonvane.emit sends at most ${mostPayload} characters`);
      if (!navigator.userActivation.isActive)
        throw new Error("moonvane.emit works only when the user pressed something");
      parent.postMessage({ emit: name, payload: said }, "*");
    },
  };
  Object.assign(window, { moonvane });
  const wear = ({ colours, scheme, reducedMotion, monoFont }: Look) => {
    const { style } = document.documentElement;
    for (const [name, colour] of Object.entries(colours)) style.setProperty(name, colour);
    if (monoFont) style.setProperty("--font-mono", monoFont);
    style.colorScheme = scheme;
    moonvane.reducedMotion = reducedMotion;
  };
  wear(first);
  addEventListener("message", (e) => {
    if (e.source !== parent) return;
    if ("data" in e.data) {
      data = e.data.data;
      for (const fn of heard) fn(data);
      return;
    }
    wear(e.data);
    dispatchEvent(new Event("moonvane-look"));
  });
  const wrong = (error: unknown, line = 0) => parent.postMessage({ wrong: String(error), line }, "*");
  addEventListener("error", (e) => {
    // Chromium's note that it draws a change of size one frame later, which is no mistake of the page's.
    if (!e.message.startsWith("ResizeObserver loop")) wrong(e.message.replace(/^Uncaught /, ""), e.lineno);
  });
  addEventListener("unhandledrejection", (e) => wrong(e.reason));
  addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") parent.postMessage({ leave: true }, "*");
    },
    true,
  );
  // Nothing in here scrolls the stage, not even Tab to a field further down, so MoonVane does that.
  // What a press reaches is in view already, and it has to stay under the pointer until the button is up.
  let byKey = true;
  addEventListener("keydown", () => (byKey = true), true);
  addEventListener("pointerdown", () => (byKey = false), true);
  addEventListener("blur", () => (byKey = true));
  addEventListener("focusin", (e) => {
    if (!byKey || !(e.target instanceof Element)) return;
    const { top, bottom } = e.target.getBoundingClientRect();
    parent.postMessage({ focused: { top, bottom } }, "*");
  });
  addEventListener("click", (e) => {
    // Nothing opens from here, and Chromium puts an error page in the drawing's place when a link tries.
    const link = e.target instanceof Element ? e.target.closest("a") : null;
    if (link && !link.getAttribute("href")?.startsWith("#")) e.preventDefault();
  });
  parent.postMessage({ ready: true }, "*");
  addEventListener("DOMContentLoaded", () => {
    const root = document.documentElement;
    // Until it is too tall, the page has no scrollbar: one that shows while the frame grows makes the page narrower,
    // a picture in it lower, and the frame then stops at a height that needs the scrollbar.
    root.style.overflowY = "hidden";
    const tell = () => {
      const sidewaysBar = innerHeight - root.clientHeight;
      const height = root.offsetHeight + sidewaysBar;
      if (height > mostHeight) root.style.overflowY = "auto";
      parent.postMessage({ height }, "*");
    };
    new ResizeObserver(tell).observe(root);
  });
}

const fontFace = (family: string, weight: number, url: string): string =>
  `@font-face{font-family:"${family}";font-weight:${weight};src:url("/font/${url.split("/").at(-1)}")}`;

const FIRST_STYLE = [
  fontFace("Figtree", 400, figtree400),
  fontFace("Figtree", 600, figtree600),
  fontFace("JetBrains Mono", 400, mono400),
  ':root{--font-ui:"Figtree",system-ui,sans-serif;--font-mono:"JetBrains Mono",ui-monospace,monospace}',
  "body{margin:0;font:13px/1.5 var(--font-ui);color:var(--fg)}",
  // A browser gives a slider a margin, so one as wide as the page is cut at its end.
  ":where(input[type=range]){margin:0}",
].join("\n");

const HEAD = `<!doctype html><meta charset="utf-8"><style>${FIRST_STYLE}</style><script>(${insideFrame})`;

const addressOf = (id: string, body: string, look: Look): string => {
  const page = `${HEAD}(${JSON.stringify(look)},${MOST_HEIGHT},${MOST_PAYLOAD},${JSON.stringify(ACTION_NAME.source)})</script><body>${body}`;
  return `drawing://${id}/?page=${encodeURIComponent(page)}`;
};

/** What a page says to MoonVane. Anything else it sends is dropped. */
type Said =
  | { is: "ready" | "leave" }
  | { is: "height"; height: number }
  | { is: "focused"; top: number; bottom: number }
  | { is: "action"; name: string; payload: JsonValue | undefined }
  | { is: "wrong"; text: string };

function actionOf(name: unknown, payload: unknown): Said | null {
  if (typeof name !== "string" || !ACTION_NAME.test(name)) return null;
  if (typeof payload !== "string" || payload.length > MOST_PAYLOAD) return null;
  try {
    return { is: "action", name, payload: payload === "" ? undefined : JSON.parse(payload) };
  } catch {
    // Not JSON, so not from the `emit` MoonVane gave it.
    return null;
  }
}

function wrongOf(message: unknown, line: unknown): Said | null {
  if (typeof message !== "string") return null;
  // Counted from the first line of what Claude wrote.
  const at = Number(line) - (HEAD.split("\n").length - 1);
  return { is: "wrong", text: `${message.slice(0, 300)}${at > 0 ? ` (line ${at})` : ""}` };
}

function focusedOf(at: unknown): Said | null {
  if (typeof at !== "object" || at === null) return null;
  const { top, bottom } = at as Record<string, unknown>;
  if (typeof top !== "number" || typeof bottom !== "number") return null;
  return Number.isFinite(top) && Number.isFinite(bottom) ? { is: "focused", top, bottom } : null;
}

function readSaid(data: unknown): Said | null {
  if (typeof data !== "object" || data === null) return null;
  const said = data as Record<string, unknown>;
  if (said.ready) return { is: "ready" };
  if (said.leave) return { is: "leave" };
  if (Number.isFinite(said.height)) return { is: "height", height: Number(said.height) };
  if ("focused" in said) return focusedOf(said.focused);
  return "emit" in said ? actionOf(said.emit, said.payload) : wrongOf(said.wrong, said.line);
}

type SandboxProps = {
  node: DslNode;
  scope: EvalScope;
  /** Tells Claude, as an `emit(...)` on a button does; none where nobody listens, such as in History. */
  onAction: ((name: string, payload: JsonValue | undefined) => void) | undefined;
  attrs: Record<string, string | undefined>;
  streaming: boolean;
  pin: ReactNode;
  /** Opens a comment on the whole drawing, and whether it has one; only in Comment mode. */
  comment: { open: () => void; noted: boolean } | undefined;
};

export function SandboxNode(props: SandboxProps) {
  const body = bodyOf(props.node, props.scope);
  const on = useCodeDrawings();
  // Another page is another drawing, which hasn't ended.
  if (on) return <CodeDrawing key={body} {...props} body={body} />;
  const label = labelOf(props);
  return (
    <figure className="kd-surf-drawing" aria-label={label} {...props.attrs}>
      <figcaption className="kd-surf-flow-head">
        <span className="kd-surf-flow-title">{label}</span>
        {props.pin}
      </figcaption>
      {on === false && <DrawingsOff />}
    </figure>
  );
}

const labelOf = ({ node, scope }: Pick<SandboxProps, "node" | "scope">) => strOf(node.props.label, scope) ?? "Drawing";

/** Stands where a drawing would while the setting is off, and turns it on. */
function DrawingsOff() {
  const { settings } = useSurfaceHost();
  const [problem, setProblem] = useState<string>();
  const turnOn = () => settings.set("codeDrawings", "on").catch((err: unknown) => setProblem(errorText(err)));
  return (
    <>
      <div className="kd-surf-off">
        <Power className="kd-surf-icon" aria-hidden="true" />
        <span>Drawings with code are off.</span>
        <Button variant="secondary" onClick={() => void turnOn()}>
          Turn on
        </Button>
      </div>
      {problem && <Problem title="They couldn't be turned on:">{problem}</Problem>}
    </>
  );
}

/** A press counts for a few seconds in the page, and each action is a message to Claude. */
const BETWEEN_ACTIONS_MS = 1000;

const WHY: Record<Extract<DrawingEnd, string>, string> = {
  memory: "it used more than 400 MB of memory.",
  busy: "it kept the processor busy for 10 seconds or more.",
  slow: "it slowed the whole window down.",
  frame: "it tried to put another page inside itself.",
  crashed: "it crashed.",
};

const whyOf = (ended: DrawingEnd): string => {
  if (typeof ended === "string") return WHY[ended];
  // Its own address is its whole page.
  return ended.left.startsWith("drawing:") ? "it tried to load itself again." : `it tried to open ${ended.left}.`;
};

const titleOf = (ended: DrawingEnd | undefined): string => {
  if (!ended) return "This drawing has a mistake:";
  return ended === "crashed" ? "This drawing ended:" : "MoonVane stopped this drawing:";
};

/** A page while it runs, what went wrong in it, and once it ended by itself a way to run it again. */
function CodeDrawing({ node, scope, onAction, attrs, streaming, pin, comment, body }: SandboxProps & { body: string }) {
  const label = labelOf({ node, scope });
  const [ended, setEnded] = useState<DrawingEnd>();
  const [wrong, setWrong] = useState<string>();
  const [sent, send] = useTransientPending(BETWEEN_ACTIONS_MS);
  const problem = ended ? whyOf(ended) : wrong;
  const act = (name: string, payload: JsonValue | undefined) => {
    if (sent || !onAction) return;
    send();
    onAction(name, payload);
  };
  const covered = comment !== undefined && !streaming && !ended;
  const startAgain = () => {
    setEnded(undefined);
    setWrong(undefined);
  };
  return (
    <figure className="kd-surf-drawing" aria-label={label} {...attrs}>
      <figcaption className="kd-surf-flow-head">
        <span className="kd-surf-flow-title">{label}</span>
        {ended && (
          <Button variant="quiet" onClick={startAgain}>
            <RotateCcw className="kd-surf-icon" aria-hidden="true" />
            Start again
          </Button>
        )}
        {(!covered || comment?.noted) && pin}
      </figcaption>
      {streaming ? (
        <div className="kd-surf-muted">Drawing…</div>
      ) : ended ? null : (
        <CodeFrame
          onComment={comment?.open}
          label={label}
          body={body}
          data={scope.data}
          onEnd={setEnded}
          onAction={act}
          onWrong={(text) => setWrong((first) => first ?? text)}
        />
      )}
      {problem && (
        <Problem
          title={titleOf(ended)}
          action={
            onAction && (
              <Button variant="quiet" onClick={() => act("fix-drawing", { drawing: label, problem })}>
                Ask Claude to fix it
              </Button>
            )
          }
        >
          {problem}
        </Problem>
      )}
    </figure>
  );
}

type CodeFrameProps = {
  onComment: (() => void) | undefined;
  label: string;
  body: string;
  data: JsonObject;
  onEnd: (why: DrawingEnd) => void;
  onAction: (name: string, payload: JsonValue | undefined) => void;
  onWrong: (text: string) => void;
};

// The frame's origin is opaque, so no other target reaches it; the frame's own page is all it can hold.
const post = (frame: HTMLIFrameElement | null, message: { data: JsonObject } | Look) =>
  frame?.contentWindow?.postMessage(message, "*");

/** Scrolls what is around a frame to a part of it, given from the frame's top. Its own page can't. */
function showPart(frame: HTMLIFrameElement, { top, bottom }: { top: number; bottom: number }): void {
  const part = document.createElement("i");
  // So that it keeps clear of the surface's header, as what is focused does.
  part.tabIndex = -1;
  const from = Math.min(Math.max(0, top), frame.offsetHeight);
  const height = Math.min(Math.max(from, bottom), frame.offsetHeight) - from;
  Object.assign(part.style, { position: "absolute", top: `${from}px`, height: `${height}px` });
  frame.after(part);
  part.scrollIntoView({ block: "nearest" });
  part.remove();
}

/** One page in its frame. The page is made once: a new look reaches it as a message, so it keeps what it is doing. */
function CodeFrame({ onComment, label, body, data, onEnd, onAction, onWrong }: CodeFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(LEAST_HEIGHT);
  const [src, setSrc] = useState<string>();
  // Not `useId`: each session's view counts its own from the start, and two drawings with one host share a process.
  const [id] = useState(() => `d-${crypto.randomUUID()}`);

  useLayoutEffect(() => {
    const at = place.current;
    if (!at) return;
    const start = () => setSrc(addressOf(id, body, lookOf(at)));
    // A page that starts unseen, such as in another tab, measures itself as nothing wide.
    if (at.checkVisibility?.() ?? true) return start();
    const shown = new ResizeObserver(() => {
      if (!at.checkVisibility()) return;
      shown.disconnect();
      start();
    });
    shown.observe(at);
    return () => shown.disconnect();
  }, [id, body]);

  const hears = useEffectEvent((said: Said) => {
    if (said.is === "ready") post(frame.current, { data });
    if (said.is === "leave") frame.current?.blur();
    if (said.is === "height") setHeight(Math.min(MOST_HEIGHT, Math.max(LEAST_HEIGHT, Math.ceil(said.height))));
    if (said.is === "wrong") onWrong(said.text);
    // Only the user speaks to Claude: a page they are in, right after a press or a key there.
    const pressed = document.activeElement === frame.current && navigator.userActivation.isActive;
    if (said.is === "action" && pressed) onAction(said.name, said.payload);
    // So a page that asks again and again holds the stage no longer than Chromium counts the last press.
    if (said.is === "focused" && pressed && frame.current) showPart(frame.current, said);
  });
  const ends = useEffectEvent(onEnd);
  useEffect(() => {
    let second = 0;
    let heard = 0;
    const onMessage = (e: MessageEvent<unknown>) => {
      if (e.source === null || e.source !== frame.current?.contentWindow) return;
      const now = Math.floor(performance.now() / 1000);
      heard = now === second ? heard + 1 : 1;
      second = now;
      if (heard > MOST_MESSAGES_A_SECOND) return ends("slow");
      const said = readSaid(e.data);
      if (said) hears(said);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => post(frame.current, { data }), [data]);

  const { onDrawingEnded } = useSurfaceHost();
  useEffect(() => onDrawingEnded((host, why) => host === id && onEnd(why)), [onDrawingEnded, id, onEnd]);

  useEffect(() => {
    const send = () => {
      if (place.current) post(frame.current, lookOf(place.current));
    };
    const asked = [matchMedia("(prefers-color-scheme: dark)"), matchMedia(REDUCED)];
    for (const query of asked) query.addEventListener("change", send);
    const styles = new MutationObserver(send);
    styles.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-theme"] });
    styles.observe(document.head, { childList: true, subtree: true, characterData: true });
    // Also catch changes when returning from another window.
    window.addEventListener("focus", send);
    return () => {
      for (const query of asked) query.removeEventListener("change", send);
      styles.disconnect();
      window.removeEventListener("focus", send);
    };
  }, []);

  return (
    <div ref={place} className="kd-surf-sandbox-place">
      {src && (
        <iframe
          ref={frame}
          className="kd-surf-sandbox"
          title={label}
          src={src}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          inert={onComment !== undefined}
          style={{ height }}
        />
      )}
      {onComment && (
        <div className="kd-surf-cover">
          <Button variant="secondary" onClick={onComment}>
            <MessageSquare className="kd-surf-icon" aria-hidden="true" />
            Comment on the whole drawing
          </Button>
        </div>
      )}
    </div>
  );
}

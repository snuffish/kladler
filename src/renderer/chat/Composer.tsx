import type { SlashCommandInfo } from "@moonvane/core/protocol";
import {
  type TriggerDefinition,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  type TriggerMenuSelectDetails,
  TriggerMenuStatus,
} from "@ui-sdk/react/trigger-menu";
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent as KeyEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ranked } from "../fuzzy.js";
import { isMac, modKey } from "../keys.js";
import { FileChip } from "./FileChip.js";
import { insideOpenFence } from "./fences.js";
import { type Attachment, dataUrl, isImage } from "./images.js";
import { slideOut } from "./motion.js";
import { NoteCard } from "./NoteCard.js";
import type { AttachedNote } from "./notes.js";
import { PastedImage } from "./PastedImage.js";
import type { FilesInBox } from "./use-files.js";

const MENU_MAX = 8;

/**
 * The commands a `/token` typed at the start of the box could mean, matched fuzzily and best first (decision 0018),
 * so `/cr` finds code-review.
 */
export function matchCommands(value: string, commands: readonly SlashCommandInfo[]): SlashCommandInfo[] {
  const query = /^\/(\S*)$/.exec(value)?.[1];
  if (query === undefined) return [];
  return ranked(commands, query, (c) => c.name).slice(0, MENU_MAX);
}

/**
 * The `/` trigger: at the start of the box. It lists no items of its own, so ↑ and ↓ step through the rows the menu
 * draws (`matchCommands`), in their order; with items, they stepped through its own matches, which the menu never
 * drew past its eighth row (issue 377). Those rows are already the fuzzy matches, so it filters none of them out.
 */
const SLASH: TriggerDefinition[] = [{ char: "/", boundary: "start", pattern: /\S/, maxLength: 200, filter: false }];

/** Before Claude Code has said which commands it has: a menu with nothing in it would keep Enter from sending. */
const NO_TRIGGERS: TriggerDefinition[] = [];
const triggersFor = (commands: readonly SlashCommandInfo[]) => (commands.length > 0 ? SLASH : NO_TRIGGERS);

const plain = (e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
  !(e.shiftKey || e.altKey || e.ctrlKey || e.metaKey);

/**
 * Arrow Up on the box's first line steps back through the messages the user sent, Arrow Down on its last line steps
 * forward and, past the newest, brings back what they were typing. Like a shell.
 */
function useRecall(history: readonly string[], value: string, show: (text: string) => void) {
  const recall = useRef<{ index: number; draft: string } | null>(null);
  const back = () => {
    const index = (recall.current?.index ?? history.length) - 1;
    const text = history[index];
    if (text === undefined) return;
    recall.current = { index, draft: recall.current?.draft ?? value };
    show(text);
  };
  const forward = (from: { index: number; draft: string }) => {
    const index = from.index + 1;
    const text = history[index];
    recall.current = text === undefined ? null : { ...from, index };
    show(text ?? from.draft);
  };
  const step = (e: KeyEvent<HTMLTextAreaElement>): boolean => {
    const box = e.currentTarget;
    if (!plain(e) || history.length === 0 || box.selectionStart !== box.selectionEnd) return false;
    if (e.key === "ArrowUp" && !box.value.slice(0, box.selectionStart).includes("\n")) {
      back();
      return true;
    }
    if (e.key === "ArrowDown" && recall.current && !box.value.slice(box.selectionEnd).includes("\n")) {
      forward(recall.current);
      return true;
    }
    return false;
  };
  return { step, forget: () => (recall.current = null) };
}

interface WaitingNotes {
  notes: readonly AttachedNote[];
  lit: string | null;
  setLit: (id: string | null) => void;
  remove: (id: string) => void;
}

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string) => void;
  /** Escape in the box: true when it stopped the turn, else Escape leaves the box (decision 0016). */
  onEscape: () => boolean;
  disabled: boolean;
  /** Nothing can be sent yet, though it can be written: home has no folder. */
  held?: boolean;
  placeholder?: string | undefined;
  /** Stands in the hints' place, beside Send: home's folder, mode and model. */
  tools?: ReactNode;
  /** What Send is called where it does something else, as home's Open on claude.ai. */
  send?: string | undefined;
  /** Under the tools and Send: what home says of where the session goes. */
  note?: ReactNode;
  /** Something waits on the user over the box: it goes to one line, without its hints. */
  oneLine: boolean;
  /** Why an image or a request didn't go through, over the box. */
  errors: readonly string[];
  /** Messages sent while Claude works, oldest first, waiting over the box for the turn to end. */
  queued: readonly { id: string; text: string }[];
  /** When set, the phase's handoff is held until the queued messages are answered. */
  holdingPhase?: number | null;
  /** Send now on a queued message: it goes into the running turn instead of after it. */
  onSendNow: (id: string) => void;
  /** Delete on a queued message: it is never sent. */
  onDelete: (id: string) => void;
  /** Slash commands and skills for the `/` menu. */
  commands: readonly SlashCommandInfo[];
  /** Messages the user sent, oldest first. */
  history: readonly string[];
  /** Pasted images waiting to go with the next message (`useAttachments`). */
  attachments: readonly Attachment[];
  onAttach: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  /** Puts the image drawn on a pasted one in its place. */
  onReplaceAttachment: (id: string, file: File) => void;
  /** Notes on parts of the conversation, waiting to go with the next message; `lit` is the one you point at. */
  notes?: WaitingNotes | undefined;
  /** Files waiting to go with the next message, by their paths (`useFiles`); without it, the box takes only images. */
  files?: FilesInBox | undefined;
  /** Changes when the box should take focus with the caret at the end (⌘L); 0 never focuses. */
  focusSignal: number;
  mac?: boolean;
}

function Hint({ shell, bare, files }: { shell: boolean; bare: boolean; files: boolean }) {
  return (
    <div className="kd-composer-hint">
      {shell ? (
        <span>Shell mode. Runs in the session folder, and Claude sees the output.</span>
      ) : (
        <>
          <span>/ commands</span>
          {bare && <span>! shell</span>}
          <span className="kd-composer-hint-wide">↑ earlier messages</span>
          <span>{files ? "paste or drop files" : "paste images"}</span>
        </>
      )}
    </div>
  );
}

/** Something goes with the message besides its words. */
const carries = ({ attachments, notes, files }: ComposerProps) =>
  attachments.length > 0 || Boolean(notes?.notes.length) || Boolean(files?.files.length);

/** True when a drop carries only folders, which belong to FolderDrop rather than file attachments. */
function isDirectoryDrop(dt: DataTransfer): boolean {
  const items = Array.from(dt.items ?? []).filter((item) => item.kind === "file");
  return items.length > 0 && items.every((item) => item.webkitGetAsEntry?.()?.isDirectory === true);
}

/** Pasted, dropped or picked files: images wait as pictures, the rest by their paths, where the box takes files. */
function attachAll(props: ComposerProps, list: FileList | readonly File[] | null | undefined): boolean {
  if (props.disabled) return false;
  const all = Array.from(list ?? []);
  const images = all.filter(isImage);
  const others = props.files ? all.filter((f) => !isImage(f)) : [];
  if (images.length) props.onAttach(images);
  if (others.length) void props.files?.attach(others);
  return images.length + others.length > 0;
}

/** Attach files in the foot: the system's file picker, for one file or several. */
function AttachButton(props: ComposerProps & { disabled: boolean; iconOnly?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      {props.iconOnly ? (
        <Button
          variant="quiet"
          aria-label="Attach files"
          title="Attach files"
          disabled={props.disabled}
          onClick={() => picker.current?.click()}
        >
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-composer-attach-icon">
            <path d="M13.5 7.2 7.6 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3L6 11.2a1.2 1.2 0 0 1-1.7-1.7l5.4-5.4" />
          </svg>
        </Button>
      ) : (
        <Button variant="quiet" disabled={props.disabled} onClick={() => picker.current?.click()}>
          Attach files
        </Button>
      )}
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        aria-label="Files to attach"
        onChange={(e) => {
          attachAll(props, e.currentTarget.files);
          // Picking the same file again after removing it is a change too.
          e.currentTarget.value = "";
        }}
      />
    </>
  );
}

const canSend = (props: ComposerProps) =>
  !props.disabled && !props.held && (props.value.trim() !== "" || carries(props));

/** Under the text: the notes, then the pasted images, then the files, each with × to remove it. */
function Attachments(props: ComposerProps) {
  const { notes } = props;
  return (
    <div className="kd-attachments">
      {notes && notes.notes.length > 0 && (
        <ul className="kd-notes" aria-label="Notes">
          {notes.notes.map((note, i) => (
            <NoteCard
              key={note.id}
              n={i + 1}
              note={note}
              folded
              data-lit={note.id === notes.lit || undefined}
              onPointerEnter={() => notes.setLit(note.id)}
              onPointerLeave={() => notes.setLit(null)}
              onFocus={() => notes.setLit(note.id)}
              onBlur={() => notes.setLit(null)}
            >
              <Button variant="quiet" aria-label={`Remove note ${i + 1}`} onClick={() => notes.remove(note.id)}>
                ×
              </Button>
            </NoteCard>
          ))}
        </ul>
      )}
      {props.attachments.map((a, i) => (
        <span key={a.id} className="kd-attachment">
          <PastedImage
            src={dataUrl(a)}
            alt={`Pasted image ${i + 1}`}
            onDrawn={(file) => props.onReplaceAttachment(a.id, file)}
          />
          <Button
            variant="quiet"
            aria-label={`Remove pasted image ${i + 1}`}
            onClick={() => props.onRemoveAttachment(a.id)}
          >
            ×
          </Button>
        </span>
      ))}
      {props.files?.files.map((f) => (
        <FileChip key={f.path} path={f.path} size={f.size} onRemove={() => props.files?.remove(f.path)} />
      ))}
    </div>
  );
}

/** Under the text: the hints, or what stands in their place, and Send. */
function Foot(props: {
  tools: ReactNode;
  attach: ReactNode;
  hint: ReactNode;
  send: string;
  disabled: boolean;
  onSend: () => void;
}) {
  return (
    <div className="kd-composer-foot">
      {props.attach || props.tools ? (
        <div className="kd-composer-lead">
          {props.attach}
          {props.tools ?? props.hint}
        </div>
      ) : (
        props.hint
      )}
      <Button variant="primary" kbd="↵" disabled={props.disabled} onClick={props.onSend}>
        {props.send}
      </Button>
    </div>
  );
}

/** There while a message waits, so the first one slides out of the box. */
function Queued(props: {
  messages: ComposerProps["queued"];
  holdingPhase?: number | null | undefined;
  onSendNow: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const ref = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (ref.current) slideOut(ref.current);
  }, []);
  const holding = props.holdingPhase != null;
  return (
    <ul ref={ref} className="kd-queued" aria-label="Queued messages">
      {props.messages.map((q) => (
        <li key={q.id}>
          <span className="kd-queued-text">
            <span className="kd-queued-label" data-holding={holding || undefined}>
              {holding
                ? `Queued · Phase ${props.holdingPhase} handoff waits until Claude answers this`
                : "Queued, goes in when Claude finishes"}
            </span>
            {/* Only a message of images has no text. */}
            <span className="kd-queued-words">{q.text || "Pasted images"}</span>
          </span>
          <Button variant="quiet" onClick={() => props.onDelete(q.id)}>
            Delete
          </Button>
          <Button variant="secondary" onClick={() => props.onSendNow(q.id)}>
            Send now
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The message box, in a band on your colour under the chat. Enter and Send send, Shift+Enter or ⌘/Ctrl+Enter adds a line, and so does Enter inside an open ```
 * block. `/` at the start opens the command menu; `!` at the start runs the line in the session's shell,
 * unless an image or a note is attached.
 */
export function Composer(props: ComposerProps) {
  const {
    placeholder = "Message Claude",
    value,
    onChange,
    onSend,
    onEscape,
    disabled,
    commands,
    history,
    mac = isMac(),
  } = props;
  const box = useRef<HTMLTextAreaElement>(null);
  // The slash menu lines up with the frame, so it needs the element in state, not in a ref.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  // A ref, not state: the menu's own key handler may close it before ours runs in the same event.
  const menuOpen = useRef(false);
  const recall = useRecall(history, value, (text) => {
    onChange(text);
    // Once React has written the value: the caret at the end, like a shell.
    requestAnimationFrame(() => box.current?.setSelectionRange(text.length, text.length));
  });
  const send = () => {
    recall.forget();
    onSend(value);
  };
  // A line with an image or a note goes to Claude as a message, `!` or not.
  const bare = !carries(props);
  const shell = bare && /^\s*!/.test(value);
  const sendable = canSend(props);

  useEffect(() => {
    const el = box.current;
    if (!el || props.focusSignal === 0) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [props.focusSignal]);

  const onSelect = (name: string, details: TriggerMenuSelectDetails) => {
    const key = details.event instanceof KeyboardEvent ? details.event : null;
    // Enter on a name typed in full sends it; Tab always completes.
    if (key?.key === "Enter" && plain(key) && name === details.match.query) {
      details.preventDefault();
      send();
    }
  };

  // An Escape that stopped nothing goes on to the window, which leaves the box (decision 0016).
  const onEscapeKey = (e: KeyEvent<HTMLTextAreaElement>) => {
    if (onEscape()) e.preventDefault();
  };

  const onKey = (e: KeyEvent<HTMLTextAreaElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (menuOpen.current && ["ArrowUp", "ArrowDown", "Tab", "Escape", "Enter"].includes(e.key)) return;
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && recall.step(e)) {
      e.preventDefault();
    } else if (e.key === "Escape") {
      onEscapeKey(e);
    } else if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      onEnter(e);
    }
  };

  const onEnter = (e: KeyEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const newline = e.ctrlKey || e.metaKey;
    if (!newline && insideOpenFence(el.value.slice(0, el.selectionStart))) return;
    e.preventDefault();
    if (newline) {
      // Browsers add no line break for ⌘/Ctrl+Enter, so put one at the caret.
      el.setRangeText("\n", el.selectionStart, el.selectionEnd, "end");
      onChange(el.value);
    } else if (sendable && !e.repeat) {
      // A held ↵ that opened this chat, as Answer and Reply do, isn't meant for what stands in the box.
      send();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData("text/plain");
    // A copied web page carries text too: that pastes as usual, and its images attach.
    if (attachAll(props, e.clipboardData.files) && !text) e.preventDefault();
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (disabled || isDirectoryDrop(e.dataTransfer)) return;
    if (attachAll(props, e.dataTransfer.files)) e.preventDefault();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping files is a pointer shortcut; pasting and Attach files do the same from the keyboard.
    <div className="kd-composer" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {props.errors.map((error) => (
        <p key={error} className="kd-stage-alert" role="alert">
          {error}
        </p>
      ))}
      {props.queued.length > 0 && (
        <Queued
          messages={props.queued}
          holdingPhase={props.holdingPhase}
          onSendNow={props.onSendNow}
          onDelete={(id) => {
            props.onDelete(id);
            // The button goes away with its message, so the focus would be lost.
            box.current?.focus();
          }}
        />
      )}
      <div
        ref={setFrame}
        className="kd-composer-frame"
        data-shell={shell || undefined}
        // Shell mode says in words what will happen, and what goes with the message needs its row.
        data-line={(props.oneLine && !shell && bare) || undefined}
      >
        <TriggerMenu
          triggers={triggersFor(commands)}
          onSelect={onSelect}
          onOpenChange={(open) => (menuOpen.current = open)}
        >
          <div className="kd-composer-row">
            <TriggerMenuInput
              ref={box}
              data-view-focus
              rows={1}
              className="kd-composer-box"
              aria-label="Message Claude"
              placeholder={placeholder}
              value={value}
              disabled={disabled}
              onChange={(e) => {
                // Typing makes the recalled text the new draft.
                recall.forget();
                onChange(e.target.value);
              }}
              onKeyDown={onKey}
              onPaste={onPaste}
            />
            {!value && <Kbd keys={modKey(mac, "L")} />}
          </div>
          <div className="kd-sr-only">
            <TriggerMenuStatus />
          </div>
          <TriggerMenuContent className="kd-menu" anchor={frame} side="top" align="start" sideOffset={8}>
            <TriggerMenuList aria-label="Slash commands">
              {(state) =>
                matchCommands(`/${state.query}`, commands).map((c) => (
                  <TriggerMenuItem key={c.name} value={c.name} label={c.name} className="kd-menu-item">
                    <span className="kd-menu-name">/{c.name}</span>
                    {c.argumentHint && <span className="kd-menu-hint">{c.argumentHint}</span>}
                    {c.description && <span className="kd-menu-desc">{c.description}</span>}
                  </TriggerMenuItem>
                ))
              }
            </TriggerMenuList>
          </TriggerMenuContent>
        </TriggerMenu>
        {!bare && <Attachments {...props} />}
        <Foot
          tools={props.tools}
          attach={props.files && <AttachButton {...props} disabled={disabled} iconOnly={props.tools !== undefined} />}
          hint={<Hint shell={shell} bare={bare} files={props.files !== undefined} />}
          send={shell ? "Run" : (props.send ?? "Send")}
          disabled={!sendable}
          onSend={() => {
            send();
            box.current?.focus();
          }}
        />
        {props.note}
      </div>
    </div>
  );
}

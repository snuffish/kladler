// Home (NS1, board "New session"): the sky an empty session shows, before there is a session. Its message box also
// holds the folder, the mode and the model, and the session starts when the first message is sent.

import type { ImageInput, PermissionMode, RecentFolder } from "@moonvane/core/protocol";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, type RefObject, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { CloudRepository, CloudStart } from "../../main/cloud/cloud-start.js";
import type { OpenPlan } from "../../main/plans/plans.js";
import type { CoordinatorHere, SessionFolder } from "../../main/sessions/session-folder.js";
import { cloudHost } from "../../shared/cloud-host.js";
import type { ShortcutId } from "../../shared/default-keys.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { isAside } from "../../ui/sheet-open.js";
import { isKey, useKeys } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { Composer } from "../chat/Composer.js";
import { EmptyMore, EmptySky, FolderErrors, Ground, useSessionFolder } from "../chat/EmptySession.js";
import { withFiles } from "../chat/files.js";
import { useAttachments } from "../chat/images.js";
import { useFiles } from "../chat/use-files.js";
import { ageOf } from "../clock.js";
import type { ItemDraft } from "../devops/start/item-draft.js";
import { messageWith } from "../devops/start/message.js";
import { errorText } from "../error-text.js";
import { lazyView } from "../lazy-view.js";
import { bashCommand } from "../session/session-client.js";
import { folderName, shortPath } from "../window/sessions.js";
import { MODES } from "./choices.js";
import { ModelMenu } from "./ModelMenu.js";
import { type Place, type Where, WhereMenu } from "./WhereMenu.js";
import type { Busy } from "./WorktreeNote.js";

/** Recent folders that get a number key (1–4) in the folder menu. */
const KEYED = 4;

/** What a session starts with. */
export type FirstMessage = { text: string; images: ImageInput[] };
export type StartIn = { cwd: string; mode: PermissionMode | null; model: string | null };

// Only a session from a work item needs it.
const ItemContext = lazyView(async () => (await import("../devops/start/ItemContext.js")).ItemContext);
// Only a message for claude.ai needs it.
const CloudNote = lazyView(async () => (await import("./CloudNote.js")).CloudNote);
// Only a folder in git needs it, and the window opens on home.
const WorktreeNote = lazyView(async () => (await import("./WorktreeNote.js")).WorktreeNote);
// Only a message for a coordinator that is there needs it.
const CoordinatorNote = lazyView(async () => (await import("./CoordinatorNote.js")).CoordinatorNote);

const pathOnDisk = (file: File) => bridge().filePath(file);

/** What is written and picked on home, kept by the window so it is still there after a look at another session. */
export function useHomeDraft() {
  const [folder, setFolder] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  /** Undefined until one is picked: a coordinator that is there then keeps its own. */
  const [mode, setMode] = useState<PermissionMode | null>();
  const [model, setModel] = useState<string | null>();
  /** Where its message goes, once picked: until then the folder says, by its project's setting. */
  const [where, setWhere] = useState<Place | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  /** The work item or failed build the session is for, with what Claude gets to read of it (plan DO10). */
  const [from, setFrom] = useState<ItemDraft | null>(null);
  const images = useAttachments(setError);
  const files = useFiles({ draft: message, setDraft: setMessage }, pathOnDisk);
  const [focusSignal, setFocusSignal] = useState(0);
  const focus = useCallback(() => setFocusSignal((n) => n + 1), []);
  const { restore } = images;
  const { take: takeFiles } = files;
  /** Once a session has started from it: the next one starts blank, in the folder shown last. */
  const clear = useCallback(() => {
    setFolder(null);
    setMessage("");
    setMode(undefined);
    setModel(undefined);
    setWhere(null);
    setFrom(null);
    restore([]);
    takeFiles();
  }, [restore, takeFiles]);
  /** Nothing the user wrote is in it: what a work item filled in is no loss. */
  const blank =
    images.attachments.length === 0 && files.files.length === 0 && ["", from?.words].includes(message.trim());
  /** Forgets a folder picked for a message that was never written, and a work item with it. */
  const forget = () => {
    if (!blank) return;
    setFolder(null);
    setMessage("");
    setFrom(null);
  };
  /** Fills it in for a work item, over what the user had written. */
  const startFrom = (next: ItemDraft) => {
    // An item picked before this one goes, with the words it filled in.
    const own = (from && message.startsWith(from.words) ? message.slice(from.words.length) : message).trim();
    setMessage(own ? `${next.words}\n\n${own}` : next.words);
    setFolder(next.folder);
    setFrom(next);
    setError(null);
  };
  return {
    ...{ folder, setFolder, message, setMessage, mode, setMode, model, setModel, error, setError },
    ...{ where, setWhere },
    ...{
      starting,
      setStarting,
      images,
      files,
      focusSignal,
      focus,
      clear,
      from,
      status: from && `from ${from.name}`,
      setFrom,
      forget,
      startFrom,
    },
  };
}

export type HomeProps = {
  /** ⌘ on a Mac, Ctrl elsewhere, for the key chips. */
  mac: boolean;
  draft: ReturnType<typeof useHomeDraft>;
  /** The folder of the session shown last, which home starts in until another is picked. */
  lastFolder: string | null;
  /** Folders Claude Code worked in, newest first (`moonvane.recentFolders()`). */
  recent: RecentFolder[];
  now: number;
  /** The model a session starts on without a pick, in words (`moonvane.claudeDefaultModel()`); null while unknown. */
  defaultModel: string | null;
  /** A sheet is open over home, so its keys are the sheet's. */
  covered: boolean;
  /** The system's folder picker; null when the user cancels. */
  pickFolder: () => Promise<string | null>;
  /** What the sky shows of a folder (`moonvane.folderAt()`). */
  readFolder: (cwd: string) => Promise<SessionFolder>;
  /**
   * Starts a session with its first message, from the draft's work item if it has one; a rejection is shown over the
   * box, which keeps the message. With `coordinate` the message goes to the folder's coordinator, the one its repository
   * has or a new one, in place of a session of its own (decision 0071); with `worktree` its session gets a new one.
   */
  onStart: (at: StartIn, first: FirstMessage, where: Where) => Promise<void>;
  /** The sessions in a turn or waiting for the user, which a new one could get in the way of. */
  busy: readonly Busy[];
  /**
   * Run as phases (plan M4, HO2b): a session on the first phase not done of the plan `file`, or of one the user picks
   * when it is null, with the message, if any, after the one naming the phase.
   */
  onRunPlan: (at: StartIn, first: FirstMessage, file: string | null) => Promise<void>;
  /** New plan: the sheet to make one in for this folder, from `goal`, the message; `first` goes with its phase 1. */
  onNewPlan: (at: StartIn, first: FirstMessage, goal: string) => void;
  /**
   * Run in cloud (decision 1546): opens claude.ai with `task` and the repository of `cwd` filled in
   * (`moonvane.openCloud()`); a rejection is shown over the box, which keeps the message.
   */
  onOpenCloud: (cwd: string, task: string) => Promise<void>;
  /** The folder's plans with a phase left to do (`moonvane.plan.open()`). */
  openPlans: (cwd: string) => Promise<OpenPlan[]>;
  /** Review on the uncommitted files: a session of its own, opened on its Review tab. */
  onReview: (at: StartIn) => Promise<void>;
  /** Continue on the folder's last session. */
  onContinue: (sessionId: string) => Promise<void>;
  /** "Resume a CLI session" (⇧⌘O): History, where every Claude Code session can be reopened. */
  onResume: () => void;
};

const FolderIcon = () => (
  <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-home-folder-icon">
    <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
  </svg>
);

/** The folder in the message box, and its menu (⌘O): recent folders on 1–4, any other (⌘O again) and the CLI's. */
function FolderMenu(props: {
  mac: boolean;
  folder: string | null;
  recent: RecentFolder[];
  now: number;
  /** The button, which home's ⌘O presses. */
  button: RefObject<HTMLButtonElement | null>;
  onPick: (path: string) => void;
  onBrowse: () => void;
  onResume: () => void;
}) {
  const { mac, folder, recent, now, onBrowse, onResume } = props;
  const chips = useKeys(mac);
  // A pick goes on to the message, so the closing menu leaves the focus alone; Esc goes back to where it was.
  const [went, setWent] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) setWent(false);
  }, [open]);
  const onPick = (path: string) => {
    setWent(true);
    props.onPick(path);
  };
  // The menu is over the window, whose own keys these would be too.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    const is = (id: ShortcutId) => isKey(e.nativeEvent, id, mac);
    const at = e.metaKey || e.ctrlKey || e.altKey ? undefined : recent.slice(0, KEYED)[Number(e.key) - 1];
    const act = is("home.folder") ? onBrowse : is("home.resume") ? onResume : at && (() => onPick(at.path));
    if (!act) return;
    e.preventDefault();
    setOpen(false);
    act();
  };
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        ref={props.button}
        className="kd-button kd-home-folder"
        data-variant="secondary"
        title={folder ?? undefined}
      >
        <FolderIcon />
        <span>{folder ? folderName(folder) : "Choose folder…"}</span>
        <Kbd keys={chips("home.folder")} />
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label="Folder"
        align="start"
        sideOffset={4}
        finalFocus={went ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {recent.map((f, i) => (
          <MenuItem
            key={f.path}
            className="kd-ctx-item"
            value={f.path}
            label={f.name}
            title={f.path}
            aria-current={f.path === folder || undefined}
            onSelect={() => onPick(f.path)}
          >
            <FolderIcon />
            <span className="kd-home-folder-name">{f.name}</span>
            <span className="kd-home-folder-path">{shortPath(f.path)}</span>
            <span className="kd-home-folder-age">{ageOf(Math.max(0, now - f.lastUsed))}</span>
            {i < KEYED ? <Kbd keys={String(i + 1)} /> : <span className="kd-home-unkeyed" />}
          </MenuItem>
        ))}
        {recent.length > 0 && <MenuSeparator className="kd-ctx-rule" />}
        <MenuItem className="kd-ctx-item" value="browse" onSelect={onBrowse}>
          <span>Choose another folder…</span>
          <Kbd keys={chips("home.folder")} />
        </MenuItem>
        <MenuItem className="kd-ctx-item" value="resume" onSelect={onResume}>
          <span>Resume a CLI session…</span>
          <Kbd keys={chips("home.resume")} />
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

type Picked = Pick<StartIn, "mode" | "model">;

/** The mode and model a session starts with: the ones picked, else those `its` coordinator starts its sessions with. */
const picksOf = ({ mode, model }: HomeProps["draft"], its: Picked | undefined): Picked => ({
  mode: mode === undefined ? (its?.mode ?? null) : mode,
  model: model === undefined ? (its?.model ?? null) : model,
});

/** The mode, a select that looks like the buttons beside it, and the model. */
function Picks({ draft, picks, defaultModel }: Pick<HomeProps, "draft" | "defaultModel"> & { picks: Picked }) {
  const { mode, model } = picks;
  return (
    <>
      <span className="kd-select">
        <select
          className="kd-home-pick"
          aria-label="Mode"
          title="Default mode starts in your Claude Code settings' mode."
          value={mode ?? ""}
          onChange={(e) => draft.setMode(MODES.find((m) => m.value === e.target.value)?.value ?? null)}
        >
          <option value="">Default mode</option>
          {MODES.map((m) => (
            <option key={m.value} value={m.value} title={m.note}>
              {m.label}
            </option>
          ))}
        </select>
      </span>
      <ModelMenu
        model={model}
        defaultModel={defaultModel}
        onPick={(to) => {
          draft.setModel(to);
          draft.focus();
        }}
      />
    </>
  );
}

/** Where a cloud session runs, in place of the folder's path. */
const cloudPlace = ({ repository, from }: CloudRepository) =>
  `${cloudHost(repository) === "GitHub" ? "github.com/" : ""}${repository}${from ? ` at ${from.branch}` : ""} · runs on claude.ai`;

/** The folder as a place a cloud session can start from; null while it is read and where claude.ai can't clone it. */
const cloudOf = (start: CloudStart | undefined) => (start && !("refused" in start) ? start : null);

/** Why what is written can't go to a cloud session as it is; null when it can. */
const cloudRefusal = (command: string | null, images: number, files: number) =>
  command !== null
    ? "A cloud session takes a task, not a command. Pick This folder to run this here."
    : // The link to claude.ai carries text alone.
      images > 0 || files > 0
      ? `A cloud session starts from text alone. Remove the ${
          images > 0 && files > 0 ? "images and files" : images > 0 ? "images" : "attached files"
        }, or pick This folder.`
      : null;

/**
 * Where the message goes: what is `picked`, else what the folder's project says, in a folder that can have it. `cloud`
 * is there while Run in cloud is picked for a folder that can go to claude.ai.
 */
function placeIn(picked: Place | null, folder: SessionFolder | null) {
  const offer = folder?.worktree;
  const noWorktree = offer && "cant" in offer ? offer.cant : undefined;
  // A folder that can't go to the cloud starts as one where nothing was picked.
  const here = picked === "cloud" ? null : picked;
  const wanted = here === "worktree" || (here === null && offer?.always === true);
  const where: Where = wanted ? (noWorktree === undefined ? "worktree" : "folder") : (here ?? "folder");
  const start = picked === "cloud" ? cloudOf(folder?.cloud) : null;
  // What home shows in place of the folder's own while the message goes to claude.ai.
  const cloud = start && { runs: cloudPlace(start), send: "Open on claude.ai", shown: "cloud" as const };
  return { where, wanted, noWorktree, cloud };
}

/** What home says under its buttons of where the session goes: of the cloud while that is picked, else of a worktree. */
function Said(props: {
  cloud: boolean;
  folder: string;
  state: SessionFolder | null;
  place: ReturnType<typeof placeIn>;
  /** The coordinator the message goes to, when it is there already. */
  its: CoordinatorHere | undefined;
  picks: Picked;
  defaultModel: string | null;
  busy: readonly Busy[];
  mac: boolean;
  onWorktree: () => void;
}) {
  const { state, place, its, picks, defaultModel } = props;
  return (
    // There before its words are, so a screen reader hears them when they come.
    <div className="kd-home-said" role="status">
      {props.cloud ? (
        <Suspense fallback={null}>
          <CloudNote start={state?.cloud} uncommitted={state?.uncommitted ?? 0} />
        </Suspense>
      ) : its ? (
        <Suspense fallback={null}>
          <CoordinatorNote {...{ its, picks, defaultModel }} />
        </Suspense>
      ) : (
        state?.worktree && (
          <Suspense fallback={null}>
            <WorktreeNote
              folder={props.folder}
              offer={state.worktree}
              where={place.where}
              wanted={place.wanted}
              changes={state}
              busy={props.busy}
              mac={props.mac}
              onPick={props.onWorktree}
            />
          </Suspense>
        )
      )}
    </div>
  );
}

/** The one screen that starts a session. The window shows it whenever no session is, and on ⌘N. */
export function Home(props: HomeProps) {
  const { mac, draft, recent, covered, readFolder } = props;
  const { images, files, setError, setStarting } = draft;
  // A work item's project says where its code is, so an unknown one asks instead of guessing.
  const folder = draft.folder ?? (draft.from ? null : (props.lastFolder ?? recent[0]?.path ?? null));
  const read = useCallback(
    () => (folder === null ? Promise.reject(new Error("No folder is picked")) : readFolder(folder)),
    [folder, readFolder],
  );
  const { state, error } = useSessionFolder(read, folder !== null, true);
  const folderButton = useRef<HTMLButtonElement>(null);
  const place = placeIn(draft.where, state);
  const its = place.where === "coordinate" ? state?.coordinator : undefined;
  const picks = picksOf(draft, its);
  const pickWhere = (to: Place) => {
    draft.setWhere(to);
    setError(null);
    draft.focus();
  };

  const pick = (path: string) => {
    draft.setFolder(path);
    setError(null);
    draft.focus();
  };
  const browse = () =>
    void props.pickFolder().then(
      (picked) => picked && pick(picked),
      (err: unknown) => setError(errorText(err)),
    );
  // A `!` with no command after it runs nothing, as in a session; with an image or file it is a message.
  const command = images.attachments.length === 0 && files.files.length === 0 ? bashCommand(draft.message) : null;
  const nothing = command === "";
  const run = async (how: (at: StartIn) => Promise<void>) => {
    if (folder === null || draft.starting) return;
    setStarting(true);
    setError(null);
    try {
      await how({ cwd: folder, ...picksOf(draft, undefined) });
    } catch (err) {
      setError(errorText(err));
      draft.focus();
    } finally {
      setStarting(false);
    }
  };
  const parts = draft.from?.parts ?? [];
  const pictures = () => images.attachments.map(({ mimeType, data }) => ({ mimeType, data }));
  const filePaths = () => files.files.map((f) => f.path);
  const first = (): FirstMessage => ({
    // A `!` line runs in the user's shell, so what others wrote in Azure DevOps never goes with one.
    text: withFiles(messageWith(draft.message.trim(), command === null ? parts : []), filePaths()),
    images: pictures(),
  });
  const send = () => {
    // It may be in the middle of an answer, when the shell takes no line.
    if (place.where === "coordinate" && command !== null)
      return setError("A coordinator takes a message, not a command. Pick This folder to run this in a session.");
    void run(async (at) => {
      // Sent before the folder was read: its project may always start in a new worktree, and Run in cloud waits to
      // hear whether the folder can go there.
      const unread = !state && (draft.where === null || draft.where === "cloud");
      const { where, cloud } = unread ? placeIn(draft.where, await read()) : place;
      // Read first where it wasn't, or a mode nobody picked would take the place of its coordinator's own.
      if (where === "coordinate")
        return props.onStart({ ...at, ...picksOf(draft, (state ?? (await read())).coordinator) }, first(), where);
      if (!cloud) return props.onStart(at, first(), where);
      const refusal = cloudRefusal(command, images.attachments.length, files.files.length);
      if (refusal) throw new Error(refusal);
      await props.onOpenCloud(at.cwd, first().text);
    });
  };
  const newPlan = (cwd: string) =>
    props.onNewPlan(
      { cwd, ...picksOf(draft, undefined) },
      // The plan keeps the message as its goal, so phase 1 gets only what came with it.
      { text: withFiles(messageWith("", parts).trim(), filePaths()), images: pictures() },
      draft.message.trim(),
    );

  const keys: readonly (readonly [ShortcutId, () => void])[] = [
    ["home.folder", () => (recent.length > 0 ? folderButton.current?.click() : browse())],
    ["home.resume", props.onResume],
    ["session.message", draft.focus],
    [
      "home.worktree",
      () => {
        if (draft.starting || folder === null) return;
        if (place.noWorktree === undefined) return pickWhere(place.where === "worktree" ? "folder" : "worktree");
        setError(`No new worktree here: ${place.noWorktree}`);
      },
    ],
  ];
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const act = keys.find(([id]) => isKey(e, id, mac))?.[1];
      const openLayer = [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]')].some(
        (el) => !isAside(el) && !el.hasAttribute("data-closed"),
      );
      if (covered || e.defaultPrevented || openLayer || !act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <section className="kd-home" aria-label="New session">
      {/* The chat's own column, so the sky and the message box look and move as they do in an empty session. */}
      <div className="kd-column" data-empty data-opened="">
        <EmptySky
          cwd={folder}
          folder={state}
          draft={draft.message}
          loaded
          start={draft.from ? `${draft.from.verb} ${draft.from.name}` : undefined}
          inWorktree={place.where === "worktree"}
          place={place.cloud?.runs}
        />
        <Composer
          oneLine={false}
          value={draft.message}
          onChange={draft.setMessage}
          onSend={send}
          onEscape={() => false}
          // What is written while a session starts would go with the message it takes.
          disabled={draft.starting}
          placeholder={folder === null ? "Describe a task" : undefined}
          held={folder === null || nothing}
          errors={[...(draft.error ? [draft.error] : []), ...files.problems]}
          queued={[]}
          onSendNow={() => undefined}
          onDelete={() => undefined}
          commands={[]}
          history={[]}
          attachments={images.attachments}
          onAttach={(picked) => !draft.starting && void images.attach(picked)}
          onRemoveAttachment={images.remove}
          onReplaceAttachment={(id, file) => void images.replace(id, file)}
          files={files}
          focusSignal={draft.focusSignal}
          mac={mac}
          send={place.cloud?.send}
          note={
            folder !== null && (
              <Said
                cloud={draft.where === "cloud"}
                folder={folder}
                state={state}
                place={place}
                its={its}
                picks={picks}
                defaultModel={props.defaultModel}
                busy={props.busy}
                mac={mac}
                onWorktree={() => pickWhere("worktree")}
              />
            )
          }
          tools={
            <div className="kd-home-tools">
              <FolderMenu
                mac={mac}
                folder={folder}
                recent={recent}
                now={props.now}
                button={folderButton}
                onPick={pick}
                onBrowse={browse}
                onResume={props.onResume}
              />
              {/* claude.ai has its own mode and model. */}
              {!place.cloud && <Picks draft={draft} picks={picks} defaultModel={props.defaultModel} />}
              <WhereMenu
                folder={folder}
                disabled={draft.starting}
                where={place.cloud?.shown ?? place.where}
                coordinator={state?.coordinator?.folder}
                noWorktree={place.noWorktree}
                start={state?.cloud}
                onWhere={pickWhere}
                read={props.openPlans}
                onError={setError}
                onRun={(file) => void run((at) => props.onRunPlan(at, first(), file))}
                written={draft.message.trim() !== ""}
                onNew={() => folder !== null && newPlan(folder)}
              />
            </div>
          }
        />
        {draft.from ? (
          <>
            <Suspense fallback={null}>
              <ItemContext
                draft={draft.from}
                asksFolder={folder === null}
                onChange={(next) => {
                  draft.setFrom(next);
                  draft.focus();
                }}
              >
                <FolderErrors folder={state} error={error} />
              </ItemContext>
            </Suspense>
            <Ground />
          </>
        ) : (
          <EmptyMore
            folder={state}
            error={error}
            onStarter={(text) => {
              if (draft.starting) return;
              draft.setMessage(text);
              draft.focus();
            }}
            onReview={() => void run(props.onReview)}
            onContinue={props.onContinue}
          />
        )}
      </div>
    </section>
  );
}

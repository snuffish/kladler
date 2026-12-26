// Main-process controller for MoonVane's settings, key map, Claude Code defaults and window look (plan M2, Settings).
// No Electron import: Electron APIs enter through narrow callbacks so unit tests exercise real files directly.

import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { inboxRepos, neverReadChange } from "@moonvane/azure-devops";
import type { NamedRepo, Team } from "@moonvane/azure-devops/protocol";
import { type ModelInfo, modelKey, resolveModel } from "@moonvane/core/default-model";
import { recentFolders } from "@moonvane/core/history";
import type { StoredSession } from "@moonvane/core/protocol";
import { DEFAULT_KEYS, type ShortcutId } from "../../shared/default-keys.js";
import type { DefaultEffort, Project, SettingsSnapshot } from "../../shared/ipc.js";
import { isKeyRow, KEY_ROWS, type KeyMap, keyText, type VimKeys } from "../../shared/key-map.js";
import {
  archiveChange,
  type CodeLook,
  changeOf,
  codeLookOf,
  DEFAULT_SETTINGS,
  lookCss,
  otherTheme,
  readSettings,
  type Settings,
  themeSource,
  vimOf,
  type WorkingSpinner,
  writeSettings,
  zoomFactor,
} from "../../shared/settings.js";
import { type Log, withErrorId } from "../app/log.js";
import type { Worktrees } from "../coordinator/worktrees.js";
import { repositoryIn } from "../sessions/repository.js";
import { inGit } from "../sessions/session-folder.js";
import type { SessionItem } from "../sessions/sessions.js";
import {
  claudeChangeOf,
  effortOf,
  readClaudeDefaults,
  readDefaultMode,
  readEffort,
  readProjectOverrides,
  SAVED_EFFORTS,
  writeClaudeDefault,
} from "./claude-settings.js";
import { editorLink } from "./editor.js";
import { type KeysFile, keysIn, readKeysFile, watchKeyMap, withKey, writeKeysFile } from "./key-map.js";
import { setAutostart } from "./login-item.js";

/** The settings that change what Needs you lists, or its order. */
const QUEUE_KEYS = ["countScreens", "countComments", "countMentions", "countBuilds", "queueOrder"] as const;

/** How many projects Settings › Projects lists. */
const PROJECTS = 30;

/** Minimal surface of an Electron WebContents needed to apply zoom, look CSS and reduced motion. */
export interface LookTarget {
  setZoomFactor(factor: number): void;
  insertCSS(css: string): Promise<string>;
  removeInsertedCSS(key: string): Promise<void>;
  readonly debugger: {
    isAttached(): boolean;
    attach(version?: string): void;
    sendCommand(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<unknown>;
    on(event: "message", listener: (e: unknown, method: string, params: unknown) => void): unknown;
  };
}

export interface MainSettingsDeps {
  settingsFile: string;
  keysFile: string;
  home: string;
  appData: string;
  platform: NodeJS.Platform;
  isPackaged: boolean;
  /** Executable path written to the Linux autostart desktop entry (AppImage path when running from one). */
  linuxExecPath: string;
  log: Log;
  onError: (title: string, detail: string) => void;
  setThemeSource: (source: "system" | "dark" | "light") => void;
  isDark: () => boolean;
  /** Holds a key for the whole system, for the next waiting card; false when another app has it. */
  holdJump: (key: string) => boolean;
  releaseJump: (key: string) => void;
  /** The keys are others than before, for what doesn't ask for them each time. */
  onKeysChanged: () => void;
  applyStatusRing: () => void;
  windows: () => readonly LookTarget[];
  sendSettingsChanged: (snapshot: SettingsSnapshot) => void;
  notifyMain: {
    usageWarning: (percent: number | null) => void;
    handoffAt: (percent: number) => void;
    workingSpinner: (spinner: WorkingSpinner) => void;
    codeLook: (look: CodeLook) => void;
    codeDrawings: (on: boolean) => void;
    vimKeys: (vim: VimKeys) => void;
    repoCheckouts: (checkouts: Record<string, string>) => void;
    team: (team: Team | null) => void;
    sprintLooks: (looks: Settings["sprintLooks"]) => void;
    keptItems: (kept: Settings["keptItems"]) => void;
    followPulls: () => void;
    phone: (on: boolean) => void;
    limits: () => void;
  };
  /** Every window has this zoom now, 1 being 100%. */
  onZoomed: (factor: number) => void;
  onSettingsChanged: () => void;
  onQueueSettingsChanged: () => void;
  onReadSettingsChanged: () => void;
  /** The model or effort new sessions start on changed, in Claude Code's settings. */
  onClaudeDefaultsChanged: () => void;
  /** Claude Code's model list, with what each alias resolves to now. */
  claudeModels: () => Promise<ModelInfo[]>;
  /** The environment sessions get, whose model and effort go before Claude Code's settings. */
  env: Record<string, string | undefined>;
  repositories: () => NamedRepo[];
  loginItem: {
    get: () => boolean;
    set: (openAtLogin: boolean) => void;
  };
  openPath: (file: string) => Promise<string>;
  listHistory: () => Promise<StoredSession[]>;
  /** Names the repository of a session in a worktree MoonVane made, which is no project of its own. */
  worktrees: Pick<Worktrees, "startedIn">;
}

/** What a project is kept by in `itemFolders`. */
const projectOf = (item: Pick<SessionItem, "organization" | "project">) => `${item.organization}/${item.project}`;

const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** What an entry that can't be used at launch comes to. */
const KEYS_LEFT_OUT = "What is wrong there has its own key.";

const sameKeys = (a: KeyMap, b: KeyMap) => (Object.keys(a) as ShortcutId[]).every((id) => a[id] === b[id]);

/** The one shortcut that works in every app. */
const ANYWHERE = "window.nextCardAnywhere" satisfies ShortcutId;

/**
 * Owns MoonVane's settings.json, keys.json, Claude Code defaults/project overrides, serialized writes, and
 * per-window look/zoom/reduced-motion state.
 */
export class MainSettings {
  private readonly deps: MainSettingsDeps;
  private settings: Settings = DEFAULT_SETTINGS;
  private keyMap: KeyMap = DEFAULT_KEYS;
  /** What was wrong with keys.json when it was last read, as you were told; "" when nothing was. */
  private keysWrong = "";
  private stopKeyWatch: (() => void) | null = null;
  // One change at a time: two quick picks, or a pick and a trust card, would otherwise write the same file at once.
  private queue: Promise<unknown> = Promise.resolve();
  /** The model whose effort Settings last showed, so a pick there is never saved for another one. */
  private effortShownFor: string | null = null;
  /**
   * The debugger's sessions for a window's frames that have a process of their own, which its page's doesn't reach, by the
   * frame's target.
   */
  private readonly frameSessions = new WeakMap<LookTarget, Map<string, string>>();
  /** Inserted CSS key per window for Settings' Density, Code font, Accent and Text size, removed on the next change. */
  private readonly lookStyles = new WeakMap<LookTarget, Promise<string | null>>();

  constructor(deps: MainSettingsDeps) {
    this.deps = deps;
  }

  get current(): Settings {
    return this.settings;
  }

  private settingsFile(): string {
    return this.deps.settingsFile;
  }

  private keysFile(): string {
    return this.deps.keysFile;
  }

  private claudeSettingsFile(): string {
    return join(this.deps.home, ".claude", "settings.json");
  }

  private autostartFile(): string {
    return join(this.deps.appData, "autostart", "kladler.desktop");
  }

  /** Settings › Vim's settings and the key map, as the main window reads them. */
  vimKeys(): VimKeys {
    return { ...vimOf(this.settings), keys: this.keyMap };
  }

  /** Resolves once every queued settings or key-map write has settled. */
  flushed(): Promise<void> {
    return this.queue.then(() => undefined);
  }

  /** Stops watching keys.json (called on quit and in tests). */
  dispose(): void {
    this.stopKeyWatch?.();
    this.stopKeyWatch = null;
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.queue.then(work);
    // The caller gets the failure through `done`; the queue only needs to go on.
    this.queue = done.catch(() => undefined);
    return done;
  }

  /** Reads MoonVane's settings at launch; an unreadable file is reported, and the defaults hold until the next change. */
  async loadSettings(): Promise<void> {
    try {
      this.settings = await readSettings(this.settingsFile());
    } catch (err) {
      const id = this.deps.log.error("reading the settings", err);
      this.deps.onError(
        "MoonVane could not read its settings",
        withErrorId(
          `It uses the defaults, and saves over the file at your next change. ${err instanceof Error ? err.message : String(err)}`,
          id,
        ),
      );
    }
    this.deps.setThemeSource(themeSource(this.settings.theme));
  }

  /** The keys that keys.json comes to, null when it can't be read, and what is wrong with it. */
  private async readKeyMap(): Promise<{ keys: KeyMap | null; wrong: string[] }> {
    try {
      const { keys, wrong } = keysIn(await readKeysFile(this.keysFile()), this.isMac());
      return { keys, wrong: [...wrong.values()] };
    } catch (err) {
      return { keys: null, wrong: [reasonOf(err)] };
    }
  }

  /**
   * Reads the key map. At launch a shortcut whose entry can't be used keeps its own key; a file saved since that has one
   * changes nothing until it is fixed. Either way you are told what is wrong, once.
   */
  async loadKeyMap(at: "launch" | "save"): Promise<void> {
    const { keys, wrong } = await this.readKeyMap();
    const told = this.keysWrong;
    if (keys && at === "launch") {
      // Nothing holds the key for every app yet: `applyJump` does, once the window is there.
      this.keyMap = keys;
      this.deps.onKeysChanged();
    } else if (keys && wrong.length === 0) {
      try {
        this.bindKeys(keys);
      } catch (err) {
        wrong.push(`"${ANYWHERE}" can't change: ${reasonOf(err)}`);
      }
    }
    this.keysWrong = wrong.join(". ");
    // MoonVane's own change to such a file is read back too, and has nothing in it that isn't in use.
    if (this.keysWrong === told && keys && sameKeys(keys, this.keyMap)) return;
    this.tellKeysWrong(at === "save" ? "Your keys stay as they were." : KEYS_LEFT_OUT);
  }

  private tellKeysWrong(so: string): void {
    if (!this.keysWrong) return;
    const id = this.deps.log.error("reading the key map", new Error(this.keysWrong));
    this.deps.onError("MoonVane could not use your key map", withErrorId(`${so} In keys.json, ${this.keysWrong}.`, id));
  }

  /** Reads the key map at launch, and again whenever it is saved, telling the window each time. */
  async followKeyMap(): Promise<void> {
    await this.loadKeyMap("launch");
    try {
      this.stopKeyWatch?.();
      this.stopKeyWatch = watchKeyMap(
        this.keysFile(),
        () =>
          void this.loadKeyMap("save").then(() => {
            this.deps.notifyMain.vimKeys(this.vimKeys());
            return this.pushSettings();
          }),
        (err) => this.deps.log.error("watching the key map", err),
      );
    } catch (err) {
      const id = this.deps.log.error("watching the key map", err);
      this.deps.onError(
        "MoonVane can't follow your key map",
        withErrorId(
          `Changes to keys.json show after a restart. ${err instanceof Error ? err.message : String(err)}`,
          id,
        ),
      );
    }
  }

  /** Applies zoom and look CSS once a window's page finishes loading (a load drops inserted styles). */
  onWindowLoaded(target: LookTarget): void {
    const zoom = zoomFactor(this.settings.textSize);
    target.setZoomFactor(zoom);
    this.deps.onZoomed(zoom);
    const pending = this.lookStyles.get(target) ?? Promise.resolve(null);
    this.lookStyles.set(
      target,
      pending.then(() => null),
    );
    this.applyLook(target);
  }

  /** Chained per window, so a quick change and change back never leaves the first insert behind. */
  applyLook(target: LookTarget): void {
    const before = this.lookStyles.get(target) ?? Promise.resolve(null);
    const next = before
      .then(async (old) => {
        const css = lookCss(this.settings);
        // The new one first: with neither, the window would blink to its default look on every zoom step.
        const added = css ? await target.insertCSS(css) : null;
        if (old) await target.removeInsertedCSS(old);
        return added;
      })
      .catch((err: unknown) => {
        this.deps.log.error("setting the density, code font and accent", err);
        return null;
      });
    this.lookStyles.set(target, next);
  }

  /**
   * Settings' Reduce motion: On makes `prefers-reduced-motion: reduce` true in the window and its frames through
   * Chromium's media emulation; System clears it.
   */
  reduceMotion(target: LookTarget): void {
    const on = this.settings.reduceMotion === "on";
    if (!on && !target.debugger.isAttached()) return;
    try {
      if (!target.debugger.isAttached()) {
        target.debugger.attach("1.3");
        this.watchFrames(target);
      }
    } catch (err) {
      // Another DevTools client can hold the window; motion then follows the system there.
      this.deps.log.error("attaching for reduced motion", err);
      return;
    }
    this.emulateMotion(target);
    for (const frame of this.frameSessions.get(target)?.values() ?? []) this.emulateMotion(target, frame);
  }

  /** Sets reduced motion in the page of `target`, or in the frame the debugger's session `frame` is for. */
  private emulateMotion(target: LookTarget, frame?: string): void {
    const value = this.settings.reduceMotion === "on" ? "reduce" : "";
    target.debugger
      .sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] }, frame)
      .catch((err: unknown) => this.deps.log.error("setting reduced motion", err));
  }

  /** Has the debugger tell of each frame with a process of its own as it comes: a drawing with code, the Tour's example. */
  private watchFrames(target: LookTarget): void {
    const known = this.frameSessions.get(target);
    const frames = known ?? new Map<string, string>();
    frames.clear();
    this.frameSessions.set(target, frames);
    if (!known) target.debugger.on("message", (_e, method, params) => this.onFrame(target, frames, method, params));
    target.debugger
      .sendCommand("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
      .catch((err: unknown) => this.deps.log.error("watching the frames for reduced motion", err));
  }

  private onFrame(target: LookTarget, frames: Map<string, string>, method: string, params: unknown): void {
    const { sessionId, targetInfo } = params as { sessionId?: string; targetInfo?: { type: string; targetId: string } };
    if (method === "Target.detachedFromTarget") {
      for (const [id, session] of frames) if (session === sessionId) frames.delete(id);
      return;
    }
    if (targetInfo?.type !== "iframe") return;
    if (method === "Target.attachedToTarget" && sessionId) frames.set(targetInfo.targetId, sessionId);
    const session = frames.get(targetInfo.targetId);
    // Also when its page has come (`targetInfoChanged`): that has a process of its own, where nothing was set yet.
    if (session) this.emulateMotion(target, session);
  }

  /** Writes MoonVane's settings with `change`, and applies the theme, text size and ⌥⌘J. Call inside `inTurn`. */
  private async saveSettings(change: Partial<Settings>): Promise<void> {
    const next = { ...this.settings, ...change };
    // Turning ⌥⌘J on fails, unsaved, while another app holds it, so the switch doesn't say On for a dead key.
    if (change.systemJump === true && !this.deps.holdJump(this.keyMap[ANYWHERE])) {
      throw new Error("Another app holds this key, so MoonVane can't take it. Free it there, then turn this on again.");
    }
    await writeSettings(this.settingsFile(), next);
    this.settings = next;
    this.deps.setThemeSource(themeSource(this.settings.theme));
    if (change.systemJump === false) this.deps.releaseJump(this.keyMap[ANYWHERE]);
    if (change.statusRing !== undefined) this.deps.applyStatusRing();
    this.deps.onSettingsChanged();
    this.applyToWindows(change);
    this.tellMain(change);
    if (QUEUE_KEYS.some((k) => k in change)) this.deps.onQueueSettingsChanged();
    if ("readCode" in change || "neverRead" in change) this.deps.onReadSettingsChanged();
  }

  /** Pushes the individual settings the main window subscribes to. */
  private tellMain(change: Partial<Settings>): void {
    if ("usageWarning" in change) this.deps.notifyMain.usageWarning(this.settings.usageWarning);
    if ("handoffAt" in change) this.deps.notifyMain.handoffAt(this.settings.handoffAt);
    if (change.workingSpinner) this.deps.notifyMain.workingSpinner(this.settings.workingSpinner);
    const look = codeLookOf(this.settings);
    if (Object.keys(look).some((k) => k in change)) this.deps.notifyMain.codeLook(look);
    if (Object.keys(vimOf(this.settings)).some((k) => k in change)) this.deps.notifyMain.vimKeys(this.vimKeys());
    if ("team" in change) this.deps.notifyMain.team(this.settings.team);
    if (Object.keys(change).some((key) => key.startsWith("coordinator"))) this.deps.notifyMain.limits();
    if ("followPulls" in change) this.deps.notifyMain.followPulls();
    if ("codeDrawings" in change) this.deps.notifyMain.codeDrawings(this.settings.codeDrawings);
    if ("phone" in change) this.deps.notifyMain.phone(this.settings.phone);
    if ("sprintLooks" in change) this.deps.notifyMain.sprintLooks(this.settings.sprintLooks);
    if ("keptItems" in change) this.deps.notifyMain.keptItems(this.settings.keptItems);
    if ("repoCheckouts" in change) this.deps.notifyMain.repoCheckouts(this.settings.repoCheckouts);
  }

  /** Applies window-wide appearance settings (text size, reduced motion, density, code font, accent). */
  private applyToWindows(change: Partial<Settings>): void {
    for (const target of this.deps.windows()) {
      if (change.textSize) target.setZoomFactor(zoomFactor(this.settings.textSize));
      if (change.reduceMotion) this.reduceMotion(target);
      if (change.density || change.codeFont || change.accent || change.textSize) this.applyLook(target);
    }
    if (change.textSize) this.deps.onZoomed(zoomFactor(this.settings.textSize));
  }

  /** Saves keys.json as Settings changed it, and tells the window at once rather than waiting for the watcher. */
  private async saveKeys(file: KeysFile): Promise<void> {
    const before = this.keyMap;
    this.bindKeys(keysIn(file, this.isMac()).keys);
    try {
      await writeKeysFile(this.keysFile(), file);
    } catch (err) {
      this.bindKeys(before);
      throw err;
    }
    this.deps.notifyMain.vimKeys(this.vimKeys());
  }

  /** Puts `keys` to use. Throws, with the keys as they were, when another app has the one for every app. */
  private bindKeys(keys: KeyMap): void {
    const [was, next] = [this.keyMap[ANYWHERE], keys[ANYWHERE]];
    if (next !== was && this.settings.systemJump) {
      if (!this.deps.holdJump(next)) {
        throw new Error(`Another app has ${keyText(next, this.isMac())}. Free it there, or pick another key`);
      }
      this.deps.releaseJump(was);
    }
    this.keyMap = keys;
    this.deps.onKeysChanged();
  }

  /** keys.json as a Settings change asks for it: a key rebound, or the defaults back; null for any other setting. */
  private async keysChange(key: unknown, value: unknown): Promise<KeysFile | null> {
    if (key === "resetKeys") return {};
    return isKeyRow(key) ? withKey(await this.keysToChange(), KEY_ROWS[key], value, this.isMac()) : null;
  }

  /**
   * What keys.json says now. Throws while your last edit of it isn't in use, since something is wrong there: a change on
   * top of it would lose the edit, or put it to use in part. Reset is meant to.
   */
  private async keysToChange(): Promise<KeysFile> {
    const first = "Fix keys.json or reset it first, so your edit there isn't lost";
    const file = await readKeysFile(this.keysFile()).catch((err: unknown) => {
      throw new Error(`${first}: ${reasonOf(err)}`);
    });
    const { keys, wrong } = keysIn(file, this.isMac());
    if (wrong.size > 0 && !sameKeys(keys, this.keyMap)) throw new Error(`${first}: ${[...wrong.values()].join(". ")}`);
    return file;
  }

  private isMac(): boolean {
    return this.deps.platform === "darwin";
  }

  /** Settings › General's Launch at login, as the system has it now. */
  private launchAtLogin(): boolean {
    return this.deps.platform === "linux" ? existsSync(this.autostartFile()) : this.deps.loginItem.get();
  }

  private async setLaunchAtLogin(value: unknown): Promise<void> {
    if (value !== "on" && value !== "off") throw new Error(`launchAtLogin must be on or off, not ${String(value)}`);
    // A development build would register the bare Electron binary, which opens no app at login.
    if (!this.deps.isPackaged) {
      throw new Error("Launch at login works only in the installed app, not a development build.");
    }
    if (this.deps.platform !== "linux") return this.deps.loginItem.set(value === "on");
    await setAutostart(this.autostartFile(), this.deps.linuxExecPath, value === "on");
  }

  /** What Settings shows; Claude Code's file is read each time, since the CLI may have changed it. */
  async snapshot(): Promise<SettingsSnapshot> {
    const claude = await readClaudeDefaults(this.claudeSettingsFile()).catch((err: unknown) => {
      this.deps.log.error("reading Claude Code's settings", err);
      return { error: err instanceof Error ? err.message : String(err) };
    });
    const { home } = this.deps;
    const tilde = (file: string) => (file.startsWith(`${home}/`) ? `~${file.slice(home.length)}` : file);
    return {
      ...this.settings,
      claude,
      file: tilde(this.settingsFile()),
      launchAtLogin: this.launchAtLogin(),
      keyMap: this.keyMap,
      keysFile: tilde(this.keysFile()),
    };
  }

  /** The model new sessions start on, by its full id: what the environment says goes before Claude Code's file. */
  private async defaultModel() {
    const [{ model }, models] = await Promise.all([
      readClaudeDefaults(this.claudeSettingsFile()),
      this.deps.claudeModels(),
    ]);
    const found = resolveModel(models, this.deps.env.ANTHROPIC_MODEL || model || "default");
    // Claude Code keeps an effort by the full id; under an alias nothing would read it.
    if (!found.id.startsWith("claude-")) throw new Error(`Claude Code doesn't say which model ${found.name} is`);
    return found;
  }

  /** The default model with the effort Claude Code keeps for it, for Settings › Sessions. */
  async defaultEffort(): Promise<DefaultEffort> {
    const { id, name, row } = await this.defaultModel();
    // A model that isn't in the list may take any: Claude Code runs it at the nearest one it has.
    const takes = row ? (row.supportedEffortLevels ?? []) : SAVED_EFFORTS;
    const level = await readEffort(this.claudeSettingsFile(), id);
    const forced = this.deps.env.CLAUDE_CODE_EFFORT_LEVEL;
    this.effortShownFor = id;
    return { model: name, level, levels: SAVED_EFFORTS.filter((e) => takes.includes(e)), ...(forced && { forced }) };
  }

  /** Saves the default model's effort where Claude Code keeps it. Call inside `inTurn`. */
  private async setDefaultEffort(value: unknown): Promise<void> {
    const level = effortOf(value);
    const { id, name } = await this.defaultModel();
    if (this.effortShownFor !== null && id !== this.effortShownFor) {
      await this.pushSettings();
      throw new Error(`The default model is ${name} now. Pick its effort again.`);
    }
    await writeClaudeDefault(this.claudeSettingsFile(), { effort: { model: modelKey(id), level } });
    this.deps.onClaudeDefaultsChanged();
  }

  /** Sends the page a fresh snapshot, for Settings. */
  async pushSettings(): Promise<void> {
    this.deps.sendSettingsChanged(await this.snapshot());
  }

  /** Title bar's light/dark switch: flips to the other theme and saves it. */
  toggleTheme(): Promise<void> {
    return this.inTurn(async () => {
      await this.saveSettings({ theme: otherTheme(this.deps.isDark()) });
      await this.pushSettings();
    });
  }

  /** Archives or restores a past session in History and returns the updated archived ids. */
  async archivePastSession(id: string, archived: boolean): Promise<string[]> {
    await this.inTurn(() => this.saveSettings(archiveChange(id, archived, this.settings)));
    return this.settings.archivedSessions;
  }

  /** A trust card's "Remember for this folder" (plan M2, S3), as the session reports it. `then` runs once it is saved. */
  rememberTrust(cwd: string, fingerprint: string, then: () => void): void {
    this.inTurn(async () => {
      await this.saveSettings({ trustedFolders: { ...this.settings.trustedFolders, [cwd]: fingerprint } });
      then();
      await this.pushSettings();
    }).catch((err: unknown) => {
      const id = this.deps.log.error(`remembering trust in ${cwd}`, err);
      this.deps.onError(
        "MoonVane could not remember this folder",
        withErrorId(
          `It trusts it this time, and asks again next time. ${err instanceof Error ? err.message : String(err)}`,
          id,
        ),
      );
    });
  }

  /** The folder a session was last started in from a work item of the same project; null before the first. */
  itemFolder(item: Pick<SessionItem, "organization" | "project">): string | null {
    const project = projectOf(item);
    return Object.hasOwn(this.settings.itemFolders, project) ? (this.settings.itemFolders[project] ?? null) : null;
  }

  /** Remembers `folder` for the next work item of the same project. A failed build's repository isn't always the item's. */
  rememberItemFolder(item: Pick<SessionItem, "organization" | "project" | "fixesBuild">, folder: string): void {
    if (item.fixesBuild || this.itemFolder(item) === folder) return;
    this.inTurn(async () => {
      await this.saveSettings({ itemFolders: { ...this.settings.itemFolders, [projectOf(item)]: folder } });
    }).catch((err: unknown) => {
      const id = this.deps.log.error(`remembering ${folder} for ${projectOf(item)}`, err);
      this.deps.onError(
        `MoonVane could not remember the folder for ${item.project}`,
        withErrorId(`It asks again next time. ${err instanceof Error ? err.message : String(err)}`, id),
      );
    });
  }

  /** Reads the default permission mode Claude Code starts a session in `cwd` with. */
  defaultMode(cwd: string): Promise<string | null> {
    return readDefaultMode(this.claudeSettingsFile(), cwd);
  }

  /** Opens `keys.json` in the system's editor, writing the current keys first if the file doesn't exist yet. */
  async openKeyMap(): Promise<void> {
    await this.inTurn(async () => {
      const { leader, hints, command } = this.keyMap;
      if (!existsSync(this.keysFile())) await writeKeysFile(this.keysFile(), { leader, hints, command });
    });
    const failed = await this.deps.openPath(this.keysFile());
    if (failed) throw new Error(`Couldn't open ${this.keysFile()}: ${failed}`);
  }

  /** Settings › Projects: one project's unreadable file shows on its own row, not in place of the list. */
  async projects(): Promise<Project[]> {
    const { listHistory, worktrees } = this.deps;
    const folders = recentFolders(await worktrees.startedIn(await listHistory()), existsSync, PROJECTS);
    return Promise.all(
      folders.map(async (f) => ({
        ...f,
        overrides: await readProjectOverrides(f.path).catch((err: unknown) => {
          this.deps.log.error(`reading ${f.path}'s Claude Code settings`, err);
          return { error: err instanceof Error ? err.message : String(err) };
        }),
        ...(inGit(f.path) && { newWorktree: this.startsInWorktree(f.path) }),
      })),
    );
  }

  /** Whether New session has New worktree picked in `folder`, by the repository it is in. */
  startsInWorktree(folder: string): boolean {
    return this.settings.newWorktreeIn.includes(repositoryIn(folder));
  }

  /**
   * Sets or removes a project's own model or mode in `.claude/settings.local.json`, or whether its repository's new
   * sessions start in a new worktree in MoonVane's own settings, then lists projects again.
   */
  async setProject(arg: unknown): Promise<Project[]> {
    const { path, key, value } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    if (key === "newWorktree") return this.setNewWorktree(path, value);
    if (key !== "model" && key !== "defaultMode") throw new Error("A project sets only its model and mode here");
    const change = claudeChangeOf(key, value);
    return this.inTurn(async () => {
      // Only a folder Claude Code worked in: the window can't name any other folder to write into.
      const project = (await this.projects()).find((p) => p.path === path);
      if (!project || !change) throw new Error(`${String(path)} is not one of your projects`);
      await writeClaudeDefault(join(project.path, ".claude", "settings.local.json"), change);
      return this.projects();
    });
  }

  private setNewWorktree(path: unknown, value: unknown): Promise<Project[]> {
    if (value !== "on" && value !== null) throw new Error("Always start in a new worktree is on, or not set");
    return this.inTurn(async () => {
      const project = (await this.projects()).find((p) => p.path === path);
      if (project?.newWorktree === undefined) throw new Error(`${String(path)} is not one of your projects in git`);
      const repository = repositoryIn(project.path);
      const others = this.settings.newWorktreeIn.filter((r) => r !== repository);
      await this.saveSettings({ newWorktreeIn: value === "on" ? [...others, repository] : others });
      return this.projects();
    });
  }

  /** Checks that `key` names a repository of your pull requests, failed builds or opened work items, or one that already has a configured local checkout. */
  checkRepoKey(key: unknown): string {
    if (typeof key !== "string" || key.trim() === "") throw new Error("A repository key must be a non-empty string");
    const known =
      Object.hasOwn(this.settings.repoCheckouts, key) ||
      inboxRepos(this.deps.repositories()).some((r) => r.key === key);
    if (!known) throw new Error(`${key} is not a repository of your pull requests, failed builds or opened work items`);
    return key;
  }

  /** Persists the local checkout folder for an Azure DevOps repository, serialized with other settings writes. */
  setRepoCheckout(key: unknown, folder: unknown): Promise<void> {
    if (typeof folder !== "string" || folder.trim() === "" || !isAbsolute(folder)) {
      return Promise.reject(new Error("A local checkout must be an absolute folder path"));
    }
    return this.inTurn(async () => {
      const checked = this.checkRepoKey(key);
      await this.saveSettings({ repoCheckouts: { ...this.settings.repoCheckouts, [checked]: folder } });
      await this.pushSettings();
    });
  }

  /**
   * Builds the Antigravity link for `path` (at `line`, or null for the top) inside the configured checkout of
   * `repoKey`. Rejects unknown repos, unconfigured checkouts, and paths escaping the checkout folder.
   */
  repoFileLink(repoKey: unknown, path: unknown, line: unknown): string {
    if (
      typeof repoKey !== "string" ||
      repoKey.trim() === "" ||
      typeof path !== "string" ||
      (line !== null && (typeof line !== "number" || !Number.isInteger(line)))
    ) {
      throw new Error("MoonVane got an open-in-editor request it can't read.");
    }
    const checkout = Object.hasOwn(this.settings.repoCheckouts, repoKey)
      ? this.settings.repoCheckouts[repoKey]
      : undefined;
    if (!checkout) {
      throw new Error("No local checkout is set for this repository. Pick one in Settings › Accounts.");
    }
    return editorLink(checkout, path, line);
  }

  /** Applies one setting change from Settings, serialized with other writes. */
  set(key: unknown, value: unknown): Promise<void> {
    const claude = claudeChangeOf(key, value);
    return this.inTurn(async () => {
      // Against the settings when its turn comes, so two quick changes don't undo each other.
      const keys = await this.keysChange(key, value);
      if (claude) {
        await writeClaudeDefault(this.claudeSettingsFile(), claude);
        this.deps.onClaudeDefaultsChanged();
      } else if (key === "effort") await this.setDefaultEffort(value);
      else if (key === "launchAtLogin") await this.setLaunchAtLogin(value);
      else if (keys) await this.saveKeys(keys);
      else if (key === "neverRead") {
        await this.saveSettings(neverReadChange(value, this.deps.repositories(), this.settings.neverRead));
      } else {
        const change = changeOf(key, value, this.settings);
        // A zoom key held down goes on at the end of the range, where there is nothing to save.
        if (key === "zoom" && change.textSize === this.settings.textSize) return;
        await this.saveSettings(change);
      }
      await this.pushSettings();
    });
  }
}

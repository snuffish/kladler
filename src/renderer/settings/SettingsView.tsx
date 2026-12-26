// Settings (plan M2, SE2): its sections in the sidebar's place, with one search over every row, and the chosen section's
// rows in the rest of the window. Saved as you change; there is no Apply.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { ageOf } from "../clock.js";
import "./settings.css";
import type { RuleList } from "../../main/settings/claude-settings.js";
import type { DefaultEffort, PhoneBridge, Project, SettingKey, SettingsSnapshot } from "../../shared/ipc.js";
import { isKeyRow, KEY_ROWS } from "../../shared/key-map.js";
import { codeLookOf } from "../../shared/settings.js";
import { SWITCHES, type Switch } from "../../shared/switches.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark, type Spinner } from "../../ui/components/Spark.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { useFindField } from "../find/find-key.js";
import { fuzzyMatches } from "../fuzzy.js";
import { typing } from "../keys.js";
import { findShortcuts, type ShortcutGroup, shortcutGroups } from "../shortcuts/shortcut-groups.js";
import { shortPath } from "../window/sessions.js";
import { AccentSwatches } from "./AccentSwatches.js";
import { HowItIsSent, LocalCheckouts, type OptOut } from "./Accounts.js";
import { CodePreview } from "./CodePreview.js";
import { PhoneSettings } from "./Phone.js";
import type { SettingsAt } from "./place.js";
import { ON_OFF, type Row, SECTIONS, type Section, sectionsOn } from "./sections.js";
import { TextSizeControl } from "./TextSizeControl.js";

const RULE_GROUPS: { list: RuleList; title: string; empty: string }[] = [
  { list: "allow", title: "Allowed without asking", empty: "No tool runs without asking." },
  { list: "ask", title: "Always ask", empty: "No rule asks every time." },
  { list: "deny", title: "Never allowed", empty: "No tool is refused by a rule." },
];

const CLAUDE_FILE = "~/.claude/settings.json";

/** Advanced's actions: each one a button that does something now, not a setting. */
type Action = "revealLogs" | "copyDiagnostics" | "openKeyMap" | "resetKeyMap";
const ACTIONS: { action: Action; label: string; note: string; button: string }[] = [
  {
    action: "revealLogs",
    label: "Logs",
    note: "MoonVane's log and each session's, in your file manager. An error's id points into them.",
    button: "Reveal logs",
  },
  {
    action: "copyDiagnostics",
    label: "Diagnostics",
    note: "Versions, the sessions and how they ended, and the end of the log, on the clipboard for a bug report.",
    button: "Copy diagnostics",
  },
];

const actionsFor = (query: string) => ACTIONS.filter((a) => fuzzyMatches(query, `${a.label} ${a.note} ${a.button}`));

/** Where a section's changes go: Claude Code's file or MoonVane's settings.json. */
function savedWhere(s: Section, file: string): string {
  if (s.claude) return `Saved to Claude Code's ${CLAUDE_FILE}`;
  return `Saved as you change · ${file}`;
}

/** Each section's mark in the list, a 16px line drawing as the canvas's Settings boards draw them. */
const ICONS: Record<string, ReactNode> = {
  general: (
    <>
      <circle cx="8" cy="8" r="2.5" />
      <circle cx="8" cy="8" r="5.5" strokeDasharray="2 1.5" />
    </>
  ),
  appearance: (
    <>
      <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  code: <path d="M5 4 1.5 8 5 12M11 4l3.5 4L11 12M9 3 7 13" />,
  sessions: <path d="M8 2c.5 3.5 1.5 4.5 5 6-3.5 1.5-4.5 2.5-5 6-.5-3.5-1.5-4.5-5-6 3.5-1.5 4.5-2.5 5-6z" />,
  "needs-you": <circle cx="8" cy="8" r="5.5" />,
  permissions: <path d="M8 1.8l5 2v4c0 3-2.2 5.2-5 6.4C5.2 13 3 10.8 3 7.8v-4z" />,
  phone: (
    <>
      <rect x="4.5" y="1.5" width="7" height="13" rx="1.5" />
      <path d="M7 12.25h2" />
    </>
  ),
  accounts: (
    <>
      <circle cx="8" cy="5.5" r="2.5" />
      <path d="M3 13.5c.8-2.6 2.7-4 5-4s4.2 1.4 5 4" />
    </>
  ),
  projects: <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />,
  keyboard: (
    <>
      <rect x="1.5" y="4.5" width="13" height="7" rx="1.5" />
      <path d="M4 7h1M7 7h1M10 7h2M5 9.5h6" />
    </>
  ),
  vim: <path d="M3.5 3.5l4.5 9 4.5-9" />,
  advanced: (
    <>
      <circle cx="4" cy="8" r=".8" />
      <circle cx="8" cy="8" r=".8" />
      <circle cx="12" cy="8" r=".8" />
    </>
  ),
};

const isSwitch = (key: SettingKey): key is Switch => SWITCHES.some((s) => s === key);

/** Rows drawn with their own control, as the board does, not the segmented one. */
const OWN_CONTROLS: SettingKey[] = ["dockIcon", "textSize", "accent", "leaderKey", "hintKey", "commandKey"];

/** RadioGroup values are strings, so "not set" is the empty string there. */
const NOT_SET = "";

/** Rows whose value is the setting's own text. */
const AS_IS = [
  "theme",
  "dockIcon",
  "workingSpinner",
  "density",
  "codeFont",
  "diffLayout",
  "accent",
  "reduceMotion",
  "dockBounce",
  "openAt",
  "queueOrder",
  "phaseEnd",
  "sound",
  "quietHours",
  "hintLetters",
  "leaveField",
  "hlPanes",
] as const;
const isAsIs = (key: SettingKey): key is (typeof AS_IS)[number] => AS_IS.some((k) => k === key);
/** Settings the rows pick as text but the file keeps as numbers. */
const AS_TEXT = [
  "textSize",
  "codeSize",
  "tabWidth",
  "handoffAt",
  "coordinatorSessions",
  "coordinatorTurns",
  "coordinatorDollars",
  "coordinatorShare",
] as const;
const isAsText = (key: SettingKey): key is (typeof AS_TEXT)[number] => AS_TEXT.some((k) => k === key);

/** A number a row offers Off for: 0 is Off. */
const offAtZero = (n: number) => (n === 0 ? "off" : String(n));

/** A row's value, why it can't be read, or what stands there while there is none to pick. */
type Current = { value: string | null } | { error: string } | { says: string };

/** The default model's effort, why it can't be read, or null while main asks Claude Code. */
type Effort = DefaultEffort | { error: string } | null;

function effortValue(effort: Effort): Current {
  if (effort === null) return { says: "Asking Claude Code which model that is today…" };
  if ("error" in effort) return { error: `Can't read the default model's effort: ${effort.error}` };
  if (effort.forced) return { says: `CLAUDE_CODE_EFFORT_LEVEL sets it to ${effort.forced} for every session.` };
  return effort.levels.length === 0 ? { says: `${effort.model} takes no effort.` } : { value: effort.level };
}

/** The Effort row with the efforts the default model takes, and that model's name. */
function effortRow(row: Row, effort: Effort): Row {
  if (row.key !== "effort" || effort === null || "error" in effort) return row;
  const options = row.options.filter(({ value }) => value === null || effort.levels.some((l) => l === value));
  return {
    ...row,
    note: `How hard ${effort.model} thinks before it answers. Claude Code keeps it for each model.`,
    options,
  };
}

function rowValue(settings: SettingsSnapshot, key: SettingKey, effort: Effort): Current {
  if (isAsIs(key)) return { value: settings[key] };
  if (isAsText(key)) return { value: String(settings[key]) };
  if (key === "launchAtLogin") return { value: settings.launchAtLogin ? "on" : "off" };
  if (isSwitch(key)) return { value: settings[key] ? "on" : "off" };
  if (key === "usageWarning") return { value: settings.usageWarning === null ? "off" : String(settings.usageWarning) };
  if (key === "undoWindow") return { value: offAtZero(settings.undoWindow) };
  if (key === "leaderPause") return { value: offAtZero(settings.leaderPause) };
  if (isKeyRow(key)) return { value: settings.keyMap[KEY_ROWS[key]] };
  return claudeValue(settings.claude, key, effort);
}

function claudeValue(
  claude: SettingsSnapshot["claude"],
  key: "model" | "defaultMode" | "effort",
  effort: Effort,
): Current {
  if ("error" in claude) return { error: `Can't read Claude Code's settings: ${claude.error}` };
  return key === "effort" ? effortValue(effort) : { value: claude[key] };
}

/** What a search finds Phone's steps by, since they aren't Settings rows. */
const PHONE_WORDS = "phone iphone ios tailscale pair pairing code qr home screen paired phones remove";

/** What a search finds Your key map by, since it isn't a Settings row. */
const KEY_MAP_WORDS = "your key map remap keys keys.json open reset to defaults";

/** What a search finds Accounts by, since its rows aren't Settings rows. */
const ACCOUNT_WORDS =
  "accounts claude oauth setup-token subscription token keychain azure devops sign in personal access token azure cli organizations where it goes terms local checkouts repository folder antigravity your team sprint follow";

/** Replaces ⌘ with Ctrl in row notes off macOS, so Settings never shows Mac glyphs on Linux or Windows. */
const noteText = (note: string, mac: boolean) => (mac ? note : note.replaceAll("⌘", "Ctrl"));

const matches = (row: Row, query: string, mac: boolean) =>
  fuzzyMatches(query, `${row.label} ${noteText(row.note, mac)} ${row.options.map((o) => o.label).join(" ")}`);

type ProjectKey = "model" | "defaultMode";

type SetProject<R> = (path: string, key: ProjectKey | "newWorktree", value: string | null) => R;

/** The Sessions rows for a project: "not set" there leaves the choice to the shared file or your defaults. */
const PROJECT_ROWS: (Row & { key: ProjectKey })[] = (["model", "defaultMode"] as const).map((key) => {
  const row = SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.rows)).find((r) => r.key === key);
  if (!row) throw new Error(`Sessions has no ${key} row`);
  // A project's rows save to its own .claude/settings.local.json, so they carry no ~/.claude chip.
  const { claude: _, ...shared } = row;
  return {
    ...shared,
    key,
    note: key === "model" ? "Its sessions start with this model." : "Its sessions start in this mode.",
    options: row.options.map((o) => (o.value === null ? { value: null, label: "Not set" } : o)),
  };
});

/** The projects, or why they can't be listed; null while main reads them. */
type Projects = Project[] | { error: string } | null;

/** Projects whose name or path match a search: all of them without one. */
const projectsFor = (projects: Projects, query: string): Projects =>
  projects && !("error" in projects) ? projects.filter((p) => fuzzyMatches(query, `${p.name} ${p.path}`)) : projects;

const anyProject = (projects: Projects) => Array.isArray(projects) && projects.length > 0;

type Props = {
  settings: SettingsSnapshot;
  effort: Effort;
  onChange: (key: SettingKey, value: string | null) => Promise<void>;
  onRemoveRule: (list: RuleList, rule: string) => Promise<void>;
  onForgetFolder: (cwd: string) => Promise<void>;
  onAction: (action: Action) => Promise<void>;
  /** Forgets what you have tried, as the Tour marks it. */
  onForgetTour: () => Promise<void>;
  /** Settings › Accounts, which asks main itself. */
  accounts: ReactNode;
  /** Settings › Phone, which asks main itself. */
  phone: PhoneBridge;
  /** Accounts' Per-repo opt out. */
  optOut: OptOut;
  projects: Projects;
  /** Sets or, with null, removes a project's own model or mode. */
  onSetProject: SetProject<Promise<void>>;
  /** Opens the system's About panel for MoonVane. */
  onAbout: () => Promise<void>;
  mac: boolean;
  at: SettingsAt;
  onAt: (change: (was: SettingsAt) => SettingsAt) => void;
  /** Back to the view Settings was opened from: the button over the sections, and Esc outside a field. */
  onBack: () => void;
};

/** The rules shown for a search: all of them without one. */
function rulesFor(settings: SettingsSnapshot, query: string): Record<RuleList, string[]> | { error: string } {
  if ("error" in settings.claude) return settings.claude;
  const { rules } = settings.claude;
  const keep = (list: string[]) => list.filter((r) => fuzzyMatches(query, r));
  return query ? { allow: keep(rules.allow), ask: keep(rules.ask), deny: keep(rules.deny) } : rules;
}

/** Folders the trust card remembered, A to Z, that match a search. */
const foldersFor = (settings: SettingsSnapshot, query: string) =>
  Object.keys(settings.trustedFolders)
    .filter((cwd) => fuzzyMatches(query, cwd))
    .sort();

const anyRule = (rules: Record<RuleList, string[]> | { error: string }) =>
  !("error" in rules) && (rules.allow.length > 0 || rules.ask.length > 0 || rules.deny.length > 0);

export function SettingsView({
  settings,
  effort,
  onChange,
  onRemoveRule,
  onForgetFolder,
  onAction,
  onForgetTour,
  accounts,
  phone,
  optOut,
  projects,
  onSetProject,
  onAbout,
  mac,
  at: { section: shown, query },
  onAt,
  onBack,
}: Props) {
  const chips = useKeys(mac);
  const [error, setError] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  useFindField(search);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target) || layerOpen())
        return;
      e.preventDefault();
      search.current?.focus();
      search.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.repeat || layerOpen() || typing(e.target)) return;
      e.preventDefault();
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  const q = query.trim().toLowerCase();
  const keys = shortcutGroups(mac, settings.keyMap);
  const matchesAccounts = !q || fuzzyMatches(q, ACCOUNT_WORDS);
  const matchesPhone = !q || fuzzyMatches(q, PHONE_WORDS);
  // Searching looks through every section; otherwise only the chosen one shows.
  const sections = q
    ? sectionsOn(mac)
        .map((s) => ({
          ...s,
          groups: s.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => matches(r, q, mac)) })),
        }))
        .map((s) => ({ ...s, groups: s.groups.filter((g) => g.rows.length > 0) }))
        .filter(
          (s) =>
            s.groups.length > 0 ||
            (s.rules && (anyRule(rulesFor(settings, q)) || foldersFor(settings, q).length > 0)) ||
            (s.keys && findShortcuts(keys, q).length > 0) ||
            (s.advanced && actionsFor(q).length > 0) ||
            (s.accounts && matchesAccounts) ||
            (s.phone && matchesPhone) ||
            (s.projects && anyProject(projectsFor(projects, q))) ||
            (s.keyMap && fuzzyMatches(q, KEY_MAP_WORDS)),
        )
    : sectionsOn(mac).filter((s) => s.id === shown);

  /** Shows why `work` failed; resolves true once it succeeded. */
  const shownError = useCallback((work: Promise<void>): Promise<boolean> => {
    setError(null);
    return work.then(
      () => true,
      (err: unknown) => {
        setError(errorText(err));
        return false;
      },
    );
  }, []);
  const reportError = useCallback((work: Promise<void>) => void shownError(work), [shownError]);
  const change = (key: SettingKey, value: string) => shownError(onChange(key, value === NOT_SET ? null : value));

  return (
    <div className="kd-settings">
      <nav className="kd-settings-nav" aria-label="Settings sections" data-nav-list=".kd-settings-section">
        <Button variant="secondary" kbd="Esc" onClick={onBack}>
          Back to your sessions
        </Button>
        <div className="kd-settings-search">
          <input
            aria-label="Search settings"
            ref={search}
            type="search"
            placeholder="Search settings"
            data-view-focus={q ? true : undefined}
            value={query}
            onChange={(e) => {
              const { value } = e.target;
              onAt((was) => ({ ...was, query: value }));
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              if (query !== "") onAt((was) => ({ ...was, query: "" }));
              else e.currentTarget.blur();
            }}
          />
          <Kbd keys={chips("window.find")} />
        </div>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className="kd-settings-section"
            aria-current={!q && s.id === shown ? "page" : undefined}
            data-view-focus={(!q && s.id === shown) || undefined}
            onClick={() => onAt(() => ({ section: s.id, query: "" }))}
          >
            <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" className="kd-settings-icon">
              {ICONS[s.id]}
            </svg>
            {s.title}
          </button>
        ))}
        <button type="button" className="kd-settings-about" onClick={() => void shownError(onAbout())}>
          <Spark size={16} />
          MoonVane · About
        </button>
      </nav>
      <div className="kd-settings-main">
        {error && (
          <p className="kd-settings-error" role="alert">
            {error}
          </p>
        )}
        {sections.length === 0 && <p className="kd-settings-note">No setting matches “{query.trim()}”.</p>}
        {sections.map((s) => (
          <section key={s.id} className="kd-settings-page" aria-labelledby={`kd-settings-${s.id}`}>
            <header className="kd-settings-head">
              <h1 id={`kd-settings-${s.id}`}>{s.title}</h1>
              {!s.advanced && !s.projects && <span className="kd-settings-saved">{savedWhere(s, settings.file)}</span>}
            </header>
            {s.accounts && matchesAccounts && accounts}
            {/* A search is for a row, so it leaves the preview out. */}
            {s.code && !q && <CodePreview look={codeLookOf(settings)} />}
            {s.groups.map((g) => (
              <div key={g.title} className="kd-settings-group">
                <h2 className="kd-settings-caps">{g.title}</h2>
                <div className="kd-settings-rows">
                  {g.rows.map((r) => (
                    <SettingRow
                      key={r.key}
                      row={effortRow(r, effort)}
                      current={rowValue(settings, r.key, effort)}
                      mac={mac}
                      onPick={change}
                    />
                  ))}
                  {g.forget && settings.tourMarks && <ForgetTour onForget={() => shownError(onForgetTour())} />}
                </div>
              </div>
            ))}
            {s.phone && matchesPhone && <PhoneSettings bridge={phone} shownError={reportError} />}
            {s.rules && (
              <Rules
                rules={rulesFor(settings, q)}
                searching={q !== ""}
                onRemove={(list, rule) => shownError(onRemoveRule(list, rule))}
              />
            )}
            {s.rules && (!q || foldersFor(settings, q).length > 0) && (
              <TrustedFolders folders={foldersFor(settings, q)} onForget={(cwd) => shownError(onForgetFolder(cwd))} />
            )}
            {s.keys && <Shortcuts groups={findShortcuts(keys, q)} />}
            {s.advanced && <Actions actions={actionsFor(q)} run={(a) => shownError(onAction(a))} />}
            {s.accounts && matchesAccounts && (
              <>
                <LocalCheckouts repoCheckouts={settings.repoCheckouts} optOut={optOut} shownError={reportError} />
                <HowItIsSent neverRead={settings.neverRead} optOut={optOut} shownError={reportError} />
              </>
            )}
            {s.keyMap && (!q || fuzzyMatches(q, KEY_MAP_WORDS)) && (
              <KeyMapFile file={settings.keysFile} run={(a) => shownError(onAction(a))} />
            )}
            {s.projects && (
              <ProjectList
                mac={mac}
                projects={projectsFor(projects, q)}
                onSet={(path, key, value) => shownError(onSetProject(path, key, value))}
              />
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function SettingRow({
  row,
  current,
  mac = true,
  onPick,
  labelId = `kd-row-${row.key}`,
}: {
  row: Row;
  current: Current;
  mac?: boolean;
  onPick: (key: SettingKey, value: string) => void;
  /** Unique on the page: a project's rows repeat the Sessions rows' keys. */
  labelId?: string;
}) {
  const value = "value" in current ? current.value : null;
  // A value set outside MoonVane, which it doesn't offer (a full model id, bypassPermissions): shown, not picked.
  const other = value !== null && !OWN_CONTROLS.includes(row.key) && !row.options.some((o) => o.value === value);
  return (
    <div className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label" id={labelId}>
          {row.label}
          {row.claude && (
            <span className="kd-settings-feature" aria-hidden="true">
              ~/.claude
            </span>
          )}
        </span>
        <span className="kd-settings-note">{noteText(row.note, mac)}</span>
        {other && <span className="kd-settings-note">Set to “{value}” outside MoonVane. A pick here replaces it.</span>}
        {"says" in current && <span className="kd-settings-note">{current.says}</span>}
        {"error" in current && <span className="kd-settings-note kd-settings-error">{current.error}</span>}
      </div>
      {"value" in current && <RowControl row={row} value={value} other={other} labelId={labelId} onPick={onPick} />}
    </div>
  );
}

/** A row the board draws as a menu, not a segmented pick. */
const MENUS: SettingKey[] = ["leaderPause"];

/** A row's control: a switch for on or off, the board's tiles or menu where it draws one, else a segmented pick. */
function RowControl({
  row,
  value,
  other,
  labelId,
  onPick,
}: {
  row: Row;
  value: string | null;
  other: boolean;
  labelId: string;
  onPick: (key: SettingKey, value: string) => void;
}) {
  if (row.options === ON_OFF) {
    return (
      <button
        type="button"
        role="switch"
        className="kd-switch"
        aria-labelledby={labelId}
        aria-checked={value === "on"}
        onClick={() => onPick(row.key, value === "on" ? "off" : "on")}
      />
    );
  }
  if (row.key === "textSize") {
    return <TextSizeControl labelId={labelId} value={value ?? "default"} onPick={(v) => onPick(row.key, v)} />;
  }
  if (row.key === "accent") {
    return <AccentSwatches labelId={labelId} value={value} onPick={(v) => onPick(row.key, v)} />;
  }
  if (row.key === "dockIcon") {
    return (
      <RadioGroup
        className="kd-dock-tiles"
        aria-labelledby={labelId}
        value={value}
        onValueChange={(v) => onPick(row.key, String(v))}
      >
        {row.options.map((o) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={o.value} className="kd-dock-tile">
            <Radio value={o.value ?? NOT_SET} className="kd-sr-only" />
            {/* Each tile draws the icon in its own theme; Auto's follows the one showing. */}
            <span className="kd-dock-face" data-theme={o.value === "auto" ? undefined : (o.value ?? undefined)}>
              <Spark size={34} />
            </span>
            {o.label}
          </label>
        ))}
      </RadioGroup>
    );
  }
  if (row.key === "workingSpinner") {
    return (
      <span className="kd-settings-spinner">
        {/* The pick, running beside its menu. */}
        <Spark size={16} spinner={spinnerOf(value)} />
        <span className="kd-select">
          <select
            className="kd-settings-pick"
            aria-labelledby={labelId}
            value={value ?? ""}
            onChange={(e) => onPick(row.key, e.target.value)}
          >
            {row.options.map((o) => (
              <option key={o.value} value={o.value ?? ""}>
                {o.label}
              </option>
            ))}
          </select>
        </span>
      </span>
    );
  }
  if (isKeyRow(row.key)) {
    return <KeyControl label={row.label} value={value ?? ""} onPick={(v) => onPick(row.key, v)} />;
  }
  if (MENUS.includes(row.key)) {
    return (
      <span className="kd-select">
        <select
          className="kd-settings-pick"
          aria-labelledby={labelId}
          value={value ?? ""}
          onChange={(e) => onPick(row.key, e.target.value)}
        >
          {row.options.map((o) => (
            <option key={o.value} value={o.value ?? ""}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    );
  }
  return (
    <RadioGroup
      className="kd-segmented"
      aria-labelledby={labelId}
      value={other ? null : (value ?? NOT_SET)}
      onValueChange={(v) => onPick(row.key, String(v))}
    >
      {row.options.map((o) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
        <label key={o.value ?? NOT_SET} className="kd-segment">
          <Radio value={o.value ?? NOT_SET} className="kd-sr-only" />
          {o.label}
        </label>
      ))}
    </RadioGroup>
  );
}

function Rules({
  rules,
  searching,
  onRemove,
}: {
  rules: Record<RuleList, string[]> | { error: string };
  searching: boolean;
  onRemove: (list: RuleList, rule: string) => void;
}) {
  if ("error" in rules) {
    return <p className="kd-settings-note kd-settings-error">Can't read Claude Code's settings: {rules.error}</p>;
  }
  return RULE_GROUPS.filter((g) => !searching || rules[g.list].length > 0).map((g) => (
    <div key={g.list} className="kd-settings-group">
      <h2 className="kd-settings-caps">{g.title}</h2>
      <div className="kd-settings-rows">
        {rules[g.list].length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">{g.empty}</span>
          </div>
        )}
        {rules[g.list].map((rule) => (
          <div key={rule} className="kd-settings-row">
            <code className="kd-settings-rule">{rule}</code>
            <Button variant="secondary" aria-label={`Remove ${rule}`} onClick={() => onRemove(g.list, rule)}>
              Remove
            </Button>
          </div>
        ))}
      </div>
    </div>
  ));
}

function TrustedFolders({ folders, onForget }: { folders: string[]; onForget: (cwd: string) => void }) {
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Trusted folders</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <span className="kd-settings-note">
            Kept by MoonVane. A session in one of these loads its project settings without asking, until they change.
          </span>
        </div>
        {folders.length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">No folder is remembered. The trust card can remember one.</span>
          </div>
        )}
        {folders.map((cwd) => (
          <div key={cwd} className="kd-settings-row">
            <code className="kd-settings-rule">{cwd}</code>
            <Button variant="secondary" aria-label={`Forget ${cwd}`} onClick={() => onForget(cwd)}>
              Forget
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** An option's label in the Sessions rows, for a value a project sets; a value MoonVane doesn't offer shows as is. */
function optionLabel(key: "model" | "defaultMode", value: string): string {
  const row = SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.rows)).find((r) => r.key === key);
  return row?.options.find((o) => o.value === value)?.label ?? value;
}

function Overrides({ overrides }: { overrides: Project["overrides"] }) {
  if ("error" in overrides) {
    return <span className="kd-settings-note kd-settings-error">Can't read its settings: {overrides.error}</span>;
  }
  const set = (["model", "defaultMode"] as const).flatMap((key) => {
    const o = overrides[key];
    return o ? [{ key, ...o }] : [];
  });
  if (set.length === 0) return <span className="kd-settings-note">Uses your defaults</span>;
  return set.map((o) => (
    <span key={o.key} className="kd-settings-note">
      {optionLabel(o.key, o.value)} in <code className="kd-settings-file">{`.claude/${o.file}`}</code>
    </span>
  ));
}

function usedText(ms: number): string {
  const age = ageOf(Math.max(0, ms));
  return age === "now" ? "used just now" : `used ${age} ago`;
}

function ProjectList({ mac, projects, onSet }: { mac: boolean; projects: Projects; onSet: SetProject<void> }) {
  const [open, setOpen] = useState<string | null>(null);
  const now = Date.now();
  if (projects === null) return <p className="kd-settings-note">Reading your projects…</p>;
  if ("error" in projects) {
    return <p className="kd-settings-note kd-settings-error">Can't list your projects: {projects.error}</p>;
  }
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Projects · {projects.length}</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <span className="kd-settings-note">
            The folders Claude Code worked in. A model or mode a project sets for itself wins over your defaults in its
            sessions.
          </span>
        </div>
        {projects.length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">No project yet. A session's folder shows here once it starts.</span>
          </div>
        )}
        {projects.map((p) => (
          <div key={p.path} className="kd-settings-project">
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">{p.name}</span>
                <span className="kd-settings-note">
                  {shortPath(p.path)} · {usedText(now - p.lastUsed)}
                </span>
              </div>
              <div className="kd-settings-overrides">
                <Overrides overrides={p.overrides} />
                {p.newWorktree && <span className="kd-settings-note">Starts in a new worktree</span>}
              </div>
              {(!("error" in p.overrides) || p.newWorktree !== undefined) && (
                <Button
                  variant="secondary"
                  aria-label={`${open === p.path ? "Done with" : "Change"} ${p.name}`}
                  aria-expanded={open === p.path}
                  onClick={() => setOpen(open === p.path ? null : p.path)}
                >
                  {open === p.path ? "Done" : "Change"}
                </Button>
              )}
            </div>
            {open === p.path && (!("error" in p.overrides) || p.newWorktree !== undefined) && (
              <ProjectRows mac={mac} project={p} overrides={p.overrides} onSet={onSet} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A project's own model and mode, as its local file sets them, the only file in it that MoonVane writes; and whether its
 * sessions start in a new worktree, which MoonVane keeps itself (board WT-setting).
 */
function ProjectRows({
  mac,
  project,
  overrides,
  onSet,
}: {
  mac: boolean;
  project: Project;
  overrides: Project["overrides"];
  onSet: SetProject<void>;
}) {
  const chips = useKeys(mac);
  const worktreeId = `kd-project-${project.path}-newWorktree`;
  const hasOverrides = !("error" in overrides);
  const local = (key: ProjectKey) => {
    if ("error" in overrides) return null;
    const o = overrides[key];
    return o?.file === "settings.local.json" ? o.value : null;
  };
  return (
    <>
      {hasOverrides &&
        PROJECT_ROWS.map((row) => (
          <SettingRow
            key={row.key}
            row={row}
            labelId={`kd-project-${project.path}-${row.key}`}
            current={{ value: local(row.key) }}
            onPick={(_, value) => onSet(project.path, row.key, value === NOT_SET ? null : value)}
          />
        ))}
      {project.newWorktree !== undefined && (
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label" id={worktreeId}>
              Always start in a new worktree
            </span>
            <span className="kd-settings-note">
              A new session in {project.name} gets a folder and a branch of its own. New worktree (
              {chips("home.worktree")}) on New session turns it off for one.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            className="kd-switch"
            aria-labelledby={worktreeId}
            aria-checked={project.newWorktree}
            onClick={() => onSet(project.path, "newWorktree", project.newWorktree ? null : "on")}
          />
        </div>
      )}
      <div className="kd-settings-row">
        <span className="kd-settings-note">
          {hasOverrides
            ? "Model and mode are saved to "
            : "Model and mode are unavailable until the project's settings file parses. "}
          {hasOverrides && (
            <>
              <code className="kd-settings-file">.claude/settings.local.json</code> in the project, which stays on this
              computer. Not set leaves them to the project's shared settings, then your defaults.
            </>
          )}
          {project.newWorktree !== undefined && " MoonVane keeps the worktree choice itself, for the whole repository."}
        </span>
      </div>
    </>
  );
}

function Shortcuts({ groups }: { groups: ShortcutGroup[] }) {
  const sections = groups
    .flatMap(({ title, rows, sub }) =>
      sub
        ? [
            { title, rows: rows.slice(0, sub.from) },
            { title: `${title}, ${sub.title}`, rows: rows.slice(sub.from) },
          ]
        : [{ title, rows }],
    )
    .filter((g) => g.rows.length > 0);
  return (
    <>
      {sections.map((g) => (
        <div key={g.title} className="kd-settings-group">
          <h2 className="kd-settings-caps">{g.title}</h2>
          <dl className="kd-settings-rows" aria-label={g.title}>
            {g.rows.map((r) => (
              <div key={`${r.keys} ${r.name}`} className="kd-settings-row">
                <dt className="kd-settings-keyname">{r.name}</dt>
                <dd className="kd-settings-key">
                  <Kbd keys={r.keys} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </>
  );
}

function Actions({ actions, run }: { actions: typeof ACTIONS; run: (action: Action) => Promise<boolean> }) {
  // The clipboard shows nothing by itself, so a copy says it worked.
  const [copied, setCopied] = useState(false);
  if (actions.length === 0) return null;
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Troubleshooting</h2>
      <div className="kd-settings-rows">
        {actions.map((a) => (
          <div key={a.action} className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">{a.label}</span>
              <span className="kd-settings-note">{a.note}</span>
              {copied && a.action === "copyDiagnostics" && (
                <span className="kd-settings-note" role="status">
                  Copied to the clipboard.
                </span>
              )}
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                setCopied(false);
                void run(a.action).then((ok) => setCopied(ok && a.action === "copyDiagnostics"));
              }}
            >
              {a.button}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The pick's own spinner for its preview, so it shows the one picked whatever the root says. */
function spinnerOf(value: string | null): Spinner {
  const known = (["turn", "twinkle", "arc", "orbit"] as const).find((s) => s === value);
  return known ?? "none";
}

/** Keys Change leaves alone: modifiers on their way to a key, and Tab, which moves on and cancels. */
const PASSED = ["Shift", "Meta", "Control", "Alt", "Tab"];

/**
 * A key the key map binds, in a chip, and Change: focus moves to the chip, the next key pressed there becomes the
 * key, and Esc, Cancel or moving away keeps the one there. A key with ⌘, Ctrl or ⌥ is a shortcut, not a key to bind.
 * Main refuses a key that something else holds, and Settings shows why.
 */
function KeyControl({ label, value, onPick }: { label: string; value: string; onPick: (key: string) => void }) {
  const [listening, setListening] = useState(false);
  const chip = useRef<HTMLInputElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (listening) chip.current?.focus();
  }, [listening]);
  const onKey = (e: ReactKeyboardEvent) => {
    if (PASSED.includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    setListening(false);
    change.current?.focus();
    if (e.key !== "Escape") onPick(e.key === " " ? "Space" : e.key);
  };
  return (
    <span className="kd-settings-rebind">
      {listening ? (
        <input
          ref={chip}
          readOnly
          className="kd-settings-bound"
          aria-label={`Press the new ${label.toLowerCase()}, or Esc to keep ${value}`}
          value="Press a key"
          onKeyDown={onKey}
          onBlur={() => setListening(false)}
        />
      ) : (
        <span className="kd-settings-bound">{value}</span>
      )}
      <button
        ref={change}
        type="button"
        className="kd-settings-change"
        aria-label={listening ? `Keep the ${label.toLowerCase()}` : `Change ${label.toLowerCase()}`}
        // While listening, a press here mustn't take focus from the chip first, or its blur would end it twice.
        onPointerDown={(e) => listening && e.preventDefault()}
        onClick={() => setListening((l) => !l)}
      >
        {listening ? "Cancel" : "Change"}
      </button>
    </span>
  );
}

/** Forget, under the switch for the Tour's marks. */
function ForgetTour({ onForget }: { onForget: () => Promise<boolean> }) {
  const [forgotten, setForgotten] = useState(false);
  return (
    <div className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label">What you have tried</span>
        <span className="kd-settings-note" role="status">
          {forgotten
            ? "Forgotten. Every feature counts as not tried again."
            : "Forget it, and every feature counts as not tried again."}
        </span>
      </div>
      <span className="kd-settings-buttons">
        <Button variant="secondary" onClick={() => void onForget().then(setForgotten)}>
          Forget
        </Button>
      </span>
    </div>
  );
}

/** Your key map: where keys.json is, Open to edit it, and Reset to defaults. */
function KeyMapFile({ file, run }: { file: string; run: (action: Action) => Promise<boolean> }) {
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Your key map</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label">Remap keys</span>
            <span className="kd-settings-note">
              <span className="kd-settings-file">{file}</span> · read again when you save it
            </span>
          </div>
          <span className="kd-settings-buttons">
            <Button variant="secondary" onClick={() => void run("openKeyMap")}>
              Open
            </Button>
            <Button variant="secondary" onClick={() => void run("resetKeyMap")}>
              Reset to defaults
            </Button>
          </span>
        </div>
      </div>
    </div>
  );
}

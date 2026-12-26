// The Tour (plan TR3, boards TR-*): every feature in groups in the sidebar's place, and the picked feature's page in the
// rest of the window: what it does, where to find it, and a button to where it is.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { KeyMap } from "../../shared/key-map.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { isKey, useKeys } from "../bound-keys.js";
import { typing } from "../keys.js";
import { Example } from "./Example.js";
import type { Demonstration } from "./features/demonstration.js";
import { type Feature, type FeatureGroup, written } from "./features/feature.js";
import { FEATURE_GROUPS } from "./features/index.js";
import { detailOf, findFeatures } from "./find-features.js";
import { type Mark, markOf, onlyShown, type Show, useMarks } from "./marks.js";
import { type PlaceActs, placeAt } from "./open-place.js";
import type { TourAt } from "./place.js";
import { usePlay } from "./play.js";
import "./tour.css";

const FEATURES = FEATURE_GROUPS.flatMap((group) => group.features.map((feature) => ({ feature, group })));

const SHOWS: { show: Show; label: string; none: string }[] = [
  { show: "all", label: "All", none: "" },
  { show: "untried", label: "Not tried", none: "You have tried every feature." },
  { show: "new", label: "New", none: "Nothing is new since you last closed the Tour." },
];

/** Why the list is empty. `hidden`: the search finds some that the switch leaves out. */
function noneOf(query: string, show: Show, hidden: boolean): string | undefined {
  const { label, none } = SHOWS.find((s) => s.show === show) ?? {};
  if (!query) return none;
  return hidden ? `No feature matches “${query}” under ${label}.` : `No feature matches “${query}”.`;
}

/** The feature shown: the one asked for, else the list's first. */
function pickedIn(id: string | null): { feature: Feature; group: FeatureGroup } {
  const picked = FEATURES.find((f) => f.feature.id === id) ?? FEATURES[0];
  if (!picked) throw new Error("The Tour has no features");
  return picked;
}

type Props = {
  at: TourAt;
  onAt: (change: (was: TourAt) => TourAt) => void;
  /** Back to the view the Tour was opened from: the button over the list, and Esc outside a field. */
  onBack: () => void;
  /** Names the shown feature, for the title bar. */
  onShown: (name: string) => void;
  /** The leader, hint and command line keys as they are bound. */
  keys: KeyMap;
  acts: PlaceActs;
  mac: boolean;
};

/** Whether a key is pressed once in the Tour, not in a sheet over it. */
const isFree = (e: KeyboardEvent) =>
  !e.defaultPrevented && !e.repeat && !(e.target instanceof Element && e.target.closest('[role="dialog"]'));
/** Whether it is also by itself, and not typed in a field. */
const isPlain = (e: KeyboardEvent) => isFree(e) && !(e.metaKey || e.ctrlKey || e.altKey || typing(e.target));

export function TourView({ at, onAt, onBack, onShown, keys, acts, mac }: Props) {
  const { feature, group } = pickedIn(at.feature);
  const say = (text: string) => written(text, mac, keys);
  const chips = useKeys(mac);
  const name = say(feature.name);
  const search = useRef<HTMLInputElement>(null);
  const finding = at.query.trim() !== "";
  const list = useRef<HTMLElement>(null);
  const { marks, error } = useMarks(list);
  const [show, setShow] = useState<Show>("all");
  const all = findFeatures(at.query, say);
  const groups = onlyShown(all, show, marks);
  const found = groups.reduce((n, g) => n + g.features.length, 0);
  const untried = marks && FEATURES.filter((f) => markOf(f.feature, marks).tried === false).length;
  // One group is open at a time: the picked feature's, until you open or close one. A search opens all it finds.
  const [open, setOpen] = useState<{ group: string | null; for: string }>({ group: group.name, for: feature.id });
  if (open.for !== feature.id) setOpen({ group: group.name, for: feature.id });
  // The first group is open when the open one has nothing of what the switch shows.
  const opened = open.group === null || groups.some((g) => g.name === open.group) ? open.group : groups[0]?.name;
  /** The first match is picked as you type. */
  const find = (query: string) => {
    const [first] = query.trim() ? onlyShown(findFeatures(query, say), show, marks) : [];
    onAt((was) => ({ query, feature: first?.features[0]?.id ?? was.feature }));
  };
  const place = feature.place && placeAt(feature.place, acts, onBack);

  const mark = marks && markOf(feature, marks);
  const page = { feature, group: group.name, name, say, keys, mac, place, untried: mark?.tried === false };

  useEffect(() => onShown(name), [onShown, name]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isKey(e, "window.find", mac)) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const opens = isKey(e, "tour.open", mac) && isFree(e);
      const act = opens ? place?.open : e.key === "Escape" && isPlain(e) ? onBack : undefined;
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="kd-tour">
      <nav ref={list} className="kd-tour-nav" aria-label="Features" data-nav-list=".kd-tour-group, .kd-tour-feature">
        <Button variant="secondary" kbd="Esc" onClick={onBack}>
          Back to your sessions
        </Button>
        <div className="kd-tour-find">
          <input
            aria-label="Find a feature"
            ref={search}
            type="search"
            placeholder="Find a feature"
            value={at.query}
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              // The next Esc leaves the field, as the window has it for every field.
              if (e.key !== "Escape" || at.query === "") return;
              e.preventDefault();
              find("");
            }}
          />
          <Kbd keys={chips("window.find")} />
        </div>
        {marks && (
          <RadioGroup
            className="kd-segmented kd-tour-show"
            aria-label="Show"
            value={show}
            onValueChange={(v) => setShow(SHOWS.find((s) => s.show === v)?.show ?? "all")}
          >
            {SHOWS.map((s) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={s.show} className="kd-segment">
                <Radio value={s.show} className="kd-sr-only" />
                {s.label}
              </label>
            ))}
          </RadioGroup>
        )}
        <p className="kd-tour-count">
          {(finding || groups !== all) && `${found} of `}
          {FEATURES.length} features
          {untried !== null && ` · ${untried} not tried`}
        </p>
        {error && (
          <p className="kd-tour-none" role="alert">
            Couldn't read what you have tried: {error}
          </p>
        )}
        {found === 0 && <p className="kd-tour-none">{noneOf(at.query.trim(), show, all.length > 0)}</p>}
        {groups.map((g) => (
          <Group
            key={g.name}
            group={g}
            open={finding || opened === g.name}
            markOf={(f) => marks && markOf(f, marks)}
            picked={g.name === group.name ? feature.id : null}
            say={say}
            onOpen={finding ? null : (to) => setOpen({ group: to ? g.name : null, for: feature.id })}
            onPick={(id) => onAt((was) => ({ ...was, feature: id }))}
          />
        ))}
      </nav>
      <div className="kd-tour-main" key={feature.id}>
        {feature.demonstration ? (
          <Demonstrated {...page} demonstration={feature.demonstration} />
        ) : (
          <Listed {...page} />
        )}
      </div>
    </div>
  );
}

type PageProps = {
  feature: Feature;
  group: string;
  name: string;
  say: (text: string) => string;
  keys: KeyMap;
  mac: boolean;
  place: { name: string; open: () => void } | undefined;
  /** You haven't used it yet, as far as MoonVane can tell. */
  untried: boolean;
};

/** The top of a feature's page: its name, its group and keys, its buttons, and what it does. */
function Head({
  feature,
  group,
  name,
  say,
  mac,
  place,
  untried,
  children,
}: Omit<PageProps, "keys"> & { children?: ReactNode }) {
  const chips = useKeys(mac);
  return (
    <>
      <header className="kd-tour-head">
        <div>
          <h1>{name}</h1>
          <p className="kd-tour-meta">
            {detailOf(feature, group, say)}
            {feature.noDemonstration && " · no demonstration"}
            {untried && " · you haven't tried it"}
          </p>
        </div>
        <div className="kd-tour-acts">
          {children}
          {place && (
            <Button variant="secondary" kbd={chips("tour.open")} onClick={place.open}>
              Open {place.name}
            </Button>
          )}
        </div>
      </header>
      <p className="kd-tour-does">{say(feature.does)}</p>
    </>
  );
}

/** A feature that plays: its steps one after another, and ←, → and ↵ for them. */
function Demonstrated({ demonstration, ...page }: PageProps & { demonstration: Demonstration }) {
  const { feature, name, say, keys } = page;
  const says = useRef(demonstration.steps.map((step) => say(step.says))).current;
  const play = usePlay(says);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPlain(e)) return;
      const acts: Record<string, () => void> = { ArrowLeft: play.back, ArrowRight: play.next };
      // ↵ on a button presses that one, but on the feature that shows it would only pick it again.
      const on = e.target instanceof Element ? e.target.closest("button, a") : null;
      if (!on || on.matches(".kd-tour-feature[aria-current]")) acts.Enter = play.again;
      const act = acts[e.key];
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play]);
  return (
    <>
      <Head {...page}>
        <Button variant="primary" kbd="↵" onClick={play.again}>
          Play again
        </Button>
      </Head>
      <Example feature={feature.id} name={name} needs={feature.needs} keys={keys} play={play} />
    </>
  );
}

/** A feature that is only listed: where it is, what it needs, and why it doesn't play. */
function Listed(page: PageProps) {
  const { feature, name, say, keys } = page;
  return (
    <>
      <Head {...page} />
      <dl className="kd-tour-facts">
        <Fact name="Way in">{say(feature.wayIn)}</Fact>
        {feature.needs && <Fact name="Needs">{feature.needs}</Fact>}
        {feature.noDemonstration && <Fact name="Demonstration">None. {feature.noDemonstration}</Fact>}
      </dl>
      {!feature.noDemonstration && (
        <Example feature={feature.id} name={name} needs={feature.needs} keys={keys} play={null} />
      )}
    </>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Group(props: {
  group: FeatureGroup;
  open: boolean;
  /** The picked feature's id, where it is one of these. */
  picked: string | null;
  say: (text: string) => string;
  /** Null while Settings has the marks off. */
  markOf: (feature: Feature) => Mark | null;
  /** Null while a search keeps every group it finds open. */
  onOpen: ((open: boolean) => void) | null;
  onPick: (id: string) => void;
}) {
  const { group, open, picked, say, markOf, onOpen, onPick } = props;
  return (
    <>
      <button
        type="button"
        className="kd-tour-group"
        aria-expanded={open}
        data-view-focus={(picked !== null && !open) || undefined}
        disabled={onOpen === null}
        title={group.name}
        onClick={() => onOpen?.(!open)}
      >
        <svg width={16} height={16} viewBox="0 0 18 18" aria-hidden="true">
          <path d={open ? "M4.5 7 9 11.5 13.5 7" : "M7 4.5 11.5 9 7 13.5"} />
        </svg>
        <span className="kd-tour-label">{group.name}</span>
        <span className="kd-tour-number">{group.features.length}</span>
      </button>
      {open &&
        group.features.map((f) => {
          const mark = markOf(f);
          return (
            <button
              key={f.id}
              type="button"
              className="kd-tour-feature"
              aria-current={f.id === picked ? "page" : undefined}
              data-view-focus={f.id === picked || undefined}
              title={say(f.name)}
              onClick={() => onPick(f.id)}
            >
              {mark && <span className="kd-tour-tried" data-tried={mark.tried ?? undefined} />}
              <span className="kd-tour-label">{say(f.name)}</span>
              {mark?.tried === false && <span className="kd-sr-only">, not tried</span>}
              {mark?.isNew && <span className="kd-tour-new">New</span>}
            </button>
          );
        })}
    </>
  );
}

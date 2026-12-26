// DevOps' Sprint tab (plan DO3): what the page shows for the sprint as last read, and what the head says of it.

import type { Team } from "@moonvane/azure-devops/protocol";
import type { SprintBridge } from "../../../shared/ipc.js";
import type { SprintLook } from "../../../shared/settings.js";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { useKeys } from "../../bound-keys.js";
import { modKey } from "../../keys.js";
import type { TabWords } from "../groups.js";
import type { OpenItem } from "../item/WorkItemPage.js";
import type { Sending } from "../moves.js";
import { type Place, START } from "../place.js";
import { Reading } from "../Reading.js";
import { saidBy, WorkBand } from "../WorkBand.js";
import { agoSince } from "../when.js";
import { sprintStatus } from "./progress.js";
import { SprintNav, stepFrom } from "./SprintNav.js";
import { SprintView } from "./SprintView.js";
import { nameAt, type SprintState } from "./useSprint.js";

const mac = navigator.userAgent.includes("Macintosh");

/** How what shows was read, for the head and the band. */
export type ReadAt = Pick<SprintState, "at" | "reading" | "error"> & { read: unknown };

/** When the sprint or the items that show were read, in the head's words. */
export function sprintReadWhen({ read, reading, error, at }: ReadAt, now: number): string {
  if (reading) return "reading…";
  return read ? `${error ? "read" : "synced"} ${agoSince(at, now)}` : "not read";
}

/** How the sprint you are at was read: not at all while only another one was. */
export function sprintReadAt(state: SprintState): ReadAt {
  const { read } = state;
  return { ...state, read: nameAt(state)?.id === read?.sprint?.id ? read : null };
}

/** The sprint's board in Azure DevOps, which is the current one's without a sprint's path. */
export function boardOf(state: SprintState, team: Team | null): string {
  const path = nameAt(state)?.path.split("\\") ?? [];
  return ["_sprints/taskboard", ...[team?.name ?? "", ...path].map(encodeURIComponent)].join("/");
}

/** What the breadcrumb and the status bar say while the tab shows. */
export function sprintWords(state: SprintState): TabWords {
  const { read, reading } = state;
  const at = nameAt(state);
  if (at && at.id !== read?.sprint?.id)
    return { crumb: at.name, status: reading ? `Reading ${at.name}…` : `Couldn't read ${at.name}` };
  if (read?.sprint) return { crumb: read.sprint.name, status: sprintStatus(read.sprint) };
  if (!read) return { crumb: "Sprint", status: reading ? "Reading the sprint…" : "Nothing read yet" };
  return { crumb: "Sprint", status: read.team ? "No sprint" : "No team followed" };
}

/** A page of the team's project in Azure DevOps. */
export function teamPage(team: Team, page: string): string {
  const [organization, project] = [team.organization, team.projectId].map(encodeURIComponent);
  return `https://dev.azure.com/${organization}/${project}/${page}`;
}

/** Why the sprint or the items that show are from an earlier read. */
export function SprintBand(props: { state: ReadAt; now: number; onRetry: () => void; onSignIn: () => void }) {
  const { state, ...rest } = props;
  const { read, at, error } = state;
  if (!read || !error) return null;
  const { text, refused, offline } = error;
  const work = { at, failures: [], error: text, signInRefused: refused, offline, next: null };
  return <WorkBand work={work} {...rest} />;
}

/** Whether the sprint you are at has no items and can still get some, so `/` goes to find them. */
export function canFill(state: SprintState): boolean {
  const at = nameAt(state);
  const { sprint } = state.read ?? {};
  return !!sprint && sprint.id === at?.id && sprint.when !== "past" && sprint.items.length === 0;
}

/** Another sprint starts from its first row. */
function placeIn(team: string, sprint: string, place: Place): Place {
  const at = `${team}/${sprint}`;
  return place.sprint === at ? place : { ...START, sprint: at };
}

export function SprintPage(props: {
  state: SprintState;
  now: number;
  place: Place;
  onPlace: (change: (was: Place) => Place) => void;
  look: SprintLook;
  onLook: (look: SprintLook) => void;
  onOpen: (...items: OpenItem[]) => void;
  onReadNow: () => void;
  /** What moves a task from the board. */
  sending: Omit<Sending, "onSent">;
  onGoTo: (id: string) => void;
  sizes: SprintBridge["sizes"];
  onPickTeam: () => void;
  onSettings: () => void;
  /** Shows All items; `find` puts the cursor in its field. */
  onAllItems: (find: boolean) => void;
}) {
  const {
    state,
    now,
    place,
    onPlace,
    look,
    onLook,
    onOpen,
    onReadNow,
    sending,
    onGoTo,
    sizes,
    onPickTeam,
    onSettings,
    onAllItems,
  } = props;
  const { read, error } = state;
  const chips = useKeys(mac);
  const fix = error?.noAccess ? (
    <Button variant="secondary" onClick={onPickTeam}>
      Pick another team
    </Button>
  ) : error?.refused ? (
    <Button variant="secondary" kbd={chips("window.settings")} onClick={onSettings}>
      Sign in again
    </Button>
  ) : (
    <Button variant="secondary" kbd={modKey(mac, "R")} onClick={onReadNow}>
      Try again
    </Button>
  );
  const why = (couldnt: string) =>
    error?.noAccess
      ? `${error.text}. Ask its administrator, or pick another team.`
      : `${couldnt} ${saidBy(error?.text ?? "")}`;
  if (!read) {
    if (state.reading) return <Reading what="the sprint" />;
    return (
      <EmptyState scene="signed-out" line={why("Couldn't read the sprint, and nothing was read before.")}>
        {fix}
      </EmptyState>
    );
  }
  const { team, sprint } = read;
  if (!team)
    return (
      <EmptyState scene="sessions" line="Pick the team whose sprint you follow, and it shows here.">
        <Button variant="secondary" kbd={chips("window.settings")} onClick={onSettings}>
          Open Settings
        </Button>
      </EmptyState>
    );
  const at = nameAt(state);
  if (!at)
    return (
      <EmptyState
        scene="sessions"
        line={`${team.name} doesn't work in sprints, so there is no sprint to show. All items has everything, newest first.`}
      >
        <Button variant="secondary" onClick={() => onAllItems(false)}>
          All items
        </Button>
      </EmptyState>
    );
  const next = stepFrom(read.sprints, at, 1);
  const here = sprint?.id === at.id ? sprint : null;
  return (
    <>
      <SprintView
        key={team.id}
        nav={<SprintNav sprints={read.sprints} at={at} onGoTo={onGoTo} sizes={sizes} />}
        sprint={here}
        team={team.name}
        look={look}
        onLook={onLook}
        now={now}
        place={placeIn(team.id, at.id, place)}
        onPlace={(change) =>
          onPlace((was) => {
            const now = placeIn(team.id, at.id, was);
            return { ...now, ...change(now) };
          })
        }
        organization={team.organization}
        readAt={state.at}
        sending={{ ...sending, onSent: onReadNow }}
        elsewhere={
          <div className="kd-sprint-fixes">
            {next && (
              <Button variant="secondary" kbd="]" onClick={() => onGoTo(next.id)}>
                Show {next.name}
              </Button>
            )}
            {canFill(state) && (
              <Button variant="secondary" kbd="/" onClick={() => onAllItems(true)}>
                Find items to add
              </Button>
            )}
          </div>
        }
        onOpen={(...items) => onOpen(...items.map(({ id, title }) => ({ organization: team.organization, id, title })))}
      >
        {error ? (
          <EmptyState scene="signed-out" line={why(`Couldn't read ${at.name}.`)}>
            {fix}
          </EmptyState>
        ) : (
          <Reading what={at.name} />
        )}
      </SprintView>
    </>
  );
}

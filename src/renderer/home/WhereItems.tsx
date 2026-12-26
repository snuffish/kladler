// What home's menu of where a session runs shows: the ways (boards CO-where and WT-off), or a folder's plans (board PN-menu).

import { MenuItem, MenuSeparator } from "@ui-sdk/react/menu";
import type { CloudStart } from "../../main/cloud/cloud-start.js";
import type { OpenPlan } from "../../main/plans/plans.js";
import { cloudHost } from "../../shared/cloud-host.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { PlanIcon } from "../../ui/components/PlanIcon.js";
import { folderName, shortPath } from "../window/sessions.js";
import { KEYED_PLANS } from "./choices.js";
import type { Place } from "./WhereMenu.js";

/** A plan's row, `at` its place in the list: what it is called, the phase that comes next, and its number key. */
export function PlanWords({ plan, at }: { plan: OpenPlan; at: number }) {
  return (
    <>
      <PlanIcon />
      <span className="kd-home-folder-name">{plan.name}</span>
      <span className="kd-home-folder-path">
        phase {plan.next.number} of {plan.phases} · {plan.next.name}
        {plan.missingHandoff ? ` · no handoff from phase ${plan.missingHandoff.phase}` : ""}
      </span>
      <span className="kd-home-gap" />
      {at < KEYED_PLANS ? <Kbd keys={String(at + 1)} /> : <span className="kd-home-unkeyed" />}
    </>
  );
}

/** The folder's plans with a phase left to do, then a new one and any other file. */
function PlanItems(props: {
  plans: OpenPlan[];
  written: boolean;
  onRun: (file: string | null) => void;
  onNew: () => void;
}) {
  const { plans, written, onRun, onNew } = props;
  return (
    <>
      {plans.map((plan, i) => (
        <MenuItem
          key={plan.file}
          className="kd-ctx-item"
          value={plan.file}
          label={plan.name}
          title={plan.file}
          onSelect={() => onRun(plan.file)}
        >
          <PlanWords plan={plan} at={i} />
        </MenuItem>
      ))}
      {plans.length > 0 && <MenuSeparator className="kd-ctx-rule" />}
      <MenuItem className="kd-ctx-item" value="new" onSelect={onNew}>
        <span>{written ? "New plan from what you wrote…" : "New plan…"}</span>
        <Kbd keys="N" />
      </MenuItem>
      <MenuItem className="kd-ctx-item" value="choose" onSelect={() => onRun(null)}>
        <span>Choose a plan file…</span>
        <Kbd keys="O" />
      </MenuItem>
    </>
  );
}

function WayItems(props: {
  folder: string | null;
  where: Place;
  coordinator: string | undefined;
  /** What Coordinate does here, in a sentence. */
  coordinates: string;
  /** Why the folder can't have a new worktree; undefined when it can, and until that is read. */
  noWorktree: string | undefined;
  /** What Run in cloud does, in a sentence. */
  cloud: string;
  /** Whether a cloud session can start from the folder, and why not; undefined until that is read. */
  start: CloudStart | undefined;
  onPick: (where: Place) => void;
  onPhases: () => void;
}) {
  const { folder, where, coordinator, coordinates, noWorktree, cloud, start, onPick, onPhases } = props;
  const noCloud = start && "refused" in start ? start.refused : undefined;
  const from = start && "repository" in start ? `, from ${cloudHost(start.repository)}` : "";
  return (
    <>
      <MenuItem
        className="kd-ctx-item"
        value="folder"
        label="This folder"
        aria-current={where === "folder" || undefined}
        onSelect={() => onPick("folder")}
      >
        <Way name="This folder" says={`a session in ${shortPath(folder ?? "")}`} />
        <Kbd keys="1" />
      </MenuItem>
      <MenuItem
        className="kd-ctx-item"
        value="coordinate"
        label="Coordinate"
        title={coordinates}
        aria-current={where === "coordinate" || undefined}
        onSelect={() => onPick("coordinate")}
      >
        <Way
          name="Coordinate"
          says={coordinator ? "goes to the coordinator it has" : "a coordinator splits up the work"}
        />
        <Kbd keys="2" />
      </MenuItem>
      <MenuItem
        className="kd-ctx-item kd-home-way"
        value="worktree"
        label="New worktree"
        title={noWorktree}
        disabled={noWorktree !== undefined}
        aria-current={where === "worktree" || undefined}
        onSelect={() => onPick("worktree")}
      >
        <Way
          name="New worktree"
          says={
            noWorktree === undefined ? "a folder and a branch of its own" : `not here: ${noWorktree.replace(/\.$/, "")}`
          }
        />
        <Kbd keys="3" />
      </MenuItem>
      {/* Board CL-cant: its reason is a sentence, so the row takes the lines it needs. */}
      <MenuItem
        className="kd-ctx-item kd-home-way"
        value="cloud"
        label="Run in cloud"
        title={noCloud ?? cloud}
        disabled={noCloud !== undefined}
        data-why={noCloud === undefined ? undefined : ""}
        aria-current={where === "cloud" || undefined}
        onSelect={() => onPick("cloud")}
      >
        <Way name="Run in cloud" says={noCloud ?? `on claude.ai${from}`} />
        <Kbd keys="4" />
      </MenuItem>
      <MenuSeparator className="kd-ctx-rule" />
      <MenuItem className="kd-ctx-item" value="phases" label="Run as phases" closeOnSelect={false} onSelect={onPhases}>
        <Way name="Run as phases…" says="one session per phase of a plan" />
        <Kbd keys="P" />
      </MenuItem>
    </>
  );
}

function Way({ name, says }: { name: string; says: string }) {
  return (
    <>
      <span className="kd-home-folder-name">{name}</span>
      <span className="kd-home-folder-path">{says}</span>
      <span className="kd-home-gap" />
    </>
  );
}

type WhereItemsProps = Omit<Parameters<typeof PlanItems>[0], "plans"> &
  Parameters<typeof WayItems>[0] & {
    /** The folder's plans, once Run as phases is picked. */
    plans: OpenPlan[] | null;
  };

export function WhereItems({ plans, written, onRun, onNew, ...ways }: WhereItemsProps) {
  if (!plans) return <WayItems {...ways} />;
  const { folder, where } = ways;
  return (
    <>
      {where === "worktree" && folder !== null && (
        <p className="kd-home-menu-note">
          Phases run in {folderName(folder)} itself, where the plan file is, not in a new worktree.
        </p>
      )}
      <PlanItems {...{ plans, written, onRun, onNew }} />
    </>
  );
}

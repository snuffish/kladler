// Merging your own pull request (plan PL12, decision 0061; board *Merge asks first*): what stands behind it, what will
// happen, and the only button that sends it to Azure DevOps.

import type { InboxPull, MergeAsk, MergeState, WorkItem } from "@moonvane/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Check } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { useGone } from "../use-gone.js";
import "./merge-dialog.css";

/** A pull request of yours that is ready to merge: what the dialog says of it, and its commit. */
export type MergePull = Pick<
  InboxPull,
  | "organization"
  | "repositoryId"
  | "id"
  | "title"
  | "repository"
  | "source"
  | "target"
  | "conflicts"
  | "reviewers"
  | "checks"
  | "about"
> & { head: string };

const listed = (names: string[]) => new Intl.ListFormat("en").format(names);

/**
 * Mounted while open. It keeps the pull request as it was when it opened: a push that arrives meanwhile is one you
 * haven't seen, so the merge is asked for at the commit before it, and refused.
 */
type SelectiveItem = { id: number; label: string; defaultOn: boolean };

function selectiveItemsOf(workItems: readonly WorkItem[]): SelectiveItem[] {
  const fromTasks = workItems.flatMap((w) =>
    (w.openTasks ?? []).map((t) => ({
      id: t.id,
      label: `Close Task #${t.id}${t.title ? ` ${t.title}` : ""}`,
      defaultOn: true,
    })),
  );
  const fromParents = workItems.map((w) => {
    const open = w.openTasks?.length ?? 0;
    const kind = w.type ?? "item";
    return {
      id: w.id,
      label:
        open > 0
          ? `Close ${kind} #${w.id} · ${open} open ${open === 1 ? "task" : "tasks"}`
          : `Close ${kind} #${w.id}${w.title ? ` ${w.title}` : ""}`,
      defaultOn: open === 0 && kind === "Task",
    };
  });
  return [...fromTasks, ...fromParents].filter((item, i, all) => all.findIndex((other) => other.id === item.id) === i);
}

function closeLabelOf(workItems: readonly WorkItem[]): string {
  const tasks = workItems.map((w) => `#${w.id}`);
  const firstType = workItems[0]?.type;
  const singleKind = firstType && workItems.every((w) => w.type === firstType) ? firstType : null;
  if (singleKind && singleKind !== "Task") return `Also close ${singleKind} ${listed(tasks)}`;
  return `Also close ${tasks.length === 1 ? "task" : "tasks"} ${listed(tasks)}`;
}

export function MergeDialog(props: {
  pull: MergePull;
  merge: (ask: MergeAsk) => Promise<MergeState>;
  onClose: () => void;
  /** Why it failed, when the dialog was gone by then: the window can show another view meanwhile. */
  onLate: (why: string) => void;
}) {
  const { merge, onClose, onLate } = props;
  const [pull] = useState(props.pull);
  const [squash, setSquash] = useState(true);
  const [deleteBranch, setDeleteBranch] = useState(true);
  const workItems = "error" in pull.about ? [] : pull.about.workItems;
  const hasOpenTasks = workItems.some((w) => (w.openTasks?.length ?? 0) > 0);
  const selectiveItems = hasOpenTasks ? selectiveItemsOf(workItems) : [];
  const [closeTasks, setCloseTasks] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>(() =>
    selectiveItems.filter((item) => item.defaultOn).map((item) => item.id),
  );
  const [sent, setSent] = useState<"no" | "waiting" | "merging">("no");
  const [error, setError] = useState<string | null>(null);
  const busy = sent === "waiting";
  // Merge takes the focus with it when it is disabled or goes; the keys must keep acting in the dialog.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sent !== "no") body.current?.focus();
  }, [sent]);
  const gone = useGone();

  const toggleId = (id: number, on: boolean) =>
    setSelectedIds((was) => (on ? [...new Set([...was, id])] : was.filter((x) => x !== id)));

  const send = () => {
    if (sent !== "no") return;
    setSent("waiting");
    setError(null);
    const ask: MergeAsk = hasOpenTasks
      ? { head: pull.head, squash, deleteBranch, closeTasks: false, closeIds: selectedIds }
      : { head: pull.head, squash, deleteBranch, closeTasks };
    merge(ask).then(
      (state) => {
        if (state === "merged") onClose();
        else setSent("merging");
      },
      (err: unknown) => {
        if (gone.current) return onLate(errorText(err));
        setSent("no");
        setError(errorText(err));
      },
    );
  };
  // The list behind it has keys of its own.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      send();
    }
  };

  const title = `Merge !${pull.id} into ${pull.target}?`;
  const approved = pull.reviewers.filter((r) => r.vote > 0).map((r) => r.name);
  const tasks = workItems.map((w) => `#${w.id}`);
  const closeLabel = closeLabelOf(workItems);
  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-merge" aria-label={title} onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">{title}</h2>
          <Button variant="quiet" kbd="Esc" disabled={busy} onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body" ref={body} tabIndex={-1}>
          <p className="kd-merge-title">{pull.title}</p>
          {sent === "merging" ? (
            <p className="kd-sheet-note" role="status">
              Azure DevOps has taken the merge and is still merging. !{pull.id} leaves the list when it is done.
            </p>
          ) : (
            <>
              <ul className="kd-merge-lines">
                {approved.length > 0 && (
                  <li>
                    <StatusRing state="done" size={14} />
                    {listed(approved)} approved
                  </li>
                )}
                {"build" in pull.checks && pull.checks.build === "passed" && (
                  <li>
                    <Check size={14} aria-hidden="true" />
                    Build passed
                  </li>
                )}
                {pull.conflicts === false && (
                  <li>
                    <Check size={14} aria-hidden="true" />
                    Merges cleanly with {pull.target} in {pull.repository}
                  </li>
                )}
              </ul>
              <div className="kd-merge-lines">
                <Choice on={squash} set={setSquash} busy={busy}>
                  Squash into one commit
                </Choice>
                <Choice on={deleteBranch} set={setDeleteBranch} busy={busy}>
                  Delete the branch {pull.source}
                </Choice>
                {hasOpenTasks
                  ? selectiveItems.map((item) => (
                      <Choice
                        key={item.id}
                        on={selectedIds.includes(item.id)}
                        set={(on) => toggleId(item.id, on)}
                        busy={busy}
                      >
                        {item.label}
                      </Choice>
                    ))
                  : tasks.length > 0 && (
                      <Choice on={closeTasks} set={setCloseTasks} busy={busy}>
                        {closeLabel}
                      </Choice>
                    )}
              </div>
              <p className="kd-sheet-note">This changes {pull.target} in Azure DevOps, and everyone sees it.</p>
              {error && (
                <p className="kd-sheet-note kd-sheet-error" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </div>
        {sent !== "merging" && (
          <footer className="kd-sheet-actions">
            <Button variant="secondary" kbd="Esc" disabled={busy} onClick={onClose}>
              Not now
            </Button>
            <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={busy} onClick={send}>
              {busy ? "Merging…" : `Merge into ${pull.target}`}
            </Button>
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Choice(props: { on: boolean; set: (on: boolean) => void; busy: boolean; children: ReactNode }) {
  const { on, set, busy, children } = props;
  return (
    <label className="kd-merge-choice">
      <input type="checkbox" checked={on} disabled={busy} onChange={(e) => set(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

// What Claude gets to read of the work item or failed build a session starts from (boards start and start-no-folder), under
// home's message box: what is listed is exactly what the first message holds.

import { FileText, GitBranch, GitPullRequest, MessageSquare, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../../ui/components/Button.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import type { ItemDraft } from "./item-draft.js";
import { type ContextPart, PICTURE } from "./message.js";
import "./start.css";

const ICONS = {
  discussion: MessageSquare,
  branch: GitBranch,
  pull: GitPullRequest,
  cause: TriangleAlert,
  log: FileText,
};

function PartIcon({ kind, type }: ContextPart) {
  if (kind === "item" || kind === "parent") return <TypeIcon type={type ?? ""} />;
  const Icon = ICONS[kind];
  return <Icon size={14} aria-hidden="true" />;
}

export function ItemContext(props: {
  draft: ItemDraft;
  /** No folder is known for its code. */
  asksFolder: boolean;
  onChange: (draft: ItemDraft) => void;
  children: ReactNode;
}) {
  const { draft, asksFolder, onChange } = props;
  const { verb, code, parts, missing } = draft;
  return (
    <div className="kd-empty-more kd-start">
      {asksFolder && (
        <p className="kd-start-ask">
          No folder on this computer is known for {code} yet. Pick where its code is
          {verb === "Start"
            ? ", and MoonVane remembers it."
            : ". Settings › Accounts › Local checkouts keeps it for the next time."}
        </p>
      )}
      {props.children}
      {parts.length > 0 && (
        <ul className="kd-start-parts" aria-label="What Claude reads">
          {parts.map((part) => (
            <li key={`${part.kind} ${part.detail}`}>
              <PartIcon {...part} />
              <strong>{part.name}</strong>
              <span>{part.detail}</span>
              {part.kind === "branch" || part.kind === "pull" ? (
                <span>as it is</span>
              ) : (
                <Button
                  variant="quiet"
                  aria-label={`Leave out: ${part.name}`}
                  onClick={() => onChange({ ...draft, parts: parts.filter((p) => p !== part) })}
                >
                  ×
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {missing.map((why) => (
        <p key={why} className="kd-start-note" role="status">
          {why}
        </p>
      ))}
      {parts.some((p) => p.text.includes(PICTURE)) && (
        <p className="kd-start-note">The pictures in it aren’t sent. Paste one into the message if Claude needs it.</p>
      )}
      {draft.adoTools && draft.adoTools.length > 0 && (
        <div className="kd-start-warn" role="status">
          <p>
            <strong>Your Claude setup has {draft.adoTools.join(", ")} tools</strong> that can read or change Azure
            DevOps. MoonVane itself gives Claude no access.
          </p>
          <div className="kd-start-warn-actions">
            <Button
              variant={!draft.blockAdoTools ? "secondary" : "quiet"}
              aria-pressed={!draft.blockAdoTools}
              onClick={() => onChange({ ...draft, blockAdoTools: false })}
            >
              Keep my tools (default)
            </Button>
            <Button
              variant={draft.blockAdoTools ? "secondary" : "quiet"}
              aria-pressed={Boolean(draft.blockAdoTools)}
              onClick={() => onChange({ ...draft, blockAdoTools: true })}
            >
              Turn off for this session
            </Button>
          </div>
        </div>
      )}
      <p className="kd-start-note">
        {parts.length > 0 ? "Claude reads these." : "Claude reads nothing of it but your message."} MoonVane itself
        gives Claude no access to Azure DevOps.
      </p>
    </div>
  );
}

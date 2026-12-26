// Non-modal inline error banners under the title bar (docs/design/README.md: "Errors are a banner, never a modal").

import { useEffect, useState } from "react";
import type { AppError } from "../../main/app/error-banner.js";
import type { ErrorsBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";

type Each = NonNullable<AppError["each"]>;

/** How many of what failed it names, and how many reasons it says, before it only counts. */
const NAMED = 3;

const withId = ({ why, id }: Each[number]) => `${why.replace(/\.$/, "")}. Error id ${id}.`;

/** Why, without the ids that are one session's own, so that those that failed alike read as one reason. */
const reasonOf = (why: string) => why.replace(/:?\s*\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/gi, "");

/** A line for each reason with the first names it is of, the one of most first, and how many it leaves out. */
function linesOf(each: Each): string[] {
  const [only] = each;
  if (only && each.length === 1) return [`${only.name}: ${withId(only)}`];
  const reasons = [...new Set(each.map((e) => reasonOf(e.why)))]
    .map((why) => ({ why, all: each.filter((e) => reasonOf(e.why) === why) }))
    .sort((a, b) => b.all.length - a.all.length);
  const lines = reasons.slice(0, NAMED).map(({ why, all }) => {
    const names = all.slice(0, NAMED).map((e) => e.name);
    const more = all.length - names.length;
    const last = more > 0 ? `${more} more` : names.pop();
    return `${names.length > 0 ? `${names.join(", ")} and ${last}` : last}: ${why}`;
  });
  const left = reasons.slice(NAMED).reduce((n, { all }) => n + all.length, 0);
  return left > 0 ? [...lines, `And ${left} more, for other reasons.`] : lines;
}

function Banner({ error, onDismiss }: { error: AppError; onDismiss: () => void }) {
  const { title, detail, each = [] } = error;
  const [all, setAll] = useState(false);
  return (
    <div className="kd-error-banner" role="alert">
      <span className="kd-error-banner-mark" aria-hidden="true">
        ✗
      </span>
      <div className="kd-error-banner-body">
        <strong className="kd-error-banner-title">{title}</strong>
        {all ? (
          // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard has to reach it.
          <ul className="kd-error-banner-all" tabIndex={0} aria-label={title}>
            {each.map((e) => (
              <li key={e.id}>
                {e.name}: {withId(e)}
              </li>
            ))}
          </ul>
        ) : (
          linesOf(each).map((line) => (
            <span key={line} className="kd-error-banner-detail">
              {line}
            </span>
          ))
        )}
        {detail && <span className="kd-error-banner-detail">{detail}</span>}
      </div>
      {each.length > 1 && (
        <Button variant="quiet" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show less" : "Show all"}
        </Button>
      )}
      <Button variant="quiet" onClick={onDismiss} aria-label={`Dismiss ${title}`}>
        Dismiss
      </Button>
    </div>
  );
}

export function ErrorBanner({ errors: source }: { errors: ErrorsBridge }) {
  const [errors, setErrors] = useState<readonly AppError[]>([]);
  useEffect(() => source.onChange(setErrors), [source]);
  if (errors.length === 0) return null;
  const dismiss = (id: string) => {
    void source.dismiss(id).catch((err: unknown) => console.error("Couldn't dismiss error banner:", err));
  };
  return (
    <div className="kd-error-banners">
      {errors.map((err) => (
        <Banner key={err.id} error={err} onDismiss={() => dismiss(err.id)} />
      ))}
    </div>
  );
}

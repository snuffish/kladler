import { linesOf, type Spot } from "../review/comments.js";
import { fileName } from "./files.js";
import { FileRefButton, LinkErrors } from "./Markdown.js";

/** The lines a question is about, as a link to them; the diffs' old lines have no place to go to. */
export function AskedPlace({ about }: { about: Spot }) {
  const lines = `${fileName(about.path)}:${linesOf(about)}`;
  return (
    <span className="kd-ask-about" title={about.path}>
      <LinkErrors>
        {about.removed ? (
          `${lines}, removed`
        ) : (
          <FileRefButton path={about.path} line={String(about.line)}>
            {lines}
          </FileRefButton>
        )}
      </LinkErrors>
    </span>
  );
}

// What Claude wrote from a cloud session, under its headline (plan CF13): a comment on GitHub, or a commit's message.

import type { CloudSaid } from "../../shared/cards.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import "../pulls/pulls.css";
import "./cloud-words.css";

/** The page loads nothing from the web, so a picture is the way to it. */
const PictureLink = ({ src, alt }: { src?: string; alt?: string }) => (
  <a href={src} target="_blank" rel="noreferrer noopener">
    {alt || "Picture"}
  </a>
);

/** GitHub breaks a comment's lines where Claude did; a commit's message is wrapped by hand. */
export const CloudWords = ({ said, rest, className }: { said: CloudSaid; rest: string; className?: string }) => (
  <div className={["kd-cloud-words", className].filter(Boolean).join(" ")} data-lines={said.pull ? "" : undefined}>
    <CommentMarkdown source={rest} picture={PictureLink} />
  </div>
);

import type { MarkdownDocument, ParseOptions } from "@tanstack/markdown";
import { parseMarkdown } from "@tanstack/markdown/parser";
import { Markdown } from "@tanstack/markdown/react";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
  type AnchorHTMLAttributes,
  Children,
  type ComponentType,
  createContext,
  Fragment,
  type HTMLAttributes,
  isValidElement,
  type KeyboardEvent,
  type LiHTMLAttributes,
  memo,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Code } from "../../ui/components/Diff.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { isKey, useKeys } from "../bound-keys.js";
import { letGo } from "../code/code-field.js";
import { grammarOfFence, useColouredText } from "../code/highlight.js";
import { errorText } from "../error-text.js";
import { Findable } from "../find/Findable.js";
import { useWholeFile, wholeFileProps } from "../review/whole-file.js";
import { fileRefsExtension } from "./file-links.js";
import { COMMENT, COMMENT_WITH_PICTURES, FILE, parseFile, REPLY } from "./markdown-profiles.js";
import { SessionLink, SessionMore, SessionRow, SessionRows } from "./SessionLink.js";
import { SessionLinksContext, withSessionLinks } from "./session-links.js";

/** Opens a `path:line` link. One that rejects has its reason shown under the link's paragraph. */
export type OpenFileHandler = (path: string, line: number | null) => Promise<void> | void;

/** Provides an open-in-Antigravity handler to nested Markdown replies and comments when a session or checkout is known. */
export const FileLinkContext = createContext<OpenFileHandler | undefined>(undefined);

/** Where the handler opens a file, for a link's name and its error. */
export const FilePlaceContext = createContext("Antigravity");

/** Where a link says why it couldn't open: the nearest `LinkErrors` around it. */
const LinkErrorContext = createContext<(error: string | null) => void>(() => undefined);

/** What it holds, and under it why a link in there couldn't open. */
export function LinkErrors({ children }: { children: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <LinkErrorContext.Provider value={setError}>
      {children}
      {error && (
        <span className="kd-link-error" role="alert">
          {error}
        </span>
      )}
    </LinkErrorContext.Provider>
  );
}

/** Links open outside the app, never in place of it. */
function ExternalLink(props: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...props} target="_blank" rel="noreferrer noopener" />;
}

/** A diff as Claude writes one in a fence: its added and removed lines tinted, their sign kept. */
function DiffCode({ text }: { text: string }) {
  const kinds: Record<string, string> = { "+": "add", "-": "del", "@": "hunk" };
  return text.split("\n").map((line, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a line's place in the block is its identity.
    <span key={i} className="kd-code-diff" data-no={i + 1} data-kind={kinds[line.charAt(0)]}>
      {line || " "}
      {"\n"}
    </span>
  ));
}

const MARKDOWN_LANGS = new Set(["md", "markdown", "mdx"]);

/** The fence's language, from the `language-<lang>` class the renderer puts on the inner <code>. */
function fenceLang(children: unknown): string | null {
  if (!isValidElement<{ className?: string }>(children)) return null;
  const lang = /\blanguage-(\S+)/.exec(children.props.className ?? "")?.[1]?.toLowerCase() ?? null;
  // The renderer names a fence with no language "plaintext".
  return lang === "plaintext" ? null : lang;
}

/** The code inside the <pre>'s <code>: one string, or the pieces a streaming reply holds it in. */
function fenceText(children: unknown): string {
  if (!isValidElement<{ children?: ReactNode }>(children)) return "";
  const inner = children.props.children;
  return Array.isArray(inner) ? inner.join("") : typeof inner === "string" ? inner : "";
}

/** Code coloured by its fence's language, one line after another; plain while the grammar loads. */
function ColouredCode({ text, lang }: { text: string; lang: string | null }) {
  const { lines, error } = useColouredText(text, lang ? grammarOfFence(lang) : null);
  return (
    <>
      {lines.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a line's place in the block is its identity.
        <span key={i} data-no={i + 1}>
          {line.map((t, j) =>
            t.role ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its line is its identity.
              <Code key={j} kind={t.role}>
                {t.text}
              </Code>
            ) : (
              t.text
            ),
          )}
          {i < lines.length - 1 && "\n"}
        </span>
      ))}
      {error && (
        <span className="kd-sr-only" role="alert">
          {error}
        </span>
      )}
    </>
  );
}

function BlockCode({ text, lang }: { text: string; lang: string | null }) {
  return lang === "diff" ? <DiffCode text={text} /> : <ColouredCode text={text} lang={lang} />;
}

type CopyState = "idle" | "copied" | "failed";
const COPY_LABEL: Record<CopyState, string> = { idle: "Copy", copied: "Copied", failed: "Copy failed" };

/** Copies text, then says on the button for a moment whether it worked. */
function useCopy(): [string, (text: string) => void] {
  const [state, setState] = useState<CopyState>("idle");
  const show = (next: CopyState) => {
    setState(next);
    setTimeout(() => setState("idle"), 1500);
  };
  const copy = (text: string) => {
    navigator.clipboard.writeText(text).then(
      () => show("copied"),
      () => show("failed"),
    );
  };
  return [COPY_LABEL[state], copy];
}

/** The right-click menu of board B3 for a code block: its header's Copy, Wrap (not on a rendered Markdown block) and Open. */
function codeMenu(a: { copy: () => void; wrap: { wrapped: boolean; toggle: () => void } | null; open: () => void }) {
  const { wrap } = a;
  return [
    [
      { label: "Copy", onSelect: a.copy },
      ...(wrap ? [{ label: wrap.wrapped ? "Unwrap" : "Wrap", keys: "W", onSelect: wrap.toggle }] : []),
      { label: "Open", keys: "↵", onSelect: a.open },
    ],
  ];
}

/**
 * A code block in the code view (board A, decision 0024): its language and line count, Copy, Wrap (W) and Open (↵,
 * the large dialog) over the coloured code, which scrolls sideways inside the block until wrapped. A Markdown block
 * opens rendered, with Preview and Source to switch (board E).
 */
export function CodeBlock(props: HTMLAttributes<HTMLPreElement>) {
  const chips = useKeys();
  const [copyLabel, copy] = useCopy();
  const [wrap, setWrap] = useState(false);
  const [source, setSource] = useState(false);
  // The text last opened stays after close, so the dialog can finish closing and give focus back.
  const [opened, setOpened] = useState("");
  const [everOpened, setEverOpened] = useState(false);
  const [open, setOpen] = useState(false);
  const lang = fenceLang(props.children);
  const text = fenceText(props.children).replace(/\n$/, "");
  const count = text.split("\n").length;
  const prose = lang !== null && MARKDOWN_LANGS.has(lang);
  const show = () => {
    setOpened(text);
    setEverOpened(true);
    setOpen(true);
  };
  // W and ↵ act on the block the focus is in; ↵ on one of its buttons is that button's.
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as Element).closest("button")) return;
    if (isKey(e.nativeEvent, "code.wrap")) setWrap(!wrap);
    else if (e.key === "Enter" && !(e.metaKey || e.ctrlKey || e.altKey)) show();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <>
      <ContextMenu
        className="kd-code-block"
        role="region"
        aria-label={`${lang ?? "Code"}, ${count === 1 ? "1 line" : `${count} lines`}`}
        top={{ kind: "title", title: lang ?? "text" }}
        groups={codeMenu({
          copy: () => copy(text),
          wrap: prose && !source ? null : { wrapped: wrap, toggle: () => setWrap(!wrap) },
          open: show,
        })}
      >
        <header className="kd-code-head">
          <span className="kd-code-lang">{lang ?? "text"}</span>
          <span className="kd-code-count">{count === 1 ? "1 line" : `${count} lines`}</span>
          {prose && (
            <fieldset className="kd-review-scopes">
              <legend className="kd-sr-only">Show</legend>
              <button type="button" className="kd-review-scope" aria-pressed={!source} onClick={() => setSource(false)}>
                Preview
              </button>
              <button type="button" className="kd-review-scope" aria-pressed={source} onClick={() => setSource(true)}>
                Source
              </button>
            </fieldset>
          )}
          <Button variant="quiet" onClick={() => copy(text)}>
            {copyLabel}
          </Button>
          {(!prose || source) && (
            <Button variant="quiet" kbd={chips("code.wrap")} aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
              Wrap
            </Button>
          )}
          <Button variant="quiet" kbd="↵" onClick={show}>
            Open
          </Button>
        </header>
        {prose && !source ? (
          <div className="kd-md kd-code-prose">
            <Markdown {...FILE} components={{ a: ExternalLink, pre: CodeBlock }}>
              {parseFile(text)}
            </Markdown>
          </div>
        ) : (
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys.
          <pre className="kd-code-body" data-wrap={wrap || undefined} tabIndex={0} onKeyDown={onKeyDown}>
            <code>
              <BlockCode text={text} lang={lang} />
            </code>
          </pre>
        )}
      </ContextMenu>
      {everOpened && <CodePreview text={opened} lang={lang} open={open} onClose={() => setOpen(false)} />}
    </>
  );
}

type Mode = "preview" | "source";

interface PreviewProps {
  text: string;
  lang: string | null;
  open: boolean;
  onClose: () => void;
}

/** All of a block's text with a cursor in it: a read-only text field, as a review's code is. */
function WholeText({ text, lang }: { text: string; lang: string | null }) {
  const box = useRef<HTMLPreElement>(null);
  const writes = useWholeFile(box);
  // Esc lets go of what is selected before it closes the dialog.
  const onKeyDown = (e: KeyboardEvent) => {
    if (letGo(e)) e.stopPropagation();
  };
  return (
    <pre ref={box} className="kd-preview-src" {...wholeFileProps("the file")} onKeyDown={onKeyDown}>
      <BlockCode key={writes} text={text} lang={lang} />
    </pre>
  );
}

/**
 * The block in a large dialog. Markdown (an `md` fence, or one with no language) switches between rendered Preview
 * and its Source; other languages show the source only.
 */
export function CodePreview({ text, lang, open, onClose }: PreviewProps) {
  const renderable = lang === null || MARKDOWN_LANGS.has(lang);
  const [mode, setMode] = useState<Mode>(lang !== null && renderable ? "preview" : "source");
  const [copyLabel, copy] = useCopy();
  // Not gated on `open`: the dialog stays mounted while it closes, and its tabs list needs the Tabs root till then.
  const parsed = useMemo(() => (renderable ? parseFile(text) : null), [renderable, text]);
  const code = <WholeText text={text} lang={lang} />;
  const bar = (
    <div className="kd-preview-bar">
      <span className="kd-preview-lang">{lang ?? "text"}</span>
      {renderable && (
        <TabsList className="kd-tabs" aria-label="View">
          <TabsTab value="preview">Preview</TabsTab>
          <TabsTab value="source">Source</TabsTab>
        </TabsList>
      )}
      <Button variant="quiet" onClick={() => copy(text)}>
        {copyLabel}
      </Button>
      <Button variant="quiet" kbd="Esc" onClick={onClose}>
        Close
      </Button>
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-preview" aria-label="File preview">
        {parsed ? (
          <Tabs className="kd-preview-tabs" value={mode} onValueChange={(next) => next && setMode(next as Mode)}>
            {bar}
            <Findable>
              <div className="kd-preview-body">
                <TabsPanel value="preview" className="kd-md">
                  {parsed.frontmatter && <pre className="kd-preview-front">{parsed.frontmatter}</pre>}
                  <Markdown {...FILE} components={{ a: ExternalLink, pre: CodeBlock }}>
                    {parsed}
                  </Markdown>
                </TabsPanel>
                <TabsPanel value="source">{code}</TabsPanel>
              </div>
            </Findable>
          </Tabs>
        ) : (
          <>
            {bar}
            <Findable>
              <div className="kd-preview-body">{code}</div>
            </Findable>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function FileRefButton({
  path,
  line,
  code,
  children,
}: {
  path?: string;
  line?: string;
  code?: string;
  children?: ReactNode;
}) {
  const open = useContext(FileLinkContext);
  const place = useContext(FilePlaceContext);
  const showError = useContext(LinkErrorContext);
  if (!open || !path) return code ? <code>{children}</code> : children;
  const parsed = line ? Number.parseInt(line, 10) : null;
  const validLine = parsed !== null && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  const label = validLine ? `${path} line ${validLine}` : path;
  return (
    <button
      type="button"
      className={code ? "kd-file-link kd-file-link-code" : "kd-file-link"}
      aria-label={`Open ${label} in ${place}`}
      title={`Open ${label} in ${place}`}
      onClick={(e) => {
        e.stopPropagation();
        showError(null);
        new Promise<void>((done) => done(open(path, validLine))).catch((err: unknown) =>
          showError(`Couldn't open ${path} in ${place}: ${errorText(err)}`),
        );
      }}
    >
      {code ? <code>{children}</code> : children}
    </button>
  );
}

type BlockTag = "p" | "table" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

/** A block that says under itself why a link in it couldn't open. An empty one, as `withoutFirst` leaves, shows nothing. */
function linkBlock(Tag: BlockTag) {
  return function LinkBlock(props: HTMLAttributes<HTMLElement>) {
    if (Children.count(props.children) === 0) return null;
    return (
      <LinkErrors>
        <Tag {...props} />
      </LinkErrors>
    );
  };
}

function ListItem({ children, ...rest }: LiHTMLAttributes<HTMLLIElement>) {
  return (
    <li {...rest}>
      <LinkErrors>{children}</LinkErrors>
    </li>
  );
}

const components = {
  a: ExternalLink,
  pre: CodeBlock,
  p: linkBlock("p"),
  table: linkBlock("table"),
  h1: linkBlock("h1"),
  h2: linkBlock("h2"),
  h3: linkBlock("h3"),
  h4: linkBlock("h4"),
  h5: linkBlock("h5"),
  h6: linkBlock("h6"),
  li: ListItem,
  "kd-file-ref": FileRefButton,
  "kd-session-link": SessionLink,
  "kd-session-rows": SessionRows,
  "kd-session-row": SessionRow,
  "kd-session-more": SessionMore,
};
/** The result line is a heading, so its paragraph brings no <p> of its own. */
const resultComponents = { ...components, p: Fragment };

const REPLY_WITH_LINKS: Readonly<ParseOptions> = Object.freeze({
  ...REPLY,
  extensions: [...(REPLY.extensions ?? []), fileRefsExtension],
});

const COORDINATOR_REPLY = withSessionLinks(REPLY);
const COORDINATOR_REPLY_WITH_LINKS = withSessionLinks(REPLY_WITH_LINKS);

const COMMENT_WITH_LINKS: Readonly<ParseOptions> = Object.freeze({
  ...COMMENT,
  extensions: [...(COMMENT.extensions ?? []), fileRefsExtension],
});

/** How Claude's text in this chat is read; `opensFiles` where a `path:line` in it can open. */
function useReplyOptions(opensFiles: boolean): Readonly<ParseOptions> {
  if (useContext(SessionLinksContext)) return opensFiles ? COORDINATOR_REPLY_WITH_LINKS : COORDINATOR_REPLY;
  return opensFiles ? REPLY_WITH_LINKS : REPLY;
}

/**
 * A reply without its first paragraph, which the result line shows. An empty one keeps its place, so the blocks after
 * it aren't built anew when the turn ends, and a code preview you have open stays open.
 */
function withoutFirst(doc: MarkdownDocument): MarkdownDocument {
  return { ...doc, children: [{ type: "paragraph", children: [] }, ...doc.children.slice(1)] };
}

/**
 * Claude's text in the chat as Markdown, which may still be streaming. Each render parses the whole text; nothing
 * is kept between updates. `titled` leaves out its first paragraph, which `ResultLine` shows on top of the turn.
 */
export const ReplyMarkdown = memo(function ReplyMarkdown({
  source,
  titled = false,
  onOpenFile,
}: {
  source: string;
  titled?: boolean;
  onOpenFile?: OpenFileHandler | undefined;
}) {
  const inherited = useContext(FileLinkContext);
  const open = onOpenFile ?? inherited;
  const options = useReplyOptions(open !== undefined);
  const doc = parseMarkdown(source, options);
  const body = (
    <div className="kd-md">
      <LinkErrors>
        <Markdown {...options} components={components}>
          {titled ? withoutFirst(doc) : doc}
        </Markdown>
      </LinkErrors>
    </div>
  );
  return onOpenFile ? <FileLinkContext.Provider value={onOpenFile}>{body}</FileLinkContext.Provider> : body;
});

/** A finished turn's title: the short first paragraph of its last reply (`openingResult`). */
export const ResultLine = memo(function ResultLine({ source }: { source: string }) {
  const options = useReplyOptions(useContext(FileLinkContext) !== undefined);
  const doc = parseMarkdown(source, options);
  return (
    <div className="kd-result">
      <LinkErrors>
        <h4>
          <Markdown {...options} components={resultComponents}>
            {{ ...doc, children: doc.children.slice(0, 1) }}
          </Markdown>
        </h4>
      </LinkErrors>
    </div>
  );
});

/**
 * A comment on a pull request, as Azure DevOps renders it: Markdown, its bots' folds and emoji. Its images are dropped,
 * unless `picture` draws them.
 */
export const CommentMarkdown = memo(function CommentMarkdown({
  source,
  onOpenFile,
  picture,
}: {
  source: string;
  onOpenFile?: OpenFileHandler | undefined;
  picture?: ComponentType<{ src?: string; alt?: string }>;
}) {
  const inherited = useContext(FileLinkContext);
  const open = onOpenFile ?? inherited;
  const body = (
    <div className="kd-md kd-comment-md">
      {picture ? (
        <Markdown {...COMMENT_WITH_PICTURES} components={{ ...components, img: picture }}>
          {source}
        </Markdown>
      ) : (
        <Markdown {...(open ? COMMENT_WITH_LINKS : COMMENT)} components={components}>
          {source}
        </Markdown>
      )}
    </div>
  );
  return onOpenFile ? <FileLinkContext.Provider value={onOpenFile}>{body}</FileLinkContext.Provider> : body;
});

// A coordinator's Notes (plan CO13, board CO-notes): what the sessions of its repository learned, which each session it
// starts there can read. They come from main, which reads their files each time; only this page rewords and removes one.

import {
  type FormEvent,
  Fragment,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { MoonVaneBridge } from "../../shared/ipc.js";
import type { FolderNotes, Note, RepositoryNotes } from "../../shared/notes.js";
import { shortName } from "../../shared/session-name.js";
import { Button } from "../../ui/components/Button.js";
import { useSingleKey } from "../answer-key.js";
import { clockTime } from "../clock.js";
import { errorText } from "../error-text.js";
import { RowWords } from "../surface/primitives.js";
import { Empty, Problem } from "../surface/States.js";
import { Card } from "./Card.js";
import { NO_NOTES, type NoteDrafts } from "./coordinator-tab.js";
import { PerFolder } from "./PerFolder.js";
import "./rules.css";
import "./notes.css";

/**
 * The notes on each repository, now, after each change of MoonVane's and when you come back to the window, as you
 * may have edited a file; or why they can't be read. Null for neither yet.
 */
function useNotes(source: MoonVaneBridge["notes"], id: string) {
  const [notes, setNotes] = useState<FolderNotes[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => {
    const read = () =>
      source.on(
        id,
        (now) => {
          setNotes(now);
          setUnread(null);
        },
        (err) => setUnread(errorText(err)),
      );
    let stop = read();
    const again = () => {
      stop();
      stop = read();
    };
    window.addEventListener("focus", again);
    return () => {
      window.removeEventListener("focus", again);
      stop();
    };
  }, [source, id]);
  return { notes, unread };
}

/** Which session it is from, by its work item, and when; `from you` for a note of yours. */
const originOf = ({ from, at }: Note, now: number) =>
  [`from ${from === null ? "you" : shortName(from)}`, at !== null && clockTime(at, now)].filter(Boolean).join(" · ");

/** The newest first, and last those that say no time. */
const newestFirst = ({ subjects }: RepositoryNotes): Note[] =>
  subjects.flatMap((s) => s.notes).toSorted((a, b) => (b.at ?? 0) - (a.at ?? 0));

/** Goes to the first field that is still empty, else to the end of the note itself. */
function focusField(form: HTMLElement | null): void {
  const fields = [...(form?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(".kd-surf-input") ?? [])];
  const field = fields.find((f) => !f.value.trim()) ?? fields.at(-1);
  field?.focus();
  field?.setSelectionRange(field.value.length, field.value.length);
}

type Draft = { subject: string; text: string };

/** The row in which you type a note: a new one with its subject, or the words of one that is there. */
function NoteForm(props: {
  form: RefObject<HTMLFormElement | null>;
  draft: Draft;
  /** The subjects there are, to pick a new note's from; null for a note that has one. */
  subjects: readonly string[] | null;
  onDraft: (draft: Draft) => void;
  onSave: () => Promise<void>;
  onClose: () => void;
}) {
  const { form, draft, subjects, onDraft, onSave, onClose } = props;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const names = useId();
  const write = (part: Partial<Draft>) => {
    setProblem(null);
    onDraft({ ...draft, ...part });
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    onSave()
      .then(onClose, (err: unknown) => {
        setProblem(errorText(err));
        focusField(form.current);
      })
      .finally(() => setSaving(false));
  };
  // A note is one line, however many it takes here.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    form.current?.requestSubmit();
  };
  const field = { className: "kd-surf-input", readOnly: saving, "aria-invalid": problem !== null };
  return (
    <form ref={form} className="kd-surf-row" onSubmit={save}>
      <div className="kd-surf-row-main kd-surf-field">
        {subjects && (
          <>
            <input
              {...field}
              type="text"
              aria-label="Subject"
              placeholder="Subject, such as Build and install"
              list={names}
              value={draft.subject}
              onChange={(e) => write({ subject: e.target.value })}
            />
            <datalist id={names}>
              {subjects.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </>
        )}
        <textarea
          {...field}
          rows={1}
          aria-label="Note"
          placeholder="What a later session should know, in one line"
          value={draft.text}
          onKeyDown={onKeyDown}
          onChange={(e) => write({ text: e.target.value })}
        />
      </div>
      <span className="kd-surf-row-beside">
        <Button variant="quiet" onClick={onClose}>
          Discard
        </Button>
        <Button variant="primary" type="submit" kbd="↵">
          Save note
        </Button>
      </span>
      {problem && (
        <p className="kd-sheet-error" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

/** The notes themselves, with the rows you type in, and what adds and rewords one under them. */
function Lines(props: {
  notes: RepositoryNotes;
  /** The repository's name. */
  name: string;
  /** `E` and `N` write here. */
  keys: boolean;
  now: number;
  drafts: NoteDrafts;
  onDraft: (part: Partial<NoteDrafts>) => void;
  onAdd: (note: Draft) => Promise<void>;
  /** Gives the id the note then has. */
  onEdit: (note: string, text: string) => Promise<string>;
  onRemove: (note: string) => Promise<void>;
}) {
  const { notes, name, keys, now, drafts, onDraft, onAdd, onEdit, onRemove } = props;
  const { added, edited } = drafts;
  const list = newestFirst(notes);
  const editForm = useRef<HTMLFormElement>(null);
  const addForm = useRef<HTMLFormElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  /** The note you were on last, for Edit. */
  const last = useRef<string | null>(null);
  const stand = ({ id }: Note) => {
    last.current = id;
  };
  const [kept, setKept] = useState<string | null>(null);
  const edit = (note: Note | undefined) => {
    // One you began and didn't save stays: another would take its place.
    if (!edited && note) flushSync(() => onDraft({ edited: { note: note.id, text: note.text } }));
    focusField(editForm.current);
  };
  const add = () => {
    flushSync(() => onDraft({ added: added ?? { subject: "", text: "" } }));
    focusField(addForm.current);
  };
  const editLast = () => edit(list.find((n) => n.id === last.current) ?? list[0]);
  useSingleKey(keys, "e", editLast);
  useSingleKey(keys, "n", add);
  const remove = ({ id, text }: Note) => {
    setKept(null);
    // The button goes with its row. Another row's Remove would take a held ↵.
    addButton.current?.focus();
    onRemove(id).catch((err: unknown) => setKept(`“${text}” is still there: ${errorText(err)}`));
  };
  const editing = edited && (
    <NoteForm
      form={editForm}
      draft={{ subject: "", text: edited.text }}
      subjects={null}
      onDraft={({ text }) => onDraft({ edited: { ...edited, text } })}
      onSave={() =>
        onEdit(edited.note, edited.text).then((id) => {
          last.current = id;
        })
      }
      onClose={() => {
        flushSync(() => onDraft({ edited: null }));
        editButton.current?.focus();
      }}
    />
  );
  return (
    <>
      <Card title={`Notes for ${name}`}>
        {list.length === 0 && !added && !edited && (
          <Empty icon="list">
            No notes yet. The coordinator writes one when a session reports something it learned.
          </Empty>
        )}
        {list.map((note) =>
          note.id === edited?.note ? (
            <Fragment key={note.id}>{editing}</Fragment>
          ) : (
            <div key={note.id} className="kd-surf-row" data-clicks>
              <button
                type="button"
                className="kd-surf-row-main"
                title="Edit"
                onFocus={() => stand(note)}
                onClick={() => edit(note)}
              >
                <RowWords title={note.text} subtitle={originOf(note, now)} />
              </button>
              <span className="kd-surf-row-beside">
                <Button
                  variant="quiet"
                  aria-label={`Remove “${note.text}”`}
                  onFocus={() => stand(note)}
                  onClick={() => remove(note)}
                >
                  Remove
                </Button>
              </span>
            </div>
          ),
        )}
        {/* Its line was removed or changed meanwhile. What you typed is still yours to copy, and saving says why not. */}
        {!list.some((n) => n.id === edited?.note) && editing}
        {added && (
          <NoteForm
            form={addForm}
            draft={added}
            subjects={notes.subjects.map((s) => s.name)}
            onDraft={(draft) => onDraft({ added: draft })}
            onSave={() =>
              onAdd(added).then(() => {
                // The newest, which Edit then takes.
                last.current = null;
              })
            }
            onClose={() => {
              onDraft({ added: null });
              addButton.current?.focus();
            }}
          />
        )}
      </Card>
      {kept && <Problem title="Couldn't remove a note.">{kept}</Problem>}
      <div className="kd-notes-do">
        {(list.length > 0 || edited) && (
          <Button ref={editButton} variant="secondary" {...(keys ? { kbd: "E" } : {})} onClick={editLast}>
            Edit
          </Button>
        )}
        <Button ref={addButton} variant="secondary" {...(keys ? { kbd: "N" } : {})} onClick={add}>
          New note
        </Button>
      </div>
    </>
  );
}

/** The subjects of one repository's notes, which a session that starts there is told. */
function Index({ title, subjects }: { title: string; subjects: RepositoryNotes["subjects"] }) {
  return (
    <Card title={title} note="read at each start">
      {subjects.map(({ name, notes: { length } }) => (
        <div key={name} className="kd-surf-row">
          <div className="kd-surf-row-main">
            <RowWords title={name} subtitle={`${length} ${length === 1 ? "line" : "lines"}`} />
          </div>
        </div>
      ))}
    </Card>
  );
}

export function NotesPage(props: {
  /** The coordinator's session. */
  id: string;
  source: MoonVaneBridge["notes"];
  /** By folder. */
  drafts: Readonly<Record<string, NoteDrafts>>;
  onDraft: (folder: string, part: Partial<NoteDrafts>) => void;
  now: number;
}) {
  const { id, source, drafts, onDraft, now } = props;
  const { notes, unread } = useNotes(source, id);
  if (!notes && unread === null) return null;
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a tab's page takes focus, so the keys scroll it.
    <div className="kd-coordinator-page" role="tabpanel" aria-label="Notes" tabIndex={0} data-view-focus>
      <div className="kd-surf">
        <header>
          <h2 className="kd-surf-title">Notes</h2>
          <p className="kd-surf-meta">One set per repository. Every session it starts reads the index first.</p>
        </header>
        {unread !== null && <Problem title="Couldn't read the notes.">{unread}</Problem>}
        {notes && (
          <PerFolder folders={notes.map((n) => n.folder)}>
            {({ folder, name, keys }) => {
              const its = notes.find((n) => n.folder === folder);
              if (!its) return null;
              return (
                <>
                  {its.unread.map((why) => (
                    <Problem key={why} title="Couldn't read a file of notes, so nothing here is from it.">
                      {why}
                    </Problem>
                  ))}
                  {its.subjects.length > 0 && (
                    <Index title={notes.length === 1 ? "Index" : `Index for ${name}`} subjects={its.subjects} />
                  )}
                  <Lines
                    {...{ notes: its, name, keys, now }}
                    drafts={drafts[folder] ?? NO_NOTES}
                    onDraft={(part) => onDraft(folder, part)}
                    onAdd={({ subject, text }) => source.add(id, folder, subject, text)}
                    onEdit={(note, text) => source.edit(id, folder, note, text)}
                    onRemove={(note) => source.remove(id, folder, note)}
                  />
                </>
              );
            }}
          </PerFolder>
        )}
      </div>
    </div>
  );
}

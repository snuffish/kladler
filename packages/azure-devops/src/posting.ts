// How far a review you posted has come (issue 1855), in pull-posting.json in the profile: the window drops its drafts only
// once it has the answer, so a quit or a crash before that would have it offer what is already in Azure DevOps again.
// No Electron import, so tests use real files.

import { rename } from "node:fs/promises";
import { readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type PullKey, pullKeyOf } from "./inbox.js";
import { commentOf, type PostComment, type PostSettle, settleOf, stepOf } from "./post.js";

/** What of a review is in Azure DevOps, and what to say of the rest when nobody knows whether it is there too. */
export type SentReview = { pull: PullKey; comments: PostComment[]; settles: PostSettle[]; unsure: string | null };

function sentOf(value: unknown): SentReview {
  const { pull, comments, settles, unsure } = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  if (!Array.isArray(comments) || !Array.isArray(settles) || (typeof unsure !== "string" && unsure !== null))
    throw new Error("a posted review has its comments, its thread states and what is unsure");
  return { pull: pullKeyOf(pull), comments: comments.map(commentOf), settles: settles.map(settleOf), unsure };
}

const same = (a: PullKey, b: PullKey) =>
  a.organization === b.organization && a.repositoryId === b.repositoryId && a.id === b.id;

/** The reviews under way or just posted, until the window has put their drafts away. */
export class PostingReviews {
  private entries: Promise<SentReview[]> | null = null;
  /** The ones being posted now, whose drafts the window still waits to hear of. */
  private readonly active = new Set<PullKey>();
  private writing: Promise<void> = Promise.resolve();

  /** `failed` hears of a file that can't be read or written; the review goes out all the same. */
  constructor(
    private readonly file: string,
    private readonly failed: (what: string, err: unknown) => void,
  ) {}

  /**
   * Keeps that this review is on its way, before its first request; `sent` keeps how far it has come after each, and
   * `ended` that it stopped, with what is unsure.
   */
  async start(pull: PullKey, comments: readonly PostComment[], settles: readonly PostSettle[]) {
    this.active.add(pull);
    const keep = (posted: number, settled: number, unsure: string | null) =>
      this.change((all) => [
        ...all.filter((e) => !same(e.pull, pull)),
        { pull, comments: comments.slice(0, posted), settles: settles.slice(0, settled), unsure },
      ]);
    const sent = (posted: number, settled: number) =>
      keep(
        posted,
        settled,
        `MoonVane closed while it posted this review, so ${stepOf(posted, comments.length, settled, settles.length)} may have been posted. Check the pull request before posting again.`,
      );
    await sent(0, 0);
    return {
      sent,
      ended: async (posted: number, settled: number, unsure: string | null) => {
        await keep(posted, settled, unsure);
        this.active.delete(pull);
      },
    };
  }

  /** What the window has to put away: every review but those being posted now. */
  async left(): Promise<SentReview[]> {
    await this.writing;
    return (await this.read()).filter((e) => !this.isActive(e.pull));
  }

  /** The window's drafts are kept without what went out, so nothing of it is needed any more. */
  async putAway(): Promise<void> {
    await this.change((all) => all.filter((e) => this.isActive(e.pull)));
  }

  private isActive(pull: PullKey): boolean {
    return [...this.active].some((p) => same(p, pull));
  }

  private read(): Promise<SentReview[]> {
    this.entries ??= readJsonFile(this.file)
      .then((data) => (data === undefined ? [] : (data as unknown[]).map(sentOf)))
      .catch(async (err: unknown) => {
        this.failed("reading which reviews were being posted", err);
        await rename(this.file, `${this.file}.corrupt`).catch(() => undefined);
        return [];
      });
    return this.entries;
  }

  private change(to: (all: SentReview[]) => SentReview[]): Promise<void> {
    this.writing = this.writing.then(async () => {
      const before = await this.read();
      const next = to(before);
      if (before.length === 0 && next.length === 0) return;
      this.entries = Promise.resolve(next);
      await writeJsonAtomic(this.file, next, 0o600).catch((err: unknown) =>
        this.failed("keeping how far a review was posted", err),
      );
    });
    return this.writing;
  }
}

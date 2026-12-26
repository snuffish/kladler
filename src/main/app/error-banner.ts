// Non-modal runtime error banners (docs/design/README.md: "Errors are a banner, never a modal").
// Browser-safe: main and the renderer share AppError, and tests exercise the queue without Electron.

export type AppError = {
  /** Monotonic id for dismissing this banner entry. */
  id: string;
  /** Short heading naming what failed. */
  title: string;
  /** Detail text, including the log error id when available. */
  detail: string;
  /** What failed for many at once, such as sessions at launch: the banner names a few and lists them all when asked. */
  each?: { name: string; why: string; id: string }[];
};

/** Cap on concurrent banners so a storm of repeated failures never floods the window. */
export const MAX_ERROR_BANNERS = 10;

export class ErrorBannerQueue {
  private items: AppError[] = [];
  private nextId = 0;
  private readonly onChange: (errors: AppError[]) => void;

  constructor(onChange: (errors: AppError[]) => void) {
    this.onChange = onChange;
  }

  /** Adds a runtime error, deduplicating identical visible ones, and notifies listeners. */
  push(title: string, detail: string, each?: AppError["each"]): AppError {
    const existing = this.items.find((e) => e.title === title && e.detail === detail && e.each === each);
    if (existing) return existing;
    const entry: AppError = { id: String(++this.nextId), title, detail, ...(each && { each }) };
    this.items = [...this.items, entry].slice(-MAX_ERROR_BANNERS);
    this.onChange(this.list());
    return entry;
  }

  /** Removes the banner entry with `id` and notifies listeners when it existed. */
  dismiss(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((e) => e.id !== id);
    if (this.items.length === before) return false;
    this.onChange(this.list());
    return true;
  }

  /** Snapshot of active errors, oldest first, for initial hydration (`errors:get`) and pushes. */
  list(): AppError[] {
    return [...this.items];
  }
}

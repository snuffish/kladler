# 0056. The app's code is split by process, then by domain

- **Status:** Accepted
- **Date:** 2026-12-22
- **Superseded in part by:** [1873](1873-views-stay-behind-boundaries.md) (every feature as a package, for view code)

## Context

43 main-process, preload and shared files sat loose at the top of `src/`, beside `renderer/` and `ui/`. A path didn't
say which process its code runs in, and name prefixes (`main-pulls`, `session-pool`, `workspace-store`) stood in for
folders.

Two other layouts were weighed:

- **Feature slices across processes** (`src/features/pulls/{main,view}`) put code of two processes side by side, against
  the one-job-per-process rule in `AGENTS.md`, and would overturn [decision 0007](0007-features-are-packages.md).
- **Every feature as a package**, as decision 0007 says, stays the long-term direction. It is much larger: each package
  needs its own TypeScript, test and Knip setup, and the app-area contract has to exist first.

## Decision

- **`src/main/`** holds the main process: `main.ts` at the top, the rest in a folder per domain (`app`, `windows`,
  `sessions`, `plans`, `pulls`, `settings`, `needs-you`, `feedback`).
- **`src/preload/`** holds the three preloads.
- **`src/shared/`** holds `ipc.ts` and the modules without Node or Electron imports that the renderer imports at run time.
  A file the renderer imports only as a type stays in `main/`.
- **`src/renderer/` and `src/ui/`** stay as they are.
- **Files keep their names.** The move is then a rename in git, which open branches can merge over.

## Consequences

- The build mirrors the folders: Electron starts `dist/main/main.js`, and the preloads are in `dist/preload/`.
- Some paths repeat themselves, such as `main/pulls/main-pulls.ts`. A later rename can drop the prefix.
- Older decision records and finished plan steps name the old paths. They say what was true then, so they stay.

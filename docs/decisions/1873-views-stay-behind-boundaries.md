# 1873. View code stays in the renderer, behind boundaries a test checks

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

[Decision 0007](0007-features-are-packages.md) makes each feature a package, and
[0056](0056-src-by-process.md) calls that the long-term direction for `src/`. The logic of Azure DevOps and of surfaces
is in packages; what draws them is in `src/renderer`. Snuffish asked whether the drawing could move into the packages too.

A trial moved `src/renderer/surface` and `src/ui` into two packages. Everything passed, and the pixels and the bundle
stayed the same. But the value came from untangling a few imports, which needs no package, while the move changed about
300 files and would have conflicted with most open pull requests. For pull requests a package fits worse: since December
19 their view changed with the review in 47% of its commits, and with `packages/azure-devops` in 27%. The findings are in
[Should render logic live in its package?](https://claude.ai/artifact/56vK3p1eALTWabZGpyeZKD)

Three ways on were weighed: enforce the boundaries and leave the files, move `surface` alone, or move all three views.
Snuffish picked the first on 2026-12-26.

## Decision

- **View code stays in `src/renderer`.** This replaces point 1 of 0007 for what a feature draws, and the long-term
  direction in 0056. `core`, `dsl` and `azure-devops` stay packages, and keep holding no React.
- **The views `surface`, `devops` and `pulls` never import each other**, types included.
- **What they share imports no view.** That is `code`, `find`, `list`, `parts` and `review` in `src/renderer`, and
  `src/ui/components`. They may use each other and the helpers beside `main.tsx`.
- **The rest of the app may import a view**, and a view may use the chat, a session or the window. Those ties are real:
  a review talks to a session, and the sidebar counts pull requests.
- `tests/build/import-boundary.test.ts` fails on an import that breaks this.

## Consequences

- A helper that a second view needs moves to a shared folder instead of being imported from the first.
- The test reads direct imports only. `linked.tsx` names both views' items, so each can open the other's.
- A move into packages stays possible, and gets easier the longer the boundaries hold. Look at it again if something
  outside this window has to draw surfaces, or if someone else starts to ship a feature.

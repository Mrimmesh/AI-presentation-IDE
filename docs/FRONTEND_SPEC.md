# SlideForge Frontend Specification

## Product and ownership

SlideForge is a source-first presentation app for STEM lecturers. It is an IDE
for source-authored slides, not a canvas editor: no drag-and-drop canvas,
WYSIWYG text boxes, template marketplace, or visual layout designer. Present
only built outputs; never show source code in presenter mode.

## Stack

React 18, strict TypeScript, Vite, Tailwind CSS, Zustand, CodeMirror 6, pdfjs,
lucide-react, resizable panels, Vitest with Testing Library, and Playwright.
Self-host Inter and JetBrains Mono using `@fontsource`.

## API access

`src/api` owns an `ApiClient` interface with `HttpApiClient` and in-memory
`MockApiClient` implementations. Select mock/live through `VITE_API_MODE`.
Generate contract types from `contract/openapi.yaml` with
`openapi-typescript`. Keep mock data and placeholder PDF, MP4 and poster assets
inside `/frontend`, each smaller than 200 KB.

## Design system

Use CSS variables for color, 4 px-grid spacing, radius, shadow and motion.
Default to dark theme, provide light theme, and follow the system setting on
first launch. Use one accent color, crisp borders, generous whitespace, strong
contrast, 120–180 ms motion and `prefers-reduced-motion`.

Build keyboard-accessible primitives under `src/ui`: Button, IconButton, Tabs,
Tooltip, Dialog, Menu, Toast, Badge, Kbd, Spinner, Skeleton, EmptyState and
SplitPane. Provide visible focus rings, ARIA roles and WCAG AA contrast. A
`/kitchen-sink` route demonstrates every primitive in both themes.

## Screens

### Welcome and workspace

Welcome supports recent projects, opening by path, opening the demo and creating
a project. The workspace top bar shows project/build status, Build slide
(Ctrl/Cmd+Enter), Build all, Split/Code only/Preview only presets, theme,
Export and Present.

The left sidebar has Slides and Files tabs. Slides show type, build status and
first-page/poster thumbnails, with New text/video, Duplicate, confirmed Delete,
Move up/down and drag reorder actions. Files displays the project tree.

The center has editor tabs for `slide.tex`, `override.tex`, figures, `scene.py`
and `slide.json`; include line numbers, diagnostic gutter markers, dirty state,
Ctrl/Cmd+S and optional autosave.

The right pane is read-only and shows built output only. Text slides use PDF
preview with overlay page controls. Video slides show title, caption, player,
quality badge, Mark verified and Render final quality controls. Show a stale
banner when source changed after build.

The bottom console has Build log filters, Problems with jump-to-file/line,
Jobs with progress/cancel, and Toolchain with installed/missing tools and a
visible mock-mode notice.

### Presenter

`/present` is fullscreen, renders PDF at device resolution, and shows video
title/player/caption. Support Right, Space and PageDown (next); Left and
PageUp (previous); Home/End; G (jump); B (blackout); F (fullscreen); N (notes);
T (timer); and Esc (exit). Preload the next slide's assets.

`/presenter-view` opens in a second window and synchronizes using
`BroadcastChannel`: current/next slide, notes, timer and slide counter. A
pre-flight dialog lists stale, failed and never-built slides, with Full, Core
only and Skip appendix filters. Later add hold-L laser, P pen toggle and C
clear.

### Other dialogs and quality

Export supports depth filtering and skip/placeholder video slides. Settings
include theme, editor font size, autosave and API base URL. Ctrl/Cmd+K opens a
command palette with every action; `?` opens shortcut help.

Provide skeletons, empty states, retryable error boundaries, toasts and a clear
backend-unreachable banner. Store only UI preferences in localStorage (layout,
theme and recent projects), never project content. Support widths down to
1100 px. Lazy-load pdfjs and CodeMirror language modes.

## Milestones

- F0: scaffold, tokens, primitives, kitchen sink, checks, Playwright and mock mode.
- F1: app shell, resizable layout, welcome, mock API and project loading.
- F2: slide list, file tree, editor tabs, saving and slide actions.
- F3: PDF/video preview, builds/jobs, console and Problems jump-to-source.
- F4: presenter, presenter view and pre-flight.
- F5: export, settings, command palette, shortcut help, pen and laser pointer.
- F6: generated live API types, real backend integration in mock-builder mode,
  and contract mismatch fixes through request files.
- F7: accessibility, performance, code splitting, errors/empty states and
  screenshots under `docs/progress/screens/`.

Each milestone requires passing checks, Playwright screenshots of new screens
and an updated progress entry.

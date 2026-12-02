# Snap — Architecture & Conventions

This is a personal macOS menubar screenshot app. Structure and conventions follow the [Gitify](https://github.com/gitify-app/gitify) reference architecture.

## Project Structure

```
src/
├── main/                         # Electron main process
│   ├── index.ts                  # Slim entry: stream guards, app.whenReady, lifecycle events
│   ├── config.ts                 # Tray icon creation, window defaults
│   ├── utils.ts                  # File ops, icns path lookup, duplicate helpers
│   ├── database.ts               # SQLite setup and CRUD (better-sqlite3)
│   ├── settings.ts               # User settings store (userData/settings.json)
│   ├── clipboard.ts              # Copy an image file to the clipboard
│   ├── capture.ts                # Screen capture (screencapture CLI)
│   ├── capture-flow.ts           # Capture orchestration: countdown, insert snap, open window, vision
│   ├── snap-window.ts            # Floating snap window lifecycle
│   ├── menu-window.ts            # Context menu popup window lifecycle
│   ├── browser-window.ts         # Library browser window lifecycle
│   ├── settings-window.ts        # Settings window lifecycle + SETTINGS_UPDATED broadcast
│   ├── handlers/                 # IPC handlers grouped by DOMAIN (not by Electron API)
│   │   ├── index.ts              # registerAllHandlers() — entry point
│   │   ├── app.ts                # APP_VERSION, APP_QUIT, WINDOW_HIDE
│   │   ├── capture.ts            # CAPTURE_START (immediate or timed), CAPTURE_CANCEL
│   │   ├── snap.ts               # Snap window operations (move, opacity, copy, etc.)
│   │   ├── annotations.ts        # Save/load annotations, composite export file + thumbnail
│   │   ├── library.ts            # Snaps, tags, rename, duplicate, drag-out, app icons
│   │   ├── menu.ts               # Context menu popup open/dismiss/action
│   │   └── settings.ts           # SETTINGS_GET/UPDATE (validates + registers shortcuts), open, suspend
│   └── lifecycle/                # App lifecycle phases
│       ├── index.ts              # Re-exports
│       ├── shortcuts.ts          # registerShortcuts(settings), suspendShortcuts()
│       └── tray.ts               # createTrayApp(), tray hide logic, native context menu
│
├── preload/
│   └── index.ts                  # contextBridge API exposed as window.snap
│
├── shared/                       # Types & constants used by both main and renderer
│   ├── constants.ts              # APP_NAME, WINDOW_CONFIG, CAPTURE_SHORTCUT, etc.
│   ├── events.ts                 # IPC event name constants
│   ├── settings.ts               # Settings type, defaults, accelerator parsing/formatting
│   ├── annotation-types.ts       # Annotation type discriminated union
│   └── tag-colors.ts             # Tag color utilities
│
└── renderer/                     # React UI
    ├── App.tsx                   # Menubar tray root component
    ├── App.test.tsx              # Co-located test
    ├── index.tsx, index.html     # Tray entry point
    ├── index.css                 # Tailwind + global styles
    ├── types.ts                  # SnapItem and other cross-domain types
    ├── global.d.ts               # window.snap type declarations
    │
    ├── tray/                     # THIN entry point — index.html + index.tsx only
    ├── library/                  # THIN entry point for library window
    ├── snap/                     # THIN entry point for floating snap window
    ├── menu/                     # THIN entry point for context menu popup
    ├── settings/                 # THIN entry point for the settings window
    │
    ├── components/               # All React components, organized by feature domain
    │   ├── icons/                # All SVG icon components (PointerIcon, TrashIcon, etc.)
    │   ├── tray/                 # SnapGrid, SnapGridItem (menubar tray UI)
    │   ├── library/              # LibraryApp, LibraryGrid, FilterPanel, TagItem, etc.
    │   ├── snap-viewer/          # SnapViewer, AnnotationLayer (floating snap window)
    │   ├── context-menu/         # ContextMenu, MenuApp (popup context menu window)
    │   └── settings/             # SettingsApp, ShortcutRecorder (settings window)
    │
    ├── hooks/                    # Custom React hooks (useAnnotations, useSettings, etc.)
    │
    └── __helpers__/              # Test infrastructure
        └── setup.ts              # Vitest setup, window.snap mocks
```

## Conventions

### Tests are co-located
- `Component.tsx` sits next to `Component.test.tsx` — NO `__tests__/` directories
- Test setup lives in `src/renderer/__helpers__/setup.ts`
- Run tests: `pnpm test`

### Components are organized by feature domain, not by "shared vs page-specific"
- Components that belong to the library UI go in `components/library/`
- Components that belong to the snap viewer go in `components/snap-viewer/`
- Reusable icon components go in `components/icons/`
- Do NOT create a generic `components/` dump — always pick a domain

### Icons are components, not inline SVGs
- All SVG icons live in `src/renderer/components/icons/index.tsx`
- Import from `'../icons'` — never inline a `<svg>` in a feature component
- Pattern: each icon is a named export returning a JSX `<svg>` element

### Each window has a thin entry point directory
- `src/renderer/{tray,library,snap,menu,settings}/` contain only `index.html` and `index.tsx`
- The entry `index.tsx` imports its root React component from `components/{domain}/`
- Vite config (`vite.config.ts`) declares each as a `rollupOptions.input` entry

### IPC handlers are grouped by domain
- `src/main/handlers/{app,capture,snap,annotations,library,menu,settings}.ts`
- Each file exports a `register*Handlers(mb, notifyTrayUpdated?)` function
- `handlers/index.ts` calls them all from `registerAllHandlers()`
- Group by what the handlers DO (snap operations, library CRUD), not by Electron API type

### Lifecycle phases are explicit
- `src/main/lifecycle/` contains setup code split by phase
- `tray.ts` (menubar creation) and `shortcuts.ts` (global shortcut registration) — add more as needed (e.g., `first-run.ts`)

### Types
- Cross-domain types in `src/renderer/types.ts` and `src/shared/*.ts`
- Domain-specific types stay with their domain (e.g., `annotation-types.ts`)

### Hooks
- Custom React hooks in `src/renderer/hooks/`
- Naming: `use*.ts`
- Each hook encapsulates side effects so components stay declarative

### Naming
- Components use PascalCase (`LibraryGrid.tsx`)
- Hooks use camelCase with `use` prefix (`useAnnotations.ts`)
- Test files: `Component.test.tsx`
- Feature-specific directory names use kebab-case (`snap-viewer/`, `context-menu/`)

### Styling
- Tailwind CSS for all styling
- Global styles in `src/renderer/index.css`
- No CSS modules, no component-scoped CSS
- Biome config has `noSvgWithoutTitle` and `noNoninteractiveTabindex` disabled (desktop app context)

## Data model

Snaps are stored in SQLite via `better-sqlite3`:

- `snaps` table — id, name, filePath, thumbPath, sourceApp, width, height, posX, posY, opacity, hasShadow, isOpen, createdAt, annotations (JSON), thumbnailUpdatedAt
- `snap_tags` table — (snap_id, tag) composite key with cascade delete on snap

Images live at `~/Library/Application Support/Snap/snaps/` with thumbnails at `snaps/thumbs/`.

## Window lifecycle

Five window types:

1. **Menubar tray** — transparent, frameless, always-on-top popup under the tray icon, 400x500; the renderer paints a rounded panel that fills the window and AppKit draws the shadow from that shape (`hasShadow: true`, `invalidateShadow()` on show). Shows SnapGrid.
2. **Floating snap** (one per open snap) — frameless, transparent, always-on-top, draggable, shows SnapViewer
3. **Context menu popup** (transient) — small popup for snap's context menu, shows MenuApp
4. **Library browser** (singleton) — standard macOS window, resizable, shows LibraryApp
5. **Settings** (singleton) — fixed-size standard window, shows SettingsApp

All windows share a preload script that exposes `window.snap` with typed APIs.

## Key patterns

- **State persistence**: snap close saves posX/posY/opacity/hasShadow/isOpen to DB; reopen restores them
- **Composite export**: once the image is loaded and whenever annotations change, the viewer flattens image + Konva stage and sends it to main (`SNAP_SAVE_COMPOSITE`), which writes `snaps/annotated/<id>.png` (removed again when the annotations are cleared) and regenerates the thumbnail. `exportPathFor(snap)` picks that file over the capture, so drag-out hands other apps the annotated image.
- **Tag colors**: tags get auto-assigned colors via `src/shared/tag-colors.ts` (in progress)
- **Tray refresh**: `notifyTrayUpdated()` sends `SNAPS_UPDATED` to both tray and library windows
- **Smart tray hide**: tray stays open for snap interactions, closes when focus leaves app or goes to library
- **Settings**: `src/main/settings.ts` owns `userData/settings.json` (shortcuts + copy-on-capture). `SETTINGS_UPDATE` validates the chord (shared `validateShortcuts`), re-registers global shortcuts, and only persists if the OS accepted them; the result carries per-action errors for the UI. Renderers read via `useSettings()` and get `SETTINGS_UPDATED` pushes. While the recorder is active, `SETTINGS_SUSPEND_SHORTCUTS` unregisters the hotkeys so the current chord can be re-recorded.
- **Drag out**: grid items are `draggable`; the renderer cancels the HTML drag and sends `LIBRARY_START_DRAG` with snap ids, and main calls `webContents.startDrag` with `exportPathFor` of each snap (the library drags the whole selection when a selected item is dragged).
- **Timed capture**: `capture-flow.ts` owns the countdown (not `screencapture -T`) so it can show the seconds left as the tray icon's title, mirror them to the tray popup (`CAPTURE_COUNTDOWN`) for a Cancel button, and be cancelled — re-pressing the timed shortcut cancels. Both shortcuts and the tray's IPC go through `startCapture()`.

## Adding a feature

1. Identify the domain — tray, library, snap-viewer, context-menu, or a new one
2. Add components to `src/renderer/components/{domain}/` with co-located tests
3. If it needs IPC, add events to `src/shared/events.ts`, preload method in `src/preload/index.ts`, handler in `src/main/handlers/{domain}.ts`
4. Custom hooks go in `src/renderer/hooks/`
5. If adding a new window, create a thin entry in `src/renderer/{name}/`, add to `vite.config.ts`, and create `src/main/{name}-window.ts`

## Reference

Gitify is the architectural reference: `~/Projects/examples/gitify`. When in doubt about where something should go, check how Gitify does it.

## Build & dev

- `pnpm dev` — start Vite + Electron
- `pnpm build` — production build
- `pnpm package:macos` — create DMG
- `pnpm test` — run vitest with coverage
- `pnpm lint:check` — Biome lint (no auto-fix)
- `pnpm lint` — Biome lint with auto-fix
- `pnpm typecheck` — `tsc --noEmit`
- `pnpm verify` — lint + typecheck + tests (the quality gate)

Kill stale Electron processes before restarting: `pkill -f "Electron"`

## Release

Snap installs through Homebrew from GitHub Releases (`Casks/snap.rb`). A release is a `Release vX.Y.Z` commit on `main` that sets `package.json`'s version, plus its tag: push both (`git push origin main vX.Y.Z`). The tag runs `.github/workflows/release.yml`, which builds `Snap.app` on a macOS runner, attaches `Snap-X.Y.Z-arm64.zip` to release `vX.Y.Z` (`scripts/publish-release.sh`; it creates the release with generated notes unless one exists already) and commits the new version and sha256 to the cask on `main`. Pull before the next commit: that bot commit lands on `main`. Replace the generated notes afterwards with `gh release edit vX.Y.Z --notes-file …`.

Releases are signed with the self-signed `Snap Release` certificate held in the repo secrets `SNAP_SIGNING_P12` and `SNAP_SIGNING_PASSWORD` (`scripts/create-signing-identity.sh` made it; running it again replaces it). The same certificate on every release keeps the app's designated requirement stable, which is what macOS ties Snap's Screen Recording permission to; an ad-hoc signature is a new requirement on every build. The workflow fails without the secrets, and `publish-release.sh` refuses a build that came out ad-hoc signed.

## Quality gate (do not skip)

**Never commit without a clean `pnpm verify`.** That single command runs:

1. `biome check` — lint (warnings don't block, errors do)
2. `tsc --noEmit -p tsconfig.json` — typecheck (any error blocks)
3. `vitest run` — tests (any failure blocks)

A pre-commit hook (`simple-git-hooks`, installed via `postinstall`) runs `pnpm verify` automatically. It is a safety net, not the primary check. **Run `pnpm verify` yourself before you stage**, so you discover failures while you can still iterate cheaply instead of at commit time.

If the hook ever needs to be bypassed for a genuine emergency, use `git commit --no-verify` — but treat that as an event worth a follow-up, not a regular escape hatch.

Why this matters: this repo doesn't run `tsc --noEmit` as part of `pnpm test` or `pnpm build` (electron-vite handles bundling without strict typecheck). So a pure-types regression — wrong shape passed to a function, missing field, etc. — won't surface unless `tsc --noEmit` runs. The gate is the only thing that catches that class of bug.

When fixing biome warnings: prefer real fixes over inline suppressions. Acceptable suppression patterns:
- `useExhaustiveDependencies` on effects that intentionally run once or use cache-bust signals — suppress with `biome-ignore` and a one-line reason.
- `noNonNullAssertion` in test code (e.g. `container.querySelector('img')!` after `waitFor`) — already silenced for `*.test.ts(x)` via biome.json override.
- `noNonNullAssertion` in production code — replace with an explicit null check, don't suppress.

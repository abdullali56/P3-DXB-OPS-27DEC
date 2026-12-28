# Arrivals Feed Notebook.txt Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Notebook.txt on the standalone Arrivals Feed tab easier to scan and use: a wrapped grouped toolbar (no hidden horizontal scroll), a clear Notes drawer, no dead filter, and favorites that survive a reload.

**Architecture:** Add an `embedded` variant to the existing `NotebookTextTool`. The Arrivals Feed aside uses `embedded`; the floating workspace window and PiP keep the current behavior by default. Notes, files and storage stay in the same `dxb_notebook_text_state_v1` record. No new mapping, socket, or operational data change.

**Tech Stack:** React 19, TypeScript, Tailwind theme tokens, tsx test scripts, Playwright (`playwright-core` + Edge) for runtime check.

**Spec:** This plan. Scope: Notebook.txt in the standalone Arrivals Feed aside, plus small shared fixes that apply to all notebook instances (aria labels, dead filter removal, persisted favorites).

## Global Constraints

- Change only Notebook.txt behavior and the Arrivals Feed aside. Do not touch flights, filters, Arrival Area grid, Status grid, AOCC Overview, departures, mappings, Gate Change Monitor, Paging Placard, Action Plan, ITT Bus, or chat.
- Floating Workspace Notebook window (App.tsx line ~1334) keeps its current toolbar and sidebar behavior. PiP (App.tsx) has no notebook.
- Keep all existing notebook features and storage key `dxb_notebook_text_state_v1`. Existing notes must load unchanged.
- Theme tokens only. No `slate`/`gray`/`black`/`white` classes, no `dark:`, no raw hex, no inline colors. `ThemeComplianceScanner` in `workspaceHub.test.ts` and `spreadsheetAndNotebook.test.ts` must report 0 violations for `NotebookTextTool.tsx`, and it must still call `useDXBTheme()`.
- Do not modify `P2-DXB-OPS-23DEC`. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`.
- No horizontal scroll in the embedded notebook toolbar at 390 px and at the 420 px aside width.

## Review Focus

- A note with a long filename must truncate in the list and in the header, not push the star/rename/delete buttons out.
- Unsaved edits must still show the UNSAVED badge and the discard confirm dialog after the layout change.
- The Notes drawer opened from the embedded toolbar must close on backdrop click, Escape, and note selection, and must not trap the editor on mobile.
- Favorites toggled on the embedded notebook must still be correct after reload and must not mark a note dirty.
- The floating Notebook window opened from Tools must look and work as before.

## Current Behavior (from inspection)

- `src/components/ArrivalsPanel.tsx` lines ~1729–1754: on the standalone tab only (`!isAoccOverview && notesOpen`), a `420/500px` aside holds a header ("Notebook.txt / Write and save plain text notes", hide button) and `<NotebookTextTool />`.
- `src/components/floating/NotebookTextTool.tsx`:
  - Toolbar: one `flex ... justify-between gap-2 overflow-x-auto scrollbar-none` row with 14+ buttons (Undo, Redo, Cut, Copy, Paste, +GST, Find, Mono/Sans, Wrap, S/M/L, Open, Save, Save As, .TXT). In the narrow aside it scrolls horizontally with no visible scrollbar. Icon-only buttons have `title` but no `aria-label`.
  - Sidebar: hidden by default; opens by a 3 px hover strip, a small search button, or the mobile folder button. Pin toggles `sidebarPinned`; auto-collapses on mouse leave after 400 ms. On desktop it is a flex column (`sm:w-60`) that pushes the editor; on mobile it is an absolute drawer with backdrop.
  - Filters: All Pages, Recent, Favorites, Categories, Last Modified. `Categories` has no data model and does nothing.
  - `starred` is local React state, starts empty on each load, so Favorites resets on reload. It is not saved.
  - `TextNoteItem` has `id, filename, content, updatedAt`. `NotebookTextStorage` has `activeNoteId, notes, useMonospace, fontSize, wordWrap, showLineNumbers`.
- Tests: `spreadsheetAndNotebook.test.ts` checks notebook helpers and theme scan; `workspaceHub.test.ts` checks theme scan for `NotebookTextTool.tsx`. No test checks the notebook layout today.

## Proposed Result (Arrivals Feed aside)

```
Notebook.txt · note-1.txt · SAVED                    Hide ›
┌──────────────────────────────────────────────────────┐
│ [Open] [Save] [Save As] [.TXT]                       │  Row 1: document
├──────────────────────────────────────────────────────┤
│ [Notes (2)] [↶] [↷] [Cut] [Copy] [Paste] [+GST]     │  Row 2: notes + edit
│ [Find] [Mono] [Wrap] [S][M][L]                       │  (wraps, no scroll)
├──────────────────────────────────────────────────────┤
│ Start typing plain text shift notes (.txt)...        │  editor
│                                                      │
├──────────────────────────────────────────────────────┤
│ Ln 1, Col 1 · Lines 2 · Words 3 · Chars 13   ● Saved │
└──────────────────────────────────────────────────────┘
```

- Toolbar wraps onto rows. No horizontal scrollbar.
- Notes list opens from the visible `Notes (N)` button as a drawer over the editor. No hover strip, no pin, no auto-collapse in the embedded aside.
- Every icon-only button has `aria-label` equal to its `title`.
- No `Categories` filter button.
- Stars are saved inside the existing notebook storage record.

## Task 1: Persist notebook favorites

**Files:**
- Modify: `src/services/notebookTextService.ts`
- Modify: `src/components/floating/NotebookTextTool.tsx`
- Modify: `src/tests/spreadsheetAndNotebook.test.ts`

**Interfaces:**
- `NotebookTextStorage` gains optional `starredNoteIds?: string[]`.
- Produces `toggleStarredNoteId(ids: string[], id: string): string[]` in `notebookTextService.ts`. Returns a new array: removes `id` if present, adds it at the end if absent. No duplicates.

- [ ] **Step 1: Write the failing test**

In `spreadsheetAndNotebook.test.ts` section 7 (near the other notebook helper assertions), add:
```ts
assert.deepEqual(toggleStarredNoteId([], 'note-1'), ['note-1']);
assert.deepEqual(toggleStarredNoteId(['note-1', 'note-2'], 'note-1'), ['note-2']);
assert.deepEqual(toggleStarredNoteId(['note-1'], 'note-1'), []);
```
Import `toggleStarredNoteId` at the top of the test file with the other `notebookTextService` imports.

Run: `npx tsx src/tests/spreadsheetAndNotebook.test.ts`. Expected: FAIL (function not exported).

- [ ] **Step 2: Implement**

- `notebookTextService.ts`: add `starredNoteIds?: string[]` to `NotebookTextStorage`. In `loadNotebookStorage`, load `starredNoteIds: Array.isArray(parsed.starredNoteIds) ? parsed.starredNoteIds.filter((s: unknown) => typeof s === 'string' && s.trim()) : []`. Add `toggleStarredNoteId` as specified.
- `NotebookTextTool.tsx`: initialize `starred` from `initialStorage.starredNoteIds || []`. In the star button click, compute `const nextIds = toggleStarredNoteId(Array.from(starred), note.id)`, update `starred` with `new Set(nextIds)`, and call `saveNotebookStorage({ ...state, starredNoteIds: nextIds })` directly (do not change `savedSnapshots` or `saveState`, so starring never marks a note dirty).

- [ ] **Step 3: Run test**

Run: `npx tsx src/tests/spreadsheetAndNotebook.test.ts`. Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/services/notebookTextService.ts src/components/floating/NotebookTextTool.tsx src/tests/spreadsheetAndNotebook.test.ts
git commit -m "feat: persist Notebook.txt favorite stars"
```

---

### Task 2: Embedded notebook layout for the Arrivals Feed aside

**Files:**
- Modify: `src/components/floating/NotebookTextTool.tsx`
- Modify: `src/components/ArrivalsPanel.tsx` (line ~1752 only)
- Modify: `src/tests/spreadsheetAndNotebook.test.ts`

**Interfaces:**
- Consumes: nothing from Task 1 except the existing `state` and `saveNotebookStorage`.
- `NotebookTextToolProps` gains `embedded?: boolean`.
- `ArrivalsPanel.tsx` renders `<NotebookTextTool embedded />` inside the notebook aside.

- [ ] **Step 1: Write the failing source checks**

In `spreadsheetAndNotebook.test.ts` section 8 (after the theme scan loop), add:
```ts
const notebookSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/floating/NotebookTextTool.tsx'), 'utf-8');
const arrivalsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ArrivalsPanel.tsx'), 'utf-8');
assert(notebookSrc.includes('embedded?: boolean'), 'NotebookTextTool has an embedded prop');
assert(arrivalsSrc.includes('<NotebookTextTool embedded />'), 'ArrivalsPanel uses the embedded NotebookTextTool');
assert(notebookSrc.includes('Notes (') && notebookSrc.includes('embeddedToolbar'), 'Embedded notebook has a Notes button and a wrapped toolbar container');
assert(!notebookSrc.includes("label: 'Categories'"), 'Dead Categories filter is removed');
```
Run: `npx tsx src/tests/spreadsheetAndNotebook.test.ts`. Expected: FAIL.

- [ ] **Step 2: Implement in `NotebookTextTool.tsx`**

1. Add `embedded?: boolean` to props (default `false`).
2. Toolbar:
   - Keep all buttons and actions exactly as they are.
   - Wrap the toolbar in a variable class: when `embedded`, use a column wrapper `embeddedToolbar px-2.5 py-2 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex flex-col gap-1.5 shrink-0` with two `flex flex-wrap items-center gap-1` rows. Row 1 holds Open, Save, Save As, .TXT. Row 2 holds the `Notes (N)` button (embedded only), Undo, Redo, Cut, Copy, Paste, +GST, Find, Mono/Sans, Wrap, S/M/L. Do not change the default (non-embedded) toolbar markup.
   - In embedded mode, all toolbar buttons use `min-h-[32px]`; icon-only buttons get `aria-label` matching their `title` (apply the `aria-label` in both modes; it is safe).
   - Embedded `Notes ({state.notes.length})` button: `type="button"`, `aria-expanded={sidebarOpen}`, `onClick={() => setSidebarOpen((p) => !p)}`, FolderOpen icon, `border` + `bg-[var(--theme-card-secondary)]` classes like other toolbar buttons. Active state when `sidebarOpen`: `bg-sky-500/15 border-sky-500/40 text-sky-500`.
   - Do not render the `sm:hidden` folder button at the top-left of the default toolbar in embedded mode.
3. Sidebar:
   - In embedded mode, do not render the hover trigger strip, the floating search button, the Pin button, or the desktop collapse-on-leave behavior. Set `scheduleSidebarCollapse` to return early when `embedded`.
   - Sidebar classes when `embedded`: open → `flex absolute inset-y-0 left-0 z-30 w-72 max-w-[85%] shadow-2xl`; closed → `hidden`. Drop `sm:relative sm:w-60` in embedded mode.
   - Backdrop: show the fixed overlay when `sidebarOpen` in embedded mode at all widths; clicking closes. Keep `sm:hidden` backdrop only for the default mode.
   - Selecting a note in embedded mode always sets `sidebarOpen(false)` (do not require unpinned).
   - Add `onKeyDown` Escape close at the component root: when `sidebarOpen && embedded`, close it.
4. Filters: remove the `{ key: 'categories', label: 'Categories' }` entry from the filter button array (both modes; it had no effect).
5. Footer: in embedded mode hide the `UTF-8 · Plain Text` span.
6. Keep `data-design-id`/aria/reading order intact. No new colors; reuse existing classes.

- [ ] **Step 3: Implement in `ArrivalsPanel.tsx`**

1. Change `<NotebookTextTool />` (inside the `!isAoccOverview && notesOpen` aside) to `<NotebookTextTool embedded />`.
2. Update the aside header subtitle text to `Plain-text notes · saved on this device`.
3. Add `aria-expanded={notesOpen}` and `aria-controls` is not required; keep the existing hide button.

- [ ] **Step 4: Run tests and checks**

Run:
- `npx tsx src/tests/spreadsheetAndNotebook.test.ts` → PASS
- `npx tsx src/tests/workspaceHub.test.ts` → PASS
- `npm run test:compliance` → 8 passed, 0 failed
- `npx tsc --noEmit` → exit 0
- `npm run build` → exit 0

- [ ] **Step 5: Commit**

```bash
git add src/components/floating/NotebookTextTool.tsx src/components/ArrivalsPanel.tsx src/tests/spreadsheetAndNotebook.test.ts
git commit -m "feat: polish Notebook.txt layout on Arrivals Feed"
```

---

### Task 3: Runtime verification

**Files:** none (verification only). Write results to `progress.md`.

- [ ] **Step 1: Browser check (Playwright, dev server on 127.0.0.1:3000, Arrivals Feed tab)**

1. Open Notebook.txt (button "Show Notebook.txt" if hidden). Confirm the two toolbar rows are visible.
2. At 1440 px (aside 500 px) and 390 px: toolbar container `scrollWidth <= clientWidth`, rows wrap, no horizontal scroll. Panel itself has no horizontal overflow.
3. Click `Notes (N)`: drawer opens over the editor. Click a note: it opens, drawer closes. Open again, click backdrop: closes. Open again, press Escape: closes.
4. Confirm no `Categories` filter button.
5. Star a note, reload the page: the note is still starred and `● Saved` stays green (not dirty).
6. Type text: badge shows `UNSAVED CHANGES`. Save: `SAVED`.
7. Open the floating Notebook window from Tools (Workspace Hub): confirm the original single toolbar row and hover sidebar still work and look unchanged.
8. Confirm the Arrivals Filter grids and table are unchanged.

- [ ] **Step 2: Update `progress.md` and commit the docs only**

```bash
git add progress.md
git commit -m "docs: record Notebook.txt Arrivals Feed polish verification"
```

## Self-Review

- Spec coverage: embedded toolbar, wrapped rows, Notes drawer, dead filter removal, persisted favorites, aria labels, floating window untouched, verification. Each item maps to Task 1–3.
- Interfaces: `embedded?: boolean`, `toggleStarredNoteId`, `starredNoteIds` match across tasks.
- Review Focus items each have a check in Task 2 tests or Task 3 runtime steps.

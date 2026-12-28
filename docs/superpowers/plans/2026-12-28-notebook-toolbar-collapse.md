# Notebook.txt Compact Toolbar (Show / Hide Tools) Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shrink the Notebook.txt toolbar on the Arrivals Feed aside. Show a short toolbar row by default. Let the user show or hide the full set of tool buttons with one click.

**Architecture:** Keep the `embedded` mode from the last change. Add one persisted boolean, `toolsOpen`, to the embedded toolbar only. Closed: one row with Save, `.TXT`, Notes (N) and a "Tools" toggle. Open: the existing full wrapped groups. Floating Notebook window keeps the current always-open toolbar. Storage is a separate localStorage key, so notebook content and the shared notebook storage record do not change.

**Tech Stack:** React 19, TypeScript, Tailwind theme tokens, tsx test scripts, Playwright (`playwright-core` + Edge).

**Spec:** This plan. Scope: Notebook.txt toolbar in the standalone Arrivals Feed aside.

## Global Constraints

- Change only the embedded Notebook toolbar (inside `src/components/floating/NotebookTextTool.tsx`) and its tests.
- Default state: tools hidden. One compact row: `Save`, `.TXT`, `Notes (N)`, `Tools ⌄` (or `Tools ⌃` when open).
- Open state: the full existing buttons (Open, Save, Save As, .TXT, Notes, Undo, Redo, Cut, Copy, Paste, +GST, Find, Mono/Sans, Wrap, S/M/L).
- Persist the show/hide choice in localStorage key `dxb_notebook_embedded_tools_open` (`'1'` open, anything else closed). Do not write it into `dxb_notebook_text_state_v1`.
- Never hide `Save` or the dirty/saved badge. Unsaved changes and Ctrl+S must keep working with tools hidden.
- Floating Notebook window and PiP: no change.
- Theme tokens only (`npm run test:compliance` 8/8, `ThemeComplianceScanner` in `workspaceHub.test.ts` and `spreadsheetAndNotebook.test.ts` 0 violations). No new colors, no glass effect. Liquid Glass UI is not used here because it adds new color/blur tokens outside the app theme system.
- Server side has no change. Do not modify `P2-DXB-OPS-23DEC`, mappings, flights, filters, or other modules. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`.

## Review Focus

- Tools hidden, then press Ctrl+S: the note saves and the badge changes from `UNSAVED CHANGES` to `SAVED`.
- Open the Notes drawer while tools are hidden, then reload: the drawer state resets closed and the tools state stays as saved.
- Keyboard focus order with tools hidden stays logical: Save → .TXT → Notes → Tools → editor.
- Long filename still truncates; the Tools button does not wrap onto a second line at 390 px.
- Floating Notebook window still shows every button in its original order.

## Current Layout (from screenshot and code)

Embedded toolbar (`.embeddedToolbar`, `NotebookTextTool.tsx`):
- Row 1: file icon, `/filename`, `SAVED` badge.
- Row 2: `Open | Save | Save As | .TXT`.
- Row 3–4: `Notes (N) | Undo | Redo | Cut | Copy | Paste | +GST | Find | Mono | Wrap | S | M | L`.

In the 500 px aside this takes about 200 px of height before the editor starts. Every button is always visible.

## Proposed Result

Closed (default):

```
Notebook.txt  /shift-handover.txt  SAVED            Hide ›
┌──────────────────────────────────────────────────────┐
│ [Save] [.TXT] [Notes (2)]                 [Tools ⌄]  │
├──────────────────────────────────────────────────────┤
│ Start typing plain text shift notes (.txt)...        │
```

Open (click `Tools ⌄`):

```
┌──────────────────────────────────────────────────────┐
│ [Save] [.TXT] [Notes (2)]                 [Tools ⌃]  │
├──────────────────────────────────────────────────────┤
│ [Open] [Save As] [Undo] [Redo] [Cut] [Copy] [Paste]  │
│ [+GST] [Find] [Mono] [Wrap] [S] [M] [L]              │
├──────────────────────────────────────────────────────┤
│ Start typing plain text shift notes (.txt)...        │
```

Decisions (my call; confirm or correct):
- Default is collapsed to save space. One click opens the full tools.
- Save and .TXT stay visible in both states, because they are the main actions.
- Keep the existing wrapped layout and order when open. Do not redesign button colors.

## Task 1: Collapsible embedded toolbar

**Files:**
- Modify: `src/components/floating/NotebookTextTool.tsx`
- Modify: `src/tests/spreadsheetAndNotebook.test.ts`

**Interfaces:**
- `NotebookTextTool` keeps the existing `embedded?: boolean` prop. No new props.
- Local state `toolsOpen` (embedded only), initialized from `localStorage.getItem('dxb_notebook_embedded_tools_open') === '1'` inside a `try/catch` (default `false`). Toggle writes `'1'` or `'0'`.

- [ ] **Step 1: Add the failing source checks**

In `spreadsheetAndNotebook.test.ts`, after the existing embedded notebook checks, add:
```ts
assert.ok(notebookSrc.includes('dxb_notebook_embedded_tools_open'), 'Embedded notebook persists the tools show/hide state');
assert.ok(notebookSrc.includes('Tools') && notebookSrc.includes('toolsOpen'), 'Embedded notebook has a Tools toggle for the full toolbar');
```
Run: `npx tsx src/tests/spreadsheetAndNotebook.test.ts`. Expected: FAIL.

- [ ] **Step 2: Implement in `NotebookTextTool.tsx`**

1. Add state near the other UI state:
```tsx
const [toolsOpen, setToolsOpen] = useState<boolean>(() => {
  try { return localStorage.getItem('dxb_notebook_embedded_tools_open') === '1'; } catch { return false; }
});
const toggleTools = () => setToolsOpen((prev) => { const next = !prev; try { localStorage.setItem('dxb_notebook_embedded_tools_open', next ? '1' : '0'); } catch {} return next; });
```
2. In the embedded actions container, hide with a class or conditional render when `!toolsOpen`:
   - Always render: Save, `.TXT`, `Notes (N)`, and the new `Tools` button.
   - Edit/view buttons (Undo, Redo, Cut, Copy, Paste, +GST, Find, Mono, Wrap, S/M/L) and document extras (Open, Save As) render only when `toolsOpen` is true.
   - Keep the file input hidden in the DOM so file import still works from the open state.
   - Do not change the non-embedded branch.
3. Collapsed embedded container: one wrapping row, no forced break spacer (`embedded && toolsOpen` for the row-break spacer). Place `Tools ⌄/⌃` at the end of the row with `aria-expanded={toolsOpen}`, `aria-label="Show all note tools"` / `"Hide extra note tools"`, `ChevronDown` / `ChevronUp` icons (already imported in lucide set? add them if not).
4. Tools button style matches existing toolbar buttons (`bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] ... min-h-[34px]`). No new colors.
5. Keep `Save` with its emerald style and `.TXT` with sky style visible in both states.

- [ ] **Step 3: Run tests and checks**

Run:
- `npx tsx src/tests/spreadsheetAndNotebook.test.ts` → PASS
- `npx tsx src/tests/workspaceHub.test.ts` → PASS
- `npm run test:compliance` → 8 passed, 0 failed
- `npx tsc --noEmit` → exit 0
- `npm run build` → exit 0

- [ ] **Step 4: Commit**

```bash
git add src/components/floating/NotebookTextTool.tsx src/tests/spreadsheetAndNotebook.test.ts
git commit -m "feat: add show/hide tools toggle to embedded Notebook toolbar"
```

---

### Task 2: Runtime verification

**Files:** none. Write results to `progress.md`.

- [ ] **Step 1: Browser check (Playwright, dev server on 127.0.0.1:3000, Arrivals Feed tab, 1440 px)**

1. Open Notebook.txt. Confirm one toolbar row with Save, .TXT, Notes (N), Tools ⌄. Confirm Undo/Cut/Find/Mono/Wrap/S-M-L are not shown.
2. Measure toolbar height: should be much smaller than before (about 46 px row + header, not 200 px).
3. Click Tools: the full buttons appear. Click Tools again: they hide.
4. Reload the page: the last Tools state stays.
5. With tools hidden: type text, check `UNSAVED CHANGES`, press Ctrl+S, check `SAVED`.
6. Open Notes drawer, pick a note, close drawer. Works with tools hidden.
7. At 390 px: no horizontal scroll in the toolbar or panel; Tools button stays on the same row.
8. Open the floating Notebook window from Tools: every button still shows as before.

- [ ] **Step 2: Update `progress.md`, commit with the code change or as a docs commit**

## Self-Review

- Spec coverage: compact row, Tools toggle, persistence, keep Save and status, unchanged floating window, verification.
- Interfaces: no new props; one localStorage key `dxb_notebook_embedded_tools_open`.
- Review Focus items each map to Task 2 steps 4–8.

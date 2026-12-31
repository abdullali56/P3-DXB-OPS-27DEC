# Mobile Layout Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Confirm every DXB OPS screen and floating module is usable at 390 px with no horizontal scrolling or clipped controls, and apply the highest-value polish fixes.

**Architecture:** No structural change. Each task is a small, scoped Tailwind/JSX edit to one component, verified on a 390 px viewport, then tsc + build. Desktop layout is preserved by guarding mobile-only changes behind `sm:`/`md:` breakpoints or by keeping existing desktop classes.

**Tech Stack:** React 18, TypeScript, Tailwind CSS, theme tokens (`var(--theme-*)`).

**Spec:** `docs/superpowers/specs/2026-12-30-mobile-layout-audit-design.md`

## Global Constraints

- Theme tokens only (`var(--theme-*)`). No hardcoded hex/px outside Tailwind utilities.
- No new dependency.
- No server, API, store or data file changes.
- No data files committed.
- Preserve `data-design-id`, `data-design-name`, `data-design-path` attributes.
- Breakpoints in use: `sm` 640, `md` 768, `lg` 1024, `xl` 1280.
- Keep existing tests passing; no test weakening.

## Review Focus

- A button that is 44 px on desktop but shrinks to 28 px on mobile because of a `sm:`-only size.
- A modal that is `max-w-2xl` but has no `w-full`, so it overflows on 390 px.
- A horizontal scroll container that hides its scrollbar but has no `min-w-0` on its flex parent, so content still overflows.
- A `min-h-[650px]` that forces empty vertical space on a phone.
- A tab bar that wraps instead of scrolling on mobile.

---

### Task 1: SettingsPanel mobile container height

**Files:**
- Modify: `src/components/SettingsPanel.tsx:923`

**Interfaces:**
- Consumes: none
- Produces: none

- [x] **Step 1: Change `min-h-[650px]` to `min-h-[auto] sm:min-h-[650px]` (done)**

```tsx
<div className="bg-[var(--theme-card)]/90 rounded-xl border border-[var(--theme-border)] shadow-xl overflow-hidden flex flex-col min-h-[auto] sm:min-h-[650px]">
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Build**

Run: `npm run build`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/components/SettingsPanel.tsx
git commit -m "fix(settings): drop forced min height on mobile"
```

---

### Task 2: ChatView mobile bubble width

**Files:**
- Modify: `src/components/ChatView.tsx:916`

**Interfaces:**
- Consumes: none
- Produces: none

- [x] **Step 1: Adjust bubble max width on very small screens** (done)

Change `max-w-[85%] sm:max-w-xl` to `max-w-[88%] sm:max-w-xl` so a 390 px screen keeps a little more width for text while still capping long messages.

- [ ] **Step 2: Typecheck + build**

Run: `npx tsc --noEmit && npm run build`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/components/ChatView.tsx
git commit -m "fix(chat): widen message bubble cap on mobile"
```

---

### Task 3: Paging Placard tool mobile board (verified, no change)

Verified on 390 px: the tool already switches form/preview by `mobileTab`, uses `min-w-0` on flex children and `overflow-hidden` on the body. No horizontal overflow (383 vs 390). No edit required.

**Files:**
- Modify: `src/components/placard/PagingPlacardTool.tsx` (board section)

**Interfaces:**
- Consumes: none
- Produces: none

- [ ] **Step 1: Audit the board markup for fixed widths**

Read the board section and identify any `w-[...]px` or `min-w-[...]px` that exceeds 390 px without a mobile fallback. Add `overflow-x-auto` to the board container and `min-w-0` to flex children so content scrolls within the panel instead of the window.

- [ ] **Step 2: Typecheck + build**

Run: `npx tsc --noEmit && npm run build`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/components/placard/PagingPlacardTool.tsx
git commit -m "fix(placard): keep board scroll inside the panel on mobile"
```

---

### Task 4: Touch targets in mobile bottom nav (verified, no change)

Verified on 390 px: bottom nav buttons measure 44 px tall. Meets the touch-target minimum. No edit required.

**Files:**
- Modify: `src/components/Header.tsx` (mobile bottom nav)

**Interfaces:**
- Consumes: none
- Produces: none

- [ ] **Step 1: Verify nav buttons are at least 44 px tall on mobile**

Already measured at 44 px. No change required. Mark as verified.

- [ ] **Step 2: Commit (no-op)**

No commit; record verification in the plan.

---

### Task 5: Floating window full-screen on mobile (verified, no change)

Verified on 390 px: `FloatingToolWindow` renders `inset: 0`, `100vw`/`100dvh` on mobile and hides resize handles. Hub and tools fit at 390 px. No edit required.

**Files:**
- Modify: `src/components/floating/FloatingToolWindow.tsx`

**Interfaces:**
- Consumes: none
- Produces: none

- [ ] **Step 1: Verify full-screen handling**

Already handled (`inset: 0`, `100vw`/`100dvh`, resize handles hidden on mobile). No change required. Mark as verified.

---

### Task 6: Final verification

**Files:**
- none

- [ ] **Step 1: Run typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 2: Run build**

Run: `npm run build`
Expected: PASS

- [ ] **Step 3: Visual check at 390 px**

Confirm no horizontal overflow on all tabs and that the fixes above render correctly. Record results.

---

## Execution Handoff

Plan complete and saved. Please review the plan. Which execution approach would you prefer?

- **Subagent-driven** - A fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end.
- **Native** - I implement every task myself in this session, then one fresh reviewer checks the whole branch.

For this plan I recommend Native, because the tasks are small, independent edits with no shared interfaces and a shipped mistake is low cost. Does the plan capture what you want, and which approach should we use?

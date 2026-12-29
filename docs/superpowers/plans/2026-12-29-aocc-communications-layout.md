# AOCC Communications Layout Improvement Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the AOCC Communications screen easier to scan and use, without changing chat behavior.

**Architecture:** Keep `ChatView` as the owner of chat state and actions. Improve only layout and responsive controls.

**Tech Stack:** React, TypeScript, Tailwind CSS, existing `ChatView`.

## Global Constraints

- Do not change message sending, editing, deleting, pinning, or private chat behavior.
- Do not add npm dependencies.
- Use theme tokens only.
- Keep mobile channel and online sheets working.

## Review Focus

- The active channel must stay clear.
- Channel switching must work on mobile and desktop.
- Composer controls must not overflow on narrow screens.
- Message actions must be usable on touch screens.

---

### Task 1: Collapse left sidebar sections

**Files:**
- Modify: `src/components/ChatView.tsx`

**Interfaces:**
- Produces: collapsible Operational Channels, Shift Teams, and Direct Messages sections.

- [ ] **Step 1: Add small local open state for each section**

- [ ] **Step 2: Make each section header a toggle button**

Keep the existing channel buttons, badges, and counts.

- [ ] **Step 3: Run lint**

Run: `npm run lint`
Expected: PASS

---

### Task 2: Compact composer controls

**Files:**
- Modify: `src/components/ChatView.tsx`

**Interfaces:**
- Consumes: existing tag, urgent, buzz, and send actions

- [ ] **Step 1: Group Tag and Urgent into one compact control area**

Keep both actions available on mobile.

- [ ] **Step 2: Keep the flight picker and tag ribbon working**

Do not change tag data or send behavior.

- [ ] **Step 3: Run lint**

Run: `npm run lint`
Expected: PASS

---

### Task 3: Make message actions touch-friendly

**Files:**
- Modify: `src/components/ChatView.tsx`

**Interfaces:**
- Produces: visible message actions on small screens

- [ ] **Step 1: Show actions without hover on mobile**

Keep hover-only actions on desktop.

- [ ] **Step 2: Keep Reply, Copy, Edit, and Delete actions**

Do not change permissions or message behavior.

- [ ] **Step 3: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

---

### Task 4: Verify the layout

- [ ] **Step 1: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

- [ ] **Step 2: Commit**

```bash
git add src/components/ChatView.tsx
git commit -m "feat: improve AOCC communications layout"
```

---

Plan complete and saved to `docs/superpowers/plans/2026-12-29-aocc-communications-layout.md`. Please review the plan. Does it capture what you want?
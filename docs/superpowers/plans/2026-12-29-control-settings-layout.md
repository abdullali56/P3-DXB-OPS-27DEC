# Control Settings Layout Improvement Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Control Settings tab bar easier to scan by grouping the existing tabs, without changing any setting behavior.

**Architecture:** Keep the current single-column settings shell and all tab content. Replace the flat horizontal tab list with a compact grouped tab list using the existing tab IDs.

**Tech Stack:** React, TypeScript, Tailwind CSS, existing `SettingsPanel`.

## Global Constraints

- Do not remove or rename any existing setting.
- Do not change tab content or admin auth behavior.
- Use theme tokens only.
- Keep the change limited to navigation layout.

## Review Focus

- All existing tabs must remain reachable.
- The active tab must stay clear.
- Mobile navigation must still scroll horizontally.
- The change must not alter settings behavior.

---

### Task 1: Group the existing tabs

**Files:**
- Modify: `src/components/SettingsPanel.tsx`

**Interfaces:**
- Produces: a grouped tab list using the existing tab IDs.

- [ ] **Step 1: Add a small grouped tab definition**

Use these groups:
- Operations: `flight_routing`, `mappings`, `remote`, `operational`
- Placard: `placard_designer`
- People: `operator`
- Appearance: `ux`, `theme_auditor`, `theme_compliance`
- System: `components`, `backup`, `developer_diagnostics`

- [ ] **Step 2: Keep all tab IDs unchanged**

Do not rename any tab ID or change any `activeTab` value.

- [ ] **Step 3: Run lint**

Run: `npm run lint`
Expected: PASS

---

### Task 2: Render grouped tabs in the existing tab bar

**Files:**
- Modify: `src/components/SettingsPanel.tsx`

**Interfaces:**
- Consumes: grouped tab list from Task 1

- [ ] **Step 1: Replace the flat tab list with grouped rendering**

Render each group label above its tabs. Keep the existing icon, label, and count badge for each tab.

- [ ] **Step 2: Keep mobile behavior simple**

Keep the tab bar horizontally scrollable on small screens. Do not add a sidebar or search box.

- [ ] **Step 3: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

---

### Task 3: Verify the layout

- [ ] **Step 1: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

- [ ] **Step 2: Commit**

```bash
git add src/components/SettingsPanel.tsx
git commit -m "feat: group control settings tabs"
```

---

Plan complete and saved to `docs/superpowers/plans/2026-12-29-control-settings-layout.md`. Please review the plan. Does it capture what you want?
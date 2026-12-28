# Main Screen Header Layout Plan (minimal)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the 1024–1280 px header: put the status on one line and keep the top bar one row at 66 px or less. Keep the current buttons, labels, sizes, and grouping.

**Architecture:** Class-only changes in `Header.tsx` and the install button label in `PWAInstallButton.tsx`. Add `src/tests/headerLayoutImprovement.test.ts`. No logic, handler, or data changes.

**Tech Stack:** React 19, TypeScript, Tailwind theme tokens, `tsx` test scripts, Playwright (`playwright-core` + Edge).

**Spec:** `docs/superpowers/specs/2026-12-28-header-layout-design.md`

## Global Constraints

- Change only `src/components/Header.tsx`, `src/components/PWAInstallButton.tsx`, and the new test file.
- Do not change nav structure or the classes checked by `src/tests/headerNavigationLayout.test.ts` (active button keeps `flex-col items-center justify-center text-center bg-amber-500` plus label; inactive buttons keep `class="sr-only"` labels and `w-4 h-4 shrink-0`; mobile nav has 7 buttons; labels still come from `ModuleRegistry`/`ToolRegistry`).
- Do not add or move dividers. Do not merge the shift pill and clock pill. Do not resize the right-side buttons. Keep the right-side order and all labels at `2xl` (1536 px) and wider.
- Keep every click handler, `title`, and `aria-label`. The status pill keeps its click handler, and the refresh icon still renders at `2xl` and wider.
- Theme tokens and existing Tailwind utilities only. `ThemeComplianceScanner` must report 0 violations for `Header.tsx` and `PWAInstallButton.tsx`.
- No horizontal overflow and no clipped button at 390, 640, 900, 1024, 1100, 1280, 1440, or 1560 px.
- Do not modify `FilterBar.tsx`, `GateChangeMonitor.tsx`, `P2-DXB-OPS-23DEC`, or other modules. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`. Do not push.

## Review Focus

- `Install App` visible (the real browser state): at 1024 px it is icon-only (about 34 px) with `title="Install App"` and `aria-label="Install App"`, and the row fits with no clipping. At 1560 px the text `Install App` shows again.
- Status in each state (`Live`, `Syncing`, `Disconnected`, `Stale Data`): one line at 1024 px, no ellipsis, dot and word visible. `Disconnected` is the longest label.
- Status pill click still opens diagnostics/refresh below `2xl` when the refresh icon is hidden.
- iOS install variant: icon-only below `2xl` with `title="Install on iOS"` and `aria-label="Install on iOS"`, and the same guide dialog opens.
- `2xl` (1536 px) and wider: status shows `Next Sync …` and `#cycle` again, refresh icon returns, shift pill returns, install label returns. Header is still one row.
- Mobile 390 px and 900 px: unchanged layout; no overflow; status pill still readable.

## Current Findings (measured 2026-12-28, Edge headless, 127.0.0.1:3000, live feed)

- Header heights: 73 px at 1024/1100/1180/1280/1366/1440; 124 px at 900 (two rows); 55 px at 390. No overflow in headless (install button not offered).
- At 1024 px the three header children take: left 143 px, nav 399 px, right 417 px, plus padding and gaps. The left column is squeezed to the brand width, so the status pill wraps to 3 lines and the left column becomes 60 px tall.
- The right cluster at 1024 px (no install button) is 417 px: gate bell, chat, theme, fullscreen, `SHIFT • Night` pill (about 115 px), clock pill (about 95 px), refresh icon (28 px).
- `Install App` (`PWAInstallButton.tsx`) adds about 112 px when the browser offers install. It is visible in the user's Brave.
- With the left inline, compact status (`dot + word`), no refresh below `2xl`, no shift pill below `2xl`, and icon-only install: 1024 px needs about 985 px (`Live`) or 1025 px (`Disconnected`) at current padding. Reduce the outer header padding at `lg`–`xl` from `sm:px-6` to `lg:px-3 xl:px-4` (or `gap-1.5`) to make `Disconnected` fit with margin. Confirm with Playwright.
- `HeaderLiveClockAndShift` renders the shift pill (`hidden md:flex`) and the clock pill separately.
- Right-side labels currently show: theme and fullscreen at `xl` (1280 px), install always, shift at `md` and wider.

## Proposed Result (1024–1279 px)

```
┌─────────────────────────────────────────────────────────────────────────┐
│ [◈] DXB OPS  [● Live]        [ nav pill ]     [🔔][📡][⤓][☀][⛶] [🕐 19:28 GST] │
└─────────────────────────────────────────────────────────────────────────┘
  one row, ≤ 66 px, status one line, no shift pill, refresh hidden, install icon-only
```

At 1536 px and wider, every label (`Next Sync 58s · #281`, `SHIFT ● Night`, `Install App`, refresh icon) shows again, in the same order.

## Tasks

### Task 1: Inline one-line status

**Files:** Modify `src/components/Header.tsx` (left section).

- [ ] Left wrapper: `flex flex-col lg:flex-row lg:items-center gap-1 lg:gap-3 shrink min-w-0`.
- [ ] Desktop status pill (`hidden lg:flex`): add `whitespace-nowrap shrink-0`. Hide the countdown span below `2xl` (`hidden 2xl:inline`) and the `#cycle` span below `2xl` (`hidden 2xl:inline`). Keep the dot and the status word always visible. Keep the text size and padding.
- [ ] Desktop refresh button: `hidden 2xl:inline-flex` (keep the same classes and handler). Its function stays available through the status pill click handler (`onOpenDeveloperCenter || onRefresh`).
- [ ] Keep the brand block and the mobile status pill (`flex lg:hidden`) unchanged.
- [ ] Keep the line `HeaderLiveClockAndShift showShift`: add `hidden` logic so the shift pill shows only at `2xl` and wider (for example pass `showShift` and change the shift branch wrapper to `hidden 2xl:flex ...`). Keep the clock pill visible at all sizes.
- [ ] Outer header row padding: change `px-2.5 sm:px-6` to `px-2.5 sm:px-6 lg:px-3 xl:px-4 2xl:px-6` to give the 1024 px row room.

### Task 2: Install label only at 2xl

**Files:** Modify `src/components/PWAInstallButton.tsx`.

- [ ] Chromium button: keep size, color, icon. Wrap the text as `<span className="hidden 2xl:inline">Install App</span>`. Add `title="Install App"` and `aria-label="Install App"`.
- [ ] iOS button: same with `Install on iOS` text, title, and aria-label. Keep the guide dialog.
- [ ] Do not change `usePWAInstall`, `isInstalled`, or the render conditions.

### Task 3: Tests and verification

**Files:** Create `src/tests/headerLayoutImprovement.test.ts`.

- [ ] Source assertions:
  - `Header.tsx` left wrapper contains `lg:flex-row` and `lg:items-center`.
  - Desktop status pill has `whitespace-nowrap`; countdown and `#cycle` spans have `hidden 2xl:inline`; refresh button has `hidden 2xl:inline-flex`.
  - Shift pill has `hidden 2xl:flex`; no divider spans were added; only one `HeaderLiveClockAndShift` with `showShift` and one without.
  - `Header.tsx` contains no new `w-9`/`h-9` button classes and no `HeaderClockShift`.
  - `PWAInstallButton.tsx` has `hidden 2xl:inline` for both `Install App` and `Install on iOS`, plus matching `title` and `aria-label`.
  - `ThemeComplianceScanner` 0 violations for `Header.tsx` and `PWAInstallButton.tsx`.
- [ ] SSR assertion via `renderToStaticMarkup` (same setup as `headerNavigationLayout.test.ts`): header markup contains the status word and `Operational Navigation`; no header title is hardcoded; nav structure checks stay in the existing test.
- [ ] Run: `npx tsc --noEmit`, `npm run test:compliance`, `npm run build`, `npx tsx src/tests/headerLayoutImprovement.test.ts`, `npx tsx src/tests/headerNavigationLayout.test.ts`, `npx tsx src/tests/flightGateChangeHistory.test.ts`.
- [ ] Playwright (Edge headless, temp script deleted after): on AOCC Overview and one other tab, at 390, 640, 900, 1024, 1100, 1280, 1440, 1560 px measure header height, overflow, status pill height/line count, nav sizes, and whether `Install App` text is visible. Assert: 1024 px and wider = one row, height ≤ 66 px, status one line, no overflow; `Install App` label hidden below 1536 and visible at 1560; `Next Sync` hidden below 1536 and visible at 1560; shift pill hidden below 1536 and visible at 1560. Simulate the install icon at 1024 px (insert a 34×34 button in the right group) and confirm no overflow and the `Disconnected` status still fits on one line (set the status text in the DOM to `Disconnected` for one measurement). Take screenshots at 1024 and 1560 and inspect them.
- [ ] Update `progress.md` with a new session entry. Delete temp scripts. Commit code, spec, plan, and test to `main` (do not push, do not stage the gate-change files).

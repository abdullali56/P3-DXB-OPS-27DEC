# Main Screen Header Layout Design (short, minimal)

**Date:** 2026-12-28
**Scope:** Top bar only: `Header.tsx` and the install label in `PWAInstallButton.tsx`. Filter row, nav, Gate Change Monitor, dividers, and the clock/shift pills as separate controls do not change.

## Why

At 1024–1280 px the left status box wraps to 3 lines and the header grows to 73 px. The header must stay one calm row at 1024 px and wider, at most 66 px tall, with the status on one line.

## Decision

Keep current buttons, labels, sizes, and grouping. Change only what the 1024–1280 px space needs:

- Brand, status pill, and refresh sit on one row from `lg` (1024 px) up.
- Status pill is one line. Below `2xl` (1536 px) it shows only the dot and the status word (`Live`, `Syncing`, `Disconnected`, `Stale Data`). `Next Sync …` and `#cycle` show only at `2xl` and wider.
- Below `2xl` the two tiny space savers apply: the refresh icon hides (status pill click still opens diagnostics/refresh via its handler) and the `Install App` label hides (icon-only button with `title` and `aria-label`). The `SHIFT` pill stays hidden below `2xl`; the clock pill stays and is unchanged.
- At `2xl` (1536 px) and wider the header looks as today, with the left section now inline.

Why these small hides are needed (measured): at 1024 px the header already uses about 1023 px of the 1024 px width. With the install button visible it needs 1253 px. Hiding the shift pill, status extras, refresh icon, and install label frees about 260 px, so the row fits with no clipping.

## Rejected

- Dividers and merged clock+shift chip (not needed for the goal).
- Uniform 36 px buttons, overflow menu, two-row header (bigger change, not asked).
- Changes to nav, filter row, or Gate Change Monitor.

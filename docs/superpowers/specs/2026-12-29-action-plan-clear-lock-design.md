# Action Plan Clear Lock — Design

**Date:** 2026-12-29
**Status:** Awaiting approval
**Approach chosen:** Server-enforced lock on all Clear buttons; admin password unlocks one clear only.

## Intent and why

CLEAR CURRENT deletes the shared Action Plan for all users. It must only be possible
in two daily Gulf Standard Time windows, 04:00-05:00 and 16:00-17:00 GST. Outside
these windows an admin password can allow a single clear.

Today the lock exists only on the Action Plan page in the browser. The server accepts
a clear at any time, and the Paging Placard "Clear Action Plan" button is not locked.
The browser admin login also stays in localStorage, so one login keeps Clear and other
admin areas unlocked forever.

## Goals

- One shared clear policy: open from 04:00:00 to 05:00:00 and from 16:00:00 to
  17:00:00 GST. The window opens and closes by itself.
- Server enforces the policy on `POST /api/action-plans/commit` for `operation: 'clear'`.
  A rejected request changes nothing and sends no update.
- Both Clear buttons use the same flow: Action Plan page "Clear Current" and Paging
  Placard "Clear Action Plan".
- Admin password allows one clear action only. It does not log the browser in, does
  not change admin settings access, and does not stay unlocked.
- Inside the window, Clear works with no password.

## Non-goals

- No change to import, replace, or sync operations. Replacing the plan by import is a
  different action and keeps its current behavior.
- No new user accounts, server sessions, or login system. No change to how admin
  password protects other settings.
- No change to Action Plan table layout, Paging Placard layout, or import flow.

## Constraints

- Theme tokens only. No raw colors.
- No new npm dependencies.
- The existing admin password (`2026`) stays the default. The server reads
  `DXB_CLEAR_ADMIN_PASSWORD` when set, else the default.
- Time is Asia/Dubai on the server. Client clock is only for the button label.
- Paste messages and counts must not change.

## Approaches considered

1. **Screen-level only.** Add the time check and password prompt to the Placard
   button. The server still accepts any clear. Cheap, but a direct API call or
   another screen can bypass it. Not chosen.
2. **Server-enforced with global admin login.** Keep the current admin login and
   add a server check. One login still unlocks everything for that browser and
   all future clears. Not chosen.
3. **Server-enforced with one-time password for one clear (chosen).** The server
   checks the window and, outside it, the password on that request. The browser keeps
   no unlock state for Clear. Both Clear buttons show the lock state and share one
   password prompt.

## Design

### 1. Shared pure policy — `src/utils/actionPlanClearPolicy.ts`

No React. Used by the server, the service, and both buttons.

- `ACTION_PLAN_CLEAR_WINDOW_TEXT = '04:00-05:00 and 16:00-17:00 GST'`
- `DEFAULT_ADMIN_PASSWORD = '2026'` (single source; `adminAuth.ts` imports it).
- `isActionPlanClearWindowOpen(date: Date): boolean` — true when the Dubai hour is 4
  or 16. Same rule as today, moved here.
- `CLEAR_LOCKED_MESSAGE = 'Action Plan Clear is locked. Available 04:00-05:00 and 16:00-17:00 GST, or enter the admin password to clear now.'`
- `CLEAR_WRONG_PASSWORD_MESSAGE = 'Incorrect admin password.'`
- `checkActionPlanClear(date: Date, adminPassword: string | undefined, configuredPassword: string): { allowed: boolean; error?: string }`
  — allowed when the window is open; else allowed only when the password matches;
  missing password returns the locked message; wrong password returns the wrong
  password message.

### 2. Server — `server.ts`, `POST /api/action-plans/commit`

- Before any state change, when `operation === 'clear'`:
  - Read `now = new Date()`. For automated tests only, if `DXB_CLEAR_WINDOW_NOW` is
    set to an ISO date, use that instead.
  - Call `checkActionPlanClear(now, req.body?.adminPassword, process.env.DXB_CLEAR_ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD)`.
  - If not allowed: return HTTP 403 `{ success: false, locked: true, error }`.
    Do not change state, save, or broadcast.
- Other operations are unchanged. The existing `baseVersion` conflict check stays.

### 3. Service — `eccOperationsService.ts`

- `commitToServer` payload accepts optional `adminPassword` and sends it only when present.
- `clearActionPlansShared(updatedBy?: string, adminPassword?: string)` passes
  `adminPassword` to `commitToServer`.
- When the server answers 403 with `locked: true`, roll back the local optimistic
  clear as today, then throw the server's `error` text (so callers can show
  "Incorrect admin password." or the locked message). Other failures keep the
  existing `ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED` behavior.

### 4. Password prompt — `AdminAuthModal.tsx`

Add an optional one-time mode:

- Props add `mode?: 'session' | 'one-time'` (default `'session'`, current behavior)
  and `onSubmitPassword?: (password: string) => Promise<{ success: boolean; error?: string }> | { success: boolean; error?: string }`.
- In `'one-time'` mode the modal does not call `AdminAuth.verifyAndLogin` and does
  not write session or localStorage. It calls `onSubmitPassword`, shows the returned
  error on failure, and on success calls `onSuccess` then closes.
- Existing admin screens keep `'session'` mode unchanged.

### 5. Action Plan page — `OperationsFollowUpCenter.tsx`

- Remove the old local window function and `isAdminAuthorized` from
  `canClearCurrent`. Clear is unlocked only by the window.
- Locked button keeps `Clear Current (Locked)` and lock icon. Click opens
  `AdminAuthModal` in one-time mode.
- Submit calls `clearActionPlansShared(undefined, password)`. Success clears the
  view and shows the same success message as today. Wrong password shows
  `Incorrect admin password.` in the modal; the modal stays open.
- The 30-second timer stays so the button unlocks by itself.

### 6. Paging Placard footer — `PlacardGridTableForm.tsx`

- "Clear Action Plan" uses the same policy at click time and a 30-second timer for
  its label.
- Window open: clears as today.
- Locked: button shows lock icon and `Clear Action Plan (Locked)`. Click opens
  `AdminAuthModal` in one-time mode and sends the password with the clear.
- Success and failure toasts stay as today; wrong password stays in the modal.

### UI sketch

Action Plan Actions menu, locked:

```
Actions
  Replace Current Plan
  Clear Current (Locked)      <- lock icon; opens password prompt
  Upload / Import
```

Prompt (one-time mode):

```
Admin Unlock: Clear Current Action Plan
CLEAR CURRENT is locked. Available 04:00-05:00 and 16:00-17:00 GST.
[ Enter Admin Password .......... ]  (wrong: Incorrect admin password.)
[ Cancel ]  [ Authorize and Clear ]
```

Paging Placard footer, locked:

```
[ Clear Action Plan (Locked) ]   [ Load Action Plan ]
```

## Tests

- Policy unit tests with fixed dates: 03:59 closed, 04:00 open, 04:59 open,
  05:00 closed, 15:59 closed, 16:00 open, 16:59 open, 17:00 closed; password missing,
  wrong, right; wrong password inside window still allowed.
- Server test in `actionPlanAndEk414Regression.test.ts` with `DXB_CLEAR_WINDOW_NOW`:
  - Locked time, no password: clear returns 403 and plans are unchanged.
  - Locked time, wrong password: 403 `Incorrect admin password.` and plans unchanged.
  - Locked time, right password: 200, plans cleared.
  - Open time, no password: 200, plans cleared.
  - Update the existing clear request at line ~593 to send the admin password or run
    in an open window so the test is not time-dependent.
- Source checks: `OperationsFollowUpCenter` no longer uses `isAdminAuthorized` for
  `canClearCurrent`; Placard clear uses the policy and one-time modal; theme scan
  still has 0 violations on changed files.

## Builder calls (left open)

- Exact button label on the Placard: `Clear Action Plan (Locked)`.
- Wrong password message comes from the server check through `checkActionPlanClear`.
- `DXB_CLEAR_WINDOW_NOW` is test-only and unset in normal runs.

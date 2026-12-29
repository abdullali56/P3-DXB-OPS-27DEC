# Action Plan Clear Lock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Clear Action Plan locked to 04:00–05:00 and 16:00–17:00 GST on the server and on both Clear buttons, with an admin password that allows one clear outside those windows.

**Architecture:** One pure policy module gives the time-window and password rule. `server.ts` enforces it on `operation: 'clear'`; `clearActionPlansShared` sends an optional one-time password and passes the server error text back; `AdminAuthModal` gets a one-time mode that does not store a login; the Action Plan page and the Paging Placard footer both use the policy and that modal.

**Tech Stack:** TypeScript, React, Express, tsx tests, Playwright (`playwright-core` + Edge) for the runtime check.

**Spec:** `docs/superpowers/specs/2026-12-29-action-plan-clear-lock-design.md`

## Global Constraints

- Theme tokens only in TSX. No `slate`/`gray`/`white`/`black`, `dark:`, raw hex, or inline colors.
- No new npm dependencies.
- Default admin password stays `2026`. Server reads `DXB_CLEAR_ADMIN_PASSWORD` when set.
- Do not change import, replace, or sync operations, Action Plan table layout, Paging Placard layout, or paste counts and messages.
- Do not commit `src/data/action-plans.json` or `src/data/gate-change-monitor*.json*`.
- Commit to `main`. Do not push.
- Plans live in `docs/superpowers/plans/`, specs in `docs/superpowers/specs/`. Update `progress.md` in the last task.

## Review Focus

1. Clear outside the window with no password or a wrong password: the server returns 403 and leaves plans, version, and clients unchanged (Task 2 server test).
2. Password with spaces around it (`" 2026 "`) is accepted; wrong case or wrong digits are rejected with `Incorrect admin password.` (Task 1 test).
3. Exact window edges: 04:00 and 16:00 GST are open; 04:59:59 and 16:59:59 are open; 05:00:00 and 17:00:00 GST are locked (Task 1 test).
4. `DXB_CLEAR_WINDOW_NOW` set to a bad string does not crash the server; the server falls back to the real clock (Task 2 code + test).
5. Stale `baseVersion` on a clear request still returns 409 before any lock check, and a one-time password never writes admin login state to storage (Task 2 existing test, Task 3/4 source + runtime test).

---

### Task 1: Shared clear policy module

**Files:**
- Create: `src/utils/actionPlanClearPolicy.ts`
- Modify: `src/utils/adminAuth.ts:8`
- Test: `src/tests/actionPlanClearLock.test.ts` (create)

**Interfaces:**
- Consumes: nothing.
- Produces (named exports of `src/utils/actionPlanClearPolicy.ts`):
  - `ACTION_PLAN_CLEAR_WINDOW_TEXT: string` = `'04:00-05:00 and 16:00-17:00 GST'`
  - `DEFAULT_ADMIN_PASSWORD: string` = `'2026'`
  - `CLEAR_LOCKED_MESSAGE: string` = `` `Action Plan Clear is locked. Available ${ACTION_PLAN_CLEAR_WINDOW_TEXT}, or enter the admin password to clear now.` ``
  - `CLEAR_WRONG_PASSWORD_MESSAGE: string` = `'Incorrect admin password.'`
  - `isActionPlanClearWindowOpen(date: Date): boolean`
  - `checkActionPlanClear(date: Date, adminPassword: string | undefined, configuredPassword: string): { allowed: boolean; error?: string }`

- [ ] **Step 1: Write the failing test**

Create `src/tests/actionPlanClearLock.test.ts` with this test runner shape (later tasks append sections to this file):

```ts
import {
  CLEAR_LOCKED_MESSAGE,
  CLEAR_WRONG_PASSWORD_MESSAGE,
  DEFAULT_ADMIN_PASSWORD,
  checkActionPlanClear,
  isActionPlanClearWindowOpen,
} from '../utils/actionPlanClearPolicy';

let passed = 0;
let failed = 0;
function assert(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`  PASS: ${name}`);
    passed++;
  } else {
    console.error(`  FAIL: ${name}${detail ? ' -> ' + detail : ''}`);
    failed++;
  }
}

// Gulf Standard Time is UTC+4.
const gst = (hour: number, minute = 0, second = 0, day = '2026-12-29'): Date =>
  new Date(`${day}T${String(hour - 4).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.000Z`);

function testPolicy(): void {
  assert('03:59 GST is locked', isActionPlanClearWindowOpen(gst(3, 59)) === false);
  assert('04:00 GST is open', isActionPlanClearWindowOpen(gst(4, 0)) === true);
  assert('04:59:59 GST is open', isActionPlanClearWindowOpen(gst(4, 59, 59)) === true);
  assert('05:00 GST is locked', isActionPlanClearWindowOpen(gst(5, 0)) === false);
  assert('15:59 GST is locked', isActionPlanClearWindowOpen(gst(15, 59)) === false);
  assert('16:00 GST is open', isActionPlanClearWindowOpen(gst(16, 0)) === true);
  assert('16:59:59 GST is open', isActionPlanClearWindowOpen(gst(16, 59, 59)) === true);
  assert('17:00 GST is locked', isActionPlanClearWindowOpen(gst(17, 0)) === false);
  assert('Default admin password is 2026', DEFAULT_ADMIN_PASSWORD === '2026');

  const lockedNow = gst(10, 0);
  const openNow = gst(16, 30);
  assert('Open window allows clear without password', checkActionPlanClear(openNow, undefined, DEFAULT_ADMIN_PASSWORD).allowed === true);
  const missing = checkActionPlanClear(lockedNow, undefined, DEFAULT_ADMIN_PASSWORD);
  assert('Locked time without password is rejected with locked message', missing.allowed === false && missing.error === CLEAR_LOCKED_MESSAGE, JSON.stringify(missing));
  const empty = checkActionPlanClear(lockedNow, '', DEFAULT_ADMIN_PASSWORD);
  assert('Locked time with empty password is rejected with locked message', empty.allowed === false && empty.error === CLEAR_LOCKED_MESSAGE, JSON.stringify(empty));
  const wrong = checkActionPlanClear(lockedNow, '2025', DEFAULT_ADMIN_PASSWORD);
  assert('Locked time with wrong password gives Incorrect admin password.', wrong.allowed === false && wrong.error === CLEAR_WRONG_PASSWORD_MESSAGE, JSON.stringify(wrong));
  const padded = checkActionPlanClear(lockedNow, ' 2026 ', DEFAULT_ADMIN_PASSWORD);
  assert('Password with spaces around it is accepted', padded.allowed === true, JSON.stringify(padded));
  const openWrong = checkActionPlanClear(openNow, 'wrong', DEFAULT_ADMIN_PASSWORD);
  assert('Window open still allows clear when a wrong password is present', openWrong.allowed === true);
  const configured = checkActionPlanClear(lockedNow, 'secret', 'secret');
  assert('Configured password overrides default', configured.allowed === true && checkActionPlanClear(lockedNow, '2026', 'secret').allowed === false);
}

testPolicy();
console.log(`=== ACTION PLAN CLEAR LOCK TESTS: ${passed} PASSED, ${failed} FAILED ===`);
if (failed > 0) process.exit(1);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx src/tests/actionPlanClearLock.test.ts`
Expected: FAIL — cannot find module `../utils/actionPlanClearPolicy`.

- [ ] **Step 3: Implement `src/utils/actionPlanClearPolicy.ts` and point `adminAuth.ts` at the shared default**

`src/utils/actionPlanClearPolicy.ts` (no imports, no React):

```ts
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const ACTION_PLAN_CLEAR_WINDOW_TEXT = '04:00-05:00 and 16:00-17:00 GST';
export const DEFAULT_ADMIN_PASSWORD = '2026';
export const CLEAR_LOCKED_MESSAGE = `Action Plan Clear is locked. Available ${ACTION_PLAN_CLEAR_WINDOW_TEXT}, or enter the admin password to clear now.`;
export const CLEAR_WRONG_PASSWORD_MESSAGE = 'Incorrect admin password.';

/** Clear is open only in the GST hours 04:xx and 16:xx. */
export function isActionPlanClearWindowOpen(date: Date = new Date()): boolean {
  const hourText = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  const hour = Number(hourText);
  return hour === 4 || hour === 16;
}

export function checkActionPlanClear(
  date: Date,
  adminPassword: string | undefined,
  configuredPassword: string
): { allowed: boolean; error?: string } {
  if (isActionPlanClearWindowOpen(date)) return { allowed: true };
  if (!adminPassword) return { allowed: false, error: CLEAR_LOCKED_MESSAGE };
  if (adminPassword.trim() !== configuredPassword) {
    return { allowed: false, error: CLEAR_WRONG_PASSWORD_MESSAGE };
  }
  return { allowed: true };
}
```

In `src/utils/adminAuth.ts`, replace `const ADMIN_PASSWORD = '2026';` with:

```ts
import { DEFAULT_ADMIN_PASSWORD } from './actionPlanClearPolicy';

const ADMIN_PASSWORD = DEFAULT_ADMIN_PASSWORD;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx tsx src/tests/actionPlanClearLock.test.ts && npx tsc --noEmit`
Expected: `ACTION PLAN CLEAR LOCK TESTS: 15 PASSED, 0 FAILED`, tsc exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/utils/actionPlanClearPolicy.ts src/utils/adminAuth.ts src/tests/actionPlanClearLock.test.ts
git commit -m "feat: add shared Action Plan clear lock policy"
```

---

### Task 2: Server enforcement of the clear lock

**Files:**
- Modify: `server.ts` (imports at top; `POST /api/action-plans/commit`, after the baseVersion 409 block around line 1601 and before `const nextVerNum`)
- Test: `src/tests/actionPlanClearLock.test.ts` (append server section)

**Interfaces:**
- Consumes: `checkActionPlanClear`, `DEFAULT_ADMIN_PASSWORD`, `CLEAR_LOCKED_MESSAGE`, `CLEAR_WRONG_PASSWORD_MESSAGE` from Task 1.
- Produces: `POST /api/action-plans/commit` accepts optional body field `adminPassword: string` for `operation: 'clear'`. Outside the window it returns HTTP 403 `{ success: false, locked: true, error: CLEAR_LOCKED_MESSAGE | CLEAR_WRONG_PASSWORD_MESSAGE }` and changes nothing. Inside the window it accepts clear without a password.

Server code for the route (placed after the baseVersion conflict check so stale commits stay 409):

```ts
if (operation === 'clear') {
  const configuredPassword = process.env.DXB_CLEAR_ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
  const override = process.env.DXB_CLEAR_WINDOW_NOW;
  const parsedNow = override ? new Date(override) : new Date();
  const now = Number.isNaN(parsedNow.getTime()) ? new Date() : parsedNow;
  const provided = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword : undefined;
  const decision = checkActionPlanClear(now, provided, configuredPassword);
  if (!decision.allowed) {
    return res.status(403).json({ success: false, locked: true, error: decision.error });
  }
}
```

- [ ] **Step 1: Write the failing server test**

Append to `src/tests/actionPlanClearLock.test.ts` (imports at top: `fs`, `os`, `path`, `spawn`, `type ChildProcess`, `fileURLToPath`; `ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')`). Use the server start pattern from `src/tests/actionPlanAndEk414Regression.test.ts:51-85` (`startTestServer`, `waitForServer`, `stopTestServer`) with `NODE_ENV: 'production'`, `DXB_OPS_DATA_DIR: mkdtempSync(...)`, and extra env `DXB_CLEAR_WINDOW_NOW`. Add this async section before the final summary:

```ts
const LOCKED_NOW = '2026-12-29T10:00:00.000Z'; // 14:00 GST
const OPEN_NOW = '2026-12-29T12:30:00.000Z';   // 16:30 GST
const base = (plan: any) => ({
  operation: 'sync',
  baseVersion: 'ap-v1',
  actionPlans: [plan],
  clearedByUser: false,
  updatedBy: 'test',
  eventType: 'action_plan:updated',
});
const samplePlan = {
  id: 'AP-LOCK-1', inboundFlight: 'EK0001', outboundFlight: 'EK0002', date: '2026-12-29',
  destination: 'LHR', destinationName: 'LHR', classF: 0, classJ: 0, classW: 0, classY: 1,
  paxCount: 1, bags: 1, connTime: '01:00', statusText: 'CONNECT', remarks: '',
  origin: 'DXB', sta: '10:00', etaAta: '10:00', inboundBayGate: 'A01/A1', inboundStand: 'A01',
  inboundGate: 'A1', std: '11:00', etdCtd: '11:00', outboundBayGate: 'B01/B1', outboundStand: 'B01',
  outboundGate: 'B1', rushPax: 0, specialAssistance: 'NONE', isIttEligible: false,
  isEscortEligible: false, status: 'VALID', validationIssues: [], source: 'ACTION_PLAN',
  duplicatePreventedCount: 0, createdAtGst: '2026-12-29 10:00:00 GST', updatedAtGst: '2026-12-29 10:00:00 GST',
};

async function serverTest(): Promise<void> {
  const tsxBin = path.resolve(ROOT_DIR, 'node_modules/.bin/tsx');
  const port = 4731;
  const url = `http://127.0.0.1:${port}/api/action-plans/commit`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxb-clear-lock-'));
  const start = (nowIso: string, extra: Record<string, string> = {}) => spawn(tsxBin, ['server.ts'], {
    cwd: ROOT_DIR, shell: true, stdio: 'ignore',
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production', DXB_OPS_DATA_DIR: dataDir, DXB_CLEAR_WINDOW_NOW: nowIso, ...extra },
  });
  const waitUp = async () => {
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(`http://127.0.0.1:${port}/api/flight-routings`)).ok) return; } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('server did not start');
  };
  const commit = async (body: any) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };

  let proc: ChildProcess | null = start(LOCKED_NOW);
  try {
    await waitUp();
    const boot = await commit({ operation: 'sync', baseVersion: 'ap-v1', actionPlans: [samplePlan], clearedByUser: false, updatedBy: 'test' });
    assert('Server boot sync stores one plan', boot.status === 200 && boot.data.actionPlans.length === 1, JSON.stringify(boot.status));
    const noPw = await commit({ ...base(samplePlan), operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true });
    assert('Locked time, no password: clear returns 403 with locked message', noPw.status === 403 && noPw.data.locked === true && noPw.data.error === CLEAR_LOCKED_MESSAGE, `${noPw.status} ${JSON.stringify(noPw.data)}`);
    const stillThere = await (await fetch(`http://127.0.0.1:${port}/api/action-plans`)).json();
    assert('Rejected clear leaves plans unchanged', stillThere.actionPlans.length === 1 && stillThere.actionPlanVersion === 'ap-v2', JSON.stringify(stillThere.actionPlanVersion));
    const wrongPw = await commit({ ...base(samplePlan), operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true, adminPassword: '0000' });
    assert('Locked time, wrong password: 403 Incorrect admin password.', wrongPw.status === 403 && wrongPw.data.error === CLEAR_WRONG_PASSWORD_MESSAGE, `${wrongPw.status} ${JSON.stringify(wrongPw.data)}`);
    const rightPw = await commit({ ...base(samplePlan), operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true, adminPassword: '2026' });
    assert('Locked time, right password: clear succeeds once', rightPw.status === 200 && rightPw.data.actionPlans.length === 0, `${rightPw.status} ${JSON.stringify(rightPw.data.error)}`);
  } finally {
    proc.kill('SIGTERM');
  }

  proc = start('not-a-date', { DXB_CLEAR_WINDOW_NOW: 'not-a-date' });
  try {
    await waitUp();
    const boot = await commit({ operation: 'sync', baseVersion: 'ap-v1', actionPlans: [samplePlan], clearedByUser: false, updatedBy: 'test' });
    assert('Bad DXB_CLEAR_WINDOW_NOW falls back to the real clock without a crash', [200, 403].includes(boot.status), String(boot.status));
  } finally {
    proc.kill('SIGTERM');
  }

  proc = start(OPEN_NOW);
  try {
    await waitUp();
    await commit({ operation: 'sync', baseVersion: 'ap-v1', actionPlans: [samplePlan], clearedByUser: false, updatedBy: 'test' });
    const openClear = await commit({ ...base(samplePlan), operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true });
    assert('Open window: clear succeeds without password', openClear.status === 200 && openClear.data.actionPlans.length === 0, `${openClear.status} ${JSON.stringify(openClear.data.error)}`);
  } finally {
    proc.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}
```

Call `await serverTest();` at top level with `main().catch(...)` wrapping both `testPolicy()` and `await serverTest()` (adjust Step 1 runner to `async function main()`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx src/tests/actionPlanClearLock.test.ts`
Expected: server clear at locked time returns 200 instead of 403 → FAIL.

- [ ] **Step 3: Implement the clear check in `server.ts`**

Add `import { checkActionPlanClear, DEFAULT_ADMIN_PASSWORD } from './src/utils/actionPlanClearPolicy';` near the other `./src` imports. Insert the route code block shown in **Interfaces** into `POST /api/action-plans/commit`, right after the closing brace of the `if (actionPlansInitialized && operation !== 'bootstrap' && ... baseVerNum < currentVerNum)` 409 block and before `const nextVerNum = currentVerNum + 1;`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx tsx src/tests/actionPlanClearLock.test.ts && npx tsc --noEmit && npx tsx src/tests/actionPlanAndEk414Regression.test.ts`
Expected: all pass; the existing stale clear request still returns 409.

- [ ] **Step 5: Commit**

```bash
git add server.ts src/tests/actionPlanClearLock.test.ts
git commit -m "feat: enforce Action Plan clear lock on the server"
```

---

### Task 3: Service password pass-through and one-time password modal

**Files:**
- Modify: `src/services/eccOperationsService.ts` (`commitToServer` at ~1718; `clearActionPlansShared` at ~2899)
- Modify: `src/components/AdminAuthModal.tsx`
- Test: `src/tests/actionPlanClearLock.test.ts` (append service section)

**Interfaces:**
- Consumes: `CLEAR_LOCKED_MESSAGE`, `CLEAR_WRONG_PASSWORD_MESSAGE` from Task 1; server 403 response from Task 2.
- Produces:
  - `commitToServer` payload adds `adminPassword?: string`; body includes `adminPassword` only when defined.
  - `ECCOperationsService.clearActionPlansShared(updatedBy?: string, adminPassword?: string)` sends `adminPassword`; on a server 403 policy rejection (message equals `CLEAR_LOCKED_MESSAGE` or `CLEAR_WRONG_PASSWORD_MESSAGE`) rolls back local state and throws `new Error(serverMessage)`. Other failures keep `ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED`.
  - `AdminAuthModal` props add:
    - `mode?: 'session' | 'one-time'` (default `'session'`)
    - `submitLabel?: string` (default `'Authorize Access'`)
    - `onSubmitPassword?: (password: string) => Promise<{ success: boolean; error?: string }> | { success: boolean; error?: string }`
  - In `'one-time'` mode the modal calls `onSubmitPassword(password)`, shows `result.error` on failure, and on success clears the field, calls `onSuccess?.()`, then `onClose()`. It does not call `AdminAuth.verifyAndLogin` and does not write session or localStorage.

- [ ] **Step 1: Write the failing service test**

Append to `src/tests/actionPlanClearLock.test.ts`:

```ts
import { ECCOperationsService } from '../services/eccOperationsService';

async function testService(): Promise<void> {
  const originalFetch = globalThis.fetch;
  const bodies: any[] = [];
  try {
    ECCOperationsService.resetSyncForTesting();
    ECCOperationsService.applyServerSnapshot({ actionPlanVersion: 'ap-v7', initialized: true, clearedByUser: false, actionPlans: [], auditLogs: [] });
    globalThis.fetch = (async (_url: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      return { ok: false, status: 403, json: async () => ({ success: false, locked: true, error: CLEAR_WRONG_PASSWORD_MESSAGE }) } as any;
    }) as any;
    let wrongMsg = '';
    try { await ECCOperationsService.clearActionPlansShared(undefined, '0000'); } catch (e: any) { wrongMsg = String(e?.message || ''); }
    assert('Wrong admin password throws the server message', wrongMsg === CLEAR_WRONG_PASSWORD_MESSAGE, wrongMsg);
    assert('Clear commit sends adminPassword only when provided', bodies[0]?.adminPassword === '0000', JSON.stringify(bodies[0]?.adminPassword));

    bodies.length = 0;
    globalThis.fetch = (async (_url: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      return { ok: false, status: 500, json: async () => ({ success: false, error: 'boom' }) } as any;
    }) as any;
    let otherMsg = '';
    try { await ECCOperationsService.clearActionPlansShared(); } catch (e: any) { otherMsg = String(e?.message || ''); }
    assert('Other clear failures keep the generic message', otherMsg === 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED', otherMsg);
    assert('Clear commit without password omits adminPassword', !('adminPassword' in (bodies[0] || {})), JSON.stringify(bodies[0]));

    bodies.length = 0;
    globalThis.fetch = (async (_url: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ success: true, actionPlanVersion: 'ap-v8', updatedAt: 't', updatedBy: 'u', snapshot: { actionPlanVersion: 'ap-v8', initialized: true, clearedByUser: true, actionPlans: [], auditLogs: [] } }) } as any;
    }) as any;
    const ok = await ECCOperationsService.clearActionPlansShared(undefined, '2026');
    assert('Right password clear succeeds and sends password', ok.success === true && bodies[0]?.adminPassword === '2026', JSON.stringify(bodies[0]?.adminPassword));
  } finally {
    globalThis.fetch = originalFetch;
    ECCOperationsService.resetSyncForTesting();
  }
}
```

Include `testService` in `main()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx src/tests/actionPlanClearLock.test.ts`
Expected: FAIL — wrong password throws the generic message; `adminPassword` is missing from the request body.

- [ ] **Step 3: Implement service and modal changes**

`eccOperationsService.ts`:
- Import `CLEAR_LOCKED_MESSAGE, CLEAR_WRONG_PASSWORD_MESSAGE` from `../utils/actionPlanClearPolicy`.
- In `commitToServer` payload type add `adminPassword?: string;` and in the JSON body add `...(payload.adminPassword !== undefined ? { adminPassword: payload.adminPassword } : {}),`.
- Change the signature to `public static async clearActionPlansShared(updatedBy?: string, adminPassword?: string)`.
- Pass `adminPassword` in the `clear` commit payload.
- In the `catch (err: any)` block, after restoring local state, use:
  ```ts
  const message = String(err?.message || '');
  if (message === CLEAR_LOCKED_MESSAGE || message === CLEAR_WRONG_PASSWORD_MESSAGE) {
    throw new Error(message);
  }
  throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
  ```

`AdminAuthModal.tsx`:
- Add `mode = 'session'`, `submitLabel = 'Authorize Access'`, `onSubmitPassword` props with the types above; add `const [busy, setBusy] = useState(false);`.
- Make `handleSubmit` async. For `mode === 'one-time'`: if no `onSubmitPassword` return; set busy; call it with `password`; if `result.success` clear password, call `onSuccess?.()`, `onClose()`; else `setError(result.error || 'Incorrect password.')`; clear busy in `finally`. For `'session'` keep the current `AdminAuth.verifyAndLogin` flow.
- Submit button uses `{busy ? 'Checking…' : submitLabel}`, `disabled={busy}`, and the Cancel/close handlers stay.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx tsx src/tests/actionPlanClearLock.test.ts && npx tsc --noEmit`
Expected: all pass, tsc exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/services/eccOperationsService.ts src/components/AdminAuthModal.tsx src/tests/actionPlanClearLock.test.ts
git commit -m "feat: allow one-time admin password on clear commit"
```

---

### Task 4: Lock both Clear buttons, verify, update progress

**Files:**
- Modify: `src/components/operations/OperationsFollowUpCenter.tsx` (imports ~17; `isActionPlanClearWindowOpen` ~114; state ~1753-1781; `handleClearCurrentActionPlan` ~2587; menu button ~3315-3345; `AdminAuthModal` ~4912)
- Modify: `src/components/placard/forms/PlacardGridTableForm.tsx` (imports ~6-45; state ~600; clear button ~3486; modal near end of component)
- Test: `src/tests/actionPlanClearLock.test.ts` (append UI source section)
- Update: `progress.md`

**Interfaces:**
- Consumes: `isActionPlanClearWindowOpen`, `ACTION_PLAN_CLEAR_WINDOW_TEXT` from Task 1; `clearActionPlansShared(updatedBy?, adminPassword?)` and `AdminAuthModal` one-time props from Task 3.
- Produces:
  - `handleClearCurrentActionPlan(adminPassword?: string): Promise<{ success: boolean; error?: string }>` on the Action Plan page.
  - `handleClearActionPlan(adminPassword?: string): Promise<{ success: boolean; error?: string }>` in `PlacardGridTableForm`.
  - Both rely on the server for the final lock check. A direct click with the window open calls the clear function with no password.

- [ ] **Step 1: Write the failing source/UI test**

Append to `src/tests/actionPlanClearLock.test.ts`:

```ts
import fs from 'fs';
import path from 'path';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';

function testSources(): void {
  const followUpPath = 'src/components/operations/OperationsFollowUpCenter.tsx';
  const placardPath = 'src/components/placard/forms/PlacardGridTableForm.tsx';
  const followUp = fs.readFileSync(path.resolve(process.cwd(), followUpPath), 'utf-8');
  const placard = fs.readFileSync(path.resolve(process.cwd(), placardPath), 'utf-8');
  assert('Action Plan clear no longer uses global admin login', !/canClearCurrent\s*=\s*isClearWindowOpen\s*\|\|\s*isAdminAuthorized/.test(followUp) && !followUp.includes('useAdminAuth'));
  assert('Action Plan page uses shared window policy', followUp.includes("from '../../utils/actionPlanClearPolicy'") && followUp.includes('isActionPlanClearWindowOpen(gstNow)'));
  assert('Action Plan password modal is one-time and sends password', followUp.includes('mode="one-time"') && followUp.includes('clearActionPlansShared(undefined, adminPassword)'));
  assert('Action Plan locked label and at-window timer remain', followUp.includes('Clear Current (Locked)') && followUp.includes('setGstNow(new Date())'));
  assert('Placard clear uses shared policy and one-time modal', placard.includes("from '../../../utils/actionPlanClearPolicy'") && placard.includes('Clear Action Plan (Locked)') && placard.includes('mode="one-time"') && placard.includes('handleClearActionPlan(adminPassword)'));
  const followUpViolations = ThemeComplianceScanner.scanFileContent(followUpPath, followUp);
  assert('OperationsFollowUpCenter passes ThemeComplianceScanner', followUpViolations.violations.length === 0, JSON.stringify(followUpViolations.violations.slice(0, 3)));
  const placardViolations = ThemeComplianceScanner.scanFileContent(placardPath, placard);
  assert('PlacardGridTableForm passes ThemeComplianceScanner', placardViolations.violations.length === 0, JSON.stringify(placardViolations.violations.slice(0, 3)));
  const modalViolations = ThemeComplianceScanner.scanFileContent('src/components/AdminAuthModal.tsx', fs.readFileSync(path.resolve(process.cwd(), 'src/components/AdminAuthModal.tsx'), 'utf-8'));
  assert('AdminAuthModal passes ThemeComplianceScanner', modalViolations.violations.length === 0, JSON.stringify(modalViolations.violations.slice(0, 3)));
}
```

Call `testSources()` in `main()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx src/tests/actionPlanClearLock.test.ts`
Expected: FAIL — Action Plan clear still uses `isAdminAuthorized`; Placard lacks the lock and modal.

- [ ] **Step 3: Implement the Action Plan page changes**

`OperationsFollowUpCenter.tsx`:
- Import `isActionPlanClearWindowOpen` from `../../utils/actionPlanClearPolicy`. Delete the exported local `isActionPlanClearWindowOpen` function at ~114. Remove the `useAdminAuth` import and `const { isAuthorized: isAdminAuthorized } = useAdminAuth();`.
- Set `const canClearCurrent = isClearWindowOpen;`.
- Change `handleClearCurrentActionPlan` to accept `adminPassword?: string` and return `Promise<{ success: boolean; error?: string }>`. Keep the existing success resets and success notification. In `catch (err: any)`: when `adminPassword !== undefined`, return `{ success: false, error: String(err?.message || 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED') }` without touching `importNotification`; otherwise set the existing error notification and return `{ success: false, error: String(err?.message || '') }`.
- Update the menu button tooltip to use `ACTION_PLAN_CLEAR_WINDOW_TEXT` (import it too): `'Locked. Clear is available ' + ACTION_PLAN_CLEAR_WINDOW_TEXT + '. Enter the admin password to clear now.'`
- Update the modal:
  ```tsx
  <AdminAuthModal
    isOpen={isClearAdminModalOpen}
    onClose={() => setIsClearAdminModalOpen(false)}
    mode="one-time"
    submitLabel="Authorize and Clear"
    onSubmitPassword={(password) => handleClearCurrentActionPlan(password)}
    actionTitle="Admin Unlock: Clear Current Action Plan"
    actionDescription={`CLEAR CURRENT is locked. Available ${ACTION_PLAN_CLEAR_WINDOW_TEXT}. Enter the admin password to clear now.`}
  />
  ```
  Remove the old `onSuccess` clear call.

- [ ] **Step 4: Implement the Paging Placard changes**

`PlacardGridTableForm.tsx`:
- Import `isActionPlanClearWindowOpen` from `../../../utils/actionPlanClearPolicy`, `AdminAuthModal` from `../../AdminAuthModal`, and add `Lock`, `KeyRound`? (use only `Lock` if not already imported; lucide import list already has `Trash2`, add `Lock`).
- Add state near line 600:
  ```tsx
  const [isClearAdminModalOpen, setIsClearAdminModalOpen] = useState<boolean>(false);
  const [clearWindowOpen, setClearWindowOpen] = useState<boolean>(() => isActionPlanClearWindowOpen(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => setClearWindowOpen(isActionPlanClearWindowOpen(new Date())), 30000);
    return () => window.clearInterval(timer);
  }, []);
  ```
- Add `handleClearActionPlan` before `return (`:
  ```tsx
  const handleClearActionPlan = async (adminPassword?: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await ECCOperationsService.clearActionPlansShared(undefined, adminPassword);
      setActionPlanPasteText('');
      setSaveToast(`✓ SAVED AND SYNCHRONIZED: Action Plan cleared (${res.actionPlanVersion}).`);
      setTimeout(() => setSaveToast(null), 3500);
      return { success: true };
    } catch (err: any) {
      const message = String(err?.message || '');
      if (adminPassword === undefined) {
        setSaveToast('⚠️ ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
        setTimeout(() => setSaveToast(null), 3500);
      }
      return { success: false, error: message || 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED' };
    }
  };
  ```
- Replace the footer Clear button `onClick` with:
  ```tsx
  onClick={() => {
    if (!clearWindowOpen) {
      setIsClearAdminModalOpen(true);
      return;
    }
    void handleClearActionPlan();
  }}
  ```
  Button content: when locked show `<Lock className="w-3.5 h-3.5" />` and `<span>Clear Action Plan (Locked)</span>`; when open keep `<Trash2 .../>` and `<span>Clear Action Plan</span>`. Update `title` to `clearWindowOpen ? 'Clear Action Plan Dataset, Connections, and Preview' : 'Locked. Clear is available ' + ACTION_PLAN_CLEAR_WINDOW_TEXT + '. Enter the admin password to clear now.'` (import `ACTION_PLAN_CLEAR_WINDOW_TEXT` too).
- Render near the end of the component's root JSX (before the closing root tag):
  ```tsx
  <AdminAuthModal
    isOpen={isClearAdminModalOpen}
    onClose={() => setIsClearAdminModalOpen(false)}
    mode="one-time"
    submitLabel="Authorize and Clear"
    onSubmitPassword={(password) => handleClearActionPlan(password)}
    actionTitle="Admin Unlock: Clear Action Plan"
    actionDescription={`Clear Action Plan is locked. Available ${ACTION_PLAN_CLEAR_WINDOW_TEXT}. Enter the admin password to clear now.`}
  />
  ```
- Do not change any layout, spacing, or print classes. Use existing theme tokens only.

- [ ] **Step 5: Run checks**

Run:
```bash
npx tsx src/tests/actionPlanClearLock.test.ts && npx tsc --noEmit && npm run test:compliance && npx tsx src/tests/followupEccLayout.test.ts && npx tsx src/tests/actionPlanAndEk414Regression.test.ts && npx tsx src/tests/actionPlanExcelImport.test.ts && npm run build
```
Expected: all pass; no new theme violations.

- [ ] **Step 6: Runtime check with Playwright (Edge headless)**

Start `npm run build`, then a production server on `127.0.0.1:3110` with a copied data dir (`DXB_OPS_DATA_DIR=<temp>`) and `DXB_CLEAR_WINDOW_NOW=2026-12-29T10:00:00.000Z` (14:00 GST, locked). Seed one plan via `POST /api/action-plans/commit` (`operation: 'sync'`, `baseVersion: 'ap-v1'`). In the browser:
- Action Plan page: Actions menu shows `Clear Current (Locked)`; click opens the one-time prompt. Wrong password shows `Incorrect admin password.` and plans stay. Password `2026` clears the plan and shows the success banner; localStorage and sessionStorage must not contain `dxb_admin_auth_session`.
- Re-seed and clear again from the menu: it is locked again (no stored unlock).
- Paging Placard footer: button shows `Clear Action Plan (Locked)`; click opens the prompt; password `2026` clears.
- Restart the server with `DXB_CLEAR_WINDOW_NOW=2026-12-29T12:30:00.000Z` (16:30 GST, open); Action Plan menu shows `Clear Current Plan` and clears with no prompt; Placard shows `Clear Action Plan` and clears with no prompt.
- Restricted API check: `POST /api/action-plans/commit` with `operation: 'clear'` and no password at locked time returns 403 and plans remain.
Delete temp scripts and data after the check; stop the test server. Do not touch the real server data on port 3000.

- [ ] **Step 7: Update `progress.md` and commit**

Add a session entry with the design/plan paths, code changes, checks, and runtime results. Commit:
```bash
git add src/components/operations/OperationsFollowUpCenter.tsx src/components/placard/forms/PlacardGridTableForm.tsx src/tests/actionPlanClearLock.test.ts progress.md
git commit -m "feat: lock Action Plan clear on both screens with one-time admin unlock"
```

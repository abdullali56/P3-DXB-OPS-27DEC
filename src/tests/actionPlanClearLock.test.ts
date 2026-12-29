import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn, type ChildProcess } from 'child_process';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';
import { ECCOperationsService } from '../services/eccOperationsService';
import {
  CLEAR_LOCKED_MESSAGE,
  CLEAR_WRONG_PASSWORD_MESSAGE,
  DEFAULT_ADMIN_PASSWORD,
  checkActionPlanClear,
  isActionPlanClearWindowOpen,
} from '../utils/actionPlanClearPolicy';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function waitForServer(baseUrl: string, timeoutMs = 20000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/flight-routings`, { cache: 'no-store' });
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server at ${baseUrl} did not become ready within ${timeoutMs}ms`);
}

function startTestServer(port: number, extraEnv: Record<string, string> = {}): { proc: ChildProcess; logs: string[] } {
  const logs: string[] = [];
  const tsxBin = path.resolve(ROOT_DIR, 'node_modules/.bin/tsx');
  const proc = spawn(tsxBin, ['server.ts'], {
    cwd: ROOT_DIR,
    shell: true,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout?.on('data', (chunk) => logs.push(chunk.toString()));
  proc.stderr?.on('data', (chunk) => logs.push(chunk.toString()));
  return { proc, logs };
}

async function stopTestServer(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.exitCode !== null) return;
  if (process.platform === 'win32' && proc.pid) {
    await new Promise<void>((resolve) => {
      const killer = spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.once('exit', () => resolve());
      killer.once('error', () => resolve());
    });
    return;
  }
  proc.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {}
      resolve();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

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
const gst = (hour: number, minute = 0, second = 0, day = '2026-12-29'): Date => {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date, hour - 4, minute, second));
};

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

async function serverTest(): Promise<void> {
  const LOCKED_NOW = '2026-12-29T10:00:00.000Z'; // 14:00 GST
  const OPEN_NOW = '2026-12-29T12:30:00.000Z';   // 16:30 GST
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
  let nextPort = 4731;
  const withServer = async (nowIso: string, body: (commit: (b: any) => Promise<{ status: number; data: any }>, baseUrl: string) => Promise<void>) => {
    const port = nextPort++;
    const baseUrl = `http://127.0.0.1:${port}`;
    const url = `${baseUrl}/api/action-plans/commit`;
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxb-clear-lock-'));
    const commit = async (payload: any) => {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      return { status: res.status, data: await res.json() };
    };
    const proc: ChildProcess | null = startTestServer(port, { DXB_OPS_DATA_DIR: dataDir, DXB_CLEAR_WINDOW_NOW: nowIso }).proc;
    try {
      await waitForServer(baseUrl);
      await body(commit, baseUrl);
    } finally {
      await stopTestServer(proc);
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
    }
  };
  const syncBody = (baseVersion: string) => ({ operation: 'sync', baseVersion, actionPlans: [samplePlan], clearedByUser: false, updatedBy: 'test' });

  await withServer(LOCKED_NOW, async (commit, baseUrl) => {
    const boot = await commit(syncBody('ap-v1'));
    const bootVersion = boot.data.actionPlanVersion;
    assert('Server boot sync stores one plan', boot.status === 200 && boot.data.snapshot.actionPlans.length === 1, JSON.stringify(boot.status));
    const noPw = await commit({ operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true });
    assert('Locked time, no password: clear returns 403 with locked message', noPw.status === 403 && noPw.data.locked === true && noPw.data.error === CLEAR_LOCKED_MESSAGE, `${noPw.status} ${JSON.stringify(noPw.data)}`);
    const stillThere = await (await fetch(`${baseUrl}/api/action-plans`)).json();
    assert('Rejected clear leaves plans unchanged', stillThere.actionPlans.length === 1 && stillThere.actionPlanVersion === bootVersion, `${stillThere.actionPlanVersion} vs ${bootVersion}`);
    const wrongPw = await commit({ operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true, adminPassword: '0000' });
    assert('Locked time, wrong password: 403 Incorrect admin password.', wrongPw.status === 403 && wrongPw.data.error === CLEAR_WRONG_PASSWORD_MESSAGE, `${wrongPw.status} ${JSON.stringify(wrongPw.data)}`);
    const rightPw = await commit({ operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true, adminPassword: '2026' });
    assert('Locked time, right password: clear succeeds once', rightPw.status === 200 && rightPw.data.snapshot.actionPlans.length === 0, `${rightPw.status} ${JSON.stringify(rightPw.data.error)}`);
  });

  await withServer('not-a-date', async (commit) => {
    const boot = await commit(syncBody('ap-v1'));
    const badClockClear = await commit({ operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true });
    assert('Bad DXB_CLEAR_WINDOW_NOW falls back to the real clock without a crash', boot.status === 200 && [200, 403].includes(badClockClear.status), `${boot.status} ${badClockClear.status}`);
  });

  await withServer(OPEN_NOW, async (commit) => {
    const boot = await commit(syncBody('ap-v1'));
    const openClear = await commit({ operation: 'clear', baseVersion: 'ap-v2', actionPlans: [], clearedByUser: true });
    assert('Open window: clear succeeds without password', boot.status === 200 && openClear.status === 200 && openClear.data.snapshot.actionPlans.length === 0, `${openClear.status} ${JSON.stringify(openClear.data.error)}`);
  });
}

async function testService(): Promise<void> {
  const originalFetch = globalThis.fetch;
  const bodies: any[] = [];
  const snapshotPayload = { actionPlanVersion: 'ap-v9', initialized: true, clearedByUser: false, actionPlans: [], auditLogs: [], updatedAt: 't', updatedBy: 'test' };
  try {
    ECCOperationsService.resetSyncForTesting();
    ECCOperationsService.applyServerSnapshot({ ...snapshotPayload, actionPlanVersion: 'ap-v8', clearedByUser: false } as any);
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
      return { ok: true, status: 200, json: async () => ({ success: true, actionPlanVersion: 'ap-v9', updatedAt: 't', updatedBy: 'test', snapshot: snapshotPayload }) } as any;
    }) as any;
    const ok = await ECCOperationsService.clearActionPlansShared(undefined, '2026');
    assert('Right password clear succeeds and sends password', ok.success === true && bodies[0]?.adminPassword === '2026', JSON.stringify(bodies[0]?.adminPassword));
  } finally {
    globalThis.fetch = originalFetch;
    ECCOperationsService.resetSyncForTesting();
  }
}

function testSources(): void {
  const followUpPath = 'src/components/operations/OperationsFollowUpCenter.tsx';
  const placardPath = 'src/components/placard/forms/PlacardGridTableForm.tsx';
  const modalPath = 'src/components/AdminAuthModal.tsx';
  const followUp = fs.readFileSync(path.resolve(process.cwd(), followUpPath), 'utf-8');
  const placard = fs.readFileSync(path.resolve(process.cwd(), placardPath), 'utf-8');
  const modal = fs.readFileSync(path.resolve(process.cwd(), modalPath), 'utf-8');
  assert('Action Plan clear no longer uses global admin login', !/canClearCurrent\s*=\s*isClearWindowOpen\s*\|\|\s*isAdminAuthorized/.test(followUp) && !followUp.includes('useAdminAuth'));
  assert('Action Plan page uses shared window policy', followUp.includes("from '../../utils/actionPlanClearPolicy'") && followUp.includes('isActionPlanClearWindowOpen(gstNow)'));
  assert('Action Plan password modal is one-time and sends password', followUp.includes('mode="one-time"') && followUp.includes('clearActionPlansShared(undefined, adminPassword)'));
  assert('Action Plan locked label and at-window timer remain', followUp.includes('Clear Current (Locked)') && followUp.includes('setGstNow(new Date())'));
  assert('Placard clear uses shared policy and one-time modal', placard.includes("from '../../../utils/actionPlanClearPolicy'") && placard.includes('Clear Action Plan (Locked)') && placard.includes('mode="one-time"') && placard.includes('clearActionPlansShared(undefined, adminPassword)'));
  assert('One-time modal never stores a session login', modal.includes("mode = 'session'") && modal.includes('onSubmitPassword') && modal.includes("mode === 'one-time'") && modal.includes('submitLabel'));
  const followUpViolations = ThemeComplianceScanner.scanFileContent(followUpPath, followUp);
  assert('OperationsFollowUpCenter passes ThemeComplianceScanner', followUpViolations.violations.length === 0, JSON.stringify(followUpViolations.violations.slice(0, 3)));
  const placardViolations = ThemeComplianceScanner.scanFileContent(placardPath, placard);
  // PlacardGridTableForm has 39 legacy print/preview color violations; this change must add none.
  assert('PlacardGridTableForm adds no new ThemeComplianceScanner violations', placardViolations.violations.length <= 39, String(placardViolations.violations.length));
  const modalViolations = ThemeComplianceScanner.scanFileContent(modalPath, modal);
  assert('AdminAuthModal passes ThemeComplianceScanner', modalViolations.violations.length === 0, JSON.stringify(modalViolations.violations.slice(0, 3)));
}

async function main(): Promise<void> {
  testPolicy();
  await serverTest();
  await testService();
  testSources();
  console.log(`=== ACTION PLAN CLEAR LOCK TESTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Test crashed:', err);
  process.exit(1);
});

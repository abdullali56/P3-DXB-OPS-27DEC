import assert from 'node:assert';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = process.cwd();
let passed = 0, failed = 0;
function check(name: string, condition: boolean, detail?: string) {
  if (condition) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' -- ' + detail : '')); }
}
function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

interface ServerHandle { child: ChildProcess; base: string; }
async function startServer(port: number, file: string): Promise<ServerHandle> {
  const child = spawn('npx', ['tsx', 'server.ts'], { cwd: ROOT, shell: true, stdio: 'ignore', env: { ...process.env, PORT: String(port), ITT_BUS_MOVEMENTS_FILE: file } });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try { const res = await fetch(base + '/'); if (res.ok) return { child, base }; } catch {}
    await sleep(500);
  }
  throw new Error('Server did not start on port ' + port);
}
function stopServer(h: ServerHandle) {
  const pid = h.child.pid; if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else h.child.kill('SIGTERM');
}

async function openClient(base: string, id: string, name: string, role: string) {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
  ws.on('message', () => {});
  await new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); });
  ws.send(JSON.stringify({ type: 'user:identify', payload: { id } }));
  ws.send(JSON.stringify({ type: 'user:join', payload: { id, name, role, station: 'Terminal 3 Concourse A', status: 'online', color: '#10b981', hasJoined: true } }));
  await sleep(500);
  return ws;
}

async function put(base: string, body: any, opId?: string) {
  const res = await fetch(base + '/api/itt-bus/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(opId ? { 'x-operator-id': opId } : {}) },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => ({}));
  return { status: res.status, payload };
}

async function main() {
  const port = 3101;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itt-settings-'));
  const file = path.join(tmp, 'itt-bus-movements.json');
  const server = await startServer(port, file);
  const base = server.base;
  const wsOp = await openClient(base, 'opAlpha', 'AlphaOp', 'Operations Controller');
  const wsSup = await openClient(base, 'opSup', 'SupOp', 'Supervisor');
  try {
    const g = await fetch(base + '/api/itt-bus/settings');
    const gPayload = await g.json();
    check('GET settings 200', g.status === 200);
    check('default warning null', gPayload?.settings?.rushWarningMinutes === null, JSON.stringify(gPayload));
    check('default critical null', gPayload?.settings?.rushCriticalMinutes === null);
    check('default congestion 20', gPayload?.settings?.congestionWindowMinutes === 20);
    check('default grace 0', gPayload?.settings?.overdueGraceMinutes === 0, JSON.stringify(gPayload));

    const body = { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15 };
    const op = await put(base, body, 'opAlpha');
    check('non-supervisor PUT 403', op.status === 403 && op.payload?.code === 'SUPERVISOR_REQUIRED', JSON.stringify(op));
    const noAuth = await put(base, body);
    check('PUT without operator 401', noAuth.status === 401);
    const sup = await put(base, body, 'opSup');
    check('supervisor PUT 200', sup.status === 200, JSON.stringify(sup));
    check('warning saved 60', sup.payload?.settings?.rushWarningMinutes === 60);
    check('critical saved 30', sup.payload?.settings?.rushCriticalMinutes === 30);
    check('congestion saved 15', sup.payload?.settings?.congestionWindowMinutes === 15);
    check('missing grace keeps 0', sup.payload?.settings?.overdueGraceMinutes === 0, JSON.stringify(sup.payload));
    const graceOk = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 12 }, 'opSup');
    check('supervisor sets grace 12', graceOk.status === 200 && graceOk.payload?.settings?.overdueGraceMinutes === 12, JSON.stringify(graceOk));
    const graceHigh = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 241 }, 'opSup');
    check('grace 241 400', graceHigh.status === 400 && graceHigh.payload?.code === 'INVALID_THRESHOLD', JSON.stringify(graceHigh));
    const graceBad = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 'x' }, 'opSup');
    check('grace text 400', graceBad.status === 400);
    const graceZero = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 0 }, 'opSup');
    check('grace 0 allowed', graceZero.status === 200 && graceZero.payload?.settings?.overdueGraceMinutes === 0);
    await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 12 }, 'opSup');

    const badOrder = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 70, congestionWindowMinutes: 15 }, 'opSup');
    check('critical >= warning 400', badOrder.status === 400 && badOrder.payload?.code === 'INVALID_THRESHOLD', JSON.stringify(badOrder));
    const badType = await put(base, { rushWarningMinutes: 'abc', rushCriticalMinutes: 30, congestionWindowMinutes: 15 }, 'opSup');
    check('non-numeric warning 400', badType.status === 400);
    const badWindow = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 0 }, 'opSup');
    check('congestion 0 400', badWindow.status === 400);

    // unchanged after rejected saves
    const after = await (await fetch(base + '/api/itt-bus/settings')).json();
    check('values unchanged after bad PUT', after?.settings?.rushWarningMinutes === 60 && after?.settings?.congestionWindowMinutes === 15);

    // clear limits is allowed
    const cleared = await put(base, { rushWarningMinutes: null, rushCriticalMinutes: null, congestionWindowMinutes: 15 }, 'opSup');
    check('clear limits 200', cleared.status === 200 && cleared.payload?.settings?.rushWarningMinutes === null);
    const savedAgain = await put(base, body, 'opSup');
    check('set limits again 200', savedAgain.status === 200);

    stopServer(server);
    await sleep(1000);
    const server2 = await startServer(port + 1, file);
    const persisted = await (await fetch(server2.base + '/api/itt-bus/settings')).json();
    check('persisted warning after restart', persisted?.settings?.rushWarningMinutes === 60, JSON.stringify(persisted));
    check('persisted critical after restart', persisted?.settings?.rushCriticalMinutes === 30);
    check('persisted congestion after restart', persisted?.settings?.congestionWindowMinutes === 15);
    check('persisted grace after restart', persisted?.settings?.overdueGraceMinutes === 12, JSON.stringify(persisted));
    stopServer(server2);
  } finally {
    try { wsOp.close(); wsSup.close(); } catch {}
    stopServer(server);
  }
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

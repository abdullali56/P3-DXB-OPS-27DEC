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
async function startServer(port: number, routesFile: string): Promise<ServerHandle> {
  const child = spawn('npx', ['tsx', 'server.ts'], {
    cwd: ROOT,
    shell: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(port),
      ITT_BUS_MOVEMENTS_FILE: path.join(path.dirname(routesFile), 'itt-bus-movements.json'),
      ITT_BUS_ROUTES_FILE: routesFile,
    },
  });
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
  const messages: any[] = [];
  ws.on('message', (raw) => {
    try { messages.push(JSON.parse(String(raw))); } catch { /* ignore non-JSON */ }
  });
  await new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); });
  ws.send(JSON.stringify({ type: 'user:identify', payload: { id } }));
  ws.send(JSON.stringify({ type: 'user:join', payload: { id, name, role, station: 'Terminal 3 Concourse A', status: 'online', color: '#10b981', hasJoined: true } }));
  await sleep(500);
  (ws as any).messages = messages;
  return ws;
}
const routeUpdates = (ws: any): any[] =>
  ws.messages.filter((m: any) => m && m.type === 'itt_bus:routes_update');

async function put(base: string, body: any, opId?: string) {
  const res = await fetch(base + '/api/itt-bus/routes', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(opId ? { 'x-operator-id': opId } : {}) },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => ({}));
  return { status: res.status, payload };
}

async function main() {
  const port = 3102;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itt-routes-'));
  const routesFile = path.join(tmp, 'itt-bus-routes.json');
  const server = await startServer(port, routesFile);
  const base = server.base;
  const wsOp = await openClient(base, 'opAlpha', 'AlphaOp', 'Operations Controller');
  const wsSup = await openClient(base, 'opSup', 'SupOp', 'Supervisor');
  try {
    const g = await fetch(base + '/api/itt-bus/routes');
    const gPayload = await g.json();
    check('GET routes 200', g.status === 200);
    check('GET returns six seed routes', Array.isArray(gPayload?.routes) && gPayload.routes.length === 6, JSON.stringify(gPayload));
    check('seed all active', gPayload?.routes?.every((r: any) => r.active === true));
    check('seed all verified', gPayload?.routes?.every((r: any) => r.verified === true));
    check('seed no runtime file written on start', !fs.existsSync(routesFile));

    const routes: any[] = gPayload.routes;
    const edited = routes.map((r) =>
      r.id === 'ca-t2'
        ? { ...r, frequencyMinutes: 15, firstDeparture: '06:00', lastDeparture: '22:00', durationMinutes: 20, active: true, verified: true }
        : r,
    );

    const op = await put(base, { routes: edited }, 'opAlpha');
    check('non-supervisor PUT 403', op.status === 403 && op.payload?.code === 'SUPERVISOR_REQUIRED', JSON.stringify(op));
    const noAuth = await put(base, { routes: edited });
    check('PUT without operator 401', noAuth.status === 401, JSON.stringify(noAuth));

    const frequencyZero = edited.map((r) => (r.id === 'ca-t2' ? { ...r, frequencyMinutes: 0 } : r));
    const badFreq = await put(base, { routes: frequencyZero }, 'opSup');
    check('PUT frequency 0 400', badFreq.status === 400, JSON.stringify(badFreq));
    const badTimeRoutes = edited.map((r) => (r.id === 'ca-t2' ? { ...r, firstDeparture: '25:00' } : r));
    const badTime = await put(base, { routes: badTimeRoutes }, 'opSup');
    check('PUT bad time 25:00 400', badTime.status === 400, JSON.stringify(badTime));
    const badDuration = edited.map((r) => (r.id === 'ca-t2' ? { ...r, durationMinutes: 601 } : r));
    const durationRes = await put(base, { routes: badDuration }, 'opSup');
    check('PUT duration 601 400', durationRes.status === 400);

    check('rejected saves sent no route update', routeUpdates(wsOp).length === 0 && routeUpdates(wsSup).length === 0, `${routeUpdates(wsOp).length}/${routeUpdates(wsSup).length}`);
    const sup = await put(base, { routes: edited }, 'opSup');
    check('supervisor PUT 200', sup.status === 200, JSON.stringify(sup));
    await sleep(500);
    const opUpdates = routeUpdates(wsOp);
    const supUpdates = routeUpdates(wsSup);
    check('operator client receives routes_update', opUpdates.length === 1, String(opUpdates.length));
    check('supervisor client receives routes_update', supUpdates.length === 1, String(supUpdates.length));
    const pushedCaT2 = opUpdates[0]?.payload?.routes?.find((r: any) => r.id === 'ca-t2');
    check('broadcast carries the saved schedule', pushedCaT2?.frequencyMinutes === 15 && pushedCaT2?.firstDeparture === '06:00', JSON.stringify(pushedCaT2));
    check('broadcast carries lastSavedBy', opUpdates[0]?.payload?.lastSavedBy?.name === 'SupOp' && opUpdates[0]?.payload?.lastSavedBy?.role === 'Supervisor', JSON.stringify(opUpdates[0]?.payload?.lastSavedBy));
    const savedCaT2 = sup.payload?.routes?.find((r: any) => r.id === 'ca-t2');
    check('edited route saved', savedCaT2?.frequencyMinutes === 15 && savedCaT2?.firstDeparture === '06:00' && savedCaT2?.lastDeparture === '22:00' && savedCaT2?.durationMinutes === 20);
    check('edited route active and verified', savedCaT2?.active === true && savedCaT2?.verified === true);
    check('other routes untouched', sup.payload?.routes?.find((r: any) => r.id === 'cc-ca')?.active === true);
    check('PUT records lastSavedBy supervisor', sup.payload?.lastSavedBy?.name === 'SupOp' && sup.payload?.lastSavedBy?.role === 'Supervisor' && typeof sup.payload?.lastSavedBy?.at === 'string', JSON.stringify(sup.payload?.lastSavedBy));
    const afterSave = await (await fetch(base + '/api/itt-bus/routes')).json();
    check('GET returns lastSavedBy', afterSave?.lastSavedBy?.name === 'SupOp' && afterSave?.lastSavedBy?.role === 'Supervisor', JSON.stringify(afterSave?.lastSavedBy));

    // rejected save must not change the saved list
    const rejected = await put(base, { routes: frequencyZero }, 'opSup');
    check('rejected PUT 400', rejected.status === 400);
    const afterReject = await (await fetch(base + '/api/itt-bus/routes')).json();
    check('still six routes', afterReject?.routes?.length === 6);
    const stillEdited = afterReject?.routes?.find((r: any) => r.id === 'ca-t2');
    check('rejected save kept previous edit', stillEdited?.frequencyMinutes === 15 && stillEdited?.active === true, JSON.stringify(stillEdited));
    check('rejected save kept lastSavedBy', afterReject?.lastSavedBy?.name === 'SupOp' && afterReject?.lastSavedBy?.role === 'Supervisor', JSON.stringify(afterReject?.lastSavedBy));
    check('rejected save sent no new route update', routeUpdates(wsOp).length === 1 && routeUpdates(wsSup).length === 1, `${routeUpdates(wsOp).length}/${routeUpdates(wsSup).length}`);

    stopServer(server);
    await sleep(1000);
    check('routes file exists on disk', fs.existsSync(routesFile));
    const server2 = await startServer(port + 1, routesFile);
    const persisted = await (await fetch(server2.base + '/api/itt-bus/routes')).json();
    const pCaT2 = persisted?.routes?.find((r: any) => r.id === 'ca-t2');
    check('persisted after restart', pCaT2?.frequencyMinutes === 15 && pCaT2?.durationMinutes === 20 && pCaT2?.active === true && pCaT2?.verified === true, JSON.stringify(pCaT2));
    check('persisted count 6', persisted?.routes?.length === 6);
    check('lastSavedBy persisted after restart', persisted?.lastSavedBy?.name === 'SupOp' && persisted?.lastSavedBy?.role === 'Supervisor' && typeof persisted?.lastSavedBy?.at === 'string', JSON.stringify(persisted?.lastSavedBy));
    stopServer(server2);
  } finally {
    try { wsOp.close(); wsSup.close(); } catch {}
    stopServer(server);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Test crashed:', err);
  process.exit(1);
});

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = process.cwd();
let passed = 0, failed = 0;
function check(name: string, condition: boolean, detail?: string) {
  if (condition) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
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

async function openClient(base: string, id: string, name: string, role: string = 'Operations Controller') {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
  ws.on('message', () => {});
  await new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); });
  ws.send(JSON.stringify({ type: 'user:identify', payload: { id } }));
  ws.send(JSON.stringify({ type: 'user:join', payload: { id, name, role, station: 'Terminal 3 Concourse A', status: 'online', color: '#10b981', hasJoined: true } }));
  await sleep(500);
  return ws;
}

async function post(base: string, p: string, body: any, opId?: string) {
  const res = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(opId ? { 'x-operator-id': opId } : {}) }, body: JSON.stringify(body) });
  const payload = await res.json().catch(() => ({}));
  return { status: res.status, payload };
}

async function main() {
  const port = 3131;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itt-transfer-'));
  const file = path.join(tmp, 'itt-bus-movements.json');
  const server = await startServer(port, file);
  const base = server.base;
  const wsA = await openClient(base, 'opAlpha', 'AlphaOp');
  const wsC = await openClient(base, 'opCharlie', 'CharlieOp');
  const wsS = await openClient(base, 'opSup', 'SupOp', 'Supervisor');
  try {
    // ---------- Task 6: create manual pending ----------
    const c1 = await post(base, '/api/itt-bus/trips', {
      source: 'manual', fromArea: 'A', toArea: 'C', inboundFlight: 'EK 802', outboundFlight: 'AT 247',
      destination: 'CMN', gate: 'C60/D17', inboundGate: 'A9', firstClass: 0, businessClass: 0, premiumEconomy: 0, economyClass: 1,
      dueAt: '2026-12-31T11:05:00.000Z', idempotencyKey: 'c1',
    }, 'opAlpha');
    check('manual pending 200', c1.status === 200, JSON.stringify(c1.payload));
    check('manual pending status', c1.payload?.trip?.status === 'Pending' && c1.payload?.trip?.tripId === 'ITT-001', JSON.stringify(c1.payload?.trip));
    check('manual pending source', c1.payload?.trip?.source === 'manual' && c1.payload?.trip?.busNumber === '' && c1.payload?.trip?.releaseTimestamp === '');
    check('manual pending fields', c1.payload?.trip?.inboundGate === 'A9' && c1.payload?.trip?.dueAt === '2026-12-31T11:05:00.000Z' && c1.payload?.trip?.passengerCount === 1, JSON.stringify(c1.payload?.trip));

    const noAuth = await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'A', toArea: 'C', idempotencyKey: 'c0' });
    check('no operator 401', noAuth.status === 401, String(noAuth.status));
    const noKey = await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'A', toArea: 'C' }, 'opAlpha');
    check('missing idempotency key 400', noKey.status === 400, String(noKey.status));

    // ---------- assign manual pending ----------
    const a1 = await post(base, '/api/itt-bus/trips/ITT-001/assign', { busNumber: '118', recordVersion: 1 }, 'opCharlie');
    check('assign 200', a1.status === 200 && a1.payload?.trip?.status === 'Assigned' && a1.payload?.trip?.busNumber === '118', JSON.stringify(a1.payload));
    check('assign bumps version', a1.payload?.trip?.recordVersion === 2, String(a1.payload?.trip?.recordVersion));
    check('assign audit', a1.payload?.trip?.auditEvents?.[0]?.action === 'ASSIGNED');
    const a1again = await post(base, '/api/itt-bus/trips/ITT-001/assign', { busNumber: '119', recordVersion: 2 }, 'opCharlie');
    check('assign non-pending 409', a1again.status === 409 && a1again.payload?.code === 'NOT_PENDING', JSON.stringify(a1again.payload));
    const a1stale = await post(base, '/api/itt-bus/trips/ITT-001/assign', { busNumber: '119', recordVersion: 1 }, 'opCharlie');
    check('assign stale version 409', a1stale.status === 409 && a1stale.payload?.code === 'VERSION_CONFLICT', JSON.stringify(a1stale.payload));
    const aUnknown = await post(base, '/api/itt-bus/trips/ITT-999/assign', { busNumber: '119' }, 'opCharlie');
    check('assign unknown trip 404', aUnknown.status === 404 && aUnknown.payload?.code === 'TRIP_NOT_FOUND', String(aUnknown.status));
    const aNoBus = await post(base, '/api/itt-bus/trips/ITT-001/assign', { busNumber: '  ' }, 'opCharlie');
    check('assign empty bus 400', aNoBus.status === 400 && aNoBus.payload?.code === 'BUS_REQUIRED', String(aNoBus.status));

    // ---------- active bus conflict (Review Focus 4) ----------
    const c2 = await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'C', toArea: 'A', inboundFlight: 'EK 1', outboundFlight: 'EK 2', idempotencyKey: 'c2' }, 'opAlpha');
    check('second pending 200', c2.status === 200 && c2.payload?.trip?.tripId === 'ITT-002', JSON.stringify(c2.payload));
    const conflict = await post(base, '/api/itt-bus/trips/ITT-002/assign', { busNumber: '118', recordVersion: 1 }, 'opAlpha');
    check('assign active bus 409', conflict.status === 409 && conflict.payload?.code === 'BUS_ACTIVE' && conflict.payload?.activeTrip?.tripId === 'ITT-001', JSON.stringify(conflict.payload));
    const forced = await post(base, '/api/itt-bus/trips/ITT-002/assign', { busNumber: '118', recordVersion: 1, force: true }, 'opAlpha');
    check('force assign 200', forced.status === 200 && forced.payload?.trip?.status === 'Assigned', JSON.stringify(forced.payload));
    const list1 = (await (await fetch(base + '/api/itt-bus/trips')).json()).trips;
    check('force assign made no duplicate', list1.filter((t: any) => t.tripId === 'ITT-002').length === 1);
    check('force assign kept both trips', list1.filter((t: any) => t.status === 'Assigned').length === 2, JSON.stringify(list1.map((t: any) => [t.tripId, t.status])));

    // ---------- action plan assigned directly ----------
    const ap = await post(base, '/api/itt-bus/trips', {
      source: 'action-plan', sourceKey: 'EK0802|EK0817|2026-12-31', busNumber: '200',
      fromArea: 'A', toArea: 'C', inboundFlight: 'EK 802', outboundFlight: 'EK 817', destination: 'LHR', gate: 'C18', inboundGate: 'A9',
      economyClass: 3, dueAt: '2026-12-31T11:05:00.000Z', idempotencyKey: 'ap1',
    }, 'opAlpha');
    check('action-plan assigned 200', ap.status === 200 && ap.payload?.trip?.status === 'Assigned' && ap.payload?.trip?.source === 'action-plan' && ap.payload?.trip?.sourceKey === 'EK0802|EK0817|2026-12-31', JSON.stringify(ap.payload));
    const apDup = await post(base, '/api/itt-bus/trips', { source: 'action-plan', sourceKey: 'EK0802|EK0817|2026-12-31', busNumber: '201', fromArea: 'A', toArea: 'C', idempotencyKey: 'ap2' }, 'opAlpha');
    check('duplicate sourceKey 409', apDup.status === 409 && apDup.payload?.code === 'SOURCE_EXISTS' && apDup.payload?.existingTrip?.tripId === ap.payload?.trip?.tripId, JSON.stringify(apDup.payload));
    const apNoKey = await post(base, '/api/itt-bus/trips', { source: 'action-plan', busNumber: '202', fromArea: 'A', toArea: 'C', idempotencyKey: 'ap3' }, 'opAlpha');
    check('action-plan needs sourceKey', apNoKey.status === 400 && apNoKey.payload?.code === 'SOURCE_KEY_REQUIRED', JSON.stringify(apNoKey.payload));
    const apNoBus = await post(base, '/api/itt-bus/trips', { source: 'action-plan', sourceKey: 'K|K2|2026-12-31', fromArea: 'A', toArea: 'C', idempotencyKey: 'ap4' }, 'opAlpha');
    check('action-plan needs bus', apNoBus.status === 400 && apNoBus.payload?.code === 'BUS_REQUIRED', JSON.stringify(apNoBus.payload));
    const apIdem = await post(base, '/api/itt-bus/trips', {
      source: 'action-plan', sourceKey: 'EK0802|EK0817|2026-12-31', busNumber: '200',
      fromArea: 'A', toArea: 'C', inboundFlight: 'EK 802', outboundFlight: 'EK 817', destination: 'LHR', gate: 'C18', inboundGate: 'A9',
      economyClass: 3, dueAt: '2026-12-31T11:05:00.000Z', idempotencyKey: 'ap1',
    }, 'opAlpha');
    check('same idempotency key returns same trip', apIdem.status === 200 && apIdem.payload?.trip?.tripId === ap.payload?.trip?.tripId, JSON.stringify(apIdem.payload));
    const badRoute = await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'A', toArea: 'A', idempotencyKey: 'c9' }, 'opAlpha');
    check('bad route 400', badRoute.status === 400 && badRoute.payload?.code === 'INVALID_ROUTE', JSON.stringify(badRoute.payload));

    // ---------- cancel a pending trip (supervisor only) ----------
    const c3 = await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'A', toArea: 'C', idempotencyKey: 'c3' }, 'opAlpha');
    check('third pending 200', c3.status === 200 && c3.payload?.trip?.tripId === 'ITT-004', JSON.stringify(c3.payload));
    const cancelOp = await post(base, '/api/itt-bus/trips/ITT-004/exception', { code: 'CANCELLED', note: 'No bus needed', recordVersion: 1 }, 'opAlpha');
    check('non-supervisor cancel pending 403', cancelOp.status === 403 && cancelOp.payload?.code === 'SUPERVISOR_REQUIRED', JSON.stringify(cancelOp.payload));
    const cancelSup = await post(base, '/api/itt-bus/trips/ITT-004/exception', { code: 'CANCELLED', note: 'No bus needed', recordVersion: 1 }, 'opSup');
    check('supervisor cancel pending 200', cancelSup.status === 200 && cancelSup.payload?.trip?.status === 'Cancelled', JSON.stringify(cancelSup.payload));

    // ---------- Task 7: release by trip id ----------
    const rel = await post(base, '/api/itt-bus/trips/release', {
      tripId: 'ITT-001', recordVersion: 2, busNumber: '118', fromArea: 'A', toArea: 'C',
      inboundFlight: 'EK 802', outboundFlight: 'AT 247', destination: 'CMN', gate: 'C60/D17', inboundGate: 'A9',
      economyClass: 1, idempotencyKey: 'rel1',
    }, 'opAlpha');
    check('release by id 200', rel.status === 200 && rel.payload?.trip?.tripId === 'ITT-001' && rel.payload?.trip?.status === 'In Transit', JSON.stringify(rel.payload));
    check('release keeps count', rel.payload?.trip?.recordVersion === 3 && rel.payload?.trip?.releasedBy === 'AlphaOp' && rel.payload?.trip?.releaseTimestamp !== '', JSON.stringify(rel.payload?.trip));
    check('release by id keeps source fields', rel.payload?.trip?.source === 'manual' && rel.payload?.trip?.dueAt === '2026-12-31T11:05:00.000Z' && rel.payload?.trip?.inboundGate === 'A9', JSON.stringify(rel.payload?.trip));
    const relAgain = await post(base, '/api/itt-bus/trips/release', { tripId: 'ITT-001', recordVersion: 3, busNumber: '118', fromArea: 'A', toArea: 'C', idempotencyKey: 'rel2' }, 'opAlpha');
    check('second release 409 ALREADY_RELEASED', relAgain.status === 409 && relAgain.payload?.code === 'ALREADY_RELEASED', JSON.stringify(relAgain.payload));
    const afterAgain = (await (await fetch(base + '/api/itt-bus/trips')).json()).trips;
    check('second release did not add a trip', afterAgain.filter((t: any) => t.tripId === 'ITT-001').length === 1);
    const relStale = await post(base, '/api/itt-bus/trips/release', { tripId: 'ITT-002', recordVersion: 1, busNumber: '118', fromArea: 'C', toArea: 'A', idempotencyKey: 'rel3' }, 'opAlpha');
    check('release stale version 409', relStale.status === 409 && relStale.payload?.code === 'VERSION_CONFLICT', JSON.stringify(relStale.payload));
    const relUnknown = await post(base, '/api/itt-bus/trips/release', { tripId: 'ITT-999', recordVersion: 1, busNumber: '9', fromArea: 'A', toArea: 'C', idempotencyKey: 'rel4' }, 'opAlpha');
    check('release unknown trip 404', relUnknown.status === 404 && relUnknown.payload?.code === 'TRIP_NOT_FOUND', JSON.stringify(relUnknown.payload));
    const c4 = await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'A', toArea: 'C', idempotencyKey: 'c4' }, 'opAlpha');
    const relPending = await post(base, '/api/itt-bus/trips/release', { tripId: c4.payload?.trip?.tripId, recordVersion: 1, busNumber: '9', fromArea: 'A', toArea: 'C', idempotencyKey: 'rel5' }, 'opAlpha');
    check('release pending trip 409 NOT_ASSIGNED', relPending.status === 409 && relPending.payload?.code === 'NOT_ASSIGNED', JSON.stringify(relPending.payload));
    const direct = await post(base, '/api/itt-bus/trips/release', { busNumber: '300', fromArea: 'A', toArea: 'C', idempotencyKey: 'direct1' }, 'opAlpha');
    check('direct release still works', direct.status === 200 && direct.payload?.trip?.status === 'In Transit' && !direct.payload?.trip?.source, JSON.stringify(direct.payload));

    // ---------- concurrent Action Plan assign on the same connection ----------
    const raceBody = (idem: string, bus: string) => ({
      source: 'action-plan', sourceKey: 'EK0901|EK0902|2026-12-31', busNumber: bus,
      fromArea: 'A', toArea: 'C', inboundFlight: 'EK 901', outboundFlight: 'EK 902',
      destination: 'FRA', gate: 'C10', inboundGate: 'A4', economyClass: 2, idempotencyKey: idem,
    });
    const beforeRace = (await (await fetch(base + '/api/itt-bus/trips')).json()).trips.length;
    const [rA, rB] = await Promise.all([
      post(base, '/api/itt-bus/trips', raceBody('race1', '401'), 'opAlpha'),
      post(base, '/api/itt-bus/trips', raceBody('race2', '402'), 'opCharlie'),
    ]);
    const raceStatuses = [rA.status, rB.status].sort((a, b) => a - b);
    check('concurrent assign: one 200, one 409', raceStatuses[0] === 200 && raceStatuses[1] === 409, JSON.stringify(raceStatuses));
    const raceLoser = rA.status === 409 ? rA : rB;
    check('concurrent assign loser is SOURCE_EXISTS', raceLoser.payload?.code === 'SOURCE_EXISTS', JSON.stringify(raceLoser.payload));
    const afterRace = (await (await fetch(base + '/api/itt-bus/trips')).json()).trips;
    check('concurrent assign adds one trip', afterRace.length === beforeRace + 1, `${beforeRace} -> ${afterRace.length}`);
    check('one trip for the raced connection', afterRace.filter((t: any) => t.sourceKey === 'EK0901|EK0902|2026-12-31').length === 1);
  } finally {
    try { wsA.close(); wsC.close(); wsS.close(); } catch {}
    stopServer(server);
  }
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

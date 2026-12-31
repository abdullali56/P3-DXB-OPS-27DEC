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

async function openClient(base: string, id: string, name: string, station: string = 'Terminal 3 Concourse A', role: string = 'Operations Controller') {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
  const messages: any[] = [];
  ws.on('message', (raw) => {
    try { messages.push(JSON.parse(String(raw))); } catch { /* ignore non-JSON */ }
  });
  await new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); });
  ws.send(JSON.stringify({ type: 'user:identify', payload: { id } }));
  ws.send(JSON.stringify({ type: 'user:join', payload: { id, name, role, station, status: 'online', color: '#10b981', hasJoined: true } }));
  await sleep(500);
  (ws as any).messages = messages;
  return ws;
}
const tripUpdates = (ws: any): any[] =>
  ws.messages.filter((m: any) => m && m.type === 'itt_bus:movement_update' && Array.isArray(m.payload?.trips));

async function post(base: string, path: string, body: any, opId?: string) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(opId ? { 'x-operator-id': opId } : {}) }, body: JSON.stringify(body) });
  const payload = await res.json().catch(() => ({}));
  return { status: res.status, payload };
}

async function main() {
  const port = 3099;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itt-trip-'));
  const file = path.join(tmp, 'itt-bus-movements.json');
  const server = await startServer(port, file);
  const base = server.base;
  const ws = await openClient(base, 'opAlpha', 'AlphaOp', 'Terminal 3 Concourse A');
  const ws2 = await openClient(base, 'opCharlie', 'CharlieOp', 'Terminal 3 Concourse C');
  const wsSup = await openClient(base, 'opSup', 'SupOp', 'Terminal 3 Concourse A', 'Supervisor');
  try {
    // release 1
    const r1 = await post(base, '/api/itt-bus/trips/release', { busNumber: '12', fromArea: 'A', toArea: 'C', idempotencyKey: 'k1' }, 'opAlpha');
    check('release1 200', r1.status === 200);
    check('release1 tripId ITT-001', r1.payload?.trip?.tripId === 'ITT-001');
    // idempotent retry
    const r1b = await post(base, '/api/itt-bus/trips/release', { busNumber: '12', fromArea: 'A', toArea: 'C', idempotencyKey: 'k1' }, 'opAlpha');
    check('idempotent retry 200', r1b.status === 200);
    check('idempotent same tripId', r1b.payload?.trip?.tripId === 'ITT-001');
    // idempotency conflict
    const r1c = await post(base, '/api/itt-bus/trips/release', { busNumber: '99', fromArea: 'A', toArea: 'C', idempotencyKey: 'k1' }, 'opAlpha');
    check('idempotency conflict 409', r1c.status === 409);
    // active bus warning
    const r2 = await post(base, '/api/itt-bus/trips/release', { busNumber: '12', fromArea: 'C', toArea: 'A', idempotencyKey: 'k2' }, 'opAlpha');
    check('active bus 409', r2.status === 409 && r2.payload?.code === 'BUS_ACTIVE');
    // override creates new trip
    const r3 = await post(base, '/api/itt-bus/trips/release', { busNumber: '12', fromArea: 'C', toArea: 'A', idempotencyKey: 'k3', force: true }, 'opAlpha');
    check('override 200', r3.status === 200);
    check('override tripId ITT-002', r3.payload?.trip?.tripId === 'ITT-002');
    check('previous trip still in transit', (await (await fetch(base + '/api/itt-bus/trips')).json()).trips.find((t:any)=>t.tripId==='ITT-001')?.status === 'In Transit');
    // cabin breakdown: F/J/W/Y replace the manual total
    const rc = await post(base, '/api/itt-bus/trips/release', { busNumber: '77', fromArea: 'A', toArea: 'C', passengerCount: 99, firstClass: 1, businessClass: 2, premiumEconomy: 3, economyClass: 4, idempotencyKey: 'kc' }, 'opAlpha');
    check('cabin release 200', rc.status === 200);
    check('cabin total from F/J/W/Y', rc.payload?.trip?.passengerCount === 10, String(rc.payload?.trip?.passengerCount));
    check('cabin values saved', rc.payload?.trip?.firstClass === 1 && rc.payload?.trip?.businessClass === 2 && rc.payload?.trip?.premiumEconomy === 3 && rc.payload?.trip?.economyClass === 4);
    check('cabin snapshot 10', rc.payload?.trip?.dispatchPaxSnapshot === 10);
    check('old release has no cabin fields', r1.payload?.trip?.firstClass === undefined && r1.payload?.trip?.passengerCount === 0);
    const rn = await post(base, '/api/itt-bus/trips/release', { busNumber: '78', fromArea: 'A', toArea: 'C', firstClass: 3, economyClass: -5, idempotencyKey: 'kn' }, 'opAlpha');
    check('negative cabin clamped to 0', rn.status === 200 && rn.payload?.trip?.economyClass === 0 && rn.payload?.trip?.passengerCount === 3);
    // Terminal 2 verified flydubai transfers
    const t2NoVerify = await post(base, '/api/itt-bus/trips/release', { busNumber: '80', fromArea: 'A', toArea: 'T2', inboundFlight: 'EK 523', outboundFlight: 'FZ 102', idempotencyKey: 'kt0' }, 'opAlpha');
    check('T2 release without verification 400', t2NoVerify.status === 400 && t2NoVerify.payload?.code === 'T2_VERIFICATION_REQUIRED', JSON.stringify(t2NoVerify.payload));
    const t2NotFz = await post(base, '/api/itt-bus/trips/release', { busNumber: '80', fromArea: 'A', toArea: 'T2', inboundFlight: 'EK 523', outboundFlight: 'EK 583', t2Verified: true, idempotencyKey: 'kt1' }, 'opAlpha');
    check('T2 release with EK outbound 400', t2NotFz.status === 400 && t2NotFz.payload?.code === 'T2_FLIGHT_NOT_FZ', JSON.stringify(t2NotFz.payload));
    const t2NoInbound = await post(base, '/api/itt-bus/trips/release', { busNumber: '80', fromArea: 'A', toArea: 'T2', inboundFlight: '', outboundFlight: 'FZ 102', t2Verified: true, idempotencyKey: 'kt2' }, 'opAlpha');
    check('T2 release without inbound 400', t2NoInbound.status === 400 && t2NoInbound.payload?.code === 'T2_INBOUND_REQUIRED', JSON.stringify(t2NoInbound.payload));
    const t2Same = await post(base, '/api/itt-bus/trips/release', { busNumber: '80', fromArea: 'T2', toArea: 'T2', inboundFlight: 'EK 523', outboundFlight: 'FZ 102', t2Verified: true, idempotencyKey: 'kt3' }, 'opAlpha');
    check('T2 to T2 route 400', t2Same.status === 400 && t2Same.payload?.code === 'INVALID_ROUTE', JSON.stringify(t2Same.payload));
    const t2Ok = await post(base, '/api/itt-bus/trips/release', { busNumber: '80', fromArea: 'A', toArea: 'T2', inboundFlight: 'EK 523', outboundFlight: 'FZ 102', t2Verified: true, idempotencyKey: 'kt4' }, 'opAlpha');
    check('T2 verified release 200', t2Ok.status === 200, JSON.stringify(t2Ok.payload));
    check('T2 trip is ITT-005', t2Ok.payload?.trip?.tripId === 'ITT-005');
    check('T2 trip keeps t2Verified', t2Ok.payload?.trip?.t2Verified === true);
    const acWithFlag = await post(base, '/api/itt-bus/trips/release', { busNumber: '81', fromArea: 'A', toArea: 'C', t2Verified: true, idempotencyKey: 'kt5' }, 'opAlpha');
    check('A-C trip ignores t2Verified', acWithFlag.status === 200 && acWithFlag.payload?.trip?.t2Verified === undefined, JSON.stringify(acWithFlag.payload?.trip));
    // arrive ITT-001: the releasing operator (Alpha station) can confirm arrival at Charlie
    const a1 = await post(
      base,
      '/api/itt-bus/trips/ITT-001/arrive',
      { idempotencyKey: 'a1', recordVersion: 1, escortedBy: 'KHAN', arrivalNote: 'PAX RUSH TO GATE BY KHAN' },
      'opAlpha'
    );
    check('arrive 200', a1.status === 200);
    check('arrive status Arrived', a1.payload?.trip?.status === 'Arrived');
    check('escort saved', a1.payload?.trip?.escortedBy === 'KHAN');
    check('arrival note saved', a1.payload?.trip?.arrivalNote === 'PAX RUSH TO GATE BY KHAN');
    // duplicate arrival
    const a2 = await post(base, '/api/itt-bus/trips/ITT-001/arrive', { idempotencyKey: 'a2', recordVersion: 2 }, 'opCharlie');
    check('duplicate arrival 409', a2.status === 409 && a2.payload?.code === 'ALREADY_ARRIVED');
    // stale version
    const a3 = await post(base, '/api/itt-bus/trips/ITT-002/arrive', { idempotencyKey: 'a3', recordVersion: 999 }, 'opCharlie');
    check('stale version 409', a3.status === 409 && a3.payload?.code === 'VERSION_CONFLICT');
    // arrive ITT-002 from the receiving area (no escort or note)
    const a4 = await post(base, '/api/itt-bus/trips/ITT-002/arrive', { idempotencyKey: 'a4', recordVersion: 1 }, 'opCharlie');
    check('arrive without escort 200', a4.status === 200 && a4.payload?.trip?.escortedBy === '' && a4.payload?.trip?.arrivalNote === '');
    // handover: only after arrival, once
    const hEarly = await post(base, '/api/itt-bus/trips/ITT-003/handover', { recordVersion: 1 }, 'opCharlie');
    check('handover before arrival 409', hEarly.status === 409 && hEarly.payload?.code === 'NOT_ARRIVED');
    const hStale = await post(base, '/api/itt-bus/trips/ITT-001/handover', { recordVersion: 1 }, 'opAlpha');
    check('handover stale version 409', hStale.status === 409 && hStale.payload?.code === 'VERSION_CONFLICT');
    const h1 = await post(base, '/api/itt-bus/trips/ITT-001/handover', { recordVersion: 2 }, 'opAlpha');
    check('handover 200', h1.status === 200, JSON.stringify(h1.payload));
    check('handover confirmed', h1.payload?.trip?.handoverStatus === 'Confirmed');
    check('handover by operator', h1.payload?.trip?.handedOverBy === 'AlphaOp');
    const h2 = await post(base, '/api/itt-bus/trips/ITT-001/handover', { recordVersion: 3 }, 'opCharlie');
    check('second handover 409', h2.status === 409 && h2.payload?.code === 'ALREADY_HANDED_OVER');

    // exceptions
    const ex1 = await post(base, '/api/itt-bus/trips/ITT-002/exception', { code: 'BUS_DELAYED', note: 'Traffic at gate', recordVersion: 2 }, 'opAlpha');
    check('exception 200', ex1.status === 200, JSON.stringify(ex1.payload));
    check('exception saved', ex1.payload?.trip?.exceptions?.length === 1 && ex1.payload?.trip?.exceptions[0].code === 'BUS_DELAYED');
    check('exception note saved', ex1.payload?.trip?.exceptions[0].note === 'Traffic at gate');
    check('exception keeps arrived status', ex1.payload?.trip?.status === 'Arrived');
    const exBad = await post(base, '/api/itt-bus/trips/ITT-002/exception', { code: 'NOT_A_CODE', recordVersion: 3 }, 'opAlpha');
    check('unknown exception 400', exBad.status === 400 && exBad.payload?.code === 'INVALID_EXCEPTION');
    const exCancelOp = await post(base, '/api/itt-bus/trips/ITT-004/exception', { code: 'CANCELLED', note: '', recordVersion: 1 }, 'opAlpha');
    check('cancel by operator 403', exCancelOp.status === 403 && exCancelOp.payload?.code === 'SUPERVISOR_REQUIRED');
    const exCancelSup = await post(base, '/api/itt-bus/trips/ITT-004/exception', { code: 'CANCELLED', note: 'Bus went mechanical', recordVersion: 1 }, 'opSup');
    check('cancel by supervisor 200', exCancelSup.status === 200, JSON.stringify(exCancelSup.payload));
    check('cancel sets status Cancelled', exCancelSup.payload?.trip?.status === 'Cancelled');
    const exCancelAgain = await post(base, '/api/itt-bus/trips/ITT-004/exception', { code: 'CANCELLED', note: '', recordVersion: 2 }, 'opSup');
    check('second cancel 409', exCancelAgain.status === 409 && exCancelAgain.payload?.code === 'CANNOT_CANCEL');

    // unauthorized (no operator) -> 401
    const u = await post(base, '/api/itt-bus/trips/release', { busNumber: '1', fromArea: 'A', toArea: 'C', idempotencyKey: 'kx' });
    check('unauth 401', u.status === 401);
    // persistence across restart
    stopServer(server);
    await sleep(1000);
    const server2 = await startServer(port + 1, file);
    const t = await (await fetch(server2.base + '/api/itt-bus/trips')).json();
    check('persisted count 6', t.trips.length === 6);
    check('persisted counter 6', t.tripCounter === 6);
    const persistedT2 = t.trips.find((x: any) => x.tripId === 'ITT-005');
    check('persisted t2Verified', persistedT2?.t2Verified === true && persistedT2?.toArea === 'T2');
    const persistedCabin = t.trips.find((x: any) => x.tripId === 'ITT-003');
    check('persisted cabin values', persistedCabin?.firstClass === 1 && persistedCabin?.economyClass === 4);
    check('persisted cabin total', persistedCabin?.passengerCount === 10);
    const persistedFirst = t.trips.find((x: any) => x.tripId === 'ITT-001');
    check('persisted escort', persistedFirst?.escortedBy === 'KHAN');
    check('persisted arrival note', persistedFirst?.arrivalNote === 'PAX RUSH TO GATE BY KHAN');
    check('persisted handover', persistedFirst?.handoverStatus === 'Confirmed' && persistedFirst?.handedOverBy === 'AlphaOp');
    const persistedSecond = t.trips.find((x: any) => x.tripId === 'ITT-002');
    check('persisted exception', persistedSecond?.exceptions?.[0]?.code === 'BUS_DELAYED');
    const persistedCancelled = t.trips.find((x: any) => x.tripId === 'ITT-004');
    check('persisted cancelled status', persistedCancelled?.status === 'Cancelled');
    stopServer(server2);

    // ---------- Action Plan lifecycle, duplicates and trip broadcasts ----------
    const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'itt-trip-ap-'));
    const file2 = path.join(tmp2, 'itt-bus-movements.json');
    const server3 = await startServer(port + 2, file2);
    const base3 = server3.base;
    const wsB1 = await openClient(base3, 'opA', 'AlphaOp', 'Terminal 3 Concourse A');
    const wsB2 = await openClient(base3, 'opB', 'BravoOp', 'Terminal 3 Concourse A');
    try {
      const apBody = (idem: string) => ({
        source: 'action-plan', sourceKey: 'EK0802|EK0817|2026-12-31', busNumber: '200',
        fromArea: 'A', toArea: 'C', inboundFlight: 'EK 802', outboundFlight: 'EK 817',
        destination: 'LHR', gate: 'C18', inboundGate: 'A9', economyClass: 3,
        dueAt: '2026-12-31T11:05:00.000Z', idempotencyKey: idem,
      });
      const [cA, cB] = await Promise.all([
        post(base3, '/api/itt-bus/trips', apBody('apc1'), 'opA'),
        post(base3, '/api/itt-bus/trips', apBody('apc2'), 'opB'),
      ]);
      const statuses = [cA.status, cB.status].sort((a, b) => a - b);
      const created = cA.status === 200 ? cA : cB;
      const rejected = cA.status === 200 ? cB : cA;
      check('concurrent action-plan assign: one wins, one 409', statuses[0] === 200 && statuses[1] === 409, JSON.stringify(statuses));
      check('action-plan loser gets SOURCE_EXISTS', rejected.payload?.code === 'SOURCE_EXISTS', JSON.stringify(rejected.payload));
      const apTrip = created.payload?.trip;
      const tripId = apTrip?.tripId;
      check('action-plan trip starts Assigned', apTrip?.status === 'Assigned' && apTrip?.source === 'action-plan' && apTrip?.sourceKey === 'EK0802|EK0817|2026-12-31', JSON.stringify(apTrip));

      await sleep(400);
      const updatesA = tripUpdates(wsB1);
      const updatesB = tripUpdates(wsB2);
      check('operator A receives the trip broadcast', updatesA.length >= 1, String(updatesA.length));
      check('operator B receives the trip broadcast', updatesB.length >= 1, String(updatesB.length));
      const latest = updatesB[updatesB.length - 1];
      check('broadcast payload carries the created trip', latest?.payload?.trips?.some((x: any) => x.tripId === tripId), JSON.stringify(latest?.payload?.trip?.tripId));

      const listAfterConcurrent = (await (await fetch(base3 + '/api/itt-bus/trips')).json()).trips;
      check('only one trip for the Action Plan connection', listAfterConcurrent.filter((x: any) => x.sourceKey === 'EK0802|EK0817|2026-12-31').length === 1, String(listAfterConcurrent.length));
      const idemRetry = await post(base3, '/api/itt-bus/trips', apBody('apc1'), 'opA');
      check('same idempotency key returns the same trip', idemRetry.status === 200 && idemRetry.payload?.trip?.tripId === tripId, JSON.stringify(idemRetry.payload));
      check('idempotent retry made no new trip', (await (await fetch(base3 + '/api/itt-bus/trips')).json()).trips.length === listAfterConcurrent.length);

      const countBefore = tripUpdates(wsB2).length;
      const rel = await post(base3, '/api/itt-bus/trips/release', {
        tripId, recordVersion: apTrip?.recordVersion, busNumber: '200', fromArea: 'A', toArea: 'C',
        inboundFlight: 'EK 802', outboundFlight: 'EK 817', destination: 'LHR', gate: 'C18', inboundGate: 'A9', economyClass: 3, idempotencyKey: 'aprel1',
      }, 'opA');
      check('action-plan release 200', rel.status === 200 && rel.payload?.trip?.status === 'In Transit' && rel.payload?.trip?.releaseTimestamp !== '', JSON.stringify(rel.payload));
      check('release keeps the Action Plan source', rel.payload?.trip?.source === 'action-plan' && rel.payload?.trip?.sourceKey === 'EK0802|EK0817|2026-12-31');

      const arr = await post(base3, `/api/itt-bus/trips/${tripId}/arrive`, { idempotencyKey: 'aparr1', recordVersion: rel.payload?.trip?.recordVersion, escortedBy: 'KHAN', arrivalNote: 'PAX RUSH TO GATE BY KHAN' }, 'opB');
      check('receiving operator confirms arrival 200', arr.status === 200 && arr.payload?.trip?.status === 'Arrived', JSON.stringify(arr.payload));
      check('arrival saves escort and note', arr.payload?.trip?.escortedBy === 'KHAN' && arr.payload?.trip?.arrivalNote === 'PAX RUSH TO GATE BY KHAN');

      const ho = await post(base3, `/api/itt-bus/trips/${tripId}/handover`, { recordVersion: arr.payload?.trip?.recordVersion }, 'opB');
      check('handover confirmed', ho.status === 200 && ho.payload?.trip?.handoverStatus === 'Confirmed' && ho.payload?.trip?.handedOverBy === 'BravoOp', JSON.stringify(ho.payload));

      await sleep(400);
      check('operator B receives the later status updates', tripUpdates(wsB2).length > countBefore, `${countBefore} -> ${tripUpdates(wsB2).length}`);
      const afterLifecycle = (await (await fetch(base3 + '/api/itt-bus/trips')).json()).trips;
      const closedList = afterLifecycle.filter((x: any) => x.tripId === tripId);
      check('one closed trip in the list', closedList.length === 1 && closedList[0].status === 'Arrived' && closedList[0].handoverStatus === 'Confirmed', JSON.stringify(closedList));
      check('closed trip keeps release and arrival times', Boolean(closedList[0]?.releaseTimestamp) && Boolean(closedList[0]?.arrivalTimestamp));
      check('closed trip is eligible for History', closedList[0]?.status === 'Arrived');
    } finally {
      try { wsB1.close(); wsB2.close(); } catch {}
      stopServer(server3);
      try { fs.rmSync(tmp2, { recursive: true, force: true }); } catch {}
    }
  } finally {
    try { ws.close(); ws2.close(); wsSup.close(); } catch {}
    stopServer(server);
  }
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
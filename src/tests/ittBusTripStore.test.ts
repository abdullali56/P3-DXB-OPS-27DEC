import { createTrip, assignTrip, releaseTrip, IttBusTripStore } from '../utils/ittBusTripStore';

let passed = 0, failed = 0;
function check(name: string, condition: boolean, detail?: string) {
  if (condition) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const calls: { url: string; method: string; body: any; headers?: any }[] = [];
let nextStatus = 200; let nextBody: any = {};
(globalThis as any).fetch = async (url: string, init?: any) => {
  calls.push({ url: String(url), method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null, headers: init?.headers });
  return { ok: nextStatus >= 200 && nextStatus < 300, status: nextStatus, json: async () => nextBody } as any;
};

async function main() {
  IttBusTripStore.applySnapshot([], 0);

  // createTrip posts to /api/itt-bus/trips with operator header and applies the returned trip
  nextStatus = 200; nextBody = { success: true, trip: { tripId: 'ITT-900', status: 'Pending', recordVersion: 1 }, trips: [{ tripId: 'ITT-900', status: 'Pending', recordVersion: 1 }], collectionVersion: 5 };
  const cr = await createTrip('op1', { source: 'manual', fromArea: 'A', toArea: 'C', idempotencyKey: 'k1', busNumber: '', dueAt: '2026-12-31T11:05:00.000Z' });
  check('createTrip url/method', calls[0].url === '/api/itt-bus/trips' && calls[0].method === 'POST');
  check('createTrip body', calls[0].body.source === 'manual' && calls[0].body.idempotencyKey === 'k1', JSON.stringify(calls[0].body));
  check('createTrip operator header', calls[0].headers?.['x-operator-id'] === 'op1');
  check('createTrip result', cr.ok && cr.trip?.tripId === 'ITT-900');
  check('createTrip applied snapshot', IttBusTripStore.getSnapshot().some((t) => t.tripId === 'ITT-900'));

  // source exists
  nextStatus = 409; nextBody = { success: false, code: 'SOURCE_EXISTS', error: 'This Action Plan connection already has a transfer.', existingTrip: { tripId: 'ITT-900' } };
  const dup = await createTrip('op1', { source: 'action-plan', sourceKey: 'K', busNumber: '5', fromArea: 'A', toArea: 'C', idempotencyKey: 'k2' });
  check('source exists mapped', !dup.ok && dup.sourceExists === true && dup.existingTrip?.tripId === 'ITT-900', JSON.stringify(dup));
  check('source exists not conflict', dup.conflict !== true);

  // assignTrip
  nextStatus = 200; nextBody = { success: true, trip: { tripId: 'ITT-900', status: 'Assigned', recordVersion: 2 }, collectionVersion: 6 };
  const as = await assignTrip('op1', 'ITT-900', '118', 1, false);
  check('assignTrip url', calls[calls.length - 1].url === '/api/itt-bus/trips/ITT-900/assign' && calls[calls.length - 1].method === 'POST');
  check('assignTrip body', calls[calls.length - 1].body.busNumber === '118' && calls[calls.length - 1].body.recordVersion === 1, JSON.stringify(calls[calls.length - 1].body));
  check('assignTrip result', as.ok && as.trip?.status === 'Assigned');

  // releaseTrip with tripId
  nextStatus = 200; nextBody = { success: true, trip: { tripId: 'ITT-900', status: 'In Transit', recordVersion: 3 }, collectionVersion: 7 };
  const rl = await releaseTrip('op1', { busNumber: '118', fromArea: 'A', toArea: 'C', idempotencyKey: 'k3', tripId: 'ITT-900', recordVersion: 2 });
  check('release body has tripId', calls[calls.length - 1].url === '/api/itt-bus/trips/release' && calls[calls.length - 1].body.tripId === 'ITT-900' && calls[calls.length - 1].body.recordVersion === 2, JSON.stringify(calls[calls.length - 1].body));
  check('release result', rl.ok && rl.trip?.status === 'In Transit');

  // already released / not pending
  nextStatus = 409; nextBody = { success: false, code: 'ALREADY_RELEASED', error: 'Trip is already released.' };
  const again = await releaseTrip('op1', { busNumber: '118', fromArea: 'A', toArea: 'C', idempotencyKey: 'k4', tripId: 'ITT-900' });
  check('already released mapped', !again.ok && again.alreadyReleased === true && !again.conflict, JSON.stringify(again));
  nextStatus = 409; nextBody = { success: false, code: 'NOT_PENDING', error: 'Trip is not Pending.' };
  const np = await assignTrip('op1', 'ITT-900', '119');
  check('not pending mapped', !np.ok && np.notPending === true, JSON.stringify(np));

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}
main();

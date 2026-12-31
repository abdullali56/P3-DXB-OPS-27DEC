import { IttBusRoutesStore } from '../utils/ittBusRoutesStore';
import type { IttBusRouteConfig } from '../utils/ittBusRoutes';

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' -> ' + detail : '')); }
}

const route = (id: string, over: Partial<IttBusRouteConfig> = {}): IttBusRouteConfig => ({
  id, name: `Route ${id}`, colorName: 'Red', from: 'CA', to: 'T2',
  frequencyMinutes: 15, firstDeparture: '06:00', lastDeparture: '22:00',
  durationMinutes: 20, active: true, verified: true, ...over,
});

const start = IttBusRoutesStore.getSnapshot();
check('store starts empty and not loaded', start.routes.length === 0 && start.loaded === false && start.lastSavedBy === null && start.error === '');

let notified = 0;
const unsub = IttBusRoutesStore.subscribe(() => { notified += 1; });

const applied = IttBusRoutesStore.applySnapshot({
  routes: [route('ca-t2')],
  lastSavedBy: { id: 'opSup', name: 'SupOp', role: 'Supervisor', at: '2026-12-31T10:00:00.000Z' },
});
check('applySnapshot accepts server payload', applied === true);
check('applySnapshot notifies listeners once', notified === 1, String(notified));
const after = IttBusRoutesStore.getSnapshot();
check('routes stored', after.routes.length === 1 && after.routes[0].id === 'ca-t2');
check('lastSavedBy stored', after.lastSavedBy?.name === 'SupOp' && after.lastSavedBy?.role === 'Supervisor');
check('loaded after snapshot', after.loaded === true && after.error === '');

const bad = IttBusRoutesStore.applySnapshot({ routes: 'not-a-list' });
check('applySnapshot rejects a bad payload', bad === false && notified === 1 && IttBusRoutesStore.getSnapshot().routes.length === 1);

const missing = IttBusRoutesStore.applySnapshot(null);
check('applySnapshot rejects a missing payload', missing === false && notified === 1);

const replaced = IttBusRoutesStore.applySnapshot({
  routes: [route('ca-t2', { frequencyMinutes: 15, firstDeparture: '06:00' }), route('cc-ca', { frequencyMinutes: 8 })],
  lastSavedBy: { id: 'opSup', name: 'SupOp', role: 'Supervisor', at: '2026-12-31T10:05:00.000Z' },
});
const replacedSnap = IttBusRoutesStore.getSnapshot();
check('second snapshot replaces the route list', replaced === true && replacedSnap.routes.length === 2 && replacedSnap.routes[1].id === 'cc-ca');
check('updated schedule visible in snapshot', replacedSnap.routes[0].frequencyMinutes === 15 && replacedSnap.routes[0].firstDeparture === '06:00');
check('second snapshot notifies again', notified === 2, String(notified));

const badSavedBy = IttBusRoutesStore.applySnapshot({ routes: [route('x')], lastSavedBy: { role: 'Supervisor' } });
check('savedBy without a name is dropped', badSavedBy === true && IttBusRoutesStore.getSnapshot().lastSavedBy === null);

unsub();
IttBusRoutesStore.applySnapshot({ routes: [route('y')] });
check('unsubscribed listener is not called', notified === 3, String(notified));

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

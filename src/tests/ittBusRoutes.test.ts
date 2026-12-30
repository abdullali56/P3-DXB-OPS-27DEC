import fs from 'node:fs';
import path from 'node:path';
import {
  nextIttBusDeparture,
  minutesUntil,
  validateIttBusRoutes,
  type IttBusRouteConfig,
} from '../utils/ittBusRoutes';

let passed = 0, failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const base: IttBusRouteConfig = {
  id: 'ca-t2', name: 'CA to T2', colorName: 'Red', from: 'CA', to: 'T2',
  frequencyMinutes: 15, firstDeparture: '06:00', lastDeparture: '22:00',
  durationMinutes: null, active: true, verified: true,
};

check('07:07 -> 07:15', nextIttBusDeparture(base, '07:07') === '07:15', String(nextIttBusDeparture(base, '07:07')));
check('07:15 -> 07:15', nextIttBusDeparture(base, '07:15') === '07:15', String(nextIttBusDeparture(base, '07:15')));
check('22:00 -> 22:00', nextIttBusDeparture(base, '22:00') === '22:00', String(nextIttBusDeparture(base, '22:00')));
check('22:01 -> null', nextIttBusDeparture(base, '22:01') === null, String(nextIttBusDeparture(base, '22:01')));
check('05:59 -> null', nextIttBusDeparture(base, '05:59') === null, String(nextIttBusDeparture(base, '05:59')));

check('inactive -> null', nextIttBusDeparture({ ...base, active: false }, '07:07') === null);
check('unverified -> null', nextIttBusDeparture({ ...base, verified: false }, '07:07') === null);
check('no frequency -> null', nextIttBusDeparture({ ...base, frequencyMinutes: null }, '07:07') === null);
check('zero frequency -> null', nextIttBusDeparture({ ...base, frequencyMinutes: 0 }, '07:07') === null);
check('missing last -> null', nextIttBusDeparture({ ...base, lastDeparture: '' }, '07:07') === null);

const wrap: IttBusRouteConfig = {
  ...base, id: 'night', firstDeparture: '22:00', lastDeparture: '02:00', frequencyMinutes: 30,
};
check('wrap 23:10 -> 23:30', nextIttBusDeparture(wrap, '23:10') === '23:30', String(nextIttBusDeparture(wrap, '23:10')));
check('wrap 01:45 -> 02:00', nextIttBusDeparture(wrap, '01:45') === '02:00', String(nextIttBusDeparture(wrap, '01:45')));
check('wrap 03:00 -> null', nextIttBusDeparture(wrap, '03:00') === null, String(nextIttBusDeparture(wrap, '03:00')));
check('wrap 22:00 -> 22:00', nextIttBusDeparture(wrap, '22:00') === '22:00', String(nextIttBusDeparture(wrap, '22:00')));
check('wrap 02:01 -> null', nextIttBusDeparture(wrap, '02:01') === null, String(nextIttBusDeparture(wrap, '02:01')));

check('minutesUntil midnight 20', minutesUntil('23:50', '00:10') === 20, String(minutesUntil('23:50', '00:10')));
check('minutesUntil same minute 0', minutesUntil('08:00', '08:00') === 0);
check('minutesUntil bad time 0', minutesUntil('bad', '08:00') === 0);

const seedRaw = fs.readFileSync(path.resolve(process.cwd(), 'src/data/itt-bus-routes.seed.json'), 'utf-8');
const seed = JSON.parse(seedRaw);
const seedCheck = validateIttBusRoutes(seed?.routes);
check('seed valid', seedCheck.ok === true, seedCheck.ok ? '' : seedCheck.error);
const seedRoutes = seedCheck.ok ? seedCheck.routes : [];
check('seed has six routes', seedRoutes.length === 6, String(seedRoutes.length));
check('seed all inactive', seedRoutes.every((r) => r.active === false));
check('seed all unverified', seedRoutes.every((r) => r.verified === false));
check(
  'seed colours',
  seedRoutes.map((r) => r.colorName).join(',') === 'Orange,Green,Brown,Purple,Red,Sky Blue',
  seedRoutes.map((r) => r.colorName).join(','),
);
check(
  'seed routes',
  seedRoutes.map((r) => `${r.from}->${r.to}`).join(',') === 'CC->CA,T2->CB Q,CD->CB Q,T2->CC,CA->T2,T2->CD',
  seedRoutes.map((r) => `${r.from}->${r.to}`).join(','),
);

const badFreq = validateIttBusRoutes([{ ...base, frequencyMinutes: 0 }]);
check('frequency 0 rejected', badFreq.ok === false);
const badTime = validateIttBusRoutes([{ ...base, firstDeparture: '25:00' }]);
check('bad time rejected', badTime.ok === false);
const emptyName = validateIttBusRoutes([{ ...base, name: '  ' }]);
check('empty name rejected', emptyName.ok === false);
const emptyTimeOk = validateIttBusRoutes([{ ...base, firstDeparture: '', lastDeparture: '', frequencyMinutes: null, durationMinutes: null }]);
check('empty times and numbers allowed', emptyTimeOk.ok === true);

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

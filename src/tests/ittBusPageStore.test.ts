import { requestIttBusPage, peekIttBusPageRequest, takeIttBusPageRequest, subscribeIttBusPageRequest, ITT_BUS_PAGES, DEFAULT_ITT_BUS_PAGE } from '../utils/ittBusPageStore';

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' -> ' + detail : '')); }
}

check('default page is operations', DEFAULT_ITT_BUS_PAGE === 'operations');
check('page order is operations, history',
  ITT_BUS_PAGES.map((p) => p.id).join(',') === 'operations,history');
check('page labels are Board, History',
  ITT_BUS_PAGES.map((p) => p.label).join(',') === 'Board,History');
check('routes are not a tab',
  !ITT_BUS_PAGES.some((p) => p.id === 'routes'));
check('no pending request at start', peekIttBusPageRequest() === null);
check('take returns null when nothing is pending', takeIttBusPageRequest() === null);

requestIttBusPage('dispatch');
const req = peekIttBusPageRequest();
check('request sets the page', req !== null && req.page === 'operations');
check('dispatch request maps to board', peekIttBusPageRequest()?.page === 'operations');
check('request has a sequence number', req !== null && typeof req.seq === 'number' && req.seq > 0);

let notifyCount = 0;
const unsub = subscribeIttBusPageRequest(() => { notifyCount += 1; });
requestIttBusPage('history');
check('request notifies subscribers', notifyCount === 1);

const second = peekIttBusPageRequest();
check('each request gets a new sequence number', req !== null && second !== null && second.seq > req.seq);

check('take returns the pending page', takeIttBusPageRequest() === 'history');
check('take clears the pending request', peekIttBusPageRequest() === null);
check('take returns null after clear', takeIttBusPageRequest() === null);

const countBeforeUnsub = notifyCount;
unsub();
requestIttBusPage('operations');
check('unsubscribed listener is not called again', notifyCount === countBeforeUnsub);

takeIttBusPageRequest();

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

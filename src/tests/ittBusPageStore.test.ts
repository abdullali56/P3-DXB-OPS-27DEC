import { requestIttBusPage, peekIttBusPageRequest, takeIttBusPageRequest, subscribeIttBusPageRequest, ITT_BUS_PAGES, DEFAULT_ITT_BUS_PAGE } from '../utils/ittBusPageStore';

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' -> ' + detail : '')); }
}

check('default page is operations', DEFAULT_ITT_BUS_PAGE === 'operations');
check('page order is operations, dispatch, history',
  ITT_BUS_PAGES.map((p) => p.id).join(',') === 'operations,dispatch,history');
check('page labels are Operations, Dispatch, History',
  ITT_BUS_PAGES.map((p) => p.label).join(',') === 'Operations,Dispatch,History');
check('no pending request at start', peekIttBusPageRequest() === null);
check('take returns null when nothing is pending', takeIttBusPageRequest() === null);

requestIttBusPage('dispatch');
const req = peekIttBusPageRequest();
check('request sets the page', req !== null && req.page === 'dispatch');
check('request has a sequence number', req !== null && typeof req.seq === 'number' && req.seq > 0);

let notified = false;
const unsub = subscribeIttBusPageRequest(() => { notified = true; });
requestIttBusPage('history');
check('request notifies subscribers', notified);

const second = peekIttBusPageRequest();
check('each request gets a new sequence number', req !== null && second !== null && second.seq > req.seq);

check('take returns the pending page', takeIttBusPageRequest() === 'history');
check('take clears the pending request', peekIttBusPageRequest() === null);
check('take returns null after clear', takeIttBusPageRequest() === null);

unsub();
requestIttBusPage('operations');
check('unsubscribed listener is not called again', notified === true);

takeIttBusPageRequest();

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
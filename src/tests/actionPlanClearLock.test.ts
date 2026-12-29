import {
  CLEAR_LOCKED_MESSAGE,
  CLEAR_WRONG_PASSWORD_MESSAGE,
  DEFAULT_ADMIN_PASSWORD,
  checkActionPlanClear,
  isActionPlanClearWindowOpen,
} from '../utils/actionPlanClearPolicy';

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

async function main(): Promise<void> {
  testPolicy();
  console.log(`=== ACTION PLAN CLEAR LOCK TESTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Test crashed:', err);
  process.exit(1);
});

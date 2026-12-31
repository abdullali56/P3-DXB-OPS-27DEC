import fs from 'node:fs';
import path from 'node:path';
let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail = '') { if (ok) { passed++; console.log('  PASS  ' + name); } else { failed++; console.error('  FAIL  ' + name + (detail ? ' -> ' + detail : '')); } }
const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8');

const railPath = path.resolve(process.cwd(), 'src/components/ittbus/IttDeskNotebookRail.tsx');
check('rail file exists', fs.existsSync(railPath));
const rail = fs.existsSync(railPath) ? read('src/components/ittbus/IttDeskNotebookRail.tsx') : '';
check('rail reads notebook storage', rail.includes('loadNotebookStorage') && rail.includes('saveNotebookStorage'));
check('rail has GST stamp button', rail.includes('+GST Stamp') && rail.includes('getCurrentGstStamp') && rail.includes('insertTextAtRange'));
check('rail footer text', rail.includes('UTF-8 · Auto-ready'));
check('rail empty state', rail.includes('No notes'));
check('rail uses theme tokens only', !/(bg-white|text-slate|bg-slate|border-slate|bg-yellow-)/.test(rail));
check('rail is styled as amber sticky', rail.includes('amber'));

// Task 11: dialogs
const assignPath = path.resolve(process.cwd(), 'src/components/ittbus/IttDeskAssignBusDialog.tsx');
const transferPath = path.resolve(process.cwd(), 'src/components/ittbus/IttDeskTransferDialog.tsx');
check('assign dialog exists', fs.existsSync(assignPath));
check('transfer dialog exists', fs.existsSync(transferPath));
const assign = fs.existsSync(assignPath) ? read('src/components/ittbus/IttDeskAssignBusDialog.tsx') : '';
check('assign dialog labels', assign.includes('Assign Bus') && assign.includes('Bus Number'));
check('assign dialog uses store', assign.includes('assignTrip') && assign.includes('createTrip'));
check('assign dialog handles active bus', assign.includes('Confirm override release') && assign.includes('Bus already has an active movement'));
check('assign dialog gap message', assign.includes('This Action Plan connection is no longer on the plan.'));
check('assign dialog theme only', !/(bg-white|bg-slate|text-slate)/.test(assign));
const transfer = fs.existsSync(transferPath) ? read('src/components/ittbus/IttDeskTransferDialog.tsx') : '';
check('transfer dialog keeps dispatch fields', ['Bus Number', 'Inbound (Arrival)', 'Outbound (Departure)', 'Dest / Gate', 'Total PAX', 'Release Bus', 'Add Transfer'].every((s) => transfer.includes(s)));
check('transfer dialog keeps draft key', transfer.includes('itt_bus_dispatch_draft_v1'));
check('transfer dialog keeps T2 flow', transfer.includes('T2 Transfer Verification') && transfer.includes('FLIGHT DETAILS REQUIRE VERIFICATION') && transfer.includes('T2_CHECKS'));
check('transfer dialog uses release with tripId', transfer.includes('releaseTrip') && transfer.includes('tripId'));
check('transfer dialog uses createTrip', transfer.includes('createTrip'));
check('transfer dialog has no dispatch title', !transfer.includes('ITT BUS OPERATIONS — DISPATCH'));

// Task 12: trip detail dialog, chips, removing the Dispatch page
const detailPath = path.resolve(process.cwd(), 'src/components/ittbus/IttDeskTripDetailDialog.tsx');
check('detail dialog exists', fs.existsSync(detailPath));
const detail = fs.existsSync(detailPath) ? read('src/components/ittbus/IttDeskTripDetailDialog.tsx') : '';
check('detail keeps actions', ['Confirm Handover', 'Record Exception', 'Copy Teams Update', 'Copy Alpha Update', 'Copy Echo Update', 'Copy T2 Update', 'Confirm Arrival for Selected Trip'].every((s) => detail.includes(s)));
check('detail keeps exceptions list', detail.includes('EXCEPTION_OPTIONS') && detail.includes('Exception recorded.'));
check('detail shows flight cards', detail.includes('IttFlightDetailCard'));
const chip = read('src/components/ittbus/IttBusStatusChip.tsx');
check('chip has Pending and Assigned', chip.includes("'Pending'") && chip.includes("'Assigned'"));
check('dispatch panel is gone', !fs.existsSync(path.resolve(process.cwd(), 'src/components/ittbus/IttBusDispatchPanel.tsx')));
const screen = read('src/components/ittbus/IttBusScreen.tsx');
check('screen has no dispatch panel', !screen.includes('IttBusDispatchPanel'));
check('screen has three tabpanels', (screen.match(/role="tabpanel"/g) || []).length === 3);
check('routes page opens board', read('src/components/ittbus/IttBusRouteSchedule.tsx').includes('Open Board'));
check('history page opens board', read('src/components/ittbus/IttBusMovementHistoryPanel.tsx').includes('Open Board'));

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

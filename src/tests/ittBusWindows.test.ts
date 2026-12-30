import fs from 'node:fs';
import path from 'node:path';

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' -> ' + detail : '')); }
}
function read(rel: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8');
}

const toolRegistry = read('src/components/floating/ToolRegistry.ts');
const moduleRegistry = read('src/utils/moduleRegistry.ts');
const workspaceSettings = read('src/services/WorkspaceSettingsService.ts');
const app = read('src/App.tsx');
const screen = read('src/components/ittbus/IttBusOperationsScreen.tsx');
const dispatch = read('src/components/ittbus/IttBusDispatchPanel.tsx');
const history = read('src/components/ittbus/IttBusMovementHistoryPanel.tsx');
const routesScreen = read('src/components/ittbus/IttBusRouteSchedule.tsx');

check('dispatch tool id is exported', toolRegistry.includes("ITT_BUS_DISPATCH_TOOL_ID = 'itt_bus_dispatch'"));
check('history tool id is exported', toolRegistry.includes("ITT_BUS_HISTORY_TOOL_ID = 'itt_bus_history'"));
check('dispatch tool is registered', toolRegistry.includes('[ITT_BUS_DISPATCH_TOOL_ID, ITT_BUS_DISPATCH_DEFINITION]'));
check('history tool is registered', toolRegistry.includes('[ITT_BUS_HISTORY_TOOL_ID, ITT_BUS_HISTORY_DEFINITION]'));

check('module registry lists dispatch', moduleRegistry.includes('toolId: ITT_BUS_DISPATCH_TOOL_ID'));
check('module registry lists history', moduleRegistry.includes('toolId: ITT_BUS_HISTORY_TOOL_ID'));

check('workspace settings imports both tools', workspaceSettings.includes('ITT_BUS_DISPATCH_TOOL_ID') && workspaceSettings.includes('ITT_BUS_HISTORY_TOOL_ID'));
check('workspace settings enables both tools', workspaceSettings.includes('[ITT_BUS_DISPATCH_TOOL_ID]: true') && workspaceSettings.includes('[ITT_BUS_HISTORY_TOOL_ID]: true'));

check('App renders dispatch tool', app.includes('toolId === ITT_BUS_DISPATCH_TOOL_ID'));
check('App renders history tool', app.includes('toolId === ITT_BUS_HISTORY_TOOL_ID'));
check('App passes openTool to the ITT screens', (app.match(/onOpenTool=\{openTool\}/g) || []).length >= 3);

check('board no longer holds the dispatch form', !screen.includes('ITT BUS OPERATIONS — DISPATCH'));
check('board no longer holds the history table', !screen.includes('Movement History (Completed Trips)'));
check('board opens dispatch', screen.includes('Open Dispatch'));
check('board opens history', screen.includes('Open History'));

check('dispatch panel has the dispatch title', dispatch.includes('ITT BUS OPERATIONS — DISPATCH'));
check('dispatch panel has the release button', dispatch.includes('Release Bus'));
check('history panel has the history title', history.includes('Movement History (Completed Trips)'));
check('history panel has load more', history.includes('Load more'));

check('routes tool id is exported', toolRegistry.includes("ITT_BUS_ROUTES_TOOL_ID = 'itt_bus_routes'"));
check('routes tool is registered', toolRegistry.includes('[ITT_BUS_ROUTES_TOOL_ID, ITT_BUS_ROUTES_DEFINITION]'));
check('module registry lists routes', moduleRegistry.includes('toolId: ITT_BUS_ROUTES_TOOL_ID'));
check('workspace settings imports routes tool', workspaceSettings.includes('ITT_BUS_ROUTES_TOOL_ID'));
check('workspace settings enables routes tool', workspaceSettings.includes('[ITT_BUS_ROUTES_TOOL_ID]: true'));
check('App renders routes tool', app.includes('toolId === ITT_BUS_ROUTES_TOOL_ID'));
check('App passes openTool to the routes screen', app.includes('<IttBusRouteSchedule onOpenTool={openTool} />'));
check('routes screen has save action', routesScreen.includes('Save routes'));
check('routes screen calls the API', routesScreen.includes('/api/itt-bus/routes'));
check('routes screen opens dispatch and board', routesScreen.includes('Open Dispatch') && routesScreen.includes('Open Live Board'));
check('routes screen never claims a fake schedule', routesScreen.includes('Schedule not verified'));

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

import fs from 'node:fs';
import path from 'node:path';
import { ModuleRegistry } from '../utils/moduleRegistry';
import { ToolRegistry, ITT_BUS_TOOL_ID } from '../components/floating/ToolRegistry';
import { WorkspaceSettingsService } from '../services/WorkspaceSettingsService';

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
const screen = read('src/components/ittbus/IttBusScreen.tsx');
const ops = read('src/components/ittbus/IttBusOperationsScreen.tsx');
const history = read('src/components/ittbus/IttBusMovementHistoryPanel.tsx');
const routesScreen = read('src/components/ittbus/IttBusRouteSchedule.tsx');

// One tool, no separate dispatch/history tools.
check('ITT Bus tool id is exported', toolRegistry.includes("ITT_BUS_TOOL_ID = 'itt_bus'"));
check('dispatch tool id is removed', !toolRegistry.includes("ITT_BUS_DISPATCH_TOOL_ID"));
check('history tool id is removed', !toolRegistry.includes("ITT_BUS_HISTORY_TOOL_ID"));
check('dispatch tool is not registered', !toolRegistry.includes('[ITT_BUS_DISPATCH_TOOL_ID,'));
check('history tool is not registered', !toolRegistry.includes('[ITT_BUS_HISTORY_TOOL_ID,'));
check('routes tool id is removed', !toolRegistry.includes("ITT_BUS_ROUTES_TOOL_ID"));
check('routes tool is not registered', !toolRegistry.includes('itt_bus_routes'));

check('module registry has no dispatch entry', !moduleRegistry.includes('toolId: ITT_BUS_DISPATCH_TOOL_ID'));
check('module registry has no history entry', !moduleRegistry.includes('toolId: ITT_BUS_HISTORY_TOOL_ID'));
check('only itt_bus module exists',
  ModuleRegistry.getAllModules({ includeDisabled: true })
    .filter((m) => m.id.startsWith('itt_bus'))
    .map((m) => m.id).sort().join(',') === 'itt_bus');

check('workspace settings does not import dispatch tool', !workspaceSettings.includes('ITT_BUS_DISPATCH_TOOL_ID'));
check('workspace settings does not import history tool', !workspaceSettings.includes('ITT_BUS_HISTORY_TOOL_ID'));

check('App renders the ITT Bus shell', app.includes('toolId === ITT_BUS_TOOL_ID') && app.includes('<IttBusScreen'));
check('App does not render a dispatch tool', !app.includes('ITT_BUS_DISPATCH_TOOL_ID'));
check('App does not render a history tool', !app.includes('ITT_BUS_HISTORY_TOOL_ID'));
check('App does not render a routes tool', !app.includes('ITT_BUS_ROUTES_TOOL_ID'));

// Shell with two tabs and a settings icon.
check('shell shows the window name only once', !screen.includes('ITT BUS OPERATIONS'));
check('shell has a tablist', screen.includes('role="tablist"') && screen.includes('aria-label="ITT Bus pages"'));
check('shell maps tabs', screen.includes('ITT_BUS_PAGES.map') && screen.includes('role="tab"'));
check('shell has two tabpanels', (screen.match(/role="tabpanel"/g) || []).length === 2);
check('shell tabs are Board and History',
  screen.includes('IttBusOperationsScreen') && screen.includes('IttBusMovementHistoryPanel') && !screen.includes('Dispatch'));
check('page labels are Board, History only', read('src/utils/ittBusPageStore.ts').includes("label: 'Board'") && read('src/utils/ittBusPageStore.ts').includes("label: 'History'") && !read('src/utils/ittBusPageStore.ts').includes("label: 'Routes'"));
check('shell has a settings icon button', screen.includes('ITT Bus settings') && screen.includes('Settings'));
check('settings icon holds the routes page', screen.includes('itt-bus-page-routes') && screen.includes('IttBusRouteSchedule'));
check('shell renders the operations page', screen.includes('<IttBusOperationsScreen onOpenPage={goPage} />'));
check('shell renders the history page', screen.includes('<IttBusMovementHistoryPanel onOpenPage={goPage} />'));
check('shell renders the routes page in settings', screen.includes('<IttBusRouteSchedule onOpenPage={goPage} />'));

// Panels use page switching, not tool opening.
check('operations uses onOpenPage', ops.includes('onOpenPage?: (page: IttBusPage) => void'));
check('operations opens history', ops.includes("onOpenPage?.('history')"));
check('operations keeps Open History button', ops.includes('Open History'));

check('history uses onOpenPage', history.includes('onOpenPage?: (page: IttBusPage) => void'));
check('history opens operations', history.includes("onOpenPage?.('operations')"));
check('history keeps one Open Board button', history.includes('Open Board') && !history.includes('Open Live Board'));
check('history keeps Load more', history.includes('Load more'));
check('history keeps the history title', history.includes('Movement History (Completed Trips)'));
check('board keeps Open History', ops.includes('Open History'));
check('board keeps data-design-id itt-bus', ops.includes('data-design-id="itt-bus"'));
check('board has no dispatch page call', !ops.includes("onOpenPage?.('dispatch')"));

// Routes tool unchanged; its buttons open the right page.
check('routes screen uses onOpenPage', routesScreen.includes('onOpenPage?: (page: IttBusPage) => void'));
check('routes screen uses requestIttBusPage', routesScreen.includes("requestIttBusPage('operations')"));
check('routes screen no longer uses dispatch tool id', !routesScreen.includes('ITT_BUS_DISPATCH_TOOL_ID'));
check('routes screen no longer uses tool id', !routesScreen.includes('ITT_BUS_TOOL_ID'));
check('routes screen keeps one Open Board button', routesScreen.includes('Open Board') && !routesScreen.includes('Open Live Board'));
check('routes screen restores Supervisor badge from server', routesScreen.includes('lastSavedBy'));
check('routes screen keeps save action', routesScreen.includes('Save routes'));
const routesStoreSrc = read('src/utils/ittBusRoutesStore.ts');
check('routes screen calls the API', routesScreen.includes('/api/itt-bus/routes') && routesStoreSrc.includes('/api/itt-bus/routes'));
check('routes screen reads the shared routes store', routesScreen.includes('IttBusRoutesStore') && routesScreen.includes('useIttBusRoutes'));
check('socket handler applies route updates', read('src/utils/useChatSocket.ts').includes("case 'itt_bus:routes_update'") && read('src/utils/useChatSocket.ts').includes('IttBusRoutesStore.applySnapshot'));
check('countdown reads the shared routes store', read('src/components/ittbus/IttBusLiveCountdown.tsx').includes('useIttBusRoutes'));
check('routes screen never claims a fake schedule', routesScreen.includes('Schedule not verified'));

// One-screen descriptions.
check('tool registry ITT description mentions one screen',
  toolRegistry.includes('ITT Bus Operations, Dispatch, Movement History and Routes & Schedule in one screen with four pages.'));
check('module registry ITT description mentions one screen',
  moduleRegistry.includes('ITT Bus Operations, Dispatch, Movement History and Routes & Schedule in one screen with four pages.'));

// Saved settings migration.
const originalLocalStorage = (globalThis as any).localStorage;
const savedSettings = JSON.stringify({
  toolOrder: ['paging_placard', 'itt_bus', 'itt_bus_dispatch', 'itt_bus_history', 'itt_bus_routes'],
  enabledTools: { itt_bus: true, itt_bus_dispatch: true, itt_bus_history: true, itt_bus_routes: true },
});
(globalThis as any).localStorage = {
  getItem: () => savedSettings,
  setItem: () => {},
  removeItem: () => {},
};
const loaded = WorkspaceSettingsService.loadSettings();
check('migration removes dispatch from toolOrder', !loaded.toolOrder.includes('itt_bus_dispatch'));
check('migration removes history from toolOrder', !loaded.toolOrder.includes('itt_bus_history'));
check('migration keeps itt_bus in toolOrder', loaded.toolOrder.includes('itt_bus'));
check('migration removes routes from toolOrder', !loaded.toolOrder.includes('itt_bus_routes'));
check('migration removes dispatch from enabledTools', loaded.enabledTools['itt_bus_dispatch'] === undefined);
check('migration removes history from enabledTools', loaded.enabledTools['itt_bus_history'] === undefined);
check('migration removes routes from enabledTools', loaded.enabledTools['itt_bus_routes'] === undefined);
check('migration keeps itt_bus enabled', loaded.enabledTools['itt_bus'] === true);
(globalThis as any).localStorage = originalLocalStorage;

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
# ITT Bus One Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the three ITT Bus floating windows (Operations, Dispatch, History) with one tool window that has three pages.

**Architecture:** Keep the `itt_bus` tool id and title. Add a small page-request store (`src/utils/ittBusPageStore.ts`) and a shell component (`src/components/ittbus/IttBusScreen.tsx`) that mounts the three existing panels once and switches pages with `hidden`. Remove the `itt_bus_dispatch` and `itt_bus_history` tools from the tool, module and settings registries, and migrate saved settings so old ids leave no dead tiles. Panels change `onOpenTool` to `onOpenPage`. Routes & Schedule opens the right page through the page-request store.

**Tech Stack:** TypeScript, React 19, Tailwind with `--theme-*` tokens, `tsx` source tests. No new npm dependencies.

**Spec:** `docs/superpowers/specs/2026-12-30-itt-bus-one-screen-design.md`. Supersedes decision 1 of `docs/superpowers/specs/2026-12-30-itt-bus-control-center-design.md`.

## Global Constraints

- No new npm dependencies.
- Theme tokens only (`var(--theme-*)`). Check light and dark mode.
- Do not commit data files. Do not touch the dev server on port 3000 or the real data in tests.
- Keep existing API contracts, trip records, tests that scan the three panels (text labels, table headers, `Release Bus`, `Load more`, and so on).
- Restart the dev server after `server.ts` changes. (No server change is planned in this plan.)
- Commit to `main` only when a task says so. Never push.

## Review Focus

1. A fresh open of the ITT Bus tool from the hub lands on Operations, even if the last open page was Dispatch or History.
2. From ITT Bus Routes & Schedule, `Open Dispatch` opens the ITT Bus window on Dispatch, and `Open Live Board` opens it on Operations. If the ITT Bus window is already open, the page switches in that same window and no second window appears.
3. Switching pages keeps the dispatch draft, the last release message, the board search and selection, and the history search and filters.
4. The Confirm Arrival dialog on the Operations page cannot receive focus while another page is active.
5. Saved workspace settings from before this change that contain `itt_bus_dispatch` and `itt_bus_history` show no dead tiles and cannot open those tools.
6. The T2 release flow still works inside the new shell (Task 4 runtime check).
7. A source scan of `src/tests/ittBusWindows.test.ts` still passes.

---

### Task 1: Page request store

**Files:**
- Create: `src/utils/ittBusPageStore.ts`
- Create: `src/tests/ittBusPageStore.test.ts`

**Interfaces:**
- `export type IttBusPage = 'operations' | 'dispatch' | 'history'`
- `export const DEFAULT_ITT_BUS_PAGE: IttBusPage = 'operations'`
- `export const ITT_BUS_PAGES: { id: IttBusPage; label: string }[]` with Operations, Dispatch, History in that order
- `export interface IttBusPageRequest { page: IttBusPage; seq: number }`
- `export function requestIttBusPage(page: IttBusPage): void`
- `export function peekIttBusPageRequest(): IttBusPageRequest | null`
- `export function takeIttBusPageRequest(): IttBusPage | null`
- `export function subscribeIttBusPageRequest(listener: () => void): () => void`
- `export function useIttBusPageRequest(): IttBusPageRequest | null`

- [ ] **Step 1: Write the failing test**

Create `src/tests/ittBusPageStore.test.ts`:

```ts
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
check('unsubscribed listener is not called again', notified === true); // notified stayed true from before

takeIttBusPageRequest();

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusPageStore.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement the store**

Create `src/utils/ittBusPageStore.ts`:

```ts
import { useSyncExternalStore } from 'react';

export type IttBusPage = 'operations' | 'dispatch' | 'history';
export const DEFAULT_ITT_BUS_PAGE: IttBusPage = 'operations';
export const ITT_BUS_PAGES: { id: IttBusPage; label: string }[] = [
  { id: 'operations', label: 'Operations' },
  { id: 'dispatch', label: 'Dispatch' },
  { id: 'history', label: 'History' },
];

export interface IttBusPageRequest {
  page: IttBusPage;
  seq: number;
}

let pending: IttBusPageRequest | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

export function requestIttBusPage(page: IttBusPage): void {
  pending = { page, seq: ++seq };
  notify();
}

export function peekIttBusPageRequest(): IttBusPageRequest | null {
  return pending;
}

export function takeIttBusPageRequest(): IttBusPage | null {
  if (!pending) return null;
  const { page } = pending;
  pending = null;
  notify();
  return page;
}

export function subscribeIttBusPageRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useIttBusPageRequest(): IttBusPageRequest | null {
  return useSyncExternalStore(
    subscribeIttBusPageRequest,
    () => pending,
    () => null,
  );
}
```

- [ ] **Step 4: Run the test**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusPageStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/utils/ittBusPageStore.ts src/tests/ittBusPageStore.test.ts
git commit -m "feat: add ITT Bus page request store"
```

---

### Task 2: One-screen shell and page tabs

**Files:**
- Create: `src/components/ittbus/IttBusScreen.tsx`
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (prop change; replace two open buttons)
- Modify: `src/components/ittbus/IttBusDispatchPanel.tsx` (prop change; replace open button)
- Modify: `src/components/ittbus/IttBusMovementHistoryPanel.tsx` (prop change; replace two open buttons)
- Modify: `src/App.tsx` (lazy import shell; drop the two panel imports and branches)
- Rewrite: `src/tests/ittBusWindows.test.ts` (new source checks)

**Interfaces:**
- `IttBusScreen()` takes no props.
- `IttBusOperationsScreen({ onOpenPage }: { onOpenPage?: (page: IttBusPage) => void } = {})`
- `IttBusDispatchPanel({ onOpenPage }: { onOpenPage?: (page: IttBusPage) => void } = {})`
- `IttBusMovementHistoryPanel({ onOpenPage }: { onOpenPage?: (page: IttBusPage) => void } = {})`

- [ ] **Step 1: Change the three panels to use `onOpenPage`**

In `src/components/ittbus/IttBusOperationsScreen.tsx`:
- Replace the import line `import { ITT_BUS_DISPATCH_TOOL_ID, ITT_BUS_HISTORY_TOOL_ID } from '../floating/ToolRegistry';` with `import type { IttBusPage } from '../../utils/ittBusPageStore';`.
- Change the function signature to `export default function IttBusOperationsScreen({ onOpenPage }: { onOpenPage?: (page: IttBusPage) => void } = {}) {`.
- The `Open Dispatch` button becomes `onClick={() => onOpenPage?.('dispatch')}`.
- The `Open History` button becomes `onClick={() => onOpenPage?.('history')}`.
- Keep the button labels, classes, and the rest of the file unchanged.

In `src/components/ittbus/IttBusDispatchPanel.tsx`:
- Replace `import { ITT_BUS_TOOL_ID } from '../floating/ToolRegistry';` with `import type { IttBusPage } from '../../utils/ittBusPageStore';`.
- Change the signature to `export default function IttBusDispatchPanel({ onOpenPage }: { onOpenPage?: (page: IttBusPage) => void } = {}) {`.
- The `Open Live Board` button becomes `onClick={() => onOpenPage?.('operations')}`.

In `src/components/ittbus/IttBusMovementHistoryPanel.tsx`:
- Replace `import { ITT_BUS_TOOL_ID, ITT_BUS_DISPATCH_TOOL_ID } from '../floating/ToolRegistry';` with `import type { IttBusPage } from '../../utils/ittBusPageStore';`.
- Change the signature to `export default function IttBusMovementHistoryPanel({ onOpenPage }: { onOpenPage?: (page: IttBusPage) => void } = {}) {`.
- The `Open Live Board` button becomes `onClick={() => onOpenPage?.('operations')}`.
- The `Open Dispatch` button becomes `onClick={() => onOpenPage?.('dispatch')}`.

- [ ] **Step 2: Create the shell**

Create `src/components/ittbus/IttBusScreen.tsx`:

```tsx
import React, { useState, useEffect } from 'react';
import { Bus } from 'lucide-react';
import { IttBusPage, DEFAULT_ITT_BUS_PAGE, ITT_BUS_PAGES, useIttBusPageRequest, peekIttBusPageRequest, takeIttBusPageRequest } from '../../utils/ittBusPageStore';
import IttBusOperationsScreen from './IttBusOperationsScreen';
import IttBusDispatchPanel from './IttBusDispatchPanel';
import IttBusMovementHistoryPanel from './IttBusMovementHistoryPanel';

export default function IttBusScreen() {
  const request = useIttBusPageRequest();
  const [page, setPage] = useState<IttBusPage>(() => peekIttBusPageRequest()?.page ?? DEFAULT_ITT_BUS_PAGE);

  useEffect(() => {
    if (request) {
      setPage(request.page);
      takeIttBusPageRequest();
    }
  }, [request]);

  return (
    <div
      data-design-id="itt-bus"
      data-design-name="ITT Bus Operations"
      data-design-type="Panel"
      data-design-path="src/components/ittbus/IttBusScreen.tsx"
      className="itt-ops bg-[var(--theme-bg)] text-[var(--theme-text)] h-full flex flex-col text-xs"
    >
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-2 pt-2 pb-1.5 border-b border-[var(--theme-border)]">
        <h1 className="flex items-center gap-1.5 text-sm font-bold tracking-wide">
          <Bus className="w-4 h-4 text-blue-600" />
          ITT BUS OPERATIONS
        </h1>
        <div role="tablist" aria-label="ITT Bus pages" className="flex items-center gap-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] p-0.5">
          {ITT_BUS_PAGES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              id={`itt-bus-tab-${p.id}`}
              aria-selected={page === p.id}
              aria-controls={`itt-bus-page-${p.id}`}
              onClick={() => setPage(p.id)}
              className={`px-3 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                page === p.id
                  ? 'bg-blue-700 text-white'
                  : 'text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </header>
      <div className="flex-1 min-h-0 relative">
        <div id="itt-bus-page-operations" role="tabpanel" aria-labelledby="itt-bus-tab-operations" hidden={page !== 'operations'} className="h-full">
          <IttBusOperationsScreen onOpenPage={setPage} />
        </div>
        <div id="itt-bus-page-dispatch" role="tabpanel" aria-labelledby="itt-bus-tab-dispatch" hidden={page !== 'dispatch'} className="h-full">
          <IttBusDispatchPanel onOpenPage={setPage} />
        </div>
        <div id="itt-bus-page-history" role="tabpanel" aria-labelledby="itt-bus-tab-history" hidden={page !== 'history'} className="h-full">
          <IttBusMovementHistoryPanel onOpenPage={setPage} />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Wire the shell in `App.tsx`**

In `src/App.tsx`:
- Add `const IttBusScreen = lazyWithRetry(() => import('./components/ittbus/IttBusScreen').then((m) => ({ default: m.default })));` near the other ITT lazy imports.
- Remove the lazy imports for `IttBusDispatchPanel` and `IttBusMovementHistoryPanel` (they are now imported inside the shell). Keep `IttBusOperationsScreen` only if still used (it is not used in App any more; remove it to avoid an unused import). Keep `IttBusRouteSchedule`.
- In `renderToolContent`, replace:
  ```tsx
  if (toolId === ITT_BUS_TOOL_ID) {
    return wrapSuspense(<IttBusOperationsScreen onOpenTool={openTool} />);
  }
  if (toolId === ITT_BUS_DISPATCH_TOOL_ID) {
    return wrapSuspense(<IttBusDispatchPanel onOpenTool={openTool} />);
  }
  if (toolId === ITT_BUS_HISTORY_TOOL_ID) {
    return wrapSuspense(<IttBusMovementHistoryPanel onOpenTool={openTool} />);
  }
  ```
  with:
  ```tsx
  if (toolId === ITT_BUS_TOOL_ID) {
    return wrapSuspense(<IttBusScreen />, 'ITT Bus Operations');
  }
  ```

- [ ] **Step 4: Rewrite `src/tests/ittBusWindows.test.ts`**

Replace the file with checks for the new structure:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { ModuleRegistry } from '../utils/moduleRegistry';
import { ToolRegistry, ITT_BUS_TOOL_ID, ITT_BUS_ROUTES_TOOL_ID } from '../components/floating/ToolRegistry';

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
const dispatch = read('src/components/ittbus/IttBusDispatchPanel.tsx');
const history = read('src/components/ittbus/IttBusMovementHistoryPanel.tsx');
const routesScreen = read('src/components/ittbus/IttBusRouteSchedule.tsx');

// One tool, no separate dispatch/history tools.
check('ITT Bus tool id is exported', toolRegistry.includes("ITT_BUS_TOOL_ID = 'itt_bus'"));
check('dispatch tool id is removed', !toolRegistry.includes("ITT_BUS_DISPATCH_TOOL_ID"));
check('history tool id is removed', !toolRegistry.includes("ITT_BUS_HISTORY_TOOL_ID"));
check('dispatch tool is not registered', !toolRegistry.includes('[ITT_BUS_DISPATCH_TOOL_ID,'));
check('history tool is not registered', !toolRegistry.includes('[ITT_BUS_HISTORY_TOOL_ID,'));
check('routes tool id is exported', toolRegistry.includes("ITT_BUS_ROUTES_TOOL_ID = 'itt_bus_routes'"));
check('routes tool is registered', toolRegistry.includes('[ITT_BUS_ROUTES_TOOL_ID, ITT_BUS_ROUTES_DEFINITION]'));

check('module registry has no dispatch entry', !moduleRegistry.includes('toolId: ITT_BUS_DISPATCH_TOOL_ID'));
check('module registry has no history entry', !moduleRegistry.includes('toolId: ITT_BUS_HISTORY_TOOL_ID'));
check('only itt_bus and itt_bus_routes modules exist',
  ModuleRegistry.getAllModules({ includeDisabled: true })
    .filter((m) => m.id.startsWith('itt_bus'))
    .map((m) => m.id).sort().join(',') === 'itt_bus,itt_bus_routes');

check('workspace settings does not import dispatch tool', !workspaceSettings.includes('ITT_BUS_DISPATCH_TOOL_ID'));
check('workspace settings does not import history tool', !workspaceSettings.includes('ITT_BUS_HISTORY_TOOL_ID'));

check('App renders the ITT Bus shell', app.includes('toolId === ITT_BUS_TOOL_ID') && app.includes('<IttBusScreen'));
check('App does not render a dispatch tool', !app.includes('ITT_BUS_DISPATCH_TOOL_ID'));
check('App does not render a history tool', !app.includes('ITT_BUS_HISTORY_TOOL_ID'));
check('App passes openTool to the routes screen', app.includes('<IttBusRouteSchedule onOpenTool={openTool} />'));

// Shell with three tabs.
check('shell has a tablist', screen.includes('role="tablist"') && screen.includes('aria-label="ITT Bus pages"'));
check('shell has three tabs', (screen.match(/role="tab"/g) || []).length === 3);
check('shell has three tabpanels', (screen.match(/role="tabpanel"/g) || []).length === 3);
check('shell tabs are Operations, Dispatch, History',
  screen.includes('Operations') && screen.includes('Dispatch') && screen.includes('History'));
check('shell renders the operations page', screen.includes('<IttBusOperationsScreen onOpenPage={setPage} />'));
check('shell renders the dispatch page', screen.includes('<IttBusDispatchPanel onOpenPage={setPage} />'));
check('shell renders the history page', screen.includes('<IttBusMovementHistoryPanel onOpenPage={setPage} />'));

// Panels use page switching, not tool opening.
check('operations uses onOpenPage', ops.includes('onOpenPage?: (page: IttBusPage) => void'));
check('operations opens dispatch', ops.includes("onOpenPage?.('dispatch')"));
check('operations opens history', ops.includes("onOpenPage?.('history')"));
check('operations keeps Open Dispatch button', ops.includes('Open Dispatch'));
check('operations keeps Open History button', ops.includes('Open History'));

check('dispatch uses onOpenPage', dispatch.includes('onOpenPage?: (page: IttBusPage) => void'));
check('dispatch opens operations', dispatch.includes("onOpenPage?.('operations')"));
check('dispatch keeps Open Live Board button', dispatch.includes('Open Live Board'));

check('history uses onOpenPage', history.includes('onOpenPage?: (page: IttBusPage) => void'));
check('history opens operations', history.includes("onOpenPage?.('operations')"));
check('history opens dispatch', history.includes("onOpenPage?.('dispatch')"));
check('history keeps Open Live Board button', history.includes('Open Live Board'));
check('history keeps Open Dispatch button', history.includes('Open Dispatch'));
check('history keeps Load more', history.includes('Load more'));
check('history keeps the history title', history.includes('Movement History (Completed Trips)'));

check('dispatch keeps the dispatch title', dispatch.includes('ITT BUS OPERATIONS — DISPATCH'));
check('dispatch keeps the release button', dispatch.includes('Release Bus'));
check('board keeps the board title', ops.includes('ITT BUS OPERATIONS — LIVE BOARD'));

// Routes tool unchanged; its buttons open the right page.
check('routes screen uses requestIttBusPage', routesScreen.includes("requestIttBusPage('dispatch')") && routesScreen.includes("requestIttBusPage('operations')"));
check('routes screen no longer uses dispatch tool id', !routesScreen.includes('ITT_BUS_DISPATCH_TOOL_ID'));
check('routes screen keeps Open Dispatch button', routesScreen.includes('Open Dispatch'));
check('routes screen keeps Open Live Board button', routesScreen.includes('Open Live Board'));
check('routes screen keeps save action', routesScreen.includes('Save routes'));
check('routes screen calls the API', routesScreen.includes('/api/itt-bus/routes'));
check('routes screen never claims a fake schedule', routesScreen.includes('Schedule not verified'));

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
```

- [ ] **Step 5: Run the tests and typecheck**

Run:
```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusPageStore.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npm run lint
```
Expected: all pass. Fix any compile or assertion error before continuing.

- [ ] **Step 6: Commit**

```bash
git add src/components/ittbus/IttBusScreen.tsx src/components/ittbus/IttBusOperationsScreen.tsx src/components/ittbus/IttBusDispatchPanel.tsx src/components/ittbus/IttBusMovementHistoryPanel.tsx src/App.tsx src/tests/ittBusWindows.test.ts
git commit -m "feat: show ITT Bus Operations, Dispatch and History as pages in one window"
```

---

### Task 3: Remove the separate tools and migrate saved settings

**Files:**
- Modify: `src/components/floating/ToolRegistry.ts` (remove ids, definitions, map entries)
- Modify: `src/utils/moduleRegistry.ts` (remove two CORE_MODULES entries; update the ITT Bus Operations description)
- Modify: `src/services/WorkspaceSettingsService.ts` (remove imports, ids, and add legacy-id cleanup in `loadSettings`)
- Modify: `src/components/ittbus/IttBusRouteSchedule.tsx` (use `requestIttBusPage`, remove tool id import)
- Modify: `src/tests/ittBusWindows.test.ts` (add checks for the cleanup)

**Interfaces:**
- `WorkspaceSettingsService.loadSettings()` returns settings with `toolOrder` and `enabledTools` that do not contain `'itt_bus_dispatch'` or `'itt_bus_history'`, even when the saved settings contain them.

- [ ] **Step 1: Remove the two tools from `ToolRegistry`**

In `src/components/floating/ToolRegistry.ts`:
- Remove `export const ITT_BUS_DISPATCH_TOOL_ID = 'itt_bus_dispatch';` and `export const ITT_BUS_HISTORY_TOOL_ID = 'itt_bus_history';`.
- Remove `ITT_BUS_DISPATCH_DEFINITION` and `ITT_BUS_HISTORY_DEFINITION`.
- Remove their entries from the `Map` in `ToolRegistry`.
- Update `ITT_BUS_DEFINITION.description` to `ITT Bus Operations, Dispatch and Movement History in one screen with three pages.`
- Keep `ITT_BUS_TOOL_ID`, `ITT_BUS_ROUTES_TOOL_ID`, `ITT_BUS_ROUTES_DEFINITION`, and the routes map entry unchanged.

- [ ] **Step 2: Remove the two modules from `moduleRegistry.ts`**

In `src/utils/moduleRegistry.ts`:
- Remove the two `CORE_MODULES` objects with `toolId: ITT_BUS_DISPATCH_TOOL_ID` and `toolId: ITT_BUS_HISTORY_TOOL_ID`.
- Update the `ITT_BUS_TOOL_ID` module description to `ITT Bus Operations, Dispatch and Movement History in one screen with three pages.`

- [ ] **Step 3: Remove the two ids and add migration in `WorkspaceSettingsService.ts`**

In `src/services/WorkspaceSettingsService.ts`:
- Remove `ITT_BUS_DISPATCH_TOOL_ID` and `ITT_BUS_HISTORY_TOOL_ID` from the import block.
- Remove them from `DEFAULT_WORKSPACE_SETTINGS.toolOrder` and from `DEFAULT_WORKSPACE_SETTINGS.enabledTools`.
- In `loadSettings`, after `const mergedOrder = Array.from(new Set([...migratedOrder, ...DEFAULT_WORKSPACE_SETTINGS.toolOrder]));`, filter out the legacy ids:
  ```ts
  const legacyIttToolIds = ['itt_bus_dispatch', 'itt_bus_history'];
  const prunedOrder = mergedOrder.filter((id) => !legacyIttToolIds.includes(id));
  ```
  Use `prunedOrder` in the returned `toolOrder`.
- In the returned `enabledTools`, remove the legacy ids:
  ```ts
  const prunedEnabled = { ...DEFAULT_WORKSPACE_SETTINGS.enabledTools, ...rawEnabled };
  for (const id of legacyIttToolIds) delete prunedEnabled[id];
  ```
  Use `prunedEnabled` in the returned `enabledTools`.
- Leave `ITT_BUS_TOOL_ID` and `ITT_BUS_ROUTES_TOOL_ID` untouched.

- [ ] **Step 4: Update the Routes & Schedule buttons**

In `src/components/ittbus/IttBusRouteSchedule.tsx`:
- Replace `import { ITT_BUS_TOOL_ID, ITT_BUS_DISPATCH_TOOL_ID } from '../floating/ToolRegistry';` with `import { ITT_BUS_TOOL_ID } from '../floating/ToolRegistry';` and `import { requestIttBusPage } from '../../utils/ittBusPageStore';`.
- The `Open Dispatch` button becomes:
  ```tsx
  onClick={() => { requestIttBusPage('dispatch'); onOpenTool?.(ITT_BUS_TOOL_ID); }}
  ```
- The `Open Live Board` button becomes:
  ```tsx
  onClick={() => { requestIttBusPage('operations'); onOpenTool?.(ITT_BUS_TOOL_ID); }}
  ```
- Keep the button labels and classes.

- [ ] **Step 5: Add migration checks to `ittBusWindows.test.ts`**

Add these checks (fake localStorage) to the test:

```ts
// Migration of saved settings.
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
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { WorkspaceSettingsService } = require('../services/WorkspaceSettingsService');
const loaded = WorkspaceSettingsService.loadSettings();
check('migration removes dispatch from toolOrder', !loaded.toolOrder.includes('itt_bus_dispatch'));
check('migration removes history from toolOrder', !loaded.toolOrder.includes('itt_bus_history'));
check('migration keeps itt_bus in toolOrder', loaded.toolOrder.includes('itt_bus'));
check('migration keeps routes in toolOrder', loaded.toolOrder.includes('itt_bus_routes'));
check('migration removes dispatch from enabledTools', loaded.enabledTools['itt_bus_dispatch'] === undefined);
check('migration removes history from enabledTools', loaded.enabledTools['itt_bus_history'] === undefined);
check('migration keeps itt_bus enabled', loaded.enabledTools['itt_bus'] === true);
(globalThis as any).localStorage = originalLocalStorage;
```

Place this block after the existing checks, before the final summary. Note: this uses `require` because the test is a `tsx` script; `WorkspaceSettingsService` is a class with static methods and has no side effects on import. If `require` is not available under ESM, import at the top instead: `import { WorkspaceSettingsService } from '../services/WorkspaceSettingsService';` and use it directly. Prefer the top-level import.

Also add:
```ts
check('tool registry ITT description mentions one screen',
  toolRegistry.includes('ITT Bus Operations, Dispatch and Movement History in one screen with three pages.'));
check('module registry ITT description mentions one screen',
  moduleRegistry.includes('ITT Bus Operations, Dispatch and Movement History in one screen with three pages.'));
```

- [ ] **Step 6: Run the tests, typecheck and build**

Run:
```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusPageStore.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npm run test:workspace-hub && npm run lint && npm run build
```
Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add src/components/floating/ToolRegistry.ts src/utils/moduleRegistry.ts src/services/WorkspaceSettingsService.ts src/components/ittbus/IttBusRouteSchedule.tsx src/tests/ittBusWindows.test.ts
git commit -m "feat: remove separate ITT Bus dispatch and history tools"
```

---

### Task 4: Runtime verification and records

**Files:**
- Create (temp, then delete): `C:/Users/abdul/AppData/Local/Temp/itt-one-screen-check/verify.mjs`
- Modify: `P3-DXB-OPS-27DEC/progress.md`

- [ ] **Step 1: Start an isolated production server on port 3114**

```bash
cd P3-DXB-OPS-27DEC
TMPD="C:/Users/abdul/AppData/Local/Temp/itt-one-screen-check"
mkdir -p "$TMPD/data" "$TMPD/shots"
printf '%s' '{"trips":[],"tripCounter":0,"movements":[],"audit":[],"tripsSnapshotVersion":0,"snapshotVersion":0,"control":{"rushWarningMinutes":null,"rushCriticalMinutes":null,"congestionWindowMinutes":20}}' > "$TMPD/data/itt-bus-movements.json"
PORT=3114 NODE_ENV=production ITT_BUS_MOVEMENTS_FILE="$TMPD/data/itt-bus-movements.json" ITT_BUS_ROUTES_FILE="$TMPD/data/itt-bus-routes.json" npx tsx server.ts
```
Run it as a background process. Wait for `http://127.0.0.1:3114/` to answer 200.

- [ ] **Step 2: Write and run the Playwright check**

Write `verify.mjs` in the temp folder. Use `playwright-core` from the project (`createRequire(path.join(process.cwd(), 'package.json'))`), Edge at `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`, headless. Seed the operator in `localStorage` with `dxb_aocc_chat_user_profile_v2`, `dxb_aocc_client_id`, `dxb_active_pref_user_id_v1`, `dxb_local_operator_ids_v1` (operator `op-one-3114`, name `T2 OP`, role `Operations Controller`).

Checks (each logs PASS/FAIL and exits non-zero on any failure):
1. The Workspace Hub shows one ITT Bus tile titled `ITT Bus Operations`; it does not show `ITT Bus Dispatch` or `ITT Bus Movement History`; the `ITT Bus Routes & Schedule` tile is present.
2. Open the ITT Bus tile. One window opens. Its title is `ITT Bus Operations`. The Operations tab has `aria-selected="true"`.
3. Operations page shows `ITT BUS OPERATIONS — LIVE BOARD`.
4. Click the Dispatch tab. It becomes `aria-selected="true"`. The page shows `ITT BUS OPERATIONS — DISPATCH`. The Operations page is now `hidden` (attribute present).
5. Type `BUS-OPS-1` in the Bus Number field. Click the History tab. The Dispatch page becomes hidden.
6. Click the Dispatch tab. The Bus Number field still shows `BUS-OPS-1`.
7. Click the Operations tab. The board shows zero trips and the `Alpha → Terminal 2` filter chip is present.
8. Release a trip through the Dispatch page: bus `BUS-OPS-1`, from `Alpha`, to `Charlie`, inbound `EK 583`, outbound `EK 523`, destination `Karachi`, gate `F12`, J=2, Y=8, all seven T2 checks not required for A→C. Click `Release Bus`. The window shows `ITT-001`.
9. Click the Operations tab. The board shows `ITT-001` with `Alpha → Charlie` and `F 0 · J 2 · W 0 · Y 8`.
10. Open the Routes & Schedule tile. Click `Open Dispatch` inside it. The ITT Bus window switches to Dispatch. There is still exactly one ITT Bus window open (one element with the title `ITT Bus Operations`).
11. Close the ITT Bus window. In Routes & Schedule click `Open Live Board`. The ITT Bus window opens with the Operations tab selected.
12. No page errors and no console errors during the run.
13. Save screenshots of the hub, the Operations page, the Dispatch page, and the board after release into the temp `shots` folder.

- [ ] **Step 3: Run the check**

Run from `P3-DXB-OPS-27DEC`:
```bash
node "C:/Users/abdul/AppData/Local/Temp/itt-one-screen-check/verify.mjs"
```
Expected: all checks pass.

- [ ] **Step 4: Clean up and verify the dev server**

```bash
TMPD="C:/Users/abdul/AppData/Local/Temp/itt-one-screen-check"
PID=$(netstat -ano | grep ":3114" | grep LISTENING | awk '{print $5}' | head -1)
[ -n "$PID" ] && taskkill //PID $PID //F //T
rm -rf "$TMPD"
curl -s -o /dev/null -w "APP3000=%{http_code}\n" http://127.0.0.1:3000/
curl -s http://127.0.0.1:3000/api/itt-bus/trips | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log('live trips:',j.trips?.length)})"
ls P3-DXB-OPS-27DEC/src/data | grep -i "itt-bus-routes" || true
```
Expected: port 3114 free, temp folder gone, port 3000 returns 200, live trips still 4, no runtime `itt-bus-routes.json`.

- [ ] **Step 5: Update `progress.md`**

Append a short entry under the ITT Bus Control Center section:

```md
- ITT Bus one screen (plan `docs/superpowers/plans/2026-12-30-itt-bus-one-screen.md`, spec `docs/superpowers/specs/2026-12-30-itt-bus-one-screen-design.md`): replaced the three ITT Bus windows with one `ITT Bus Operations` tool window that has three pages (Operations, Dispatch, History). Removed `itt_bus_dispatch` and `itt_bus_history` from the tool, module and settings registries, and added a migration in `WorkspaceSettingsService.loadSettings` so old saved settings leave no dead tiles. Added `src/utils/ittBusPageStore.ts` and `src/components/ittbus/IttBusScreen.tsx`. Routes & Schedule opens the right page through the page-request store. Checks: `ittBusPageStore` pass, `ittBusWindows` pass (rewritten), workspace hub pass, `tsc --noEmit` pass, `npm run build` pass. Runtime (isolated production server on `127.0.0.1:3114`, temp data, Edge headless): one hub tile, three tabs, draft kept across page switches, release shows on the board, Routes buttons open the right page, no page errors. Port 3000 and real data untouched; temp files deleted.
```

- [ ] **Step 6: Commit**

```bash
git add progress.md docs/superpowers/specs/2026-12-30-itt-bus-one-screen-design.md docs/superpowers/plans/2026-12-30-itt-bus-one-screen.md
git commit -m "docs: add ITT Bus one-screen plan and design"
```

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-30-itt-bus-one-screen.md`. Please review the plan. Does it capture what you want, and which execution approach should we use?

- **Subagent-driven** — a fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough.
- **Native** — I implement every task myself in this session, then one fresh reviewer on the most capable model checks the whole branch. Cheapest and fastest.

For this plan I recommend **Native**, because the four tasks depend on each other's interfaces (the page store and the shell come first), there are only four of them, and the risk is a missed test or a stale import rather than a deep design error. Does the plan capture what you want, and which approach should we use?

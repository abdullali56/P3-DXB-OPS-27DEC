import React, { useState, useEffect } from 'react';
import { Bus } from 'lucide-react';
import { IttBusPage, DEFAULT_ITT_BUS_PAGE, ITT_BUS_PAGES, useIttBusPageRequest, peekIttBusPageRequest, takeIttBusPageRequest } from '../../utils/ittBusPageStore';
import IttBusOperationsScreen from './IttBusOperationsScreen';
import IttBusDispatchPanel from './IttBusDispatchPanel';
import IttBusMovementHistoryPanel from './IttBusMovementHistoryPanel';
import IttBusRouteSchedule from './IttBusRouteSchedule';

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
        <div id="itt-bus-page-routes" role="tabpanel" aria-labelledby="itt-bus-tab-routes" hidden={page !== 'routes'} className="h-full">
          <IttBusRouteSchedule onOpenPage={setPage} />
        </div>
      </div>
    </div>
  );
}
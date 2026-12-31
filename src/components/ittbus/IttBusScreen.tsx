import React, { useState, useEffect, useCallback } from 'react';
import { Settings, X } from 'lucide-react';
import { IttBusPage, DEFAULT_ITT_BUS_PAGE, ITT_BUS_PAGES, useIttBusPageRequest, peekIttBusPageRequest, takeIttBusPageRequest } from '../../utils/ittBusPageStore';
import IttBusOperationsScreen from './IttBusOperationsScreen';
import IttBusMovementHistoryPanel from './IttBusMovementHistoryPanel';
import IttBusRouteSchedule from './IttBusRouteSchedule';

export default function IttBusScreen() {
  const request = useIttBusPageRequest();
  const [page, setPage] = useState<IttBusPage>(() => {
    const initial = peekIttBusPageRequest()?.page ?? DEFAULT_ITT_BUS_PAGE;
    return initial === 'routes' ? DEFAULT_ITT_BUS_PAGE : initial;
  });
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (request) {
      if (request.page === 'routes') setSettingsOpen(true);
      else {
        setSettingsOpen(false);
        setPage(request.page);
      }
      takeIttBusPageRequest();
    }
  }, [request]);

  const goPage = useCallback((next: IttBusPage) => {
    if (next === 'routes') {
      setSettingsOpen(true);
      return;
    }
    setSettingsOpen(false);
    setPage(next);
  }, []);

  return (
    <div
      data-design-id="itt-bus"
      data-design-name="ITT Bus Operations"
      data-design-type="Panel"
      data-design-path="src/components/ittbus/IttBusScreen.tsx"
      className="itt-ops bg-[var(--theme-bg)] text-[var(--theme-text)] h-full flex flex-col text-xs"
    >
      <header className="shrink-0 flex flex-wrap items-center gap-2 px-2 pt-2 pb-1.5 border-b border-[var(--theme-border)]">
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div role="tablist" aria-label="ITT Bus pages" className="flex items-center gap-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] p-0.5 w-max">
            {ITT_BUS_PAGES.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                id={`itt-bus-tab-${p.id}`}
                aria-selected={!settingsOpen && page === p.id}
                aria-controls={`itt-bus-page-${p.id}`}
                onClick={() => goPage(p.id)}
                className={`shrink-0 px-3 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                  !settingsOpen && page === p.id
                    ? 'bg-blue-700 text-white'
                    : 'text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          aria-label="ITT Bus settings"
          aria-pressed={settingsOpen}
          title="Settings (routes and schedule)"
          onClick={() => setSettingsOpen((prev) => !prev)}
          className={`shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-md border ${
            settingsOpen
              ? 'border-blue-700 bg-blue-700 text-white'
              : 'border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)]'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </header>
      <div className="flex-1 min-h-0 relative">
        <div id="itt-bus-page-operations" role="tabpanel" aria-labelledby="itt-bus-tab-operations" hidden={settingsOpen || page !== 'operations'} className="h-full">
          <IttBusOperationsScreen onOpenPage={goPage} />
        </div>
        <div id="itt-bus-page-history" role="tabpanel" aria-labelledby="itt-bus-tab-history" hidden={settingsOpen || page !== 'history'} className="h-full">
          <IttBusMovementHistoryPanel onOpenPage={goPage} />
        </div>
        {settingsOpen && (
          <section
            id="itt-bus-page-routes"
            aria-label="ITT Bus settings"
            className="h-full flex flex-col bg-[var(--theme-bg)]"
          >
            <div className="shrink-0 flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-[var(--theme-border)] bg-[var(--theme-card)]">
              <h2 className="text-xs font-bold uppercase tracking-wide">Settings · Routes &amp; Schedule</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
              >
                <X className="w-3 h-3" />
                Close
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <IttBusRouteSchedule onOpenPage={goPage} />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

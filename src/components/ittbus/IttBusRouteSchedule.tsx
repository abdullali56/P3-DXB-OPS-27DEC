/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus Routes & Schedule window. Edit the reference routes and their
 * schedules. Only a supervisor can save; the server enforces this.
 * A route with no verified schedule shows "Schedule not verified".
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Layers } from 'lucide-react';
import { useActiveUserId } from '../../utils/userPreferencesStore';
import {
  formatGstHm,
  nextIttBusDeparture,
  type IttBusRouteConfig,
} from '../../utils/ittBusRoutes';
import { ITT_BUS_TOOL_ID } from '../floating/ToolRegistry';
import { requestIttBusPage } from '../../utils/ittBusPageStore';

const inputCls =
  'w-full border border-[var(--theme-border)] rounded-md px-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500';

function nowGstHm(): string {
  const d = new Date();
  return formatGstHm(((d.getUTCHours() + 4) % 24) * 60 + d.getUTCMinutes());
}

export default function IttBusRouteSchedule({
  onOpenTool,
}: { onOpenTool?: (toolId: string) => void } = {}) {
  const operatorId = (useActiveUserId() || '').trim();
  const [routes, setRoutes] = useState<IttBusRouteConfig[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [supervisorSaved, setSupervisorSaved] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [nowHm, setNowHm] = useState(nowGstHm);

  useEffect(() => {
    const id = window.setInterval(() => setNowHm(nowGstHm()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/itt-bus/routes', { cache: 'no-store' });
        const payload = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok || !payload?.success || !Array.isArray(payload.routes)) {
          setLoadError('Could not load routes.');
        } else {
          setRoutes(payload.routes);
          setLoadError('');
        }
      } catch {
        if (alive) setLoadError('Could not load routes.');
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const updateRoute = useCallback((id: string, patch: Partial<IttBusRouteConfig>) => {
    setSaved(false);
    setRoutes((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  const saveRoutes = useCallback(async () => {
    if (saving) return;
    setMsg('');
    setErr('');
    setSaved(false);
    setSaving(true);
    try {
      const res = await fetch('/api/itt-bus/routes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
        body: JSON.stringify({ routes }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.success) {
        setErr(payload?.error || 'Could not save routes.');
        return;
      }
      setRoutes(payload.routes);
      setSaved(true);
      setSupervisorSaved(true);
      setMsg('Routes saved');
      window.setTimeout(() => setMsg(''), 2000);
    } catch {
      setErr('Could not save routes.');
    } finally {
      setSaving(false);
    }
  }, [saving, routes, operatorId]);

  const parsedMin = (v: string): number | null => {
    if (v.trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const summaries = useMemo(
    () =>
      routes.map((r) => {
        const configured = r.verified && r.frequencyMinutes !== null && Boolean(r.firstDeparture) && Boolean(r.lastDeparture);
        const next = configured ? nextIttBusDeparture(r, nowHm) : null;
        return {
          id: r.id,
          scheduleText: !configured
            ? 'Schedule not verified'
            : next
              ? `Next departure ${next} GST`
              : 'No departure in window now',
        };
      }),
    [routes, nowHm],
  );

  return (
    <div
      data-design-id="itt-bus-routes"
      data-design-name="ITT Bus Routes & Schedule"
      data-design-type="Panel"
      data-design-path="src/components/ittbus/IttBusRouteSchedule.tsx"
      className="itt-ops bg-[var(--theme-bg)] text-[var(--theme-text)] h-full overflow-y-auto p-2 flex flex-col gap-2 text-xs"
    >
      <section className="shrink-0 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
            <Layers className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
            ITT Bus Routes &amp; Schedule
          </h3>
          <p className="text-[11px] text-[var(--theme-text-secondary)]">
            Only a supervisor can save. Empty times and numbers stay "not set".
          </p>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[var(--theme-text-secondary)]">
              Operator: {operatorId || '—'}
            </span>
            {supervisorSaved && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg)] whitespace-nowrap">
                Supervisor
              </span>
            )}
            <button
              type="button"
              onClick={() => { requestIttBusPage('dispatch'); onOpenTool?.(ITT_BUS_TOOL_ID); }}
              className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
            >
              Open Dispatch
            </button>
            <button
              type="button"
              onClick={() => { requestIttBusPage('operations'); onOpenTool?.(ITT_BUS_TOOL_ID); }}
              className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
            >
              Open Live Board
            </button>
          </div>
        </div>

        {loadError && (
          <div className="mb-2 text-[11px] font-medium text-rose-700 bg-rose-500/10 border border-rose-500/30 rounded-md px-2 py-1">
            {loadError}
          </div>
        )}
        {!loaded && !loadError && (
          <div className="text-[11px] text-[var(--theme-text-secondary)]">Loading routes...</div>
        )}
        {loaded && !loadError && routes.length === 0 && (
          <div className="text-[11px] text-[var(--theme-text-secondary)]">No routes configured.</div>
        )}

        <div className="flex flex-col gap-2">
          {routes.map((r, idx) => {
            const summary = summaries.find((s) => s.id === r.id);
            return (
              <div key={r.id} className="border border-[var(--theme-border)] rounded-lg bg-[var(--theme-bg)] p-2.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] mb-2">
                  <span className="font-bold">{r.name}</span>
                  <span className="px-2 py-0.5 rounded-md border border-[var(--theme-border)] bg-[var(--theme-card)]">
                    {r.colorName || 'No colour'}
                  </span>
                  <span className="font-semibold">
                    {r.from || '—'} -&gt; {r.to || '—'}
                  </span>
                  <span>{r.frequencyMinutes === null ? 'Frequency not set' : `Every ${r.frequencyMinutes} min`}</span>
                  <span className="font-semibold">{r.active ? 'Active' : 'Inactive'}</span>
                  <span>{r.verified ? 'Verified' : 'Not verified'}</span>
                  {r.durationMinutes !== null && <span>Duration {r.durationMinutes} min</span>}
                  <span className="font-semibold text-blue-600 dark:text-blue-400">{summary?.scheduleText}</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Name</span>
                    <input
                      aria-label={`Route ${idx + 1} name`}
                      value={r.name}
                      onChange={(e) => updateRoute(r.id, { name: e.target.value })}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">From</span>
                    <input
                      aria-label={`Route ${idx + 1} from`}
                      value={r.from}
                      onChange={(e) => updateRoute(r.id, { from: e.target.value })}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">To</span>
                    <input
                      aria-label={`Route ${idx + 1} to`}
                      value={r.to}
                      onChange={(e) => updateRoute(r.id, { to: e.target.value })}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Colour</span>
                    <input
                      aria-label={`Route ${idx + 1} colour`}
                      value={r.colorName}
                      onChange={(e) => updateRoute(r.id, { colorName: e.target.value })}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Frequency (min)</span>
                    <input
                      type="number"
                      min={1}
                      max={240}
                      step={1}
                      aria-label={`Route ${idx + 1} frequency minutes`}
                      value={r.frequencyMinutes === null ? '' : String(r.frequencyMinutes)}
                      onChange={(e) => updateRoute(r.id, { frequencyMinutes: parsedMin(e.target.value) })}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">First departure (HH:mm)</span>
                    <input
                      aria-label={`Route ${idx + 1} first departure`}
                      placeholder="HH:mm"
                      maxLength={5}
                      value={r.firstDeparture}
                      onChange={(e) => updateRoute(r.id, { firstDeparture: e.target.value })}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Last departure (HH:mm)</span>
                    <input
                      aria-label={`Route ${idx + 1} last departure`}
                      placeholder="HH:mm"
                      maxLength={5}
                      value={r.lastDeparture}
                      onChange={(e) => updateRoute(r.id, { lastDeparture: e.target.value })}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Duration (min)</span>
                    <input
                      type="number"
                      min={1}
                      max={600}
                      step={1}
                      aria-label={`Route ${idx + 1} duration minutes`}
                      value={r.durationMinutes === null ? '' : String(r.durationMinutes)}
                      onChange={(e) => updateRoute(r.id, { durationMinutes: parsedMin(e.target.value) })}
                      className={inputCls}
                    />
                  </label>
                  <div className="flex items-end gap-3 pb-1.5">
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label={`Route ${idx + 1} active`}
                        checked={r.active}
                        onChange={(e) => updateRoute(r.id, { active: e.target.checked })}
                        className="accent-blue-600 w-3.5 h-3.5"
                      />
                      Active
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label={`Route ${idx + 1} verified`}
                        checked={r.verified}
                        onChange={(e) => updateRoute(r.id, { verified: e.target.checked })}
                        className="accent-blue-600 w-3.5 h-3.5"
                      />
                      Verified
                    </label>
                  </div>
                </div>
                <div className="mt-1.5 text-[10px] text-[var(--theme-text-secondary)]">ID: {r.id}</div>
              </div>
            );
          })}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--theme-border)] pt-2">
          <button
            type="button"
            onClick={saveRoutes}
            disabled={saving || !loaded || Boolean(loadError)}
            className="h-[30px] px-3 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold disabled:opacity-50 whitespace-nowrap"
          >
            Save routes
          </button>
          {msg && <span className="text-[11px] font-semibold text-emerald-700">{msg}</span>}
          {err && (
            <span role="alert" className="text-[11px] font-semibold text-rose-700">
              {err}
            </span>
          )}
          {saved && <span className="text-[11px] text-[var(--theme-text-secondary)]">Changes are stored on the server.</span>}
        </div>
      </section>
    </div>
  );
}

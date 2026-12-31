/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus Live Countdown. Shows the next departure and the minutes until the
 * next bus for every active, verified route. Reads routes from the server and
 * refreshes the clock every 30 seconds. Responsive: a compact grid on desktop,
 * stacked cards on mobile.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
import {
  nextIttBusDeparture,
  minutesUntil,
  formatGstHm,
  type IttBusRouteConfig,
} from '../../utils/ittBusRoutes';

function nowGstHm(): string {
  const d = new Date();
  return formatGstHm(((d.getUTCHours() + 4) % 24) * 60 + d.getUTCMinutes());
}

export default function IttBusLiveCountdown() {
  const [routes, setRoutes] = useState<IttBusRouteConfig[]>([]);
  const [nowHm, setNowHm] = useState(nowGstHm);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/itt-bus/routes', { cache: 'no-store' });
        const payload = await res.json().catch(() => ({}));
        if (!alive) return;
        if (res.ok && payload?.success && Array.isArray(payload.routes)) {
          setRoutes(payload.routes);
        }
      } catch {
        // ignore; keep empty
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowHm(nowGstHm()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const rows = useMemo(
    () =>
      routes
        .filter((r) => r.active && r.verified)
        .map((r) => {
          const next = nextIttBusDeparture(r, nowHm);
          return {
            id: r.id,
            name: r.name,
            colorName: r.colorName,
            frequency: r.frequencyMinutes,
            next,
            countdown: next ? minutesUntil(nowHm, next) : null,
          };
        }),
    [routes, nowHm],
  );

  const colorDot = (name: string): string => {
    const n = (name || '').toLowerCase();
    if (n.includes('orange')) return 'bg-orange-500';
    if (n.includes('red')) return 'bg-red-500';
    if (n.includes('green')) return 'bg-green-500';
    if (n.includes('purple')) return 'bg-purple-500';
    if (n.includes('blue')) return 'bg-sky-500';
    if (n.includes('brown')) return 'bg-amber-700';
    return 'bg-slate-400';
  };

  return (
    <section
      aria-label="ITT bus live countdown"
      className="shrink-0 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
          <Clock className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
          ITT Bus Live Countdown
        </h3>
        <span className="text-[11px] text-[var(--theme-text-secondary)]">
          Now {nowHm} GST
        </span>
      </div>

      {!loaded && (
        <div className="text-[11px] text-[var(--theme-text-secondary)]">Loading countdown...</div>
      )}
      {loaded && rows.length === 0 && (
        <div className="text-[11px] text-[var(--theme-text-secondary)]">
          No verified routes. Set up routes in Settings.
        </div>
      )}

      {rows.length > 0 && (
        <>
          {/* Desktop: compact table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full min-w-[360px] border-collapse text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)] border-y border-[var(--theme-border)] bg-[var(--theme-bg)]">
                  <th className="px-2 py-1.5 text-left font-semibold">Line</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Frequency (min)</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Next Bus</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Countdown (min)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--theme-border)]/60">
                    <td className="px-2 py-1.5">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <span className={`inline-block w-2.5 h-2.5 rounded-full ${colorDot(r.colorName)}`} />
                        {r.name}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">{r.frequency ?? '—'}</td>
                    <td className="px-2 py-1.5 font-semibold text-blue-600 dark:text-blue-400">
                      {r.next ? `${r.next} GST` : '—'}
                    </td>
                    <td className="px-2 py-1.5 font-semibold">
                      {r.countdown === null ? '—' : r.countdown}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile: stacked cards */}
          <div className="sm:hidden flex flex-col gap-1.5">
            {rows.map((r) => (
              <div
                key={r.id}
                className="border border-[var(--theme-border)] rounded-md bg-[var(--theme-bg)] px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <span className={`inline-block w-2.5 h-2.5 rounded-full ${colorDot(r.colorName)}`} />
                    {r.name}
                  </span>
                  <span className="text-[11px] text-[var(--theme-text-secondary)]">
                    Every {r.frequency ?? '—'} min
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                  <span>
                    Next: <span className="font-semibold text-blue-600 dark:text-blue-400">{r.next ? `${r.next} GST` : '—'}</span>
                  </span>
                  <span className="font-semibold">
                    {r.countdown === null ? '—' : `${r.countdown} min`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Rush Connection Monitor: counts down to each outbound flight departure.
 * Rush levels use the supervisor-set limits. Unset limits never classify a
 * trip. A trip whose outbound flight is not in the live feed shows
 * "Flight not found".
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
import type { DxbRawFlight } from '../../types/flight';
import type { IttBusTrip } from '../../utils/ittBusTrips';
import { gstHmFromIso, routeLabel } from '../../utils/ittBusTrips';
import type { IttBusThresholds, IttRushLevel } from '../../utils/ittBusMetrics';
import { ittBusRushList } from '../../utils/ittBusRush';
import { saveIttBusSettings } from '../../utils/ittBusSettingsStore';
import { buildIttRushAlert, copyIttBusTeamsText } from '../../utils/ittBusTeamsMessage';

const inputCls =
  'w-full border border-[var(--theme-border)] rounded-md px-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500';

const LEVEL_TEXT: Record<IttRushLevel, string> = {
  Critical: 'Critical',
  Rush: 'Rush',
  Normal: 'Normal',
  NoFlight: 'Flight not found',
  NotSet: 'Not set',
};

const LEVEL_CLASS: Record<IttRushLevel, string> = {
  Critical: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  Rush: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  Normal: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  NoFlight: 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]',
  NotSet: 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]',
};

interface IttBusRushMonitorProps {
  trips: IttBusTrip[];
  thresholds: IttBusThresholds;
  liveFlights: DxbRawFlight[];
  nowMs: number;
  operatorId: string;
}

export default function IttBusRushMonitor({
  trips,
  thresholds,
  liveFlights,
  nowMs,
  operatorId,
}: IttBusRushMonitorProps) {
  const rows = useMemo(
    () => ittBusRushList(trips, liveFlights, thresholds, nowMs),
    [trips, liveFlights, thresholds, nowMs],
  );

  const limitsSet = thresholds.rushWarningMinutes !== null && thresholds.rushCriticalMinutes !== null;

  const [warnStr, setWarnStr] = useState(thresholds.rushWarningMinutes === null ? '' : String(thresholds.rushWarningMinutes));
  const [critStr, setCritStr] = useState(thresholds.rushCriticalMinutes === null ? '' : String(thresholds.rushCriticalMinutes));
  const [winStr, setWinStr] = useState(String(thresholds.congestionWindowMinutes));
  const [graceStr, setGraceStr] = useState(String(thresholds.overdueGraceMinutes));
  const [saving, setSaving] = useState(false);
  const [supervisorSaved, setSupervisorSaved] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [rushFallback, setRushFallback] = useState('');

  useEffect(() => {
    setWarnStr(thresholds.rushWarningMinutes === null ? '' : String(thresholds.rushWarningMinutes));
    setCritStr(thresholds.rushCriticalMinutes === null ? '' : String(thresholds.rushCriticalMinutes));
    setWinStr(String(thresholds.congestionWindowMinutes));
    setGraceStr(String(thresholds.overdueGraceMinutes));
  }, [thresholds.rushWarningMinutes, thresholds.rushCriticalMinutes, thresholds.congestionWindowMinutes, thresholds.overdueGraceMinutes]);

  const copyRush = async (trip: IttBusTrip, level: IttRushLevel, minutesRemaining: number | null) => {
    if (level !== 'Rush' && level !== 'Critical' && level !== 'Normal') return;
    const text = buildIttRushAlert(trip, level, minutesRemaining);
    const ok = await copyIttBusTeamsText(text);
    if (ok) {
      setCopiedId(trip.tripId);
      setRushFallback('');
      window.setTimeout(() => setCopiedId((cur) => (cur === trip.tripId ? '' : cur)), 2000);
    } else {
      setCopiedId('');
      setRushFallback(text);
    }
  };

  const save = async (clearRush: boolean) => {
    if (saving) return;
    setMsg('');
    setErr('');
    const win = Number(winStr);
    if (winStr.trim() === '' || !Number.isInteger(win) || win < 1 || win > 240) {
      setErr('Congestion window must be a whole number from 1 to 240 minutes.');
      return;
    }
    const grace = Number(graceStr);
    if (graceStr.trim() === '' || !Number.isInteger(grace) || grace < 0 || grace > 240) {
      setErr('Overdue grace must be a whole number from 0 to 240 minutes.');
      return;
    }
    const numOrNull = (s: string): number | null => (s.trim() === '' ? null : Number(s));
    const next: IttBusThresholds = {
      rushWarningMinutes: clearRush ? null : numOrNull(warnStr),
      rushCriticalMinutes: clearRush ? null : numOrNull(critStr),
      congestionWindowMinutes: win,
      overdueGraceMinutes: grace,
    };
    setSaving(true);
    const res = await saveIttBusSettings(operatorId, next);
    setSaving(false);
    if (!res.ok) {
      setErr(res.error || 'Could not save settings.');
      return;
    }
    setSupervisorSaved(true);
    setMsg('Saved');
    window.setTimeout(() => setMsg(''), 2000);
  };

  return (
    <section className="shrink-0 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
          <Clock className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
          Rush Connection Monitor
        </h3>
        <p className="text-[11px] text-[var(--theme-text-secondary)]">
          {limitsSet
            ? `Rush at ${thresholds.rushWarningMinutes} min or less · Critical at ${thresholds.rushCriticalMinutes} min or less`
            : 'Rush limits not set - set them below as a supervisor'}
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="text-[11px] text-[var(--theme-text-secondary)]">
          No In Transit trips with an outbound flight.
        </div>
      ) : (
        <div>
          {rows.map((r) => {
            const t = r.trip;
            const remainingText =
              r.minutesRemaining !== null
                ? `Remaining ${r.minutesRemaining} min`
                : r.level === 'NotSet'
                  ? 'Not set'
                  : 'Flight not found';
            return (
              <div
                key={t.tripId}
                className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-[var(--theme-border)]/60 py-1.5 text-[11px]"
              >
                <span className="font-semibold text-blue-600 dark:text-blue-400">{t.tripId}</span>
                <span className="font-medium">Bus {t.busNumber}</span>
                <span>{routeLabel(t.fromArea)} → {routeLabel(t.toArea)}</span>
                <span>{t.inboundFlight || '—'} / {t.outboundFlight || '—'}</span>
                <span>{t.passengerCount} Pax</span>
                <span>Released {gstHmFromIso(t.releaseTimestamp) || '-'}</span>
                <span className="font-semibold">{remainingText}</span>
                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border whitespace-nowrap ${LEVEL_CLASS[r.level]}`}>
                  {LEVEL_TEXT[r.level]}
                </span>
                {(r.level === 'Rush' || r.level === 'Critical' || r.level === 'Normal') && (
                  <button
                    type="button"
                    onClick={() => copyRush(t, r.level, r.minutesRemaining)}
                    className="px-2 py-0.5 rounded-md border border-[var(--theme-border)] text-[10px] font-semibold hover:bg-[var(--theme-hover)] whitespace-nowrap"
                  >
                    Copy Rush Alert
                  </button>
                )}
                {copiedId === t.tripId && <span className="text-[10px] font-semibold text-emerald-700">Copied</span>}
              </div>
            );
          })}
        </div>
      )}

      {rushFallback && (
        <textarea
          readOnly
          aria-label="Rush alert text"
          rows={8}
          value={rushFallback}
          className="mt-1.5 w-full border border-[var(--theme-border)] rounded-md p-2 text-[11px] bg-[var(--theme-bg)] text-[var(--theme-text)] font-mono"
        />
      )}

      <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-[var(--theme-border)] pt-2">
        <label className="flex flex-col gap-1 min-w-[110px] flex-1 sm:flex-none sm:w-[130px]">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Rush warning (min)</span>
          <input
            type="number"
            min={1}
            max={1440}
            step={1}
            aria-label="Rush warning minutes"
            value={warnStr}
            onChange={(e) => setWarnStr(e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="flex flex-col gap-1 min-w-[110px] flex-1 sm:flex-none sm:w-[130px]">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Critical (min)</span>
          <input
            type="number"
            min={1}
            max={1440}
            step={1}
            aria-label="Rush critical minutes"
            value={critStr}
            onChange={(e) => setCritStr(e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="flex flex-col gap-1 min-w-[130px] flex-1 sm:flex-none sm:w-[150px]">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Congestion window (min)</span>
          <input
            type="number"
            min={1}
            max={240}
            step={1}
            aria-label="Congestion window minutes"
            value={winStr}
            onChange={(e) => setWinStr(e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="flex flex-col gap-1 min-w-[120px] flex-1 sm:flex-none sm:w-[140px]">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Overdue grace (min)</span>
          <input
            type="number"
            min={0}
            max={240}
            step={1}
            aria-label="Overdue grace minutes"
            value={graceStr}
            onChange={(e) => setGraceStr(e.target.value)}
            className={inputCls}
          />
        </label>
        <button
          type="button"
          onClick={() => save(false)}
          disabled={saving}
          className="h-[30px] px-3 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold disabled:opacity-50 whitespace-nowrap"
        >
          Save limits
        </button>
        <button
          type="button"
          onClick={() => save(true)}
          disabled={saving}
          className="h-[30px] px-3 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)] disabled:opacity-50 whitespace-nowrap"
        >
          Clear rush limits
        </button>
        {supervisorSaved && (
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg)] whitespace-nowrap">
            Supervisor
          </span>
        )}
        {msg && <span className="text-[11px] font-semibold text-emerald-700">{msg}</span>}
        {err && <span className="text-[11px] font-semibold text-rose-700">{err}</span>}
      </div>
    </section>
  );
}

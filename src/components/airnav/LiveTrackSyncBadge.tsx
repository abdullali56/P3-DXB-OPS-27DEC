/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Radar, RefreshCw } from 'lucide-react';
import { computeAirNavSyncDisplayState } from '../../utils/airnavRadar';
import { useAirNavSyncState } from '../../utils/airnavVerificationStore';

interface LiveTrackSyncBadgeProps {
  compact?: boolean;
}

function getToneClasses(tone: 'synced' | 'syncing' | 'stale' | 'unavailable' | 'manual'): string {
  switch (tone) {
    case 'synced':
      return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400';
    case 'syncing':
      return 'bg-sky-500/15 border-sky-500/40 text-sky-400';
    case 'stale':
      return 'bg-amber-500/15 border-amber-500/50 text-amber-400';
    case 'unavailable':
      return 'bg-rose-500/15 border-rose-500/45 text-rose-400';
    case 'manual':
    default:
      return 'bg-sky-500/10 border-sky-500/35 text-sky-400';
  }
}

/**
 * Isolated 1s ticking LIVE TRACK synchronization indicator consuming the centralized
 * AirNavSyncState store. Keeps ticking isolated so parent flight tables never re-render every second.
 */
export const LiveTrackSyncBadge: React.FC<LiveTrackSyncBadgeProps> = React.memo(({ compact = false }) => {
  const syncState = useAirNavSyncState();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const view = computeAirNavSyncDisplayState(syncState, nowMs);
  // In manual mode there is no live sync to track; hide the badge entirely.
  if (view.tone === 'manual') return null;
  const tooltip = [
    view.badgeLabel,
    `Last Updated: ${view.lastUpdatedText}`,
    `Next Sync: ${view.nextSyncSeconds}s`,
    syncState.eligibleFlightsCount > 0 ? `Eligible active arrivals: ${syncState.eligibleFlightsCount}` : null,
    view.detailText,
  ]
    .filter(Boolean)
    .join(' · ');

  if (compact) {
    return (
      <div
        title={tooltip}
        aria-label={tooltip}
        data-testid="live-track-sync-badge"
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10px] font-mono font-semibold whitespace-nowrap ${getToneClasses(view.tone)}`}
      >
        {view.tone === 'syncing' ? (
          <RefreshCw className="w-2.5 h-2.5 animate-spin shrink-0" aria-hidden="true" />
        ) : view.isDegraded ? (
          <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
        ) : (
          <Radar className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
        )}
        <span className="font-bold">{view.badgeLabel}</span>
        <span className="opacity-75">·</span>
        <span className="tabular-nums">{view.nextSyncSeconds}s</span>
      </div>
    );
  }

  return (
    <div
      data-testid="live-track-sync-badge"
      className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${getToneClasses(view.tone)}`}
    >
      <div className="flex items-center gap-1.5 font-bold">
        {view.tone === 'syncing' ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
        ) : view.isDegraded ? (
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Radar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{view.badgeLabel}</span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[var(--theme-text-secondary)]">
        <span>
          Last Updated: <strong className="text-[var(--theme-text)]">{view.lastUpdatedText}</strong>
        </span>
        <span className="tabular-nums">
          Next Sync: <strong className="text-[var(--theme-text)]">{view.nextSyncSeconds}s</strong>
        </span>
        {syncState.authorizedApiAvailable && (
          <span>
            Active: <strong className="text-[var(--theme-text)]">{syncState.eligibleFlightsCount}</strong>
          </span>
        )}
      </div>

      {view.detailText && (
        <div className="w-full text-[10px] font-sans opacity-90 leading-snug">
          {view.detailText}
        </div>
      )}
    </div>
  );
});

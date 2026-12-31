/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo } from 'react';
import { AlertTriangle, ExternalLink, Radar } from 'lucide-react';
import { DxbRawFlight } from '../../types/flight';
import { VerificationOutcome } from '../../types/airnavVerification';
import {
  buildAirNavCanonicalIdentity,
  evaluateArrivalVerification,
} from '../../utils/airnavRadar';
import {
  setAirNavTrackerFlight,
  useAirNavApiStatus,
  useAirNavTrackerSnapshots,
  verifyAirNavFlight,
} from '../../utils/airnavVerificationStore';
import { useOptionalFloatingWorkspace } from '../floating/FloatingWindowManager';
import { AIRNAV_TRACKER_TOOL_ID } from '../floating/ToolRegistry';
import { LiveTrackSyncBadge } from './LiveTrackSyncBadge';

interface FlightVerificationSectionProps {
  flight: DxbRawFlight;
}

function outcomeClasses(outcome: VerificationOutcome): string {
  switch (outcome) {
    case 'STATUS_MATCHED':
      return 'bg-emerald-500/15 text-emerald-500 border-emerald-500/40';
    case 'STATUS_DIFFERENCE_DETECTED':
      return 'bg-amber-500/15 text-amber-500 border-amber-500/50';
    case 'TRACKER_DATA_STALE':
      return 'bg-orange-500/15 text-orange-500 border-orange-500/40';
    case 'TRACKING_FLIGHT_NOT_VERIFIED':
      return 'bg-rose-500/15 text-rose-500 border-rose-500/40';
    case 'TRACKING_UNAVAILABLE':
    case 'MANUAL_VERIFICATION_REQUIRED':
    default:
      return 'bg-sky-500/15 text-sky-500 border-sky-500/40';
  }
}

export const FlightVerificationSection: React.FC<FlightVerificationSectionProps> = ({ flight }) => {
  const workspace = useOptionalFloatingWorkspace();
  const trackerSnapshots = useAirNavTrackerSnapshots();
  const apiStatus = useAirNavApiStatus();

  const verification = useMemo(() => {
    const id = buildAirNavCanonicalIdentity(flight);
    const snapshot = id.valid ? trackerSnapshots[id.matchKey] : null;
    return evaluateArrivalVerification(flight, snapshot, Date.now(), {
      authorizedApiAvailable: apiStatus.authorizedApiAvailable,
      trackerStaleSeconds: apiStatus.staleThresholdSeconds,
    });
  }, [flight, trackerSnapshots, apiStatus]);

  const handleOpenLiveTrack = () => {
    setAirNavTrackerFlight(flight);
    workspace?.openTool(AIRNAV_TRACKER_TOOL_ID);
  };

  useEffect(() => {
    if (!apiStatus.authorizedApiAvailable || !verification.identity.valid) return;
    void verifyAirNavFlight(verification.identity);
  }, [apiStatus.authorizedApiAvailable, verification.identity.matchKey]);

  const { identity, trackingUrl, tracker, outcome, outcomeLabel, outcomeDetail, alert } = verification;
  const isDeparture = identity.direction === 'D';

  return (
    <section
      aria-label="Flight Status Verification"
      className="p-4 bg-[var(--theme-bg)]/80 rounded-xl border border-[var(--theme-border)]/80 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-mono font-bold uppercase text-sky-500 flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5">
            <Radar className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Flight Status Verification (AirNav Radar)</span>
          </span>
          <LiveTrackSyncBadge compact />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleOpenLiveTrack}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-500 border border-sky-500/40 text-[10px] font-mono font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <span aria-hidden="true">✈</span>
            <span>LIVE TRACK</span>
          </button>

          {trackingUrl && (
            <a
              href={trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-mono font-bold transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
              <span>Open AirNav Radar</span>
            </a>
          )}
        </div>
      </div>

      {alert && (
        <div
          role="alert"
          className="p-2.5 rounded-lg border border-amber-500/60 bg-amber-500/10 flex items-start gap-2 text-[11px] font-mono"
        >
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-bold text-amber-500">
              {alert.headline} · {alert.subtext}
            </div>
            <div className="text-[var(--theme-text-secondary)]">
              DXB updated: {verification.aodbLastUpdatedDisplay} · Tracker updated: {verification.trackerLastUpdatedDisplay}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[1.35fr_1fr_1fr] gap-2.5 text-[11px] font-mono">
        {/* DXB OPS STATUS */}
        <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-1">
          <div className="text-[10px] font-bold uppercase text-emerald-500">DXB OPS Status</div>
          <div className="font-bold text-[var(--theme-text)]">{verification.aodbStatusLabel}</div>
          {isDeparture ? (
            <>
              <div className="text-[10px] text-[var(--theme-text-secondary)]">
                STD <span className="text-[var(--theme-text)] font-semibold">{verification.stdDisplay || '--:--'}</span> · ETD{' '}
                <span className="text-sky-400 font-semibold">{verification.etdDisplay || '--:--'}</span>
              </div>
              <div className="text-[10px] text-[var(--theme-text-secondary)]">
                ATD <span className="text-emerald-400 font-semibold">{verification.atdOffBlockDisplay || '--:--'}</span> · ATOT{' '}
                <span className="text-emerald-400 font-semibold">{verification.atotDisplay || '--:--'}</span>
              </div>
            </>
          ) : (
            <>
              <div className="text-[10px] text-[var(--theme-text-secondary)] whitespace-nowrap">
                STA <span className="text-[var(--theme-text)] font-semibold">{verification.staDisplay}</span> · ETA{' '}
                <span className="text-sky-400 font-semibold">{verification.etaDisplay}</span>
              </div>
              <div className="text-[10px] text-[var(--theme-text-secondary)] whitespace-nowrap">
                ATA Landed <span className="text-emerald-400 font-semibold">{verification.ataLandingDisplay}</span> · On-Block{' '}
                <span className="text-emerald-400 font-semibold">{verification.ataOnBlockDisplay}</span>
              </div>
            </>
          )}
          <div className="text-[10px] text-[var(--theme-text-secondary)]">
            {verification.countdownLabel} · Updated {verification.aodbLastUpdatedDisplay}
          </div>
        </div>

        {/* AIRNAV RADAR STATUS */}
        <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-1">
          <div className="text-[10px] font-bold uppercase text-sky-500">AirNav Radar Status</div>
          <div className="font-bold text-[var(--theme-text)]">{verification.trackerPhaseLabel}</div>
          {isDeparture ? (
            <div className="text-[10px] text-[var(--theme-text-secondary)] whitespace-nowrap">
              ETD <span className="text-sky-400 font-semibold">{verification.trackerEtdDisplay || '--:--'}</span> · ATOT{' '}
              <span className="text-emerald-400 font-semibold">{verification.trackerAtotDisplay || '--:--'}</span>
            </div>
          ) : (
            <div className="text-[10px] text-[var(--theme-text-secondary)] whitespace-nowrap">
              ETA <span className="text-sky-400 font-semibold">{verification.trackerEtaDisplay}</span> · ATA{' '}
              <span className="text-emerald-400 font-semibold">{verification.trackerAtaLandingDisplay}</span>
            </div>
          )}
          <div className="text-[10px] text-[var(--theme-text-secondary)]">
            Position:{' '}
            {tracker?.latitude !== undefined && tracker?.longitude !== undefined
              ? `${tracker.latitude.toFixed(2)}, ${tracker.longitude.toFixed(2)}`
              : 'Unavailable'}
          </div>
          <div className="text-[10px] text-[var(--theme-text-secondary)]">
            Updated: {verification.trackerLastUpdatedDisplay}
          </div>
        </div>

        {/* VERIFICATION RESULT */}
        <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-1.5">
          <div className="text-[10px] font-bold uppercase text-[var(--theme-text-secondary)]">
            Verification Result
          </div>
          <div>
            <span className={`inline-block px-2 py-0.5 rounded border text-[9px] font-bold ${outcomeClasses(outcome)}`}>
              {outcomeLabel}
            </span>
          </div>
          <div className="text-[10px] font-sans text-[var(--theme-text-secondary)] leading-snug">
            {identity.valid ? outcomeDetail : `TRACKING FLIGHT NOT VERIFIED: ${identity.errorReason}`}
          </div>
        </div>
      </div>
    </section>
  );
};

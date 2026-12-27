/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  ExternalLink,
  PlaneLanding,
  PlaneTakeoff,
  Radar,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { DxbRawFlight } from '../../types/flight';
import { VerificationOutcome } from '../../types/airnavVerification';
import {
  buildAirNavCanonicalIdentity,
  evaluateArrivalVerification,
  resolveDirectTrackerDepartureTimingLink,
  resolveDirectTrackerEtaAtaLink,
} from '../../utils/airnavRadar';
import {
  verifyAirNavFlight,
  useAirNavApiStatus,
  useAirNavTrackerFlight,
  useAirNavTrackerSnapshots,
} from '../../utils/airnavVerificationStore';
import { useGlobalLiveFlights } from '../../utils/liveFlightsStore';
import { formatFlightNumber, getInboundArrivalClockBreakdown } from '../../utils/flightUtils';
import { InboundArrivalTimingBlock } from '../flight-details/InboundArrivalTimingBlock';
import { LiveTrackSyncBadge } from './LiveTrackSyncBadge';

function getOutcomeBadgeClass(outcome: VerificationOutcome): string {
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

const ARRIVAL_VERIFICATION_PHASES = [
  'Airborne',
  'Approaching DXB',
  'Descending',
  'On final approach',
  'Landed',
  'Taxiing',
  'Arrived at stand',
];

const DEPARTURE_VERIFICATION_PHASES = [
  'At gate / Boarding',
  'Pushback / Taxiing',
  'Departed / Takeoff',
  'Climbing',
  'En route',
  'Landed at destination',
];

export const AirNavTrackerWindow: React.FC = () => {
  const selectedFlight = useAirNavTrackerFlight();
  const liveFlights = useGlobalLiveFlights();
  const trackerSnapshots = useAirNavTrackerSnapshots();
  const apiStatus = useAirNavApiStatus();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);

  // Keep selected flight synced with latest authoritative AODB record by exact unique ID
  const flight: DxbRawFlight | null = useMemo(() => {
    if (!selectedFlight) return null;
    if (selectedFlight.aodbUniqueField) {
      const exact = liveFlights.find((f) => f.aodbUniqueField === selectedFlight.aodbUniqueField);
      if (exact) return exact;
    }
    return selectedFlight;
  }, [selectedFlight, liveFlights]);

  const verification = useMemo(() => {
    if (!flight) return null;
    const id = buildAirNavCanonicalIdentity(flight);
    const snapshot = id.valid ? trackerSnapshots[id.matchKey] : null;
    return evaluateArrivalVerification(flight, snapshot, Date.now(), {
      authorizedApiAvailable: apiStatus.authorizedApiAvailable,
      trackerStaleSeconds: apiStatus.staleThresholdSeconds,
    });
  }, [flight, trackerSnapshots, apiStatus]);

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  };

  const handleRefreshCheck = async () => {
    if (!verification?.identity.valid) return;
    setIsChecking(true);
    setCheckMessage(null);
    const result = await verifyAirNavFlight(verification.identity, { forceRefresh: true });
    setCheckMessage(result.message);
    setIsChecking(false);
  };

  useEffect(() => {
    if (!apiStatus.authorizedApiAvailable || !verification?.identity.valid) return;
    let active = true;
    setIsChecking(true);
    verifyAirNavFlight(verification.identity).then((res) => {
      if (!active) return;
      if (res.message) setCheckMessage(res.message);
      setIsChecking(false);
    });
    return () => {
      active = false;
    };
  }, [apiStatus.authorizedApiAvailable, verification?.identity.matchKey]);

  if (!flight || !verification) {
    return (
      <div className="flex-1 bg-[var(--theme-card)] text-[var(--theme-text)] p-6 flex flex-col items-center justify-center text-center gap-3">
        <Radar className="w-8 h-8 text-sky-500" aria-hidden="true" />
        <div className="text-sm font-bold font-mono">No flight selected for tracking</div>
        <p className="text-xs text-[var(--theme-text-secondary)] max-w-sm">
          Click <span className="font-mono font-bold text-[var(--theme-text)]">LIVE TRACK</span> on any flight in the Arrivals or Departures Live Feed to open its AirNav Radar verification panel.
        </p>
      </div>
    );
  }

  const { identity, trackingUrl, tracker, outcome, outcomeLabel, outcomeDetail, alert } = verification;
  const isDeparture = identity.direction === 'D';
  const clockBreakdown = getInboundArrivalClockBreakdown(flight);
  const timingLink = resolveDirectTrackerEtaAtaLink(verification);
  const departureTimingLink = resolveDirectTrackerDepartureTimingLink(verification);
  const routeLabel = isDeparture
    ? `DXB → ${flight.destination_iata || identity.arrivalAirport || '—'}`
    : `${flight.origin_iata || '—'} → ${identity.arrivalAirport || 'DXB'}`;
  const verificationPhases = isDeparture ? DEPARTURE_VERIFICATION_PHASES : ARRIVAL_VERIFICATION_PHASES;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin bg-[var(--theme-card)] text-[var(--theme-text)] p-4 space-y-4">
      {/* Flight Identity Banner */}
      <div className="p-3.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-500 flex items-center justify-center shrink-0">
            {isDeparture ? (
              <PlaneTakeoff className="w-4.5 h-4.5" aria-hidden="true" />
            ) : (
              <PlaneLanding className="w-4.5 h-4.5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-base font-bold font-mono tracking-wide text-[var(--theme-text)]">
                {formatFlightNumber(flight.flightNumber)}
              </span>
              {identity.valid && (
                <span className="px-2 py-0.5 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[10px] font-mono font-semibold text-[var(--theme-text-secondary)]">
                  AirNav ID: {identity.canonicalFlightNumber}
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-[10px] font-mono font-bold text-sky-500 uppercase">
                {isDeparture ? 'Departure' : 'Arrival'}
              </span>
            </div>
            <div className="text-xs text-[var(--theme-text-secondary)] truncate mt-0.5">
              {routeLabel} · {flight.airlineName || '—'} · Date: {identity.operationalDate || 'Unknown'}
            </div>
          </div>
        </div>

        <span className={`px-2.5 py-1 rounded border text-[10px] font-mono font-bold tracking-wide ${getOutcomeBadgeClass(outcome)}`}>
          {outcomeLabel}
        </span>
      </div>

      {/* Centralized 60-Second LIVE TRACK Sync Status */}
      <LiveTrackSyncBadge />

      {/* Direct Timing Strip (STD/ETD/ATD for Departures, STA/ETA/ATA for Arrivals) */}
      <div className="p-3.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--theme-text-secondary)]">
            {isDeparture
              ? 'Direct Flight Timing Link (STD / ETD / ATD · GST)'
              : 'Direct Flight Timing Link (STA / ETA / ATA · GST)'}
          </div>
          <span className="text-[10px] font-mono font-semibold text-emerald-500">
            {isDeparture
              ? departureTimingLink.aodbDepartureType === 'TAKEOFF'
                ? 'AODB: Airborne (Takeoff)'
                : departureTimingLink.aodbDepartureType === 'OFF_BLOCK'
                ? 'AODB: Off-Block (Pushback)'
                : 'AODB: ATD Pending'
              : timingLink.aodbAtaType === 'ON_BLOCK'
              ? 'AODB: Arrived at Stand'
              : timingLink.aodbAtaType === 'LANDED'
              ? 'AODB: Landed (Touchdown)'
              : 'AODB: ATA Pending'}
          </span>
        </div>

        {isDeparture ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
              <div className="px-2.5 py-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)]">
                <div className="text-[10px] uppercase text-[var(--theme-text-secondary)]">STD</div>
                <div className="text-sm font-bold text-[var(--theme-text)] mt-0.5">{departureTimingLink.aodbStd}</div>
              </div>
              <div className="px-2.5 py-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)]">
                <div className="text-[10px] uppercase text-[var(--theme-text-secondary)]">ETD</div>
                <div className="text-sm font-bold text-sky-400 mt-0.5">{departureTimingLink.aodbEtd}</div>
              </div>
              <div className="px-2.5 py-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)]">
                <div className="text-[10px] uppercase text-[var(--theme-text-secondary)]">ATD (Off-Block)</div>
                <div
                  className={`text-sm font-bold mt-0.5 ${
                    departureTimingLink.aodbAtdOffBlock !== '--:--' ? 'text-emerald-400' : 'text-[var(--theme-text-secondary)]'
                  }`}
                >
                  {departureTimingLink.aodbAtdOffBlock}
                </div>
              </div>
              <div className="px-2.5 py-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)]">
                <div className="text-[10px] uppercase text-[var(--theme-text-secondary)]">ATOT (Takeoff)</div>
                <div
                  className={`text-sm font-bold mt-0.5 ${
                    departureTimingLink.aodbAtot !== '--:--' ? 'text-emerald-400' : 'text-[var(--theme-text-secondary)]'
                  }`}
                >
                  {departureTimingLink.aodbAtot}
                </div>
              </div>
            </div>

            {(departureTimingLink.trackerEtd || departureTimingLink.trackerAtot || departureTimingLink.trackerAtdOffBlock) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] font-mono">
                <div
                  className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                    departureTimingLink.trackerEtdDiffersFromAodb
                      ? 'border-sky-500/50 bg-sky-500/10 text-sky-400'
                      : 'border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)]'
                  }`}
                >
                  <span>Tracker ETD</span>
                  <span className="font-bold text-[var(--theme-text)]">{departureTimingLink.trackerEtd || '--:--'}</span>
                </div>
                <div
                  className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                    departureTimingLink.trackerDepartedPendingAodb
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-400'
                      : 'border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)]'
                  }`}
                >
                  <span>Tracker ATOT (Takeoff)</span>
                  <span className="font-bold text-[var(--theme-text)]">
                    {departureTimingLink.trackerAtot || departureTimingLink.trackerAtdOffBlock || '--:--'}
                  </span>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <InboundArrivalTimingBlock
              sta={clockBreakdown.sta}
              eta={clockBreakdown.eta}
              ata={clockBreakdown.ata}
              staDate={clockBreakdown.staDate}
              etaDate={clockBreakdown.etaDate}
              ataDate={clockBreakdown.ataDate}
              variant="panel"
            />

            {(timingLink.trackerEta || timingLink.trackerAta) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] font-mono">
                <div
                  className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                    timingLink.trackerEtaDiffersFromAodb
                      ? 'border-sky-500/50 bg-sky-500/10 text-sky-400'
                      : 'border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)]'
                  }`}
                >
                  <span>Tracker ETA</span>
                  <span className="font-bold text-[var(--theme-text)]">{timingLink.trackerEta || '--:--'}</span>
                </div>
                <div
                  className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                    timingLink.trackerAtaPendingAodb
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-400'
                      : 'border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)]'
                  }`}
                >
                  <span>Tracker ATA (Landing)</span>
                  <span className="font-bold text-[var(--theme-text)]">{timingLink.trackerAta || '--:--'}</span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Discrepancy Warning (Only when verified authorized tracker conflicts with AODB) */}
      {alert && (
        <div
          role="alert"
          className="p-3 rounded-xl border border-amber-500/60 bg-amber-500/10 flex items-start gap-2.5 text-xs"
        >
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 min-w-0">
            <div className="font-mono font-bold text-amber-500">
              {alert.headline} · {alert.subtext}
            </div>
            <div className="text-[var(--theme-text)] font-mono text-[11px]">
              DXB OPS: {alert.dxbStatusLabel} · AirNav Radar: {alert.trackerStatusLabel}
            </div>
            <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
              DXB updated: {verification.aodbLastUpdatedDisplay} · Tracker updated: {verification.trackerLastUpdatedDisplay}
            </div>
          </div>
        </div>
      )}

      {/* Primary Action: Honest Embedding Policy + External Open */}
      <div className="p-3.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] space-y-3">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 min-w-0 text-xs">
            <div className="font-bold text-[var(--theme-text)]">
              External AirNav Radar Verification Window
            </div>
            <p className="text-[var(--theme-text-secondary)] leading-relaxed">
              AirNav Radar prevents embedding inside another webpage (<code className="text-[11px]">X-Frame-Options: SAMEORIGIN</code>). To keep DXB OPS running without reloading or bypassing security restrictions, open the verified tracking page in a new browser tab.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {trackingUrl ? (
            <>
              <a
                href={trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-mono font-bold transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open AirNav Radar ({identity.canonicalFlightNumber})</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopyUrl(trackingUrl)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] text-xs font-mono font-semibold cursor-pointer transition-colors"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUrl ? 'Copied Link' : 'Copy URL'}</span>
              </button>
            </>
          ) : (
            <div className="px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-500 text-xs font-mono font-bold">
              TRACKING FLIGHT NOT VERIFIED — {identity.errorReason || 'Invalid flight identifier'}
            </div>
          )}

          {apiStatus.authorizedApiAvailable && identity.valid && (
            <button
              type="button"
              onClick={() => void handleRefreshCheck()}
              disabled={isChecking}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] text-xs font-mono font-semibold cursor-pointer disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{isChecking ? 'Checking...' : 'Check Authorized API'}</span>
            </button>
          )}
        </div>

        {trackingUrl && (
          <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] break-all">
            {trackingUrl}
          </div>
        )}
      </div>

      {/* Side-by-Side Comparison */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* DXB OPS Authoritative Source */}
        <div className="p-3.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] space-y-2 text-xs font-mono">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-500">
            DXB OPS Status (Authoritative AODB)
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--theme-text-secondary)]">Status</span>
            <span className="font-bold text-[var(--theme-text)]">{verification.aodbStatusLabel}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--theme-text-secondary)]">{isDeparture ? 'ETD (Estimated)' : 'ETA (Estimated)'}</span>
            <span className="font-bold text-sky-400">
              {isDeparture ? verification.etdDisplay || '--:--' : verification.etaDisplay}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--theme-text-secondary)]">
              {isDeparture ? 'ATD (Off-Block)' : 'ATA (Touchdown)'}
            </span>
            <span
              className={`font-bold ${
                (isDeparture ? verification.atdOffBlockDisplay : verification.ataLandingDisplay) !== '--:--'
                  ? 'text-emerald-400'
                  : 'text-[var(--theme-text-secondary)]'
              }`}
            >
              {isDeparture ? verification.atdOffBlockDisplay || '--:--' : verification.ataLandingDisplay}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--theme-text-secondary)]">
              {isDeparture ? 'ATOT (Takeoff)' : 'ATA (On-Block)'}
            </span>
            <span
              className={`font-bold ${
                (isDeparture ? verification.atotDisplay : verification.ataOnBlockDisplay) !== '--:--'
                  ? 'text-emerald-400'
                  : 'text-[var(--theme-text-secondary)]'
              }`}
            >
              {isDeparture ? verification.atotDisplay || '--:--' : verification.ataOnBlockDisplay}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--theme-text-secondary)]">Countdown</span>
            <span className="font-bold text-[var(--theme-text)]">{verification.countdownLabel}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--theme-text-secondary)]">Last Updated</span>
            <span className="text-[var(--theme-text-secondary)] text-right">{verification.aodbLastUpdatedDisplay}</span>
          </div>
        </div>

        {/* AirNav Radar Independent Source */}
        <div className="p-3.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] space-y-2 text-xs font-mono">
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-500">
            AirNav Radar Status
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--theme-text-secondary)]">Tracking Status</span>
            <span className="font-bold text-[var(--theme-text)]">{verification.trackerPhaseLabel}</span>
          </div>
          {tracker ? (
            <>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--theme-text-secondary)]">
                  {isDeparture ? 'Tracker ETD' : 'Tracker ETA'}
                </span>
                <span className="font-bold text-sky-400">
                  {isDeparture ? verification.trackerEtdDisplay || '--:--' : verification.trackerEtaDisplay}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--theme-text-secondary)]">
                  {isDeparture ? 'Tracker ATOT (Takeoff)' : 'Tracker ATA (Landing)'}
                </span>
                <span
                  className={`font-bold ${
                    (isDeparture ? verification.trackerAtotDisplay : verification.trackerAtaLandingDisplay) !== '--:--'
                      ? 'text-emerald-400'
                      : 'text-[var(--theme-text-secondary)]'
                  }`}
                >
                  {isDeparture ? verification.trackerAtotDisplay || '--:--' : verification.trackerAtaLandingDisplay}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--theme-text-secondary)]">Registration</span>
                <span className="font-bold text-[var(--theme-text)]">{tracker.registration || '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--theme-text-secondary)]">Position</span>
                <span className="font-bold text-[var(--theme-text)]">
                  {tracker.latitude !== undefined && tracker.longitude !== undefined
                    ? `${tracker.latitude.toFixed(3)}, ${tracker.longitude.toFixed(3)}`
                    : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--theme-text-secondary)]">Alt / Speed / VS</span>
                <span className="font-bold text-[var(--theme-text)]">
                  {tracker.altitudeFt !== undefined ? `${tracker.altitudeFt}ft` : '—'} /{' '}
                  {tracker.groundSpeedKt !== undefined ? `${tracker.groundSpeedKt}kt` : '—'} /{' '}
                  {tracker.verticalSpeedFpm !== undefined ? `${tracker.verticalSpeedFpm}fpm` : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--theme-text-secondary)]">Last Tracking Update</span>
                <span className="text-[var(--theme-text-secondary)] text-right">{verification.trackerLastUpdatedDisplay}</span>
              </div>
            </>
          ) : (
            <div className="text-[11px] font-sans text-[var(--theme-text-secondary)] leading-relaxed pt-1">
              {apiStatus.authorizedApiAvailable
                ? 'No live telemetry record available yet for this flight.'
                : `Manual verification mode — no authorized AirNav Radar API credentials are configured on this server. No tracking coordinates or ${isDeparture ? 'takeoff' : 'landing'} times are fabricated.`}
            </div>
          )}
        </div>
      </div>

      {/* Verification Note */}
      <div className="p-3 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] text-xs text-[var(--theme-text-secondary)] flex items-start gap-2">
        {outcome === 'STATUS_MATCHED' ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <Clock className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div className="space-y-1">
          <div className="text-[var(--theme-text)] font-medium">{outcomeDetail}</div>
          {checkMessage && (
            <div className="text-[11px] font-mono text-[var(--theme-text-secondary)]">{checkMessage}</div>
          )}
        </div>
      </div>

      {/* Manual Movement Verification Checklist */}
      <div className="p-3.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] space-y-2">
        <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--theme-text-secondary)]">
          Movement States to Confirm on AirNav Radar
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
          {verificationPhases.map((phase) => (
            <span
              key={phase}
              className="px-2 py-0.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)]"
            >
              {phase}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

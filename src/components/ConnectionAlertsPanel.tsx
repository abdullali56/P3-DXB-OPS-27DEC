import React, { useEffect, useMemo, useState } from 'react';
import { ConnectionAlertRecord, DxbRawFlight, ShiftType } from '../types/flight';
import { useStandGateStore } from '../utils/standGateStore';
import { cleanGateOrStand, formatFlightNumber, getFlightAfterShiftStatus } from '../utils/flightUtils';
import { buildConnectionAlertReport, formatAlertCountdown, resolveAlertLocation } from '../utils/connectionAlertReport';
import { exportConnectionAlertsExcel, exportConnectionAlertsPdf } from '../services/connectionAlertReportExport';
import { normalizeFlightNumber } from '../services/eccOperationsService';
import { EmptyOrUnavailable } from './EmptyOrUnavailable';
import { AlertTriangle, ChevronDown, CheckCircle, PlaneTakeoff, PlaneLanding, MapPin, Search, X, FileSpreadsheet, FileText, Clock } from 'lucide-react';
import { MobileFontScaleControl } from './MobileFontScaleControl';
import { useMobileFontScale } from '../utils/useMobileFontScale';
import { useDXBTheme } from '../utils/themeSystem';

interface ConnectionAlertsPanelProps {
  alerts: ConnectionAlertRecord[];
  feedUnavailable?: boolean;
  onRetry?: () => void;
  onQuickMap?: (stand?: string, gate?: string, direction?: 'Arrival' | 'Departure', flightNumber?: string) => void;
  afterShiftFlights?: DxbRawFlight[];
  shiftFilter?: ShiftType;
}

const ConnectionAlertsPanelComponent: React.FC<ConnectionAlertsPanelProps> = ({
  alerts,
  feedUnavailable,
  onRetry,
  onQuickMap,
  afterShiftFlights = [],
  shiftFilter = 'CURRENT',
}) => {
  const afterShiftByFlight = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of afterShiftFlights) {
      const status = getFlightAfterShiftStatus(f, shiftFilter);
      if (status.isAfterShift) {
        map.set(normalizeFlightNumber(f.flightNumber), status.boundaryClock);
      }
    }
    return map;
  }, [afterShiftFlights, shiftFilter]);

  const [displayCount, setDisplayCount] = useState<number>(50);
  const [filterSeverity, setFilterSeverity] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'Departure' | 'Arrival'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showCountdown, setShowCountdown] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dxb_connection_alerts_countdown') !== '0';
    } catch {
      return true;
    }
  });
  const [now, setNow] = useState<number>(() => Date.now());
  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [fontScale] = useMobileFontScale();
  useDXBTheme();

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // Reactively subscribe to Control Settings store so any custom mapping or remote stand edit updates instantly
  const store = useStandGateStore();

  if (feedUnavailable) {
    return <EmptyOrUnavailable mode="unavailable" onRetry={onRetry} />;
  }

  if (alerts.length === 0) {
    return (
      <div className="flight-card-container p-8 text-center flex flex-col items-center justify-center rounded-xl border shadow-lg bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text)]">
        <CheckCircle className="w-10 h-10 text-emerald-500 mb-3" />
        <h3 className="text-base font-bold tracking-tight text-[var(--theme-text)]">Nominal Transfer Operations</h3>
        <p className="text-xs max-w-sm mt-1 text-[var(--theme-text-secondary)]">
          No live connection disruptions, delays, or gate alerts detected for current active flights.
        </p>
      </div>
    );
  }

  const outboundCount = alerts.filter((a) => a.direction === 'Departure').length;
  const inboundCount = alerts.filter((a) => a.direction === 'Arrival').length;

  const directionScopedAlerts =
    directionFilter === 'ALL' ? alerts : alerts.filter((a) => a.direction === directionFilter);
  const criticalCount = directionScopedAlerts.filter((a) => a.severity === 'critical').length;
  const warningCount = directionScopedAlerts.filter((a) => a.severity === 'warning').length;
  const infoCount = directionScopedAlerts.filter((a) => a.severity === 'info').length;

  // Filter alerts by severity & direction
  const filteredAlerts = alerts.filter((a) => {
    if (directionFilter !== 'ALL' && a.direction !== directionFilter) {
      return false;
    }
    if (filterSeverity !== 'all' && a.severity !== filterSeverity) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase().replace(/\s+/g, '');
      const haystack = `${a.flightNumber} ${a.airline} ${a.alertType} ${a.detail} ${a.gateNumber || ''} ${a.parkingStand || ''}`
        .toLowerCase()
        .replace(/\s+/g, '');
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const visibleAlerts = filteredAlerts.slice(0, displayCount);

  const hasActiveFilters =
    directionFilter !== 'ALL' || filterSeverity !== 'all' || searchQuery.trim().length > 0;

  const clearFilters = () => {
    setDirectionFilter('ALL');
    setFilterSeverity('all');
    setSearchQuery('');
    setDisplayCount(50);
  };

  const toggleShowCountdown = () => {
    setShowCountdown((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('dxb_connection_alerts_countdown', next ? '1' : '0');
      } catch {
        // Storage may be unavailable; the toggle still works for this session.
      }
      return next;
    });
  };

  const filterSummaryParts: string[] = [];
  filterSummaryParts.push(
    directionFilter === 'ALL' ? 'All directions' : directionFilter === 'Departure' ? 'Outbound' : 'Inbound'
  );
  if (filterSeverity !== 'all') {
    filterSummaryParts.push(`Severity: ${filterSeverity}`);
  }
  if (searchQuery.trim()) {
    filterSummaryParts.push(`Search: "${searchQuery.trim()}"`);
  }
  const filterSummary = filterSummaryParts.join(' · ');

  const handleExport = async (format: 'xlsx' | 'pdf') => {
    if (exporting) return;
    setExporting(format);
    const report = buildConnectionAlertReport(filteredAlerts, {
      nowMs: Date.now(),
      showCountdown,
      filterSummary,
      afterShiftClockByFlight: afterShiftByFlight,
    });
    try {
      if (format === 'xlsx') {
        await exportConnectionAlertsExcel(report);
      } else {
        await exportConnectionAlertsPdf(report);
      }
    } finally {
      setExporting(null);
    }
  };

  const renderCountdownChip = (scheduledTime: string) => {
    if (!showCountdown) return null;
    const cd = formatAlertCountdown(scheduledTime, now);
    const tone =
      cd.tone === 'past'
        ? 'text-amber-500 border-amber-500/40 bg-amber-500/10'
        : cd.tone === 'soon' || cd.tone === 'now'
        ? 'text-rose-500 border-rose-500/40 bg-rose-500/10'
        : 'text-[var(--theme-text-secondary)] border-[var(--theme-border)] bg-[var(--theme-card-secondary)]';
    return (
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border whitespace-nowrap ${tone}`}
        aria-label={`Countdown ${cd.label} to ${scheduledTime || 'scheduled time'} GST`}
      >
        <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
        {cd.label}
      </span>
    );
  };

  const getAlertBadge = (alert: ConnectionAlertRecord) => {
    switch (alert.severity) {
      case 'critical':
        return (
          <span className="font-semibold text-rose-500 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" aria-hidden="true" />
            {alert.alertType}
          </span>
        );
      case 'warning':
        return (
          <span className="font-semibold text-amber-500 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
            {alert.alertType}
          </span>
        );
      case 'info':
      default:
        return (
          <span className="font-medium text-sky-500 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0" aria-hidden="true" />
            {alert.alertType}
          </span>
        );
    }
  };

  return (
    <div
      data-design-id="connection-alerts-panel"
      data-design-name="Connection Widget"
      data-design-type="Panel"
      data-design-path="DXB OPS → Connections Module → Connection Widget"
      className="flight-card-container bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] shadow-lg overflow-hidden flex flex-col h-full w-full max-w-full min-w-0"
    >
      {/* Panel Header */}
      <div className="px-3 py-3 sm:px-5 sm:py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 shrink-0 rounded-md bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-500">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold tracking-tight font-sans text-[var(--theme-text)]">
                  Connection Alerts Panel
                </h2>
                <MobileFontScaleControl />
              </div>
              <div className="text-[11px] font-mono text-[var(--theme-text-secondary)]">
                Live Hub Transfer & Disruption Feed · {alerts.length} total alerts · {store.arrivalMappings.length} Control Settings mappings active
              </div>
            </div>
          </div>

          {/* Header Actions: Countdown toggle, Excel export, PDF export */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={toggleShowCountdown}
              aria-pressed={showCountdown}
              aria-label={showCountdown ? 'Hide alert countdown' : 'Show alert countdown'}
              title={showCountdown ? 'Hide countdown chips' : 'Show countdown chips'}
              className={`min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                showCountdown
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-500 font-bold'
                  : 'bg-[var(--theme-toolbar)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Countdown</span>
              <span className={`text-[10px] font-mono ${showCountdown ? 'text-amber-500' : 'text-[var(--theme-text-secondary)]'}`}>{showCountdown ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              disabled={!!exporting}
              aria-label="Download alerts report as Excel"
              title="Download filtered alerts as .xlsx"
              className="min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text)] hover:bg-[var(--theme-hover)] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>{exporting === 'xlsx' ? 'Exporting…' : 'Excel'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              disabled={!!exporting}
              aria-label="Download alerts report as PDF"
              title="Download filtered alerts as .pdf"
              className="min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text)] hover:bg-[var(--theme-hover)] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <FileText className="w-3.5 h-3.5 text-rose-500" aria-hidden="true" />
              <span>{exporting === 'pdf' ? 'Exporting…' : 'PDF'}</span>
            </button>
          </div>
        </div>

        {/* Direction Filter */}
        <div className="grid grid-cols-3 sm:flex items-center gap-1 p-1 rounded-lg border w-full sm:w-auto sm:self-start bg-[var(--theme-toolbar)] border-[var(--theme-border)]">
          <button
            type="button"
            onClick={() => setDirectionFilter('ALL')}
            aria-pressed={directionFilter === 'ALL'}
            className={`min-h-[36px] justify-center px-2 sm:px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
              directionFilter === 'ALL'
                ? 'bg-amber-500 text-[var(--theme-on-warning)] font-bold shadow-sm'
                : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
            }`}
          >
            All <span className="hidden sm:inline">Alerts </span>({alerts.length})
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('Departure')}
            aria-pressed={directionFilter === 'Departure'}
            className={`min-h-[36px] justify-center px-2 sm:px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              directionFilter === 'Departure'
                ? 'bg-blue-600 text-[var(--theme-on-accent)] font-bold shadow-sm'
                : 'text-[var(--theme-text-secondary)] hover:text-blue-500 hover:bg-[var(--theme-hover)]'
            }`}
          >
            <PlaneTakeoff className={`w-3 h-3 shrink-0 ${directionFilter === 'Departure' ? 'text-[var(--theme-on-accent)]' : 'text-sky-500'}`} aria-hidden="true" />
            <span>Outbound<span className="hidden md:inline"> / Departures</span> ({outboundCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('Arrival')}
            aria-pressed={directionFilter === 'Arrival'}
            className={`min-h-[36px] justify-center px-2 sm:px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              directionFilter === 'Arrival'
                ? 'bg-emerald-600 text-[var(--theme-on-accent)] font-bold shadow-sm'
                : 'text-[var(--theme-text-secondary)] hover:text-emerald-500 hover:bg-[var(--theme-hover)]'
            }`}
          >
            <PlaneLanding className={`w-3 h-3 shrink-0 ${directionFilter === 'Arrival' ? 'text-[var(--theme-on-accent)]' : 'text-emerald-500'}`} aria-hidden="true" />
            <span>Inbound<span className="hidden md:inline"> / Arrivals</span> ({inboundCount})</span>
          </button>
        </div>

        {/* Search & Severity filter & Count summary */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--theme-text-secondary)] pointer-events-none" aria-hidden="true" />
            <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search flight, airline, gate, stand..." aria-label="Search connection alerts" className="w-full px-3 py-1.5 pl-8 pr-8 text-xs rounded-lg border bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)] focus:outline-none focus:ring-1 focus:ring-amber-500" />
            {searchQuery.trim() && (
              <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] transition-colors">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 shrink-0 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] uppercase font-mono mr-1 text-[var(--theme-text-secondary)]">Severity:</span>
            <button
              onClick={() => setFilterSeverity('all')}
              aria-pressed={filterSeverity === 'all'}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                filterSeverity === 'all'
                  ? 'bg-[var(--theme-selected)] text-[var(--theme-text)] font-bold'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              All ({directionScopedAlerts.length})
            </button>
            <button
              onClick={() => setFilterSeverity('critical')}
              aria-pressed={filterSeverity === 'critical'}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                filterSeverity === 'critical'
                  ? 'bg-rose-500/20 text-rose-500 border border-rose-500/40 font-bold'
                  : 'text-[var(--theme-text-secondary)] hover:text-rose-500'
              }`}
            >
              Critical ({criticalCount})
            </button>
            <button
              onClick={() => setFilterSeverity('warning')}
              aria-pressed={filterSeverity === 'warning'}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                filterSeverity === 'warning'
                  ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40 font-bold'
                  : 'text-[var(--theme-text-secondary)] hover:text-amber-500'
              }`}
            >
              Warning ({warningCount})
            </button>
            <button
              onClick={() => setFilterSeverity('info')}
              aria-pressed={filterSeverity === 'info'}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                filterSeverity === 'info'
                  ? 'bg-sky-500/20 text-sky-500 border border-sky-500/40 font-bold'
                  : 'text-[var(--theme-text-secondary)] hover:text-sky-500'
              }`}
            >
              Info ({infoCount})
            </button>
          </div>

          {hasActiveFilters && (
            <button type="button" onClick={clearFilters} className="px-2 py-0.5 text-xs font-semibold rounded transition-colors cursor-pointer text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500">
              Reset filters
            </button>
          )}
          <span className="text-xs font-mono text-[var(--theme-text-secondary)] tabular-nums" aria-live="polite">
            Showing {visibleAlerts.length} of {filteredAlerts.length}
          </span>
        </div>
      </div>
      </div>

      {/* DESKTOP / TABLET Table View */}
      <div className="hidden sm:block overflow-x-auto flex-1 scrollbar-thin max-h-[62vh] overflow-y-auto">
        {filteredAlerts.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--theme-text-secondary)]">
            No alerts match your current filters.{' '}
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters} className="underline text-amber-500 hover:text-amber-400">
                Clear filters
              </button>
            )}
          </div>
        ) : (
        <table
          data-design-id="connection-alerts-table"
          data-design-name="Connection Alerts Table"
          data-design-type="Table"
          data-design-path="DXB OPS → Connections Module → Connection Widget → Connection Alerts Table"
          className="w-full text-left border-collapse min-w-[620px]"
          aria-label="Connection alerts"
        >
          <thead className="sticky top-0 z-10">
            <tr className="border-b text-[11px] uppercase tracking-wider font-semibold font-mono border-[var(--theme-border)] bg-[var(--theme-toolbar)] text-[var(--theme-text-secondary)]">
              <th className="py-2.5 px-2 sm:px-4">Flight</th>
              <th className="py-2.5 px-2 sm:px-4">Alert Type</th>
              <th className="py-2.5 px-2 sm:px-4">Stand &amp; Gate</th>
              <th className="py-2.5 px-2 sm:px-4">Impact / Detail</th>
              <th className="hidden lg:table-cell py-2.5 px-2 sm:px-4">Scheduled (GST)</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs font-sans divide-[var(--theme-border)] text-[var(--theme-text)]">
            {visibleAlerts.map((alert) => {
              const { stand, gate, isRemote } = resolveAlertLocation(alert);
              const severityBorder =
                alert.severity === 'critical'
                  ? 'border-l-4 border-l-rose-500'
                  : alert.severity === 'warning'
                  ? 'border-l-4 border-l-amber-500'
                  : 'border-l-4 border-l-blue-500';

              return (
                <tr key={alert.id} className={`hover:bg-[var(--theme-hover)] transition-colors ${severityBorder}`}>
                  <td className="py-2.5 px-2 sm:px-4 font-mono font-bold text-[var(--theme-text)] whitespace-nowrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-1 py-0.5 rounded text-[9px] font-mono font-bold border leading-none ${
                          alert.direction === 'Arrival'
                            ? 'text-emerald-500 border-emerald-500/40 bg-emerald-500/10'
                            : 'text-sky-500 border-sky-500/40 bg-sky-500/10'
                        }`}
                      >
                        {alert.direction === 'Arrival' ? 'ARR' : 'DEP'}
                      </span>
                      <span>{formatFlightNumber(alert.flightNumber)}</span>
                      <span className="text-[10px] text-[var(--theme-text-secondary)] font-normal">({alert.airline})</span>
                      {afterShiftByFlight.get(normalizeFlightNumber(alert.flightNumber)) && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border border-amber-500/40 bg-amber-500/15 text-amber-500 whitespace-nowrap">
                          {alert.direction === 'Departure' ? 'Departs' : 'Arrives'} after{' '}
                          {afterShiftByFlight.get(normalizeFlightNumber(alert.flightNumber))}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 sm:px-4 whitespace-nowrap">
                    {getAlertBadge(alert)}
                  </td>
                  <td className="py-2.5 px-2 sm:px-4 font-mono whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      {stand && (
                        <span className="px-2 py-0.5 rounded bg-[var(--theme-badge-bg)] text-amber-500 font-bold border border-[var(--theme-border)]">
                          {stand === 'Remote' ? 'Remote Stand' : `Stand ${cleanGateOrStand(stand)}`}
                        </span>
                      )}
                      {gate ? (
                        <span className={`px-2 py-0.5 rounded font-bold border ${
                          gate === 'Remote' || isRemote
                            ? 'bg-amber-500/10 text-amber-500 border-amber-500/40'
                            : 'bg-sky-500/15 text-sky-500 border-sky-500/30'
                        }`}>
                          {gate === 'Remote' ? 'Remote Gate' : `Gate ${cleanGateOrStand(gate)}`}
                        </span>
                      ) : (
                        <span className="text-[var(--theme-text-secondary)] text-[11px] italic">Gate Pending</span>
                      )}

                      {onQuickMap && (stand || gate) && (
                        <button
                          onClick={() => onQuickMap(stand, gate, alert.direction, alert.flightNumber)}
                          title="View Stand/Gate on Apron Map"
                          className="flex items-center gap-1 px-2 py-1 rounded hover:bg-amber-500/10 text-[var(--theme-text-secondary)] hover:text-amber-500 transition-colors border border-[var(--theme-border)] hover:border-amber-500/40"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span className="hidden md:inline text-[10px] font-semibold">Apron Map</span>
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 sm:px-4 text-[var(--theme-text-secondary)] max-w-[420px]">
                    {alert.detail}
                  </td>
                  <td className="hidden lg:table-cell py-2.5 px-3 font-mono text-[var(--theme-text-secondary)] whitespace-nowrap tabular-nums">
                    <div className="flex flex-col gap-1 items-start">
                      <span>{alert.time}</span>
                      {renderCountdownChip(alert.time)}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        )}
      </div>

      {/* MOBILE Card View */}
      <div className="block sm:hidden p-2.5 space-y-2.5 overflow-y-auto flex-1 max-h-[55vh]">
        {filteredAlerts.length === 0 ? (
          <div className="p-6 text-center text-sm text-[var(--theme-text-secondary)]">
            No alerts match your current filters.
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters} className="block mx-auto mt-2 underline text-amber-500 hover:text-amber-400">
                Clear filters
              </button>
            )}
          </div>
        ) : (
        visibleAlerts.map((alert) => {
          const { stand, gate, isRemote } = resolveAlertLocation(alert);
          const severityBorder =
            alert.severity === 'critical'
              ? 'border-l-4 border-l-rose-500'
              : alert.severity === 'warning'
              ? 'border-l-4 border-l-amber-500'
              : 'border-l-4 border-l-blue-500';

          return (
            <div
              key={alert.id}
              className={`rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] shadow-sm ${severityBorder} ${
                fontScale === 'sm'
                  ? 'p-2.5 space-y-1.5'
                  : fontScale === 'lg'
                  ? 'p-4 space-y-3'
                  : 'p-3.5 space-y-2'
              } hover:bg-[var(--theme-hover)]`}
            >
              <div className="flex items-center justify-between">
                <div className={`font-mono text-[var(--theme-text)] bg-[var(--theme-card-secondary)] rounded border border-[var(--theme-border)] flex items-center gap-1.5 font-bold ${
                  fontScale === 'sm'
                    ? 'text-xs px-1.5 py-0.5'
                    : fontScale === 'lg'
                    ? 'text-base font-black px-2.5 py-1'
                    : 'text-sm px-2 py-0.5'
                }`}>
                  <span>{formatFlightNumber(alert.flightNumber)}</span>
                  <span className={`font-normal text-[var(--theme-text-secondary)] ${
                    fontScale === 'sm' ? 'text-[9px]' : fontScale === 'lg' ? 'text-xs' : 'text-[10px]'
                  }`}>({alert.airline})</span>
                </div>
                <div>{getAlertBadge(alert)}</div>
              </div>
              {afterShiftByFlight.get(normalizeFlightNumber(alert.flightNumber)) && (
                <div className="inline-flex px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border border-amber-500/40 bg-amber-500/15 text-amber-500">
                  {alert.direction === 'Departure' ? 'Departs' : 'Arrives'} after{' '}
                  {afterShiftByFlight.get(normalizeFlightNumber(alert.flightNumber))}
                </div>
              )}
              <div className={`text-[var(--theme-text-secondary)] ${
                fontScale === 'sm' ? 'text-[11px]' : fontScale === 'lg' ? 'text-sm font-medium' : 'text-xs'
              }`}>{alert.detail}</div>
              <div className={`flex items-center justify-between font-mono text-[var(--theme-text-secondary)] bg-[var(--theme-card-secondary)] rounded border border-[var(--theme-border)] ${
                fontScale === 'sm' ? 'p-1.5 text-[10px]' : fontScale === 'lg' ? 'p-2.5 text-xs' : 'p-2 text-[11px]'
              }`}>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {stand && (
                    <span className="text-amber-500 font-bold">
                      {stand === 'Remote'
                        ? 'Remote Stand'
                        : fontScale === 'sm'
                        ? cleanGateOrStand(stand)
                        : `Stand ${cleanGateOrStand(stand)}`}
                    </span>
                  )}
                  {stand && gate && <span className="text-[var(--theme-text-secondary)]">·</span>}
                  {gate ? (
                    <span className={gate === 'Remote' || isRemote ? 'text-amber-500 font-semibold' : 'text-sky-500 font-bold'}>
                      {gate === 'Remote'
                        ? 'Remote Gate'
                        : fontScale === 'sm'
                        ? cleanGateOrStand(gate)
                        : `Gate ${cleanGateOrStand(gate)}`}
                    </span>
                  ) : (
                    <span className="text-[var(--theme-text-secondary)] italic">Gate Pending</span>
                  )}
                </div>
                <div className="shrink-0 flex flex-col items-end gap-1">
                  <span>{alert.time}</span>
                  {renderCountdownChip(alert.time)}
                </div>
              </div>
              {onQuickMap && (stand || gate) && (
                <button
                  type="button"
                  onClick={() => onQuickMap(stand, gate, alert.direction, alert.flightNumber)}
                  className="flex items-center gap-1 min-h-[32px] px-2 py-1 rounded text-[10px] font-semibold text-[var(--theme-text-secondary)] hover:text-amber-500 border border-[var(--theme-border)] hover:border-amber-500/40 transition-colors self-start"
                >
                  <MapPin className="w-3 h-3" />
                  Apron Map
                </button>
              )}
            </div>
          );
        })
      )}
      </div>

      {/* Footer Load More */}
      {visibleAlerts.length < filteredAlerts.length && (
        <div className="p-3 border-t border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-center">
          <button
            onClick={() => setDisplayCount((prev) => prev + 50)}
            className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] rounded-lg transition-colors border border-[var(--theme-border)]"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            Show More Alerts ({filteredAlerts.length - visibleAlerts.length} remaining)
          </button>
        </div>
      )}
    </div>
  );
};

export const ConnectionAlertsPanel = React.memo(ConnectionAlertsPanelComponent);

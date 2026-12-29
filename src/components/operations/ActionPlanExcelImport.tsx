/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { DxbRawFlight } from '../../types/flight';
import {
  ACTION_PLAN_FIELDS,
  ActionPlanColumnMap,
  ActionPlanField,
  ActionPlanImportPlan,
  ActionPlanSheet,
  ActionPlanStagingRecord,
  ActionPlanWorkbookReadResult,
} from '../../types/actionPlanImport';
import { normalizeHeaderLabel, readActionPlanWorkbook } from '../../utils/actionPlanWorkbookReader';
import { parseActionPlanSheet } from '../../utils/actionPlanExcelParser';
import { computeImportFingerprint, planActionPlanImport } from '../../utils/actionPlanImportPlanner';
import { ECCOperationsService } from '../../services/eccOperationsService';
import { getCurrentDxbDateString } from '../../utils/flightUtils';

export interface ActionPlanExcelImportProps {
  liveFlights: DxbRawFlight[];
  onImported: (message: string) => void;
  onClose: () => void;
}

type Phase = 'idle' | 'reading' | 'ready' | 'error';

const FIELD_LABELS: Record<ActionPlanField, string> = {
  inboundFlight: 'Inbound flight',
  sta: 'STA',
  etaAta: 'ETA/ATA',
  inboundBayGate: 'Inbound Bay/Gate',
  origin: 'Origin',
  outboundFlight: 'Outbound flight',
  std: 'STD',
  etdCtd: 'ETD/ATD',
  outboundBayGate: 'Outbound Bay/Gate',
  destination: 'Destination',
  classF: 'Pax F',
  classJ: 'Pax J',
  classW: 'Pax W',
  classY: 'Pax Y',
  bags: 'Bags',
  connTime: 'Conn Time',
  statusText: 'Status',
  remarks: 'Remarks',
};

const OUTCOME_STYLES: Record<string, string> = {
  NEW: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  UPDATE: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  DUPLICATE: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  CONFLICT: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  INVALID: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
};

function columnLetter(index: number): string {
  let n = index;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

function columnLabel(sheet: ActionPlanSheet, index: number): string {
  const maxCols = Math.max(...sheet.headerRows.map((r) => r.length), 0);
  for (let c = index; c < maxCols; c++) {
    for (const row of sheet.headerRows) {
      const raw = (row[c] || '').trim();
      if (raw) return `Col ${columnLetter(c)} · ${normalizeHeaderLabel(raw)}`;
    }
  }
  return `Col ${columnLetter(index)}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ActionPlanExcelImport: React.FC<ActionPlanExcelImportProps> = ({
  liveFlights,
  onImported,
  onClose,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [batchMode, setBatchMode] = useState<boolean>(false);
  const [batchStaging, setBatchStaging] = useState<ActionPlanStagingRecord[] | null>(null);
  const [batchPlan, setBatchPlan] = useState<ActionPlanImportPlan | null>(null);
  const [batchFileStatus, setBatchFileStatus] = useState<Array<{ name: string; ok: boolean; message: string }>>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [notice, setNotice] = useState<string>('');
  const [noticeType, setNoticeType] = useState<'info' | 'success' | 'error'>('info');
  const [readResult, setReadResult] = useState<ActionPlanWorkbookReadResult | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');
  const [operatorMapping, setOperatorMapping] = useState<Partial<Record<ActionPlanField, number>>>({});
  const [includeUpdates, setIncludeUpdates] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const dragCounterRef = useRef<number>(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      runIdRef.current++;
    };
  }, []);

  // Prevent the browser from opening a dropped file when it lands outside the drop zone.
  useEffect(() => {
    const prevent = (e: DragEvent) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
        e.preventDefault();
      }
    };
    // Capture phase so we can cancel the browser's default open-file behavior even when a
    // child component stops propagation. Only file drags are affected; internal row drags use
    // text/plain data and are left alone.
    document.addEventListener('dragover', prevent, true);
    document.addEventListener('drop', prevent, true);
    return () => {
      document.removeEventListener('dragover', prevent, true);
      document.removeEventListener('drop', prevent, true);
    };
  }, []);

  const filesFromDataTransfer = (dt: DataTransfer | null): File[] => {
    if (!dt) return [];
    if (dt.files && dt.files.length > 0) return Array.from(dt.files);
    // Safari/Firefox fallback: files may only be exposed via items.
    const out: File[] = [];
    if (dt.items && dt.items.length > 0) {
      for (let i = 0; i < dt.items.length; i++) {
        const item = dt.items[i];
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) out.push(f);
        }
      }
    }
    return out;
  };

  const sheets = readResult?.sheets || [];
  const selectedSheet = useMemo(
    () => sheets.find((s) => s.name === selectedSheetName) || (sheets.length === 1 ? sheets[0] : null),
    [sheets, selectedSheetName]
  );
  const unresolvedFields: ActionPlanField[] = useMemo(() => {
    if (!selectedSheet) return [];
    return selectedSheet.ambiguousFields.filter((f) => operatorMapping[f] === undefined || operatorMapping[f] < 0);
  }, [selectedSheet, operatorMapping]);

  const effectiveColumns: ActionPlanColumnMap | null = useMemo(() => {
    if (!selectedSheet) return null;
    const columns = { ...selectedSheet.columns };
    for (const field of ACTION_PLAN_FIELDS) {
      const picked = operatorMapping[field];
      if (picked !== undefined && picked >= 0) columns[field] = picked;
    }
    return columns;
  }, [selectedSheet, operatorMapping]);

  const operatorMappedFields = useMemo(
    () => ACTION_PLAN_FIELDS.filter((f) => operatorMapping[f] !== undefined && (operatorMapping[f] as number) >= 0),
    [operatorMapping]
  );

  const staging: ActionPlanStagingRecord[] = useMemo(() => {
    if (!selectedSheet || !effectiveColumns || unresolvedFields.length > 0) return [];
    const referenceDate = readResult?.referenceDate || getCurrentDxbDateString();
    const sheetWithMapping: ActionPlanSheet = {
      ...selectedSheet,
      columns: effectiveColumns,
      ambiguousFields: [],
    };
    return parseActionPlanSheet(sheetWithMapping, { referenceDate });
  }, [selectedSheet, effectiveColumns, unresolvedFields.length, readResult, refreshTick]);

  const plan: ActionPlanImportPlan | null = useMemo(() => {
    if (!selectedSheet || !effectiveColumns || unresolvedFields.length > 0) return null;
    return planActionPlanImport(staging, ECCOperationsService.getActionPlans(), {
      liveFlights,
      mode: 'confirmed',
      includeUpdates,
    });
  }, [staging, selectedSheet, effectiveColumns, unresolvedFields.length, liveFlights, includeUpdates, refreshTick]);

  const activePlan = batchMode ? batchPlan : plan;
  const activeStaging = batchMode ? (batchStaging || []) : staging;

  const resetAll = () => {
    runIdRef.current++;
    setFile(null);
    setFiles([]);
    setBatchMode(false);
    setBatchStaging(null);
    setBatchPlan(null);
    setBatchFileStatus([]);
    setPhase('idle');
    setProgress('');
    setError('');
    setNotice('');
    setReadResult(null);
    setSelectedSheetName('');
    setOperatorMapping({});
    setIncludeUpdates(false);
    setBusy(false);
    setDragOver(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleSingleFile = async (picked: File | null) => {
    if (!picked) return;
    setNotice('');
    setError('');
    const runId = ++runIdRef.current;
    setFile(picked);
    setPhase('reading');
    setProgress('Reading workbook…');
    setReadResult(null);
    setSelectedSheetName('');
    setOperatorMapping({});
    setIncludeUpdates(false);
    try {
      const buffer = await picked.arrayBuffer();
      const result = await readActionPlanWorkbook(buffer, picked.name);
      if (runId !== runIdRef.current) return;
      if (result.error) {
        setPhase('error');
        setProgress('');
        setError(result.error);
        return;
      }
      setProgress('Validating…');
      setReadResult(result);
      if (result.sheets.length === 1) {
        setSelectedSheetName(result.sheets[0].name);
      }
      setPhase('ready');
    } catch {
      if (runId !== runIdRef.current) return;
      setPhase('error');
      setError('The workbook could not be read. It may be corrupted or password protected.');
    }
  };

  const handleImport = async () => {
    if (!activePlan || busy) return;
    if (!batchMode && !selectedSheet) return;
    const canImport = activePlan.counts.new > 0 || (includeUpdates && activePlan.counts.updates > 0);
    if (!canImport) {
      setNoticeType('info');
      setNotice('Nothing to import: there are no valid new records' + (activePlan.counts.updates > 0 && !includeUpdates ? ' and updates are not confirmed.' : '.'));
      return;
    }
    const expectedVersion = ECCOperationsService.getActionPlanVersion();
    const expectedFingerprint = computeImportFingerprint(activePlan, expectedVersion);
    setBusy(true);
    setNotice('');
    try {
      const res = await ECCOperationsService.importActionPlanStagedShared(activeStaging, liveFlights, {
        includeUpdates,
        expectedVersion,
        expectedFingerprint,
      });
      if (res.stale) {
        setNoticeType('info');
        setNotice('Shared Action Plan changed. Preview refreshed — review again.');
        setRefreshTick((t) => t + 1);
        return;
      }
      onImported(
        `SAVED AND SYNCHRONIZED: ${res.importedCount} new, ${res.updatedCount} updated, ${res.skippedCount} skipped (Version ${res.actionPlanVersion}).`
      );
      onClose();
    } catch (err: any) {
      const msg = String(err?.message || '');
      setNoticeType('error');
      setNotice(msg.includes('ACTION PLAN SAVE FAILED') ? 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED' : `ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED (${msg})`);
    } finally {
      setBusy(false);
    }
  };

  const handleFiles = async (picked: File[]) => {
    if (!picked || picked.length === 0) return;
    setNotice('');
    setError('');
    if (picked.length === 1) {
      setBatchMode(false);
      setBatchStaging(null);
      setBatchPlan(null);
      setBatchFileStatus([]);
      setFiles([]);
      await handleSingleFile(picked[0]);
      return;
    }
    // Batch mode: read every workbook and aggregate its best sheet.
    setBatchMode(true);
    setFile(null);
    setReadResult(null);
    setSelectedSheetName('');
    setOperatorMapping({});
    setIncludeUpdates(false);
    setFiles(picked);
    setPhase('reading');
    setProgress('Reading workbooks…');
    const runId = ++runIdRef.current;
    const allStaging: ActionPlanStagingRecord[] = [];
    const collectedErrors: string[] = [];
    const collectedWarnings: string[] = [];
    const fileStatus: Array<{ name: string; ok: boolean; message: string }> = [];
    for (const f of picked) {
      if (runId !== runIdRef.current) return;
      setProgress(`Reading ${f.name}…`);
      try {
        const buffer = await f.arrayBuffer();
        const result = await readActionPlanWorkbook(buffer, f.name);
        if (result.error) {
          collectedErrors.push(`${f.name}: ${result.error}`);
          fileStatus.push({ name: f.name, ok: false, message: result.error });
          continue;
        }
        const sheet = result.sheets && result.sheets.length > 0 ? result.sheets[0] : null;
        if (!sheet) {
          const msg = 'No Action Plan sheet found.';
          collectedErrors.push(`${f.name}: ${msg}`);
          fileStatus.push({ name: f.name, ok: false, message: msg });
          continue;
        }
        const staging = parseActionPlanSheet(
          { ...sheet, columns: sheet.columns, ambiguousFields: [] },
          { referenceDate: result.referenceDate || getCurrentDxbDateString() }
        );
        for (const s of staging) {
          s.sheetName = `${f.name} · ${s.sheetName}`;
        }
        allStaging.push(...staging);
        if (result.warnings && result.warnings.length > 0) {
          collectedWarnings.push(...result.warnings.map((w) => `${f.name}: ${w}`));
        }
        fileStatus.push({ name: f.name, ok: true, message: `${staging.length} record${staging.length === 1 ? '' : 's'} read` });
      } catch {
        collectedErrors.push(`${f.name}: could not be read.`);
        fileStatus.push({ name: f.name, ok: false, message: 'Could not be read.' });
      }
    }
    if (runId !== runIdRef.current) return;
    if (allStaging.length === 0) {
      setBatchFileStatus(fileStatus);
      setPhase('error');
      setError(collectedErrors.join(' ') || 'No readable Action Plan sheets found.');
      return;
    }
    const plan = planActionPlanImport(allStaging, ECCOperationsService.getActionPlans(), {
      liveFlights,
      mode: 'confirmed',
      includeUpdates: false,
    });
    setBatchFileStatus(fileStatus);
    setBatchStaging(allStaging);
    setBatchPlan(plan);
    setPhase('ready');
    if (collectedErrors.length > 0 || collectedWarnings.length > 0) {
      setNoticeType(collectedErrors.length > 0 ? 'error' : 'info');
      setNotice([...collectedErrors, ...collectedWarnings].join(' '));
    }
  };

  const openPicker = () => inputRef.current?.click();

  const phaseLabel =
    phase === 'reading'
      ? progress || 'Reading workbook…'
      : phase === 'ready' && activePlan && (batchMode || unresolvedFields.length === 0)
      ? batchMode
        ? `Validated: ${activePlan.counts.total} record${activePlan.counts.total === 1 ? '' : 's'} from ${files.length} file${files.length === 1 ? '' : 's'}.`
        : `Validated: ${activePlan.counts.total} record${activePlan.counts.total === 1 ? '' : 's'} detected.`
      : '';

  const mappingColumnOptions = selectedSheet
    ? Array.from({ length: Math.max(...selectedSheet.headerRows.map((r) => r.length), 0) }, (_, i) => i)
    : [];

  return (
    <div className="p-6 space-y-4 overflow-y-auto text-xs font-mono flex-1">
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xlsm"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          void handleFiles(picked);
        }}
      />

      <div
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragCounterRef.current += 1;
          setDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
          if (dragCounterRef.current === 0) setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragCounterRef.current = 0;
          setDragOver(false);
          const picked = filesFromDataTransfer(e.dataTransfer);
          if (picked.length === 0) return;
          void handleFiles(picked);
        }}
        className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
          dragOver
            ? 'border-amber-400 bg-amber-500/10'
            : 'border-[var(--theme-border)] bg-[var(--theme-card)]/80'
        }`}
      >
        <div className="flex flex-col items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-300">
            <Upload className="w-4 h-4" />
          </div>
          <div className="text-[var(--theme-text)] font-bold">Drag &amp; Drop Excel File</div>
          <div className="text-[var(--theme-text-secondary)] text-[11px]">
            .xlsx and .xlsm only (legacy .xls must be saved as .xlsx). Macros never run.
          </div>
          <button
            type="button"
            onClick={openPicker}
            disabled={phase === 'reading'}
            className="mt-1 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-black transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--theme-on-warning)]" />
            <span>Browse Files</span>
          </button>
        </div>
      </div>

      {(file || batchMode) && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)]">
          <div className="flex items-center gap-2 min-w-0">
            <FileSpreadsheet className="w-4 h-4 text-amber-300 shrink-0" />
            <div className="min-w-0">
              {batchMode ? (
                <div className="text-[var(--theme-text)] font-bold truncate">
                  {files.length} Excel file{files.length === 1 ? '' : 's'} selected
                </div>
              ) : (
                <div className="text-[var(--theme-text)] font-bold truncate">{file?.name}</div>
              )}
              <div className="text-[10px] text-[var(--theme-text-secondary)]">
                {batchMode
                  ? `${files.map((f) => f.name).join(', ')}`
                  : file ? formatSize(file.size) : ''}
                {phaseLabel ? ` · ${phaseLabel}` : ''}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openPicker}
              disabled={phase === 'reading' || busy}
              className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-sky-300 border border-[var(--theme-border)] font-bold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Replace File</span>
            </button>
            <button
              type="button"
              onClick={resetAll}
              disabled={phase === 'reading' || busy}
              className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] font-bold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>
      )}

      {batchMode && batchFileStatus.length > 0 && (
        <div className="p-3 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-1.5">
          <div className="text-amber-300 font-bold uppercase text-[11px]">File processing status</div>
          <ul className="space-y-1 max-h-40 overflow-y-auto">
            {batchFileStatus.map((s, i) => (
              <li key={i} className="flex items-center gap-2 text-[11px]">
                <span className={`w-2 h-2 rounded-full shrink-0 ${s.ok ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                <span className="text-[var(--theme-text)] font-bold truncate min-w-0 flex-1">{s.name}</span>
                <span className={`text-[10px] shrink-0 ${s.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{s.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="font-bold break-words">{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={`p-3 rounded-xl border flex items-start gap-2 ${
            noticeType === 'error'
              ? 'bg-rose-500/10 border-rose-500/40 text-rose-300'
              : noticeType === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-sky-500/10 border-sky-500/40 text-sky-300'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="font-bold break-words">{notice}</span>
        </div>
      )}

      {phase === 'reading' && (
        <div className="p-3 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] text-sky-300 flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span>{progress || 'Reading workbook…'}</span>
        </div>
      )}

      {phase === 'ready' && !batchMode && sheets.length > 1 && (
        <div className="p-3 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-2">
          <div className="text-amber-300 font-bold uppercase text-[11px]">
            Choose the Action Plan worksheet ({sheets.length} candidates)
          </div>
          <div className="flex flex-wrap gap-2">
            {sheets.map((sheet) => (
              <button
                key={sheet.name}
                type="button"
                onClick={() => {
                  setSelectedSheetName(sheet.name);
                  setOperatorMapping({});
                }}
                className={`px-3 py-1.5 rounded-lg border font-bold transition-colors cursor-pointer ${
                  selectedSheet?.name === sheet.name
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                    : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                {sheet.name} · {sheet.rows.length} rows
              </button>
            ))}
          </div>
        </div>
      )}

      {phase === 'ready' && !batchMode && selectedSheet && unresolvedFields.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2">
          <div className="text-amber-300 font-bold flex items-center gap-1.5 uppercase text-[11px]">
            <AlertTriangle className="w-3.5 h-3.5" />
            Column mapping needs your choice before preview
          </div>
          <p className="text-[11px] text-[var(--theme-text-secondary)]">
            These fields could not be mapped without guessing. Pick the column for each field on sheet
            "{selectedSheet.name}".
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {unresolvedFields.map((field) => (
              <label key={field} className="flex flex-col gap-1 text-[11px]">
                <span className="text-[var(--theme-text)] font-bold">{FIELD_LABELS[field]}</span>
                <select
                  value={operatorMapping[field] !== undefined ? String(operatorMapping[field]) : ''}
                  onChange={(e) => {
                    const value = e.target.value;
                    setOperatorMapping((prev) => ({ ...prev, [field]: value === '' ? -1 : parseInt(value, 10) }));
                  }}
                  className="px-2 py-1.5 rounded-lg bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text)] outline-none focus:border-amber-400"
                >
                  <option value="">Select column…</option>
                  {mappingColumnOptions.map((col) => (
                    <option key={col} value={col}>
                      {columnLabel(selectedSheet, col)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}

      {phase === 'ready' && ((batchMode && batchPlan) || (!batchMode && selectedSheet && unresolvedFields.length === 0 && plan)) && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {!batchMode && operatorMappedFields.length > 0 && (
              <span className="px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[10px]">
                Mapped by operator: {operatorMappedFields.map((f) => `${FIELD_LABELS[f]} → ${columnLetter(effectiveColumns ? effectiveColumns[f] : 0)}`).join(', ')}
              </span>
            )}
            <span className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] text-[10px]">
              {batchMode ? `Files: ${files.length}` : `Sheet: ${selectedSheet?.name}`}
            </span>
            {!batchMode && readResult?.referenceDate && (
              <span className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] text-[10px]">
                Operational date base: {readResult.referenceDate}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
            <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
              <span className="block text-[10px] text-[var(--theme-text-secondary)]">Total</span>
              <strong className="text-sm text-[var(--theme-text)]">{activePlan!.counts.total}</strong>
            </div>
            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
              <span className="block text-[10px] text-emerald-300">Valid (new)</span>
              <strong className="text-sm text-emerald-300">{activePlan!.counts.new}</strong>
            </div>
            <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30">
              <span className="block text-[10px] text-amber-300">Updates</span>
              <strong className="text-sm text-amber-300">{activePlan!.counts.updates}</strong>
            </div>
            <div className="p-2 rounded-lg bg-sky-500/10 border border-sky-500/30">
              <span className="block text-[10px] text-sky-300">Duplicate</span>
              <strong className="text-sm text-sky-300">{activePlan!.counts.duplicates}</strong>
            </div>
            <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30">
              <span className="block text-[10px] text-rose-300">Conflicts</span>
              <strong className="text-sm text-rose-300">{activePlan!.counts.conflicts}</strong>
            </div>
            <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30">
              <span className="block text-[10px] text-rose-300">Invalid</span>
              <strong className="text-sm text-rose-300">{activePlan!.counts.invalid}</strong>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[var(--theme-border)]">
            <table className="w-full text-left text-[10.5px]">
              <thead className="bg-[var(--theme-toolbar)] text-[var(--theme-text-secondary)]">
                <tr>
                  <th className="px-2 py-1.5 font-bold">Sheet</th>
                  <th className="px-2 py-1.5 font-bold">Row</th>
                  <th className="px-2 py-1.5 font-bold">Inbound</th>
                  <th className="px-2 py-1.5 font-bold">Outbound</th>
                  <th className="px-2 py-1.5 font-bold">Dest</th>
                  <th className="px-2 py-1.5 font-bold">Gates (in → out)</th>
                  <th className="px-2 py-1.5 font-bold">Conn</th>
                  <th className="px-2 py-1.5 font-bold">Pax F/J/W/Y</th>
                  <th className="px-2 py-1.5 font-bold">Status</th>
                  <th className="px-2 py-1.5 font-bold">Outcome</th>
                  <th className="px-2 py-1.5 font-bold">Reasons</th>
                </tr>
              </thead>
              <tbody>
                {activePlan!.items.map((item, idx) => {
                  const r = item.staging.record;
                  return (
                    <tr key={idx} className="border-t border-[var(--theme-border)] align-top">
                      <td className="px-2 py-1.5 text-[var(--theme-text-secondary)] whitespace-nowrap">{item.staging.sheetName}</td>
                      <td className="px-2 py-1.5 text-[var(--theme-text-secondary)]">{item.staging.rowNumber}</td>
                      <td className="px-2 py-1.5 text-[var(--theme-text)] font-bold whitespace-nowrap">{r.inboundFlight || '—'}</td>
                      <td className="px-2 py-1.5 text-[var(--theme-text)] font-bold whitespace-nowrap">{r.outboundFlight || '—'}</td>
                      <td className="px-2 py-1.5 text-[var(--theme-text)]">{r.destination || '—'}</td>
                      <td className="px-2 py-1.5 text-[var(--theme-text)] whitespace-nowrap">{r.inboundBayGate || '—'} → {r.outboundBayGate || '—'}</td>
                      <td className="px-2 py-1.5 text-[var(--theme-text)]">{r.connTime || '—'}</td>
                      <td className="px-2 py-1.5 text-[var(--theme-text)] whitespace-nowrap">
                        {(r.classF ?? 0)}/{(r.classJ ?? 0)}/{(r.classW ?? 0)}/{(r.classY ?? 0)} = {r.paxCount ?? 0}
                      </td>
                      <td className="px-2 py-1.5 text-[var(--theme-text)] whitespace-nowrap">{r.statusText || '—'}</td>
                      <td className="px-2 py-1.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${OUTCOME_STYLES[item.outcome] || ''}`}
                          title={item.staging.formatLabel}
                        >
                          {item.outcome}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-[var(--theme-text-secondary)] min-w-[180px]">
                        {item.changedFields.length > 0 && (
                          <span className="block text-amber-300">Changed: {item.changedFields.join(', ')}</span>
                        )}
                        {item.reasons.map((reason, i) => (
                          <span key={i} className="block">{reason}</span>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <label className="flex items-start gap-2 p-3 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] cursor-pointer">
            <input
              type="checkbox"
              checked={includeUpdates}
              onChange={(e) => setIncludeUpdates(e.target.checked)}
              className="mt-0.5 accent-amber-500"
            />
            <span className="text-[11px] text-[var(--theme-text)]">
              <strong>Update existing records</strong>
              <span className="block text-[var(--theme-text-secondary)]">
                Applies {activePlan!.counts.updates} changed existing record{activePlan!.counts.updates === 1 ? '' : 's'}. Without this, only new
                records are imported. Conflicting updates (live gate or completed record) stay blocked.
              </span>
            </span>
          </label>

          {readResult && readResult.warnings.length > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px]">
              {readResult.warnings.map((w, i) => (
                <span key={i} className="block">{w}</span>
              ))}
            </div>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
        {phase === 'ready' && activePlan && (batchMode || unresolvedFields.length === 0) && activePlan!.counts.total > 0 && (
          <span className="mr-auto text-[10px] text-[var(--theme-text-secondary)] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Nothing is saved until you press Import Valid.
          </span>
        )}
        <button
          type="button"
          onClick={resetAll}
          disabled={phase === 'reading' || busy || (!file && phase === 'idle')}
          className="px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] font-bold hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] font-bold hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleImport}
          disabled={
            busy ||
            phase !== 'ready' ||
            !activePlan ||
            (!batchMode && unresolvedFields.length > 0) ||
            (activePlan!.counts.new === 0 && !(includeUpdates && activePlan!.counts.updates > 0))
          }
          className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-black transition-colors shadow-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--theme-on-warning)]" />
          <span>{busy ? 'Importing…' : 'Import Valid'}</span>
        </button>
      </div>
    </div>
  );
};

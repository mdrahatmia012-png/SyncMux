import React, {useState} from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Download,
  FolderCheck,
  Layers,
  Loader2,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {ExportMode, ExportResult, OffsetPreset, RecordingItem} from '../types/sync';
import {buildSyncedFileName, formatBytes, formatOffsetMs} from '../utils/formatters';

interface OffsetDeckProps {
  recording: RecordingItem | null;
  totalQueueCount: number;
  offsetMs: number;
  onChangeOffset: (nextMs: number) => void;
  exportMode: ExportMode;
  onChangeExportMode: (mode: ExportMode) => void;
  presets: OffsetPreset[];
  onApplyPreset: (preset: OffsetPreset) => void;
  onSavePreset: (label: string, deviceOrGame: string) => void;
  onExportCurrent: () => void;
  onBatchExportAll: () => void;
  isExporting: boolean;
  exportProgress: number;
  exportStatus: string;
  batchLabel: string | null;
  exportError: string | null;
  lastExport: ExportResult | null;
  hasWritableFolder: boolean;
  onSaveLastExportToFolder: () => void;
}

const NUDGE_STEPS = [-100, -25, -10, 0, 10, 25, 100];

export const OffsetDeck: React.FC<OffsetDeckProps> = ({
  recording,
  totalQueueCount,
  offsetMs,
  onChangeOffset,
  exportMode,
  onChangeExportMode,
  presets,
  onApplyPreset,
  onSavePreset,
  onExportCurrent,
  onBatchExportAll,
  isExporting,
  exportProgress,
  exportStatus,
  batchLabel,
  exportError,
  lastExport,
  hasWritableFolder,
  onSaveLastExportToFolder,
}) => {
  const [showPresetForm, setShowPresetForm] = useState(false);
  const [presetLabel, setPresetLabel] = useState('');
  const [presetGame, setPresetGame] = useState('');

  const directionSummary =
    offsetMs > 0
      ? `Delays audio by ${offsetMs} ms to fix audio playing ahead of video.`
      : offsetMs < 0
        ? `Advances audio by ${Math.abs(offsetMs)} ms to fix audio lagging behind video.`
        : 'Audio and video timestamps remain unchanged (0 ms shift).';

  const outputPreviewName = recording
    ? buildSyncedFileName(recording.name, offsetMs, false)
    : 'Recording_synced_+220ms.mp4';

  const handleSavePresetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetLabel.trim();
    if (!trimmed) return;
    onSavePreset(trimmed, presetGame.trim() || 'Android Screen Recorder');
    setPresetLabel('');
    setPresetGame('');
    setShowPresetForm(false);
  };

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#101620] divide-y divide-white/[0.08]">
      {/* 1. Millisecond Calibration */}
      <div className="p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Audio Timing Offset
            </h3>
            <p className="text-xs text-slate-400">{directionSummary}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center rounded-lg border border-white/10 bg-[#0B0F14] px-3 py-1.5 min-h-[44px]">
              <input
                type="number"
                min={-2000}
                max={2000}
                step={5}
                value={offsetMs}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  if (!Number.isNaN(parsed)) {
                    onChangeOffset(Math.max(-2000, Math.min(2000, parsed)));
                  }
                }}
                aria-label="Audio offset in milliseconds"
                className="w-20 bg-transparent text-right font-mono text-base font-semibold tabular-nums text-white focus:outline-none"
              />
              <span className="ml-1.5 font-mono text-xs text-slate-400">ms</span>
            </div>
          </div>
        </div>

        {/* Range Slider */}
        <div className="space-y-2">
          <input
            type="range"
            min={-2000}
            max={2000}
            step={5}
            value={Math.max(-2000, Math.min(2000, offsetMs))}
            onChange={(e) => onChangeOffset(parseInt(e.target.value, 10))}
            aria-label="Audio timing offset slider"
            className="sync-slider w-full"
          />
          <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500">
            <span>-2000 ms (Audio Earlier)</span>
            <span>0 ms</span>
            <span>+2000 ms (Delay Audio)</span>
          </div>
        </div>

        {/* Tactile Nudge Buttons */}
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
          {NUDGE_STEPS.map((step) => {
            const isReset = step === 0;
            return (
              <button
                key={step}
                type="button"
                onClick={() =>
                  isReset
                    ? onChangeOffset(0)
                    : onChangeOffset(Math.max(-2000, Math.min(2000, offsetMs + step)))
                }
                className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-2 min-h-[44px] font-mono text-xs font-medium tabular-nums transition-colors active:scale-[0.98] whitespace-nowrap ${
                  isReset
                    ? 'border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/[0.1]'
                    : 'border-white/10 bg-[#0B0F14] text-slate-300 hover:border-blue-500/40 hover:text-white'
                }`}
              >
                {isReset ? (
                  <>
                    <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>0</span>
                  </>
                ) : (
                  <span>{step > 0 ? `+${step}` : step}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Quick Presets */}
      <div className="p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-300">Saved Calibration Presets</span>
          <button
            type="button"
            onClick={() => setShowPresetForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-blue-400 transition-colors hover:bg-blue-500/10"
          >
            <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{showPresetForm ? 'Cancel' : 'Save Current Offset'}</span>
          </button>
        </div>

        {showPresetForm && (
          <form
            onSubmit={handleSavePresetSubmit}
            className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-lg border border-white/10 bg-[#0B0F14] p-3"
          >
            <input
              type="text"
              required
              value={presetLabel}
              onChange={(e) => setPresetLabel(e.target.value)}
              placeholder="Preset name (e.g. BGMI 90fps)"
              className="rounded-md border border-white/10 bg-[#101620] px-3 py-2 min-h-[40px] text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <input
              type="text"
              value={presetGame}
              onChange={(e) => setPresetGame(e.target.value)}
              placeholder="Device / app note (optional)"
              className="rounded-md border border-white/10 bg-[#101620] px-3 py-2 min-h-[40px] text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md bg-blue-600 px-3 py-2 min-h-[40px] text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              Save ({formatOffsetMs(offsetMs)})
            </button>
          </form>
        )}

        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => {
            const isSelected = preset.offsetMs === offsetMs && preset.mode === exportMode;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 min-h-[40px] text-xs transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'border-blue-500/60 bg-blue-500/15 text-blue-100'
                    : 'border-white/10 bg-[#0B0F14] text-slate-300 hover:border-white/20 hover:text-white'
                }`}
              >
                <span className="font-medium">{preset.label}</span>
                <span className="font-mono tabular-nums text-blue-400">
                  {formatOffsetMs(preset.offsetMs)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Lossless Export Mode & Action */}
      <div className="p-4 md:p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onChangeExportMode('stream-copy')}
            className={`flex flex-col items-start rounded-lg border p-3.5 text-left transition-colors min-h-[44px] ${
              exportMode === 'stream-copy'
                ? 'border-blue-500/60 bg-blue-500/10'
                : 'border-white/10 bg-[#0B0F14] hover:border-white/20'
            }`}
          >
            <span className="text-xs font-semibold text-slate-100">
              Pure Stream Copy (Default)
            </span>
            <span className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Zero-copy MP4 metadata remuxing (1 GB+ friendly) or bit-for-bit stream copy. Zero quality loss and finishes in under a second.
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChangeExportMode('audio-pad')}
            className={`flex flex-col items-start rounded-lg border p-3.5 text-left transition-colors min-h-[44px] ${
              exportMode === 'audio-pad'
                ? 'border-blue-500/60 bg-blue-500/10'
                : 'border-white/10 bg-[#0B0F14] hover:border-white/20'
            }`}
          >
            <span className="text-xs font-semibold text-slate-100">
              Video Copy + Baked Audio Pad
            </span>
            <span className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Keeps video 100% lossless (-c:v copy) while padding audio silence for strict gallery players.
            </span>
          </button>
        </div>

        {/* Non-destructive output preview */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span className="flex items-center gap-1.5 min-w-0">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span className="truncate">
              New copy: <strong className="font-mono font-medium text-slate-200">{outputPreviewName}</strong>
            </span>
          </span>
          <span className="text-slate-500 shrink-0">Original file untouched</span>
        </div>

        {/* Progress Bar */}
        {isExporting && (
          <div className="space-y-2 rounded-lg border border-blue-500/30 bg-blue-500/10 p-3">
            <div className="flex items-center justify-between text-xs text-blue-100">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span>{batchLabel ? `${batchLabel} · ${exportStatus}` : exportStatus}</span>
              </span>
              <span className="font-mono tabular-nums">
                {Math.round(exportProgress * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0B0F14]">
              <div
                className="h-full bg-blue-500 transition-[width] duration-150"
                style={{width: `${Math.max(4, Math.round(exportProgress * 100))}%`}}
              />
            </div>
          </div>
        )}

        {/* Error banner */}
        {exportError && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
          >
            {exportError}
          </div>
        )}

        {/* Completed export bar */}
        {lastExport && !isExporting && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span className="truncate">{lastExport.outputName}</span>
              </div>
              <p className="text-[11px] text-emerald-300/80 tabular-nums">
                {formatBytes(lastExport.sizeBytes)} · {formatOffsetMs(lastExport.offsetMs)} ·{' '}
                {(lastExport.elapsedMs / 1000).toFixed(1)}s
                {lastExport.savedToFolder ? ' · Saved in folder' : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {hasWritableFolder && !lastExport.savedToFolder && (
                <button
                  type="button"
                  onClick={onSaveLastExportToFolder}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-2 min-h-[40px] text-xs font-medium text-emerald-100 transition-colors hover:bg-emerald-500/30 whitespace-nowrap"
                >
                  <FolderCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Save to Folder</span>
                </button>
              )}
              <a
                href={lastExport.downloadUrl}
                download={lastExport.outputName}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 min-h-[40px] text-xs font-medium text-white transition-colors hover:bg-emerald-500 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Download Copy</span>
              </a>
            </div>
          </div>
        )}

        {/* Primary Export Buttons */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!recording || isExporting}
            onClick={onExportCurrent}
            className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 min-h-[48px] text-sm font-semibold text-white transition-colors hover:bg-blue-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {isExporting ? 'Creating Lossless Copy...' : 'Create Lossless Synced Copy'}
            </span>
          </button>

          {totalQueueCount > 1 && (
            <button
              type="button"
              disabled={isExporting}
              onClick={onBatchExportAll}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-4 py-3 min-h-[48px] text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Sync All ({totalQueueCount})</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

import React, {useEffect, useState} from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Download,
  FolderCheck,
  Layers,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  VolumeX,
} from 'lucide-react';
import {ExportMode, ExportResult, OffsetPreset, RecordingItem, SilenceRange} from '../types/sync';
import {
  buildSyncedFileName,
  formatBytes,
  formatOffsetMs,
  formatTimecode,
} from '../utils/formatters';

interface OffsetDeckProps {
  recording: RecordingItem | null;
  totalQueueCount: number;
  currentTimeSec: number;
  offsetMs: number;
  onChangeOffset: (nextMs: number) => void;
  silenceRanges: SilenceRange[];
  onAddSilenceRange: (startSec: number, endSec: number) => void;
  onRemoveSilenceRange: (id: string) => void;
  onClearSilenceRanges: () => void;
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
  currentTimeSec,
  offsetMs,
  onChangeOffset,
  silenceRanges,
  onAddSilenceRange,
  onRemoveSilenceRange,
  onClearSilenceRanges,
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
  const [sliderRange, setSliderRange] = useState(() =>
    Math.max(2000, Math.ceil(Math.abs(offsetMs) / 1000) * 1000),
  );

  const [muteStart, setMuteStart] = useState<string>('0.00');
  const [muteEnd, setMuteEnd] = useState<string>('2.00');
  const [muteError, setMuteError] = useState<string | null>(null);

  useEffect(() => {
    if (Math.abs(offsetMs) > sliderRange) {
      setSliderRange(Math.ceil(Math.abs(offsetMs) / 1000) * 1000);
    }
  }, [offsetMs, sliderRange]);

  const directionSummary =
    offsetMs > 0
      ? `Sound plays ${offsetMs} ms later so it matches the video.`
      : offsetMs < 0
        ? `Sound plays ${Math.abs(offsetMs)} ms earlier so it matches the video.`
        : 'Sound and video start at the exact same moment.';

  const outputPreviewName = recording
    ? buildSyncedFileName(recording.name, offsetMs, false, silenceRanges.length)
    : 'MyVideo_synced_+220ms.mp4';

  const handleSavePresetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetLabel.trim();
    if (!trimmed) return;
    onSavePreset(trimmed, presetGame.trim() || 'My Device');
    setPresetLabel('');
    setPresetGame('');
    setShowPresetForm(false);
  };

  const handleAddMute = (e: React.FormEvent) => {
    e.preventDefault();
    const s = parseFloat(muteStart);
    const en = parseFloat(muteEnd);
    const maxDur = recording?.durationSec || Infinity;
    if (!Number.isFinite(s) || !Number.isFinite(en) || s < 0 || en <= s) {
      setMuteError('End time must be after start time.');
      return;
    }
    if (s >= maxDur) {
      setMuteError('Start time is past the end of this video.');
      return;
    }
    setMuteError(null);
    onAddSilenceRange(s, Math.min(en, maxDur));
  };

  const totalMutedSec = silenceRanges.reduce((sum, r) => sum + Math.max(0, r.endSec - r.startSec), 0);

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#101620] divide-y divide-white/[0.08]">
      {/* 1. Audio Timing Offset */}
      <div className="p-4 md:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-white">
              1. Match Sound Timing
            </h3>
            <p className="text-xs text-slate-400">{directionSummary}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center rounded-xl border border-white/10 bg-[#090D12] px-3 py-1.5 min-h-[44px]">
              <input
                type="number"
                step={5}
                value={offsetMs}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  if (!Number.isNaN(parsed)) {
                    onChangeOffset(parsed);
                  }
                }}
                aria-label="Audio delay in milliseconds"
                className="w-24 bg-transparent text-right font-mono text-base font-semibold tabular-nums text-white focus:outline-none"
              />
              <span className="ml-1.5 font-mono text-xs text-slate-400">ms</span>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <input
            type="range"
            min={-sliderRange}
            max={sliderRange}
            step={5}
            value={offsetMs}
            onChange={(e) => onChangeOffset(parseInt(e.target.value, 10))}
            aria-label="Audio timing slider"
            className="sync-slider w-full"
          />
          <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500">
            <span>-{sliderRange} ms (Earlier)</span>
            <span>0 ms</span>
            <span>+{sliderRange} ms (Later)</span>
          </div>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
          {NUDGE_STEPS.map((step) => {
            const isReset = step === 0;
            return (
              <button
                key={step}
                type="button"
                onClick={() => {
                  if (isReset) {
                    onChangeOffset(0);
                    setSliderRange(2000);
                  } else {
                    onChangeOffset(offsetMs + step);
                  }
                }}
                className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-2 min-h-[44px] font-mono text-xs font-medium tabular-nums transition-colors active:scale-[0.98] whitespace-nowrap ${
                  isReset
                    ? 'border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/[0.1]'
                    : 'border-white/10 bg-[#090D12] text-slate-300 hover:border-blue-500/40 hover:text-white'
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

      {/* 2. Cut Sound to Silence */}
      <div className="p-4 md:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 font-display text-base font-semibold text-white">
              <VolumeX className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>2. Mute Selected Parts (Optional)</span>
            </h3>
            <p className="text-xs text-slate-400">
              Silence any section you choose (notifications, background noise, private talk) while keeping the video untouched and in sync.
            </p>
          </div>
          {silenceRanges.length > 0 && (
            <button
              type="button"
              onClick={onClearSilenceRanges}
              className="text-xs font-medium text-slate-400 hover:text-slate-200 min-h-[36px] px-2"
            >
              Clear All ({totalMutedSec.toFixed(1)}s)
            </button>
          )}
        </div>

        <form onSubmit={handleAddMute} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#090D12] px-3 min-h-[44px]">
            <label htmlFor="mute-start-input" className="text-[11px] text-slate-400 whitespace-nowrap">
              Start (sec)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="mute-start-input"
                type="number"
                min={0}
                step={0.1}
                value={muteStart}
                onChange={(e) => setMuteStart(e.target.value)}
                className="w-16 bg-transparent text-right font-mono text-sm tabular-nums text-white focus:outline-none"
              />
              <button
                type="button"
                disabled={!recording}
                onClick={() => {
                  const val = Math.max(0, currentTimeSec);
                  setMuteStart(val.toFixed(2));
                  if (parseFloat(muteEnd) <= val) {
                    setMuteEnd((val + 2).toFixed(2));
                  }
                }}
                className="rounded-md bg-white/[0.06] px-2 py-1 text-[11px] font-medium text-blue-300 hover:bg-white/[0.1] disabled:opacity-40 whitespace-nowrap"
              >
                Use Now
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#090D12] px-3 min-h-[44px]">
            <label htmlFor="mute-end-input" className="text-[11px] text-slate-400 whitespace-nowrap">
              End (sec)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="mute-end-input"
                type="number"
                min={0.1}
                step={0.1}
                value={muteEnd}
                onChange={(e) => setMuteEnd(e.target.value)}
                className="w-16 bg-transparent text-right font-mono text-sm tabular-nums text-white focus:outline-none"
              />
              <button
                type="button"
                disabled={!recording}
                onClick={() => setMuteEnd(Math.max(0.1, currentTimeSec).toFixed(2))}
                className="rounded-md bg-white/[0.06] px-2 py-1 text-[11px] font-medium text-blue-300 hover:bg-white/[0.1] disabled:opacity-40 whitespace-nowrap"
              >
                Use Now
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={!recording}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/25 disabled:opacity-40 whitespace-nowrap"
          >
            <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Mute Part</span>
          </button>
        </form>

        {muteError && <p className="text-xs text-rose-300">{muteError}</p>}

        {silenceRanges.length > 0 && (
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#090D12]">
            {silenceRanges.map((range, idx) => (
              <div
                key={range.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0 font-mono tabular-nums text-slate-200">
                  <span className="text-rose-400">#{idx + 1}</span>
                  <span>
                    {formatTimecode(range.startSec)} → {formatTimecode(range.endSec)}
                  </span>
                  <span className="text-slate-500">
                    ({(range.endSec - range.startSec).toFixed(2)}s muted)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveSilenceRange(range.id)}
                  aria-label={`Remove muted part ${idx + 1}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-white/[0.06] hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Quick Saved Presets */}
      <div className="p-4 md:p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-300">Saved Sound Sync Presets</span>
          <button
            type="button"
            onClick={() => setShowPresetForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-blue-400 transition-colors hover:bg-blue-500/10"
          >
            <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{showPresetForm ? 'Cancel' : 'Save Current'}</span>
          </button>
        </div>

        {showPresetForm && (
          <form
            onSubmit={handleSavePresetSubmit}
            className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-white/10 bg-[#090D12] p-3"
          >
            <input
              type="text"
              required
              value={presetLabel}
              onChange={(e) => setPresetLabel(e.target.value)}
              placeholder="Name (e.g. My Phone Games)"
              className="rounded-lg border border-white/10 bg-[#101620] px-3 py-2 min-h-[40px] text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <input
              type="text"
              value={presetGame}
              onChange={(e) => setPresetGame(e.target.value)}
              placeholder="Short note (optional)"
              className="rounded-lg border border-white/10 bg-[#101620] px-3 py-2 min-h-[40px] text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-3 py-2 min-h-[40px] text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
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
                    : 'border-white/10 bg-[#090D12] text-slate-300 hover:border-white/20 hover:text-white'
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

      {/* 4. Save Lossless Copy */}
      <div className="p-4 md:p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold text-white">
            3. Save New Copy
          </h3>
          <p className="text-xs text-slate-400">
            Video quality stays 100% original. Choose Instant for speed, or Full Compatibility for older phone gallery apps.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onChangeExportMode('stream-copy')}
            className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors min-h-[44px] ${
              exportMode === 'stream-copy'
                ? 'border-blue-500/60 bg-blue-500/10'
                : 'border-white/10 bg-[#090D12] hover:border-white/20'
            }`}
          >
            <span className="text-xs font-semibold text-white">
              Instant Lossless Sync (Recommended)
            </span>
            <span className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Fastest option and handles huge 1 GB+ videos effortlessly. Zero video quality loss.
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChangeExportMode('audio-pad')}
            className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors min-h-[44px] ${
              exportMode === 'audio-pad'
                ? 'border-blue-500/60 bg-blue-500/10'
                : 'border-white/10 bg-[#090D12] hover:border-white/20'
            }`}
          >
            <span className="text-xs font-semibold text-white">
              Full Compatibility Sync
            </span>
            <span className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Keeps video untouched while baking the audio shift directly into the sound track for every video app.
            </span>
          </button>
        </div>

        {silenceRanges.length > 0 && exportMode === 'stream-copy' && (
          <p className="text-[11px] text-amber-300/90">
            Because you muted {silenceRanges.length} {silenceRanges.length === 1 ? 'part' : 'parts'}, SyncMux will keep the video 100% untouched and apply the silent cuts directly to the audio track.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span className="flex items-center gap-1.5 min-w-0">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span className="truncate">
              New file: <strong className="font-mono font-medium text-slate-200">{outputPreviewName}</strong>
            </span>
          </span>
          <span className="text-slate-500 shrink-0">Original untouched</span>
        </div>

        {isExporting && (
          <div className="space-y-2 rounded-xl border border-blue-500/30 bg-blue-500/10 p-3.5">
            <div className="flex items-center justify-between text-xs text-blue-100">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span>{batchLabel ? `${batchLabel} · ${exportStatus}` : exportStatus}</span>
              </span>
              <span className="font-mono tabular-nums">{Math.round(exportProgress * 100)}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#090D12]">
              <div
                className="h-full bg-blue-500 transition-[width] duration-150"
                style={{width: `${Math.max(4, Math.round(exportProgress * 100))}%`}}
              />
            </div>
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {exportError}
          </div>
        )}

        {lastExport && !isExporting && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span className="truncate">{lastExport.outputName}</span>
              </div>
              <p className="text-[11px] text-emerald-300/80 tabular-nums">
                {formatBytes(lastExport.sizeBytes)} · {formatOffsetMs(lastExport.offsetMs)}
                {lastExport.silenceCount > 0
                  ? ` · ${lastExport.silenceCount} muted`
                  : ''}
                {' · '}
                {(lastExport.elapsedMs / 1000).toFixed(1)}s
                {lastExport.savedToFolder ? ' · Saved to folder' : ''}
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
                <span>Download</span>
              </a>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!recording || isExporting}
            onClick={onExportCurrent}
            className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 min-h-[48px] text-sm font-semibold text-white transition-colors hover:bg-blue-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {isExporting ? 'Saving Synced Copy...' : 'Save Synced Copy'}
            </span>
          </button>

          {totalQueueCount > 1 && (
            <button
              type="button"
              disabled={isExporting}
              onClick={onBatchExportAll}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 min-h-[48px] text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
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

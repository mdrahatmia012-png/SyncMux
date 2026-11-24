import React, {useState} from 'react';
import {ArrowRight, BookmarkPlus, Trash2} from 'lucide-react';
import {ExportHistoryEntry, ExportMode, OffsetPreset} from '../types/sync';
import {formatBytes, formatOffsetMs, formatRelativeDate} from '../utils/formatters';

interface PresetsViewProps {
  presets: OffsetPreset[];
  history: ExportHistoryEntry[];
  currentOffsetMs: number;
  currentMode: ExportMode;
  onApplyAndOpenStudio: (preset: OffsetPreset) => void;
  onAddPreset: (label: string, deviceOrGame: string, offsetMs: number, mode: ExportMode) => void;
  onDeletePreset: (id: string) => void;
  onClearHistory: () => void;
}

export const PresetsView: React.FC<PresetsViewProps> = ({
  presets,
  history,
  currentOffsetMs,
  currentMode,
  onApplyAndOpenStudio,
  onAddPreset,
  onDeletePreset,
  onClearHistory,
}) => {
  const [label, setLabel] = useState('');
  const [deviceOrGame, setDeviceOrGame] = useState('');
  const [offsetMs, setOffsetMs] = useState<number>(currentOffsetMs);
  const [mode, setMode] = useState<ExportMode>(currentMode);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    onAddPreset(
      label.trim(),
      deviceOrGame.trim() || 'Android Screen Recorder',
      offsetMs,
      mode,
    );
    setLabel('');
    setDeviceOrGame('');
  };

  return (
    <div className="mx-auto max-w-[1120px] px-4 py-6 md:px-6 md:py-8 space-y-8">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-100">
          Device & Game Offset Presets
        </h1>
        <p className="text-sm text-slate-400">
          Android screen recorders usually introduce a constant audio lead per device or refresh rate. Save calibrated offsets here for one-tap reuse.
        </p>
      </div>

      {/* Add Preset Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-white/[0.08] bg-[#101620] p-5 space-y-4"
      >
        <h2 className="font-display text-sm font-semibold text-slate-100">
          New Offset Preset
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Preset name (e.g. Genshin 60fps)"
            className="rounded-lg border border-white/10 bg-[#0B0F14] px-3 py-2.5 min-h-[44px] text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          <input
            type="text"
            value={deviceOrGame}
            onChange={(e) => setDeviceOrGame(e.target.value)}
            placeholder="Recorder / device note"
            className="rounded-lg border border-white/10 bg-[#0B0F14] px-3 py-2.5 min-h-[44px] text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          <div className="flex items-center rounded-lg border border-white/10 bg-[#0B0F14] px-3 min-h-[44px]">
            <input
              type="number"
              min={-2000}
              max={2000}
              step={5}
              value={offsetMs}
              onChange={(e) => {
                const parsed = parseInt(e.target.value, 10);
                if (!Number.isNaN(parsed)) {
                  setOffsetMs(Math.max(-2000, Math.min(2000, parsed)));
                } else {
                  setOffsetMs(0);
                }
              }}
              aria-label="Offset milliseconds"
              className="w-full bg-transparent font-mono text-sm tabular-nums text-slate-100 focus:outline-none"
            />
            <span className="ml-2 font-mono text-xs text-slate-400">ms</span>
          </div>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as ExportMode)}
            aria-label="Export mode"
            className="rounded-lg border border-white/10 bg-[#0B0F14] px-3 py-2.5 min-h-[44px] text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
          >
            <option value="stream-copy">Pure Stream Copy</option>
            <option value="audio-pad">Video Copy + Audio Pad</option>
          </select>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white transition-colors hover:bg-blue-500"
          >
            <BookmarkPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Save Preset</span>
          </button>
        </div>
      </form>

      {/* Presets Table */}
      <div className="rounded-xl border border-white/[0.08] bg-[#101620] overflow-hidden">
        <div className="border-b border-white/[0.08] px-5 py-3.5 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Saved Presets
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {presets.length} total
          </span>
        </div>

        <div className="divide-y divide-white/[0.06]">
          {presets.map((preset) => (
            <div
              key={preset.id}
              className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 hover:bg-white/[0.02]"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium text-slate-100 truncate">
                  {preset.label}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {preset.deviceOrGame} ·{' '}
                  {preset.mode === 'stream-copy' ? 'Pure stream copy' : 'Video copy + audio pad'}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-sm font-semibold tabular-nums text-blue-400">
                  {formatOffsetMs(preset.offsetMs)}
                </span>
                <button
                  type="button"
                  onClick={() => onApplyAndOpenStudio(preset)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 min-h-[40px] text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08] whitespace-nowrap"
                >
                  <span>Load in Studio</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeletePreset(preset.id)}
                  aria-label={`Delete ${preset.label}`}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Export History */}
      <div className="rounded-xl border border-white/[0.08] bg-[#101620] overflow-hidden">
        <div className="border-b border-white/[0.08] px-5 py-3.5 flex items-center justify-between gap-4">
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Recent Lossless Copies
          </h2>
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="text-xs text-slate-400 hover:text-slate-200 min-h-[36px] px-2"
            >
              Clear Log
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="px-5 py-8 text-sm text-slate-400">
            Completed lossless exports will appear here with their applied offset and processing time.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Output File</th>
                  <th className="px-4 py-3 font-medium">Mode</th>
                  <th className="px-4 py-3 font-medium text-right">Offset</th>
                  <th className="px-4 py-3 font-medium text-right">Size</th>
                  <th className="px-5 py-3 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {history.map((entry) => (
                  <tr key={entry.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3 font-mono text-slate-200 max-w-[300px] truncate">
                      {entry.outputName}
                    </td>
                    <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                      {entry.mode === 'stream-copy' ? 'Stream copy' : 'Video copy + pad'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-blue-400 whitespace-nowrap">
                      {formatOffsetMs(entry.offsetMs)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {formatBytes(entry.sizeBytes)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {(entry.elapsedMs / 1000).toFixed(1)}s · {formatRelativeDate(entry.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

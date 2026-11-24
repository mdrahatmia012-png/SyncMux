import React, {useMemo, useState} from 'react';
import {
  CheckCircle2,
  FolderSync,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react';
import {RecordingFilter, RecordingItem} from '../types/sync';
import {formatBytes, formatDurationShort, formatRelativeDate} from '../utils/formatters';
import {PWAInstallPanel} from './PWAInstallPanel';

interface RecordingsQueueProps {
  recordings: RecordingItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPickFiles: () => void;
  onPickFolder: () => void;
  onRescanSavedFolder: () => void;
  onLoadSampleClip: () => void;
  onRemoveRecording: (id: string) => void;
  savedFolderName: string | null;
  supportsFolderPicker: boolean;
  isScanningFolder: boolean;
  isGeneratingSample: boolean;
}

export const RecordingsQueue: React.FC<RecordingsQueueProps> = ({
  recordings,
  selectedId,
  onSelect,
  onPickFiles,
  onPickFolder,
  onRescanSavedFolder,
  onLoadSampleClip,
  onRemoveRecording,
  savedFolderName,
  supportsFolderPicker,
  isScanningFolder,
  isGeneratingSample,
}) => {
  const [filter, setFilter] = useState<RecordingFilter>('all');
  const [query, setQuery] = useState('');

  const filteredRecordings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recordings.filter((item) => {
      if (filter === 'screen-recordings' && !item.isScreenRecording) return false;
      if (filter === 'unsynced' && item.hasSyncedSibling) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [recordings, filter, query]);

  return (
    <aside className="flex flex-col border-b border-white/[0.08] bg-[#101620] lg:border-b-0 lg:border-r lg:min-h-[calc(100vh-3.5rem)]">
      {/* Header & Folder Auto-Check */}
      <div className="p-4 border-b border-white/[0.08] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Recordings Queue
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {recordings.length} {recordings.length === 1 ? 'file' : 'files'}
          </span>
        </div>

        {/* Saved folder quick check (replaces Termux auto-check on launch) */}
        {savedFolderName && supportsFolderPicker && (
          <button
            type="button"
            onClick={onRescanSavedFolder}
            disabled={isScanningFolder}
            className="w-full flex items-center justify-between gap-3 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2.5 min-h-[44px] text-left text-xs text-blue-200 transition-colors hover:bg-blue-500/15 disabled:opacity-60"
          >
            <span className="flex items-center gap-2 min-w-0">
              <FolderSync className="h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <span className="truncate">
                Check <strong className="font-medium text-white">{savedFolderName}</strong>
              </span>
            </span>
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 text-blue-300 ${isScanningFolder ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
        )}

        {/* Action pair: Add files / Scan folder */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onPickFiles}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 min-h-[44px] text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Add Videos</span>
          </button>
          {supportsFolderPicker ? (
            <button
              type="button"
              onClick={onPickFolder}
              disabled={isScanningFolder}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 min-h-[44px] text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08] disabled:opacity-60 whitespace-nowrap"
            >
              <FolderSync className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Scan Folder</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onLoadSampleClip}
              disabled={isGeneratingSample}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 min-h-[44px] text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08] disabled:opacity-60 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isGeneratingSample ? 'Building...' : 'Test Clip'}</span>
            </button>
          )}
        </div>

        {/* Search + Filter tabs */}
        {recordings.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter recordings..."
                aria-label="Filter recordings by filename"
                className="w-full rounded-lg border border-white/10 bg-[#0B0F14] pl-8 pr-3 py-2 min-h-[40px] text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#0B0F14] p-1">
              {(
                [
                  {id: 'all', label: 'All'},
                  {id: 'screen-recordings', label: 'Screen Recs'},
                  {id: 'unsynced', label: 'Unsynced'},
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-md px-2 py-1.5 min-h-[34px] text-[11px] font-medium transition-colors whitespace-nowrap truncate ${
                    filter === tab.id
                      ? 'bg-[#182232] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto max-h-[280px] lg:max-h-none divide-y divide-white/[0.06]">
        {recordings.length === 0 ? (
          <div className="p-5 space-y-4">
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-slate-200">
                No recordings loaded
              </p>
              <p className="text-xs leading-relaxed text-slate-400">
                {supportsFolderPicker
                  ? 'Pick your Movies/Screen recordings folder once to detect clips automatically, or select video files directly.'
                  : 'Select screen recordings from your device storage or drop video files anywhere in the studio.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onLoadSampleClip}
              disabled={isGeneratingSample}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2.5 min-h-[44px] text-xs font-medium text-slate-100 transition-colors hover:bg-white/[0.08] disabled:opacity-60"
            >
              <Video className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />
              <span>
                {isGeneratingSample
                  ? 'Generating +250ms sample clip...'
                  : 'Load +250ms Desync Sample Clip'}
              </span>
            </button>
          </div>
        ) : filteredRecordings.length === 0 ? (
          <div className="p-5 text-xs text-slate-400">
            No recordings match your current filter.
          </div>
        ) : (
          filteredRecordings.map((item) => {
            const isSelected = item.id === selectedId;
            return (
              <div
                key={item.id}
                className={`group flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                  isSelected ? 'bg-blue-500/12' : 'hover:bg-white/[0.03]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect(item.id)}
                  className="flex-1 min-w-0 text-left min-h-[44px] flex flex-col justify-center"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`truncate text-xs font-medium ${
                        isSelected ? 'text-white' : 'text-slate-200'
                      }`}
                    >
                      {item.name}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400 tabular-nums truncate">
                    <span>{formatBytes(item.sizeBytes)}</span>
                    {item.durationSec ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatDurationShort(item.durationSec)}</span>
                      </>
                    ) : null}
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeDate(item.lastModified)}</span>
                    {item.hasSyncedSibling && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Synced</span>
                        </span>
                      </>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onRemoveRecording(item.id)}
                  title="Remove from queue"
                  aria-label={`Remove ${item.name} from queue`}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-slate-500 opacity-70 transition-colors hover:bg-white/[0.06] hover:text-slate-200 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}
      </div>

      <PWAInstallPanel />
    </aside>
  );
};

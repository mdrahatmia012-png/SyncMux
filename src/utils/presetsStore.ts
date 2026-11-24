import {ExportHistoryEntry, OffsetPreset} from '../types/sync';

const PRESETS_KEY = 'syncmux_presets_v1';
const HISTORY_KEY = 'syncmux_history_v1';

const DEFAULT_PRESETS: OffsetPreset[] = [
  {
    id: 'preset-android-system',
    label: 'Android Built-in Recorder',
    deviceOrGame: 'System Screen Recorder (Audio Early)',
    offsetMs: 220,
    mode: 'stream-copy',
    createdAt: 1730000000000,
  },
  {
    id: 'preset-shooter-90fps',
    label: 'FPS Game 90/120 Hz',
    deviceOrGame: 'BGMI / COD Mobile High Refresh',
    offsetMs: 160,
    mode: 'stream-copy',
    createdAt: 1730000000001,
  },
  {
    id: 'preset-bt-earbuds',
    label: 'Game Audio + Mic Capture',
    deviceOrGame: 'Internal + Mic Mix',
    offsetMs: 320,
    mode: 'audio-pad',
    createdAt: 1730000000002,
  },
];

export function loadPresets(): OffsetPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return DEFAULT_PRESETS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_PRESETS;
  } catch {
    return DEFAULT_PRESETS;
  }
}

export function savePresets(presets: OffsetPreset[]): void {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage error
  }
}

export function loadExportHistory(): ExportHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendExportHistory(entry: ExportHistoryEntry): ExportHistoryEntry[] {
  const next = [entry, ...loadExportHistory()].slice(0, 30);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function clearExportHistory(): ExportHistoryEntry[] {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore
  }
  return [];
}

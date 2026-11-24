export type AppView = 'studio' | 'presets' | 'termux';

export type ExportMode = 'stream-copy' | 'audio-pad';

export type RecordingFilter = 'all' | 'screen-recordings' | 'unsynced';

export interface RecordingItem {
  id: string;
  name: string;
  file: File;
  objectUrl: string;
  sizeBytes: number;
  lastModified: number;
  durationSec?: number;
  width?: number;
  height?: number;
  isScreenRecording: boolean;
  hasSyncedSibling: boolean;
  source: 'folder' | 'picker' | 'sample';
}

export interface OffsetPreset {
  id: string;
  label: string;
  deviceOrGame: string;
  offsetMs: number;
  mode: ExportMode;
  createdAt: number;
}

export interface ExportResult {
  recordingId: string;
  sourceName: string;
  outputName: string;
  offsetMs: number;
  mode: ExportMode;
  blob: Blob;
  downloadUrl: string;
  sizeBytes: number;
  elapsedMs: number;
  savedToFolder: boolean;
  createdAt: number;
}

export interface ExportHistoryEntry {
  id: string;
  sourceName: string;
  outputName: string;
  offsetMs: number;
  mode: ExportMode;
  sizeBytes: number;
  elapsedMs: number;
  createdAt: number;
}

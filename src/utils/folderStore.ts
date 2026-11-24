import {RecordingItem} from '../types/sync';
import {isSyncedOutputFile, looksLikeScreenRecording} from './formatters';

const DB_NAME = 'syncmux_db';
const STORE_NAME = 'handles';
const FOLDER_KEY = 'last_recordings_dir';

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mkv', '.mov', '.webm', '.m4v', '.3gp']);

export interface FileSystemDirectoryHandleLike {
  name: string;
  kind: 'directory';
  values: () => AsyncIterable<FileSystemHandleLike>;
  getFileHandle: (name: string, options?: {create?: boolean}) => Promise<FileSystemFileHandleLike>;
  queryPermission?: (descriptor: {mode: 'read' | 'readwrite'}) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor: {mode: 'read' | 'readwrite'}) => Promise<'granted' | 'denied' | 'prompt'>;
}

export interface FileSystemFileHandleLike {
  name: string;
  kind: 'file';
  getFile: () => Promise<File>;
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

type FileSystemHandleLike = FileSystemDirectoryHandleLike | FileSystemFileHandleLike;

export function isFileSystemAccessSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandleLike): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, FOLDER_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IndexedDB quota/privacy restrictions
  }
}

export async function getSavedDirectoryHandle(): Promise<FileSystemDirectoryHandleLike | null> {
  try {
    const db = await openDb();
    return await new Promise<FileSystemDirectoryHandleLike | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(FOLDER_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandleLike) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearSavedDirectoryHandle(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(FOLDER_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function pickRecordingsFolder(): Promise<FileSystemDirectoryHandleLike | null> {
  const win = window as unknown as {
    showDirectoryPicker?: (opts?: {id?: string; mode?: 'read' | 'readwrite'; startIn?: string}) => Promise<FileSystemDirectoryHandleLike>;
  };
  if (!win.showDirectoryPicker) return null;
  const handle = await win.showDirectoryPicker({
    id: 'syncmux-recordings',
    mode: 'readwrite',
    startIn: 'videos',
  });
  await saveDirectoryHandle(handle);
  return handle;
}

export async function ensureDirectoryPermission(
  handle: FileSystemDirectoryHandleLike,
  mode: 'read' | 'readwrite' = 'read',
): Promise<boolean> {
  if (!handle.queryPermission || !handle.requestPermission) return true;
  const current = await handle.queryPermission({mode});
  if (current === 'granted') return true;
  const requested = await handle.requestPermission({mode});
  return requested === 'granted';
}

function isVideoFileName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  return VIDEO_EXTENSIONS.has(name.slice(dot).toLowerCase());
}

export async function scanDirectoryForRecordings(
  handle: FileSystemDirectoryHandleLike,
): Promise<RecordingItem[]> {
  const rawFiles: File[] = [];
  const allFileNames = new Set<string>();

  for await (const entry of handle.values()) {
    if (entry.kind === 'file' && isVideoFileName(entry.name)) {
      allFileNames.add(entry.name);
      if (!isSyncedOutputFile(entry.name)) {
        const file = await entry.getFile();
        rawFiles.push(file);
      }
    }
  }

  return buildRecordingItems(rawFiles, 'folder', allFileNames);
}

export function buildRecordingItems(
  files: File[],
  source: RecordingItem['source'],
  folderFileNames?: Set<string>,
): RecordingItem[] {
  const names = folderFileNames ?? new Set(files.map((f) => f.name));
  const items: RecordingItem[] = [];

  for (const file of files) {
    if (!isVideoFileName(file.name) && !file.type.startsWith('video/')) continue;
    const lastDot = file.name.lastIndexOf('.');
    const stem = lastDot > 0 ? file.name.slice(0, lastDot) : file.name;
    let hasSyncedSibling = false;
    for (const candidate of names) {
      if (candidate !== file.name && candidate.startsWith(`${stem}_synced`)) {
        hasSyncedSibling = true;
        break;
      }
    }

    items.push({
      id: `${file.name}-${file.size}-${file.lastModified}`,
      name: file.name,
      file,
      objectUrl: URL.createObjectURL(file),
      sizeBytes: file.size,
      lastModified: file.lastModified,
      isScreenRecording: looksLikeScreenRecording(file.name),
      hasSyncedSibling,
      source,
    });
  }

  return items.sort((a, b) => b.lastModified - a.lastModified);
}

export async function writeBlobCopyToFolder(
  handle: FileSystemDirectoryHandleLike,
  outputFileName: string,
  blob: Blob,
): Promise<boolean> {
  const granted = await ensureDirectoryPermission(handle, 'readwrite');
  if (!granted) return false;
  const fileHandle = await handle.getFileHandle(outputFileName, {create: true});
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
  return true;
}

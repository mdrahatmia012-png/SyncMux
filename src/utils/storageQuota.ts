import {StorageQuotaInfo} from '../types/sync';

const FALLBACK_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB safe estimate if browser hides estimate()

export function isOpfsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.storage) &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

export function isWebCodecsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as {AudioEncoder?: unknown}).AudioEncoder !== 'undefined' &&
    typeof (window as unknown as {AudioDecoder?: unknown}).AudioDecoder !== 'undefined'
  );
}

export async function getDynamicStorageQuota(): Promise<StorageQuotaInfo> {
  const nav = navigator as Navigator & {deviceMemory?: number};
  const deviceMemoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const opfsSupported = isOpfsSupported();
  const webCodecsSupported = isWebCodecsSupported();

  let quotaBytes = FALLBACK_QUOTA_BYTES;
  let usageBytes = 0;
  let persisted = false;

  try {
    if (navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.quota === 'number' && estimate.quota > 0) {
        quotaBytes = estimate.quota;
      }
      if (typeof estimate.usage === 'number' && estimate.usage >= 0) {
        usageBytes = estimate.usage;
      }
    }
    if (navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // Graceful fallback
  }

  return {
    quotaBytes,
    usageBytes,
    availableBytes: Math.max(0, quotaBytes - usageBytes),
    deviceMemoryGb,
    opfsSupported,
    webCodecsSupported,
    persisted,
  };
}

/**
 * Dynamically computes the safe waveform audio-decode byte budget based on
 * browser-reported device memory and available storage quota.
 */
export async function getDynamicWaveformDecodeCapBytes(): Promise<number> {
  const nav = navigator as Navigator & {deviceMemory?: number};
  const memGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;

  // Use ~12% of reported RAM (clamped sensibly between 180 MB and 1.2 GB) so mobile stays snappy
  if (memGb !== null && memGb > 0) {
    const dynamicBytes = Math.round(memGb * 0.12 * 1024 * 1024 * 1024);
    return Math.max(180 * 1024 * 1024, Math.min(1200 * 1024 * 1024, dynamicBytes));
  }

  const quota = await getDynamicStorageQuota();
  // When deviceMemory is hidden (Safari/Firefox), derive a conservative cap from quota
  const derived = Math.round(quota.availableBytes * 0.15);
  return Math.max(200 * 1024 * 1024, Math.min(1024 * 1024 * 1024, derived));
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore
  }
  return false;
}

export async function cleanupOpfsTempFiles(): Promise<void> {
  if (!isOpfsSupported()) return;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = root as FileSystemDirectoryHandle & {
      entries?: () => AsyncIterable<[string, FileSystemHandle]>;
    };
    if (!dir.entries) return;
    for await (const [name] of dir.entries()) {
      if (name.startsWith('syncmux_tmp_')) {
        await root.removeEntry(name).catch(() => {});
      }
    }
  } catch {
    // Ignore
  }
}

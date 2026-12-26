export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const cs = Math.floor((seconds % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatDurationShort(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '--:--';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatOffsetMs(offsetMs: number): string {
  if (offsetMs === 0) return '0 ms';
  return `${offsetMs > 0 ? '+' : ''}${offsetMs} ms`;
}

export function formatRelativeDate(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function looksLikeScreenRecording(filename: string): boolean {
  const lower = filename.toLowerCase();
  return (
    lower.includes('screen') ||
    lower.includes('record') ||
    lower.includes('scr_') ||
    lower.includes('az_') ||
    lower.includes('mobizen') ||
    lower.includes('xrecorder') ||
    lower.includes('vidma') ||
    lower.includes('game') ||
    lower.includes('replay') ||
    lower.includes('clip')
  );
}

export function isSyncedOutputFile(filename: string): boolean {
  return /_synced(?:_[+-]?\d+ms)?(?:_\d+muted)?\.[^.]+$/i.test(filename);
}

export function buildSyncedFileName(
  originalName: string,
  offsetMs: number,
  forceMp4 = false,
  silenceCount = 0,
): string {
  const lastDot = originalName.lastIndexOf('.');
  const base = lastDot > 0 ? originalName.slice(0, lastDot) : originalName;
  const ext = forceMp4 ? '.mp4' : lastDot > 0 ? originalName.slice(lastDot) : '.mp4';
  const sign = offsetMs >= 0 ? `+${offsetMs}` : `${offsetMs}`;
  const cleanBase = base.replace(/_synced(?:_[+-]?\d+ms)?(?:_\d+muted)?$/i, '');
  const mutedSuffix = silenceCount > 0 ? `_${silenceCount}muted` : '';
  return `${cleanBase}_synced_${sign}ms${mutedSuffix}${ext}`;
}

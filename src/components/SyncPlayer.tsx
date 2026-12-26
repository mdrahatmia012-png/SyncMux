import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Pause,
  Play,
  Repeat,
  Upload,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {RecordingItem, SilenceRange} from '../types/sync';
import {extractAudioPeaks, WaveformData} from '../utils/audioWaveform';
import {formatBytes, formatOffsetMs, formatTimecode} from '../utils/formatters';

interface SyncPlayerProps {
  recording: RecordingItem | null;
  offsetMs: number;
  silenceRanges: SilenceRange[];
  onMetadataLoaded: (id: string, durationSec: number, width: number, height: number) => void;
  onTimeChange: (timeSec: number) => void;
  onPickFiles: () => void;
  onPickFolder: () => void;
  onLoadSampleClip: () => void;
  supportsFolderPicker: boolean;
  isGeneratingSample: boolean;
  onDropFiles: (files: File[]) => void;
}

const sourceNodeCache = new WeakMap<
  HTMLVideoElement,
  {
    ctx: AudioContext;
    delay: DelayNode;
    gain: GainNode;
  }
>();

function isTimeInSilence(tSec: number, ranges: SilenceRange[]): boolean {
  for (const r of ranges) {
    if (tSec >= r.startSec && tSec <= r.endSec) return true;
  }
  return false;
}

export const SyncPlayer: React.FC<SyncPlayerProps> = ({
  recording,
  offsetMs,
  silenceRanges,
  onMetadataLoaded,
  onTimeChange,
  onPickFiles,
  onPickFolder,
  onLoadSampleClip,
  supportsFolderPicker,
  isGeneratingSample,
  onDropFiles,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const negativeAudioRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [dimensions, setDimensions] = useState<{w: number; h: number} | null>(null);
  const [loopWindowCenter, setLoopWindowCenter] = useState<number | null>(null);
  const [waveform, setWaveform] = useState<WaveformData | null>(null);
  const [isDecodingWaveform, setIsDecodingWaveform] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const inMutedSection = isTimeInSilence(currentTime, silenceRanges);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    onTimeChange(0);
    setDuration(0);
    setDimensions(null);
    setLoopWindowCenter(null);
    setWaveform(null);

    if (!recording) return;
    let cancelled = false;
    setIsDecodingWaveform(true);
    extractAudioPeaks(recording.file, 360).then((data) => {
      if (!cancelled) {
        setWaveform(data);
        setIsDecodingWaveform(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [recording, onTimeChange]);

  const ensureAudioGraph = useCallback(() => {
    const video = videoRef.current;
    if (!video) return null;

    let cached = sourceNodeCache.get(video);
    if (!cached) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return null;

      try {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(video);
        const delay = ctx.createDelay(5.0);
        const gain = ctx.createGain();
        source.connect(delay);
        delay.connect(gain);
        gain.connect(ctx.destination);
        cached = {ctx, delay, gain};
        sourceNodeCache.set(video, cached);
      } catch {
        return null;
      }
    }

    if (cached.ctx.state === 'suspended') {
      cached.ctx.resume().catch(() => {});
    }
    return cached;
  }, []);

  // Apply real-time audio offset, mute toggle, and live silence-section preview
  useEffect(() => {
    const video = videoRef.current;
    const companion = negativeAudioRef.current;
    if (!video) return;

    const shouldSilence = isMuted || isTimeInSilence(video.currentTime, silenceRanges);
    const useDelayNode = offsetMs >= 0 && offsetMs <= 4900;
    const graph = sourceNodeCache.get(video);

    if (graph) {
      if (useDelayNode) {
        graph.delay.delayTime.setTargetAtTime(offsetMs / 1000, graph.ctx.currentTime, 0.012);
        graph.gain.gain.setTargetAtTime(shouldSilence ? 0 : 1, graph.ctx.currentTime, 0.008);
      } else {
        graph.gain.gain.setTargetAtTime(0, graph.ctx.currentTime, 0.008);
      }
    } else {
      video.muted = shouldSilence || !useDelayNode;
    }

    if (companion) {
      companion.playbackRate = playbackRate;
      const targetAudioTime = video.currentTime - offsetMs / 1000;
      const inRange =
        targetAudioTime >= 0 &&
        targetAudioTime < Math.max(0, (video.duration || 9999) - 0.02);

      companion.muted = shouldSilence || useDelayNode || !inRange;

      if (!useDelayNode && !video.paused && inRange) {
        if (Math.abs(companion.currentTime - targetAudioTime) > 0.045) {
          companion.currentTime = targetAudioTime;
        }
        if (companion.paused) {
          companion.play().catch(() => {});
        }
      } else if (!companion.paused) {
        companion.pause();
      }
    }
  }, [offsetMs, isMuted, playbackRate, isPlaying, currentTime, silenceRanges]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
    if (negativeAudioRef.current) negativeAudioRef.current.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video) {
        const t = video.currentTime;
        setCurrentTime(t);
        onTimeChange(t);

        if (loopWindowCenter !== null && !video.paused) {
          const halfWindow = 2.0;
          const start = Math.max(0, loopWindowCenter - halfWindow);
          const end = Math.min(video.duration || start + 4, loopWindowCenter + halfWindow);
          if (t >= end || t < start - 0.05) {
            video.currentTime = start;
            if (negativeAudioRef.current && (offsetMs < 0 || offsetMs > 4900)) {
              const target = start - offsetMs / 1000;
              if (target >= 0) {
                negativeAudioRef.current.currentTime = target;
              }
            }
          }
        }
      }
      if (isPlaying) {
        rafId = requestAnimationFrame(tick);
      }
    };
    if (isPlaying) {
      rafId = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, loopWindowCenter, offsetMs, onTimeChange]);

  // Draw waveform timeline canvas with shifted audio peaks and muted-section bands
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#090D12';
    ctx.fillRect(0, 0, w, h);

    const effectiveDuration = duration || waveform?.durationSec || 4;
    const windowSpan = Math.min(effectiveDuration, 8);
    const halfSpan = windowSpan / 2;
    const viewStart = Math.max(0, Math.min(effectiveDuration - windowSpan, currentTime - halfSpan));
    const viewEnd = viewStart + windowSpan;

    // Highlight muted / silenced regions
    for (const r of silenceRanges) {
      const mStart = Math.max(viewStart, r.startSec);
      const mEnd = Math.min(viewEnd, r.endSec);
      if (mEnd > mStart) {
        const mx = ((mStart - viewStart) / windowSpan) * w;
        const mw = ((mEnd - mStart) / windowSpan) * w;
        ctx.fillStyle = 'rgba(244, 63, 94, 0.18)';
        ctx.fillRect(mx, 0, mw, h);
        ctx.fillStyle = 'rgba(244, 63, 94, 0.7)';
        ctx.fillRect(mx, 0, 1.5, h);
        ctx.fillRect(mx + mw - 1.5, 0, 1.5, h);
      }
    }

    // Second markers
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    const firstSec = Math.ceil(viewStart);
    for (let s = firstSec; s <= Math.floor(viewEnd); s++) {
      const x = ((s - viewStart) / windowSpan) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.52)';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText(`${s}s`, x + 4, 12);
    }

    // Center baseline
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, h / 2 + 4);
    ctx.lineTo(w, h / 2 + 4);
    ctx.stroke();

    // Audio waveform bars (dimmed flat inside silenced regions)
    const peaks = waveform?.peaks ?? [];
    if (peaks.length > 0 && effectiveDuration > 0) {
      const shiftSec = offsetMs / 1000;
      const barCount = Math.min(180, Math.floor(w / 4));
      const barWidth = Math.max(2, w / barCount - 1.5);

      for (let i = 0; i < barCount; i++) {
        const displayTime = viewStart + (i / barCount) * windowSpan;
        const audioSourceTime = displayTime - shiftSec;
        if (audioSourceTime < 0 || audioSourceTime > effectiveDuration) continue;

        const peakIndex = Math.min(
          peaks.length - 1,
          Math.max(0, Math.floor((audioSourceTime / effectiveDuration) * peaks.length)),
        );
        const mutedHere = isTimeInSilence(displayTime, silenceRanges);
        const amp = mutedHere ? 0.04 : peaks[peakIndex];
        const barHeight = Math.max(mutedHere ? 2 : 3, amp * (h - 24));
        const x = (i / barCount) * w;
        const y = (h - barHeight) / 2 + 4;

        ctx.fillStyle = mutedHere
          ? 'rgba(244, 63, 94, 0.55)'
          : offsetMs === 0
            ? 'rgba(148, 163, 184, 0.52)'
            : 'rgba(59, 130, 246, 0.82)';
        ctx.fillRect(x, y, barWidth, barHeight);
      }
    }

    // Loop highlight
    if (loopWindowCenter !== null) {
      const lStart = Math.max(viewStart, loopWindowCenter - 2.0);
      const lEnd = Math.min(viewEnd, loopWindowCenter + 2.0);
      if (lEnd > lStart) {
        const lx = ((lStart - viewStart) / windowSpan) * w;
        const lw = ((lEnd - lStart) / windowSpan) * w;
        ctx.fillStyle = 'rgba(245, 158, 11, 0.09)';
        ctx.fillRect(lx, 0, lw, h);
      }
    }

    // Playhead
    const playheadX = ((currentTime - viewStart) / windowSpan) * w;
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, h);
    ctx.stroke();
  }, [waveform, currentTime, duration, offsetMs, loopWindowCenter, silenceRanges]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !recording) return;
    ensureAudioGraph();

    if (video.paused) {
      video.play().catch(() => {});
      if (negativeAudioRef.current && (offsetMs < 0 || offsetMs > 4900)) {
        const target = video.currentTime - offsetMs / 1000;
        if (target >= 0 && target < (video.duration || 9999)) {
          negativeAudioRef.current.currentTime = target;
          negativeAudioRef.current.play().catch(() => {});
        }
      }
    } else {
      video.pause();
      negativeAudioRef.current?.pause();
    }
  }, [recording, ensureAudioGraph, offsetMs]);

  const seekTo = useCallback(
    (timeSec: number) => {
      const video = videoRef.current;
      if (!video) return;
      const clamped = Math.max(0, Math.min(duration || 0, timeSec));
      video.currentTime = clamped;
      setCurrentTime(clamped);
      onTimeChange(clamped);
      if (negativeAudioRef.current && (offsetMs < 0 || offsetMs > 4900)) {
        const target = clamped - offsetMs / 1000;
        if (target >= 0 && target < (duration || 9999)) {
          negativeAudioRef.current.currentTime = target;
        }
      }
    },
    [duration, offsetMs, onTimeChange],
  );

  const stepFrame = useCallback(
    (dir: -1 | 1) => {
      const video = videoRef.current;
      if (!video) return;
      if (!video.paused) {
        video.pause();
        negativeAudioRef.current?.pause();
      }
      seekTo(video.currentTime + dir * (1 / 30));
    },
    [seekTo],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (!recording) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === ',') {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key === '.') {
        e.preventDefault();
        stepFrame(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [recording, togglePlay, stepFrame]);

  const handleWaveformClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !duration) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const windowSpan = Math.min(duration, 8);
    const halfSpan = windowSpan / 2;
    const viewStart = Math.max(0, Math.min(duration - windowSpan, currentTime - halfSpan));
    seekTo(viewStart + ratio * windowSpan);
  };

  if (!recording) {
    return (
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          const dropped = Array.from(e.dataTransfer.files);
          if (dropped.length > 0) onDropFiles(dropped);
        }}
        className={`relative overflow-hidden flex flex-col items-center justify-center rounded-2xl border border-dashed p-8 md:p-14 text-center min-h-[390px] transition-colors ${
          isDragOver
            ? 'border-blue-500 bg-blue-500/10'
            : 'border-white/15 bg-gradient-to-b from-[#121926] to-[#0D131D]'
        }`}
      >
        <div className="mx-auto max-w-lg space-y-6">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#172235] text-blue-400">
            <Video className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2.5">
            <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-white">
              Fix out-of-sync video audio without losing quality
            </h1>
            <p className="text-sm leading-relaxed text-slate-400 max-w-md mx-auto">
              Open a screen recording or video, shift the sound until it matches, optionally mute any noisy part, and save a brand-new copy right on your device.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {supportsFolderPicker && (
              <button
                type="button"
                onClick={onPickFolder}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 min-h-[46px] text-sm font-semibold text-white transition-colors hover:bg-blue-500 active:scale-[0.98]"
              >
                <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Open Recordings Folder</span>
              </button>
            )}
            <button
              type="button"
              onClick={onPickFiles}
              className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 min-h-[46px] text-sm font-semibold transition-colors active:scale-[0.98] ${
                supportsFolderPicker
                  ? 'border border-white/15 bg-white/[0.04] text-slate-100 hover:bg-white/[0.08]'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
              }`}
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Choose Video File</span>
            </button>
            <button
              type="button"
              onClick={onLoadSampleClip}
              disabled={isGeneratingSample}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-transparent px-4 py-2.5 min-h-[46px] text-sm font-medium text-slate-300 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-60"
            >
              <span>{isGeneratingSample ? 'Creating test clip...' : 'Try Test Clip'}</span>
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Private &amp; offline · Original file stays untouched · No uploads
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const dropped = Array.from(e.dataTransfer.files);
        if (dropped.length > 0) onDropFiles(dropped);
      }}
      className={`rounded-2xl border bg-[#101620] overflow-hidden transition-colors ${
        isDragOver ? 'border-blue-500' : 'border-white/[0.08]'
      }`}
    >
      {/* Clean unboxed file metadata header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3.5 md:px-5">
        <div className="min-w-0">
          <h2 className="truncate font-display text-sm md:text-base font-semibold text-white">
            {recording.name}
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 tabular-nums">
            {dimensions && (
              <>
                <span>
                  {dimensions.w}×{dimensions.h}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{formatBytes(recording.sizeBytes)}</span>
            <span aria-hidden="true">·</span>
            <span>
              Audio shift{' '}
              <strong className="font-mono font-medium text-blue-400">
                {formatOffsetMs(offsetMs)}
              </strong>
            </span>
            {silenceRanges.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-400">
                  {silenceRanges.length} muted {silenceRanges.length === 1 ? 'part' : 'parts'}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="font-mono text-xs tabular-nums text-slate-300 shrink-0">
          {formatTimecode(currentTime)} / {formatTimecode(duration)}
        </div>
      </div>

      {/* Video stage */}
      <div className="relative bg-black flex items-center justify-center">
        <video
          ref={videoRef}
          src={recording.objectUrl}
          playsInline
          preload="metadata"
          onClick={togglePlay}
          onPlay={() => {
            ensureAudioGraph();
            setIsPlaying(true);
          }}
          onPause={() => {
            setIsPlaying(false);
            negativeAudioRef.current?.pause();
          }}
          onEnded={() => {
            setIsPlaying(false);
            negativeAudioRef.current?.pause();
          }}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setDuration(v.duration || 0);
            setDimensions({w: v.videoWidth, h: v.videoHeight});
            onMetadataLoaded(recording.id, v.duration || 0, v.videoWidth, v.videoHeight);
          }}
          className="max-h-[430px] w-full object-contain cursor-pointer"
        />
        <video
          ref={negativeAudioRef}
          src={recording.objectUrl}
          playsInline
          preload="metadata"
          className="hidden"
        />
        {inMutedSection && !isMuted && (
          <div className="pointer-events-none absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-black/75 px-2.5 py-1 text-xs font-medium text-rose-300 backdrop-blur-sm">
            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Silenced section</span>
          </div>
        )}
      </div>

      {/* Scrubber & transport */}
      <div className="border-t border-white/[0.08] px-4 py-3.5 md:px-5 space-y-3">
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.01}
          value={Math.min(currentTime, duration || 1)}
          onChange={(e) => seekTo(parseFloat(e.target.value))}
          aria-label="Video timeline position"
          className="sync-slider w-full"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => stepFrame(-1)}
              title="Previous frame (,)"
              aria-label="Step back one frame"
              className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] min-h-[44px] min-w-[44px] text-slate-200 transition-colors hover:bg-white/[0.08]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => stepFrame(1)}
              title="Next frame (.)"
              aria-label="Step forward one frame"
              className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] min-h-[44px] min-w-[44px] text-slate-200 transition-colors hover:bg-white/[0.08]"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setLoopWindowCenter((prev) => (prev === null ? currentTime : null))}
              title="Repeat 4 seconds around current time"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 min-h-[44px] text-xs font-medium transition-colors whitespace-nowrap ${
                loopWindowCenter !== null
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
              }`}
            >
              <Repeat className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Loop 4s</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center rounded-lg border border-white/10 bg-[#090D12] p-0.5">
              {[0.25, 0.5, 1].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setPlaybackRate(rate)}
                  className={`rounded-md px-2.5 py-1.5 min-h-[36px] font-mono text-xs tabular-nums transition-colors ${
                    playbackRate === rate
                      ? 'bg-[#182232] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Unmute preview' : 'Mute preview'}
              className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] min-h-[44px] min-w-[44px] text-slate-200 transition-colors hover:bg-white/[0.08]"
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-slate-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Interactive sound timeline */}
        <div className="space-y-1.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Sound Timeline{' '}
              {isDecodingWaveform
                ? '(reading sound...)'
                : waveform?.isEstimated
                  ? '(large file fast mode — tap to jump)'
                  : '(tap anywhere to jump)'}
            </span>
            <span className="flex items-center gap-3 font-mono tabular-nums">
              {silenceRanges.length > 0 && (
                <span className="text-rose-400">Muted areas in red</span>
              )}
              <span className="text-amber-400">At {formatTimecode(currentTime)}</span>
            </span>
          </div>
          <canvas
            ref={canvasRef}
            onClick={handleWaveformClick}
            className="h-16 w-full cursor-pointer rounded-xl border border-white/[0.08] bg-[#090D12]"
          />
        </div>
      </div>
    </section>
  );
};

import {
  ALL_FORMATS,
  AudioBufferSource,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MkvOutputFormat,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  OutputFormat,
  QUALITY_HIGH,
  StreamTarget,
  StreamTargetChunk,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import {ExportMode, SilenceRange} from '../types/sync';
import {FileSystemDirectoryHandleLike} from './folderStore';
import {buildSyncedFileName} from './formatters';
import {tryZeroCopyMp4Sync} from './mp4BoxSync';
import {getDynamicStorageQuota, isOpfsSupported} from './storageQuota';

export interface RemuxResult {
  blob: Blob;
  outputName: string;
  elapsedMs: number;
  engine: 'mp4-zerocopy' | 'mediabunny';
  storageBackend: 'folder' | 'opfs' | 'memory';
  savedToFolder: boolean;
}

function getSafeExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx < 0) return '.mp4';
  const ext = filename.slice(idx).toLowerCase();
  if (['.mp4', '.mkv', '.mov', '.webm', '.m4v'].includes(ext)) {
    return ext;
  }
  return '.mp4';
}

function createOutputFormat(ext: string): OutputFormat {
  switch (ext) {
    case '.webm':
      return new WebMOutputFormat();
    case '.mkv':
      return new MkvOutputFormat();
    case '.mov':
      return new MovOutputFormat({fastStart: false});
    default:
      return new Mp4OutputFormat({fastStart: false});
  }
}

function getMimeTypeForExt(ext: string): string {
  switch (ext) {
    case '.webm':
      return 'video/webm';
    case '.mkv':
      return 'video/x-matroska';
    case '.mov':
      return 'video/quicktime';
    default:
      return 'video/mp4';
  }
}

function mergeSilenceRanges(ranges: SilenceRange[]): Array<{startSec: number; endSec: number}> {
  const valid = ranges
    .filter((r) => Number.isFinite(r.startSec) && Number.isFinite(r.endSec) && r.endSec > r.startSec)
    .map((r) => ({startSec: Math.max(0, r.startSec), endSec: r.endSec}))
    .sort((a, b) => a.startSec - b.startSec);

  const merged: Array<{startSec: number; endSec: number}> = [];
  for (const r of valid) {
    const prev = merged[merged.length - 1];
    if (prev && r.startSec <= prev.endSec + 0.002) {
      prev.endSec = Math.max(prev.endSec, r.endSec);
    } else {
      merged.push({...r});
    }
  }
  return merged;
}

/**
 * Returns a gain multiplier (0..1) for a sample at output timeline time `tSec`,
 * applying a smooth 8ms linear ramp at silence boundaries to prevent clicks/pops.
 */
function getSilenceGain(
  tSec: number,
  mergedRanges: Array<{startSec: number; endSec: number}>,
): number {
  const fadeSec = 0.008;
  for (const r of mergedRanges) {
    if (tSec >= r.startSec && tSec <= r.endSec) {
      return 0;
    }
    if (tSec >= r.startSec - fadeSec && tSec < r.startSec) {
      return (r.startSec - tSec) / fadeSec;
    }
    if (tSec > r.endSec && tSec <= r.endSec + fadeSec) {
      return (tSec - r.endSec) / fadeSec;
    }
  }
  return 1;
}

interface SparseWritableHandle {
  backend: 'folder' | 'opfs' | 'memory';
  target: StreamTarget;
  finalizeBlob: () => Promise<Blob>;
  cleanup: () => Promise<void>;
}

/**
 * Chooses the best streaming output target dynamically:
 * 1) Linked local folder (virtually unlimited disk space)
 * 2) Origin Private File System (OPFS) up to the browser's dynamically allowed storage quota
 * 3) Positioned in-memory chunk store fallback
 */
async function createDynamicStreamTarget(
  outputName: string,
  estimatedSizeBytes: number,
  mimeType: string,
  folderHandle?: FileSystemDirectoryHandleLike | null,
): Promise<SparseWritableHandle> {
  // 1. Direct write into linked folder if permitted
  if (folderHandle) {
    try {
      const perm = await folderHandle.queryPermission?.({mode: 'readwrite'});
      const granted =
        perm === 'granted' || (await folderHandle.requestPermission?.({mode: 'readwrite'})) === 'granted';
      if (granted) {
        const fh = await folderHandle.getFileHandle(outputName, {create: true});
        const fileWritable = await fh.createWritable();
        const stream = fileWritable as unknown as WritableStream<StreamTargetChunk>;
        return {
          backend: 'folder',
          target: new StreamTarget(stream, {chunked: true, chunkSize: 16 * 1024 * 1024}),
          finalizeBlob: async () => {
            return await fh.getFile();
          },
          cleanup: async () => {},
        };
      }
    } catch {
      // Fall through to OPFS
    }
  }

  // 2. OPFS streaming file backed by browser's dynamic allowed storage quota
  if (isOpfsSupported()) {
    try {
      const quota = await getDynamicStorageQuota();
      if (quota.availableBytes > estimatedSizeBytes * 1.05 || quota.quotaBytes > 0) {
        const root = await navigator.storage.getDirectory();
        const tempName = `syncmux_tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.bin`;
        const fileHandle = await root.getFileHandle(tempName, {create: true});
        const opfsWritable = await (
          fileHandle as FileSystemFileHandle & {
            createWritable: () => Promise<FileSystemWritableFileStream>;
          }
        ).createWritable();

        const writable = opfsWritable as unknown as WritableStream<StreamTargetChunk>;
        return {
          backend: 'opfs',
          target: new StreamTarget(writable, {chunked: true, chunkSize: 16 * 1024 * 1024}),
          finalizeBlob: async () => {
            const storedFile = await fileHandle.getFile();
            return storedFile.slice(0, storedFile.size, mimeType);
          },
          cleanup: async () => {
            await root.removeEntry(tempName).catch(() => {});
          },
        };
      }
    } catch {
      // Fall through to memory chunk target
    }
  }

  // 3. In-memory positioned chunk fallback
  const writes: Array<{position: number; data: Uint8Array}> = [];
  let maxEnd = 0;

  const memoryWritable = new WritableStream<StreamTargetChunk>({
    write(chunk) {
      const copy = new Uint8Array(chunk.data.byteLength);
      copy.set(chunk.data);
      writes.push({position: chunk.position, data: copy});
      const end = chunk.position + copy.byteLength;
      if (end > maxEnd) maxEnd = end;
    },
  });

  return {
    backend: 'memory',
    target: new StreamTarget(memoryWritable, {chunked: true, chunkSize: 16 * 1024 * 1024}),
    finalizeBlob: async () => {
      // Assemble chunks in order without extra double-buffering where possible
      const assembled = new Uint8Array(maxEnd);
      for (const w of writes) {
        assembled.set(w.data, w.position);
      }
      writes.length = 0;
      return new Blob([assembled.buffer], {type: mimeType});
    },
    cleanup: async () => {
      writes.length = 0;
    },
  };
}

/**
 * Generates an AudioSample filled with silence for leading delay padding in Compatibility mode.
 */
async function emitLeadingSilence(
  audioSource: AudioSampleSource,
  durationSec: number,
  numberOfChannels: number,
  sampleRate: number,
): Promise<void> {
  if (durationSec <= 0.001) return;
  const totalFrames = Math.round(durationSec * sampleRate);
  const chunkFrames = Math.min(4096, sampleRate);
  let cursorFrame = 0;

  while (cursorFrame < totalFrames) {
    const frames = Math.min(chunkFrames, totalFrames - cursorFrame);
    const silentData = new Float32Array(frames * numberOfChannels);
    const sample = new AudioSample({
      data: silentData,
      format: 'f32-planar',
      numberOfChannels,
      sampleRate,
      timestamp: cursorFrame / sampleRate,
    });
    await audioSource.add(sample);
    sample.close();
    cursorFrame += frames;
  }
}

/**
 * Applies silence cuts to a decoded AudioSample, preserving format, channel count, and sample rate.
 */
function applySilenceCutsToSample(
  sample: AudioSample,
  outputTimestampSec: number,
  mergedRanges: Array<{startSec: number; endSec: number}>,
): AudioSample {
  const frames = sample.numberOfFrames;
  const channels = sample.numberOfChannels;
  const sr = sample.sampleRate;
  const sampleEndSec = outputTimestampSec + frames / sr;

  // Fast check: does this sample overlap or come within 8ms of any muted range?
  const pad = 0.01;
  const touchesRange = mergedRanges.some(
    (r) => sampleEndSec >= r.startSec - pad && outputTimestampSec <= r.endSec + pad,
  );

  if (!touchesRange) {
    sample.setTimestamp(outputTimestampSec);
    return sample;
  }

  const planar = new Float32Array(frames * channels);
  for (let ch = 0; ch < channels; ch++) {
    const chView = planar.subarray(ch * frames, (ch + 1) * frames);
    sample.copyTo(chView, {
      planeIndex: ch,
      format: 'f32-planar',
    });
  }

  for (let i = 0; i < frames; i++) {
    const t = outputTimestampSec + i / sr;
    const gain = getSilenceGain(t, mergedRanges);
    if (gain === 1) continue;
    for (let ch = 0; ch < channels; ch++) {
      planar[ch * frames + i] *= gain;
    }
  }

  sample.close();
  return new AudioSample({
    data: planar,
    format: 'f32-planar',
    numberOfChannels: channels,
    sampleRate: sr,
    timestamp: outputTimestampSec,
  });
}

export async function processWithMediabunny(
  file: File,
  offsetMs: number,
  mode: ExportMode,
  silenceRanges: SilenceRange[],
  options?: {
    folderHandle?: FileSystemDirectoryHandleLike | null;
    saveToFolder?: boolean;
    onProgress?: (ratio: number) => void;
    onStatus?: (status: string) => void;
  },
): Promise<RemuxResult> {
  const startedAt = performance.now();
  const onProgress = options?.onProgress;
  const onStatus = options?.onStatus;
  const mergedRanges = mergeSilenceRanges(silenceRanges);
  const hasSilenceCuts = mergedRanges.length > 0;

  const ext = getSafeExtension(file.name);
  const forceMp4 = file.name.toLowerCase().endsWith('.3gp');
  const outExt = forceMp4 ? '.mp4' : ext;
  const mimeType = getMimeTypeForExt(outExt);
  const outputName = buildSyncedFileName(file.name, offsetMs, forceMp4, mergedRanges.length);

  // Fast Path: Instant Zero-Copy MP4/MOV box patching when no silence cuts & stream-copy mode
  if (mode === 'stream-copy' && !hasSilenceCuts) {
    try {
      const mp4Attempt = await tryZeroCopyMp4Sync(file, offsetMs, onProgress, onStatus);
      if (mp4Attempt.supported && mp4Attempt.blob) {
        let savedToFolder = false;
        let storageBackend: RemuxResult['storageBackend'] = 'memory';
        if (options?.saveToFolder && options?.folderHandle) {
          try {
            const granted =
              (await options.folderHandle.queryPermission?.({mode: 'readwrite'})) === 'granted' ||
              (await options.folderHandle.requestPermission?.({mode: 'readwrite'})) === 'granted';
            if (granted) {
              const fh = await options.folderHandle.getFileHandle(outputName, {create: true});
              const writable = await fh.createWritable();
              await writable.write(mp4Attempt.blob);
              await writable.close();
              savedToFolder = true;
              storageBackend = 'folder';
            }
          } catch {
            savedToFolder = false;
          }
        }
        return {
          blob: mp4Attempt.blob,
          outputName,
          elapsedMs: Math.round(performance.now() - startedAt),
          engine: 'mp4-zerocopy',
          storageBackend,
          savedToFolder,
        };
      }
    } catch {
      // Fall through cleanly to Mediabunny pipeline
    }
  }

  onStatus?.('Reading video tracks with Mediabunny...');
  onProgress?.(0.05);

  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });

  let streamHandle: SparseWritableHandle | null = null;
  let output: Output | null = null;

  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    const audioTrack = await input.getPrimaryAudioTrack();
    const totalDuration = Math.max(0.001, (await input.computeDuration()) || 1);

    if (!videoTrack) {
      throw new Error('No video track found in this file.');
    }

    const videoCodec = await videoTrack.getCodec();
    if (!videoCodec) {
      throw new Error('Unsupported video codec in this recording.');
    }

    const outputFormat = createOutputFormat(outExt);
    const supportedVideoCodecs = outputFormat.getSupportedVideoCodecs();
    if (!supportedVideoCodecs.includes(videoCodec)) {
      throw new Error(
        `This video format (${videoCodec}) cannot be copied into ${outExt.toUpperCase()} without re-encoding.`,
      );
    }

    const videoDecoderConfig = await videoTrack.getDecoderConfig();
    const needsAudioReencode = Boolean(audioTrack && (mode === 'audio-pad' || hasSilenceCuts));

    // Check browser audio encoder availability up front before allocating output target
    let targetAudioCodec: Awaited<ReturnType<typeof getFirstEncodableAudioCodec>> = null;
    if (needsAudioReencode && audioTrack) {
      const ch = (await audioTrack.getNumberOfChannels()) || 2;
      const sr = (await audioTrack.getSampleRate()) || 48000;
      const found = await getFirstEncodableAudioCodec(outputFormat.getSupportedAudioCodecs(), {
        numberOfChannels: ch,
        sampleRate: sr,
        quality: QUALITY_HIGH,
      });
      if (!found) {
        throw new Error(
          'Your browser does not support re-encoding this audio codec for silence cutting. Try Chrome or Edge on desktop/Android.',
        );
      }
      targetAudioCodec = found;
    }

    streamHandle = await createDynamicStreamTarget(
      outputName,
      file.size,
      mimeType,
      options?.saveToFolder ? options?.folderHandle : null,
    );

    output = new Output({
      format: outputFormat,
      target: streamHandle.target,
    });

    // Video is ALWAYS copied bit-for-bit without re-encoding!
    const videoSource = new EncodedVideoPacketSource(videoCodec);
    output.addVideoTrack(videoSource, {
      rotation: await videoTrack.getRotation(),
      languageCode: await videoTrack.getLanguageCode(),
    });

    // Shift rules keep ALL timestamps strictly >= 0:
    // - Positive offsetMs -> delay audio by +offsetMs/1000 (video untouched at 0)
    // - Negative offsetMs -> delay video by +|offsetMs|/1000 (audio starts at 0)
    const videoShiftSec = offsetMs < 0 ? Math.abs(offsetMs) / 1000 : 0;
    const audioShiftSec = offsetMs > 0 ? offsetMs / 1000 : 0;

    let copiedAudioSource: EncodedAudioPacketSource | null = null;
    let encodedAudioSource: AudioSampleSource | null = null;

    if (audioTrack) {
      const audioCodec = await audioTrack.getCodec();
      const lang = await audioTrack.getLanguageCode();

      if (needsAudioReencode && targetAudioCodec) {
        encodedAudioSource = new AudioSampleSource({
          codec: targetAudioCodec,
          quality: QUALITY_HIGH,
        });
        output.addAudioTrack(encodedAudioSource, {languageCode: lang});
      } else if (audioCodec && outputFormat.getSupportedAudioCodecs().includes(audioCodec)) {
        copiedAudioSource = new EncodedAudioPacketSource(audioCodec);
        output.addAudioTrack(copiedAudioSource, {languageCode: lang});
      }
    }

    await output.start();

    // 1. Copy all encoded video packets losslessly (0% quality loss)
    const videoSink = new EncodedPacketSink(videoTrack);
    let isFirstVideoPacket = true;
    const videoTask = (async () => {
      for await (const packet of videoSink.packets()) {
        const outPacket =
          videoShiftSec > 0
            ? packet.clone({timestamp: packet.timestamp + videoShiftSec})
            : packet;

        if (isFirstVideoPacket && videoDecoderConfig) {
          await videoSource.add(outPacket, {decoderConfig: videoDecoderConfig});
          isFirstVideoPacket = false;
        } else {
          await videoSource.add(outPacket);
        }

        const ratio = Math.min(0.95, packet.timestamp / totalDuration);
        onProgress?.(needsAudioReencode ? ratio * 0.5 : ratio);
      }
      videoSource.close();
    })();

    // 2. Handle audio track (either direct packet copy or sample-level silence cutting + sync)
    const audioTask = (async () => {
      if (!audioTrack) return;

      if (copiedAudioSource) {
        const audioDecoderConfig = await audioTrack.getDecoderConfig();
        const audioSink = new EncodedPacketSink(audioTrack);
        let isFirstAudioPacket = true;
        for await (const packet of audioSink.packets()) {
          const outPacket =
            audioShiftSec > 0
              ? packet.clone({timestamp: packet.timestamp + audioShiftSec})
              : packet;
          if (isFirstAudioPacket && audioDecoderConfig) {
            await copiedAudioSource.add(outPacket, {decoderConfig: audioDecoderConfig});
            isFirstAudioPacket = false;
          } else {
            await copiedAudioSource.add(outPacket);
          }
        }
        copiedAudioSource.close();
      } else if (encodedAudioSource) {
        const ch = (await audioTrack.getNumberOfChannels()) || 2;
        const sr = (await audioTrack.getSampleRate()) || 48000;

        if (audioShiftSec > 0) {
          await emitLeadingSilence(encodedAudioSource, audioShiftSec, ch, sr);
        }

        const sampleSink = new AudioSampleSink(audioTrack);
        for await (const sample of sampleSink.samples()) {
          const srcTs = sample.timestamp;
          const outTs = srcTs + audioShiftSec;
          const processed = hasSilenceCuts
            ? applySilenceCutsToSample(sample, outTs, mergedRanges)
            : (() => {
                sample.setTimestamp(outTs);
                return sample;
              })();

          await encodedAudioSource.add(processed);
          processed.close();

          const ratio = Math.min(1, 0.5 + (srcTs / totalDuration) * 0.48);
          onProgress?.(ratio);
        }
        encodedAudioSource.close();
      }
    })();

    onStatus?.(
      hasSilenceCuts
        ? `Keeping video lossless & silencing ${mergedRanges.length} selected part${mergedRanges.length > 1 ? 's' : ''}...`
        : mode === 'audio-pad'
          ? 'Keeping video lossless & syncing audio for full compatibility...'
          : 'Copying video & audio streams losslessly...',
    );

    await Promise.all([videoTask, audioTask]);
    await output.finalize();

    const blob = await streamHandle.finalizeBlob();
    await streamHandle.cleanup();

    onProgress?.(1);
    return {
      blob,
      outputName,
      elapsedMs: Math.round(performance.now() - startedAt),
      engine: 'mediabunny',
      storageBackend: streamHandle.backend,
      savedToFolder: streamHandle.backend === 'folder',
    };
  } catch (err) {
    if (output && output.state === 'started') {
      await output.cancel().catch(() => {});
    }
    if (streamHandle) {
      await streamHandle.cleanup().catch(() => {});
    }
    throw err;
  } finally {
    input.dispose();
  }
}

/**
 * Generates a 4-second test video using Mediabunny natively whose
 * audio beep plays 250ms BEFORE each bright blue visual flash.
 */
export async function generateCalibrationSampleFile(): Promise<File> {
  const width = 640;
  const height = 360;
  const fps = 30;
  const durationSec = 4;
  const totalFrames = fps * durationSec;
  const sampleRate = 48000;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas for sample video.');

  const useMp4 = Boolean(
    await getFirstEncodableVideoCodec(new Mp4OutputFormat().getSupportedVideoCodecs(), {
      width,
      height,
      quality: QUALITY_HIGH,
    }),
  );

  const format = useMp4 ? new Mp4OutputFormat() : new WebMOutputFormat();
  const videoCodec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), {
    width,
    height,
    quality: QUALITY_HIGH,
  });
  const audioCodec = await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), {
    numberOfChannels: 1,
    sampleRate,
    quality: QUALITY_HIGH,
  });

  if (!videoCodec || !audioCodec) {
    throw new Error('Your browser does not support creating the sample clip.');
  }

  const target = new BufferTarget();
  const output = new Output({format, target});

  const videoSource = new CanvasSource(canvas, {codec: videoCodec, quality: QUALITY_HIGH});
  const audioSource = new AudioBufferSource({codec: audioCodec, quality: QUALITY_HIGH});

  output.addVideoTrack(videoSource);
  output.addAudioTrack(audioSource);

  await output.start();

  // Audio clicks occur 250ms EARLY (0.75s, 1.75s, 2.75s vs flashes at 1.0s, 2.0s, 3.0s)
  const audioCtx = new OfflineAudioContext(1, sampleRate * durationSec, sampleRate);
  const audioBuffer = audioCtx.createBuffer(1, sampleRate * durationSec, sampleRate);
  const channel = audioBuffer.getChannelData(0);
  const clickTimes = [0.75, 1.75, 2.75];
  for (let i = 0; i < channel.length; i++) {
    const t = i / sampleRate;
    let s = 0;
    for (const ct of clickTimes) {
      const dt = t - ct;
      if (dt >= 0 && dt < 0.08) {
        s += Math.sin(2 * Math.PI * 980 * dt) * Math.exp(-dt * 42) * 0.85;
      }
    }
    channel[i] = Math.max(-1, Math.min(1, s));
  }
  await audioSource.add(audioBuffer);
  audioSource.close();

  // Render crisp visual flash frames at t=1.0s, 2.0s, 3.0s
  for (let f = 0; f < totalFrames; f++) {
    const t = f / fps;
    const isFlash = Math.min(Math.abs(t - 1.0), Math.abs(t - 2.0), Math.abs(t - 3.0)) < 0.045;

    ctx.fillStyle = isFlash ? '#F8FAFC' : '#090D12';
    ctx.fillRect(0, 0, width, height);

    // Center flash marker
    const size = isFlash ? 116 : 64;
    ctx.fillStyle = isFlash ? '#2563EB' : '#1E293B';
    ctx.beginPath();
    ctx.roundRect((width - size) / 2, (height - size) / 2 - 14, size, size, 16);
    ctx.fill();

    // Label
    ctx.fillStyle = isFlash ? '#0F172A' : '#94A3B8';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      isFlash ? 'FLASH' : 'Sync Test Clip (Sound is 250 ms early)',
      width / 2,
      height / 2 + 86,
    );

    // Progress bar
    const barW = width - 120;
    ctx.fillStyle = isFlash ? '#CBD5E1' : '#1E293B';
    ctx.fillRect(60, height - 42, barW, 8);
    ctx.fillStyle = '#3B82F6';
    ctx.fillRect(60, height - 42, barW * ((f + 1) / totalFrames), 8);

    await videoSource.add(t, 1 / fps);
  }
  videoSource.close();

  await output.finalize();
  if (!target.buffer) {
    throw new Error('Sample clip generation returned empty output.');
  }

  const ext = useMp4 ? '.mp4' : '.webm';
  const mime = useMp4 ? 'video/mp4' : 'video/webm';
  const blob = new Blob([target.buffer], {type: mime});
  return new File([blob], `Screen_Recording_Sync_Test_250ms${ext}`, {
    type: mime,
    lastModified: Date.now(),
  });
}

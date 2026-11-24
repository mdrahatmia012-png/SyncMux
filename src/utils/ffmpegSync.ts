import {FFmpeg, FFFSType} from '@ffmpeg/ffmpeg';
import {fetchFile, toBlobURL} from '@ffmpeg/util';
import {ExportMode} from '../types/sync';
import {buildSyncedFileName} from './formatters';
import {tryZeroCopyMp4Sync} from './mp4BoxSync';

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

export async function getFFmpeg(onLog?: (message: string) => void): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    const ffmpeg = new FFmpeg();
    if (onLog) {
      ffmpeg.on('log', ({message}) => onLog(message));
    }

    const coreURL = await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript');
    const wasmURL = await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm');

    await ffmpeg.load({
      coreURL,
      wasmURL,
    });

    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await loadPromise;
  } catch (err) {
    loadPromise = null;
    throw err;
  }
}

export interface RemuxResult {
  blob: Blob;
  outputName: string;
  elapsedMs: number;
  engine: 'mp4-zerocopy' | 'ffmpeg-wasm';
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

export async function remuxWithAudioOffset(
  file: File,
  offsetMs: number,
  mode: ExportMode,
  onProgress?: (ratio: number) => void,
  onStatus?: (status: string) => void,
): Promise<RemuxResult> {
  const startedAt = performance.now();
  const ext = getSafeExtension(file.name);
  const useMp4Output = mode === 'audio-pad' && ext === '.3gp';
  const outExt = useMp4Output ? '.mp4' : ext;
  const outputName = buildSyncedFileName(file.name, offsetMs, useMp4Output);

  // Fast Tier 1: Zero-copy ISO-BMFF MP4/MOV box patching (handles 900MB - 4GB+ in <0.5s & ~5MB RAM)
  if (mode === 'stream-copy') {
    try {
      const mp4Attempt = await tryZeroCopyMp4Sync(file, offsetMs, onProgress, onStatus);
      if (mp4Attempt.supported && mp4Attempt.blob) {
        return {
          blob: mp4Attempt.blob,
          outputName,
          elapsedMs: Math.round(performance.now() - startedAt),
          engine: 'mp4-zerocopy',
        };
      }
    } catch {
      // Fall through cleanly to FFmpeg WASM WORKERFS
    }
  }

  // Tier 2: FFmpeg WASM using WORKERFS streaming input mount (avoids duplicating input in JS/MEMFS)
  onStatus?.('Loading FFmpeg WASM engine...');
  const ffmpeg = await getFFmpeg();

  const progressHandler = ({progress}: {progress: number}) => {
    if (onProgress && Number.isFinite(progress)) {
      onProgress(Math.max(0, Math.min(1, progress)));
    }
  };
  ffmpeg.on('progress', progressHandler);

  const stamp = Date.now();
  const mountDir = `/work_${stamp}`;
  const mountedFileName = `in_${stamp}${ext}`;
  let inputPath = `${mountDir}/${mountedFileName}`;
  let mountedWorkerFs = false;
  let wroteMemfsInput = false;
  const internalOutName = `out_${stamp}${outExt}`;

  try {
    onStatus?.('Mounting recording stream...');
    try {
      await ffmpeg.createDir(mountDir);
      await ffmpeg.mount(
        FFFSType.WORKERFS,
        {blobs: [{name: mountedFileName, data: file}]},
        mountDir,
      );
      mountedWorkerFs = true;
    } catch {
      // Fallback for environments where WORKERFS mount is unavailable
      inputPath = `fallback_${stamp}${ext}`;
      await ffmpeg.writeFile(inputPath, await fetchFile(file));
      wroteMemfsInput = true;
    }

    const absSec = (Math.abs(offsetMs) / 1000).toFixed(3);
    const args: string[] = [];

    if (mode === 'stream-copy') {
      if (offsetMs > 0) {
        args.push(
          '-i',
          inputPath,
          '-itsoffset',
          absSec,
          '-i',
          inputPath,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0?',
          '-c:v',
          'copy',
          '-c:a',
          'copy',
        );
      } else if (offsetMs < 0) {
        args.push(
          '-itsoffset',
          absSec,
          '-i',
          inputPath,
          '-i',
          inputPath,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0?',
          '-c:v',
          'copy',
          '-c:a',
          'copy',
        );
      } else {
        args.push('-i', inputPath, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'copy');
      }
    } else {
      if (offsetMs > 0) {
        args.push(
          '-i',
          inputPath,
          '-map',
          '0:v:0',
          '-map',
          '0:a:0?',
          '-c:v',
          'copy',
          '-af',
          `adelay=${Math.round(offsetMs)}|${Math.round(offsetMs)}`,
          '-c:a',
          outExt === '.webm' ? 'libopus' : 'aac',
          '-b:a',
          '192k',
        );
      } else if (offsetMs < 0) {
        args.push(
          '-i',
          inputPath,
          '-map',
          '0:v:0',
          '-map',
          '0:a:0?',
          '-c:v',
          'copy',
          '-af',
          `atrim=start=${absSec},asetpts=PTS-STARTPTS`,
          '-c:a',
          outExt === '.webm' ? 'libopus' : 'aac',
          '-b:a',
          '192k',
        );
      } else {
        args.push('-i', inputPath, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'copy');
      }
    }

    if (outExt === '.mp4' || outExt === '.mov' || outExt === '.m4v') {
      args.push('-movflags', '+faststart');
    }
    args.push('-y', internalOutName);

    onStatus?.(
      mode === 'stream-copy'
        ? 'Remuxing streams (0% video quality loss)...'
        : 'Copying video stream & baking audio sync...',
    );

    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) {
      throw new Error(
        file.size > 700 * 1024 * 1024
          ? 'Browser WASM memory limit reached on this file. Switch to Pure Stream Copy (uses zero-copy MP4 patching for multi-GB files) or use the Termux CLI tab.'
          : `Mux engine exited with status ${exitCode}. Try switching export mode.`,
      );
    }

    const data = await ffmpeg.readFile(internalOutName);
    const bytes = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], {type: getMimeTypeForExt(outExt)});

    onProgress?.(1);
    return {
      blob,
      outputName,
      elapsedMs: Math.round(performance.now() - startedAt),
      engine: 'ffmpeg-wasm',
    };
  } catch (err) {
    if (file.size > 700 * 1024 * 1024 && mode === 'audio-pad') {
      throw new Error(
        'This file exceeds browser WASM memory for audio re-encoding. Switch to Pure Stream Copy for instant multi-GB MP4 syncing, or use the Termux CLI tab.',
      );
    }
    throw err;
  } finally {
    ffmpeg.off('progress', progressHandler);
    if (mountedWorkerFs) {
      await ffmpeg.unmount(mountDir).catch(() => {});
      await ffmpeg.deleteDir(mountDir).catch(() => {});
    }
    if (wroteMemfsInput) {
      await ffmpeg.deleteFile(inputPath).catch(() => {});
    }
    await ffmpeg.deleteFile(internalOutName).catch(() => {});
  }
}

/**
 * Synthesizes a genuine 4.0s MP4 calibration clip whose 1kHz sync click occurs
 * 250ms BEFORE each visual frame flash (simulating Android screen recorder audio-early bug).
 */
export async function generateCalibrationSampleFile(): Promise<File> {
  const ffmpeg = await getFFmpeg();

  const width = 480;
  const height = 270;
  const fps = 24;
  const durationSec = 4;
  const totalFrames = fps * durationSec;
  const sampleRate = 44100;
  const totalAudioSamples = sampleRate * durationSec;

  const frameSize = width * height * 4;
  const rawVideo = new Uint8Array(frameSize * totalFrames);

  for (let f = 0; f < totalFrames; f++) {
    const t = f / fps;
    const distToBeat = Math.min(Math.abs(t - 1.0), Math.abs(t - 2.0), Math.abs(t - 3.0));
    const isFlash = distToBeat < 0.045;

    const offset = f * frameSize;
    const bgR = isFlash ? 245 : 15;
    const bgG = isFlash ? 248 : 23;
    const bgB = isFlash ? 255 : 38;

    for (let p = 0; p < width * height; p++) {
      const idx = offset + p * 4;
      rawVideo[idx] = bgR;
      rawVideo[idx + 1] = bgG;
      rawVideo[idx + 2] = bgB;
      rawVideo[idx + 3] = 255;
    }

    const barW = Math.floor(((f + 1) / totalFrames) * (width - 80));
    for (let y = height - 42; y < height - 30; y++) {
      for (let x = 40; x < 40 + barW; x++) {
        const idx = offset + (y * width + x) * 4;
        rawVideo[idx] = isFlash ? 37 : 59;
        rawVideo[idx + 1] = isFlash ? 99 : 130;
        rawVideo[idx + 2] = isFlash ? 235 : 246;
        rawVideo[idx + 3] = 255;
      }
    }

    const boxSize = isFlash ? 96 : 56;
    const x0 = Math.floor((width - boxSize) / 2);
    const y0 = Math.floor((height - boxSize) / 2) - 10;
    for (let y = y0; y < y0 + boxSize; y++) {
      for (let x = x0; x < x0 + boxSize; x++) {
        const idx = offset + (y * width + x) * 4;
        if (isFlash) {
          rawVideo[idx] = 59;
          rawVideo[idx + 1] = 130;
          rawVideo[idx + 2] = 246;
        } else {
          rawVideo[idx] = 42;
          rawVideo[idx + 1] = 55;
          rawVideo[idx + 2] = 75;
        }
        rawVideo[idx + 3] = 255;
      }
    }
  }

  const wavHeaderSize = 44;
  const pcmDataSize = totalAudioSamples * 2;
  const wavBuffer = new ArrayBuffer(wavHeaderSize + pcmDataSize);
  const view = new DataView(wavBuffer);

  const writeStr = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(pos + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmDataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmDataSize, true);

  const clickTimes = [0.75, 1.75, 2.75];
  for (let i = 0; i < totalAudioSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    for (const ct of clickTimes) {
      const dt = t - ct;
      if (dt >= 0 && dt < 0.075) {
        const env = Math.exp(-dt * 42);
        sample += Math.sin(2 * Math.PI * 1050 * dt) * env * 0.85;
      }
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(wavHeaderSize + i * 2, Math.round(clamped * 32767), true);
  }

  const rawVidName = `sample_raw_${Date.now()}.rgba`;
  const rawWavName = `sample_wav_${Date.now()}.wav`;
  const outMp4Name = `sample_out_${Date.now()}.mp4`;

  try {
    await ffmpeg.writeFile(rawVidName, rawVideo);
    await ffmpeg.writeFile(rawWavName, new Uint8Array(wavBuffer));

    const code = await ffmpeg.exec([
      '-f',
      'rawvideo',
      '-pixel_format',
      'rgba',
      '-video_size',
      `${width}x${height}`,
      '-framerate',
      String(fps),
      '-i',
      rawVidName,
      '-i',
      rawWavName,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      '-movflags',
      '+faststart',
      '-y',
      outMp4Name,
    ]);

    if (code !== 0) {
      throw new Error('Could not generate calibration sample clip.');
    }

    const outData = await ffmpeg.readFile(outMp4Name);
    const outBytes = outData instanceof Uint8Array ? outData : new TextEncoder().encode(String(outData));
    const outCopy = new Uint8Array(outBytes.byteLength);
    outCopy.set(outBytes);
    const blob = new Blob([outCopy.buffer], {type: 'video/mp4'});
    return new File([blob], 'Screen_Recording_Calibration_250ms_Early.mp4', {
      type: 'video/mp4',
      lastModified: Date.now(),
    });
  } finally {
    await ffmpeg.deleteFile(rawVidName).catch(() => {});
    await ffmpeg.deleteFile(rawWavName).catch(() => {});
    await ffmpeg.deleteFile(outMp4Name).catch(() => {});
  }
}

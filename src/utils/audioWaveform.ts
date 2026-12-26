import {getDynamicWaveformDecodeCapBytes} from './storageQuota';

export interface WaveformData {
  peaks: number[];
  durationSec: number;
  isEstimated: boolean;
}

export async function extractAudioPeaks(file: File, bucketCount = 360): Promise<WaveformData> {
  const maxDecodeBytes = await getDynamicWaveformDecodeCapBytes();
  if (file.size > maxDecodeBytes) {
    return {
      peaks: [],
      durationSec: 0,
      isEstimated: true,
    };
  }

  let audioCtx: AudioContext | null = null;
  try {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioContextCtor) {
      return {peaks: [], durationSec: 0, isEstimated: true};
    }

    audioCtx = new AudioContextCtor();
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const sampleCount = channelData.length;
    const blockSize = Math.max(1, Math.floor(sampleCount / bucketCount));
    const peaks: number[] = new Array(bucketCount).fill(0);

    let maxPeak = 0.001;
    for (let i = 0; i < bucketCount; i++) {
      const start = i * blockSize;
      const end = Math.min(sampleCount, start + blockSize);
      let peak = 0;
      const step = Math.max(1, Math.floor((end - start) / 64));
      for (let j = start; j < end; j += step) {
        const abs = Math.abs(channelData[j]);
        if (abs > peak) peak = abs;
      }
      peaks[i] = peak;
      if (peak > maxPeak) maxPeak = peak;
    }

    for (let i = 0; i < peaks.length; i++) {
      peaks[i] = Math.min(1, peaks[i] / maxPeak);
    }

    return {
      peaks,
      durationSec: audioBuffer.duration,
      isEstimated: false,
    };
  } catch {
    return {
      peaks: [],
      durationSec: 0,
      isEstimated: true,
    };
  } finally {
    if (audioCtx && audioCtx.state !== 'closed') {
      await audioCtx.close().catch(() => {});
    }
  }
}

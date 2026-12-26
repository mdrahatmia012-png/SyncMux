export interface Mp4SyncAttempt {
  supported: boolean;
  blob?: Blob;
  reason?: string;
}

interface BoxHeader {
  offset: number;
  size: number;
  headerSize: number;
  type: string;
}

const CONTAINER_BOXES = new Set([
  'moov',
  'trak',
  'mdia',
  'minf',
  'stbl',
]);

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

function writeFourCC(bytes: Uint8Array, offset: number, fourcc: string): void {
  bytes[offset] = fourcc.charCodeAt(0);
  bytes[offset + 1] = fourcc.charCodeAt(1);
  bytes[offset + 2] = fourcc.charCodeAt(2);
  bytes[offset + 3] = fourcc.charCodeAt(3);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function writeUint32BE(bytes: Uint8Array, offset: number, val: number): void {
  bytes[offset] = (val >>> 24) & 0xff;
  bytes[offset + 1] = (val >>> 16) & 0xff;
  bytes[offset + 2] = (val >>> 8) & 0xff;
  bytes[offset + 3] = val & 0xff;
}

function readInt32BE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  );
}

function readUint64BE(bytes: Uint8Array, offset: number): number {
  const hi = readUint32BE(bytes, offset);
  const lo = readUint32BE(bytes, offset + 4);
  return hi * 4294967296 + lo;
}

function writeUint64BE(bytes: Uint8Array, offset: number, val: number): void {
  const hi = Math.floor(val / 4294967296);
  const lo = val >>> 0;
  writeUint32BE(bytes, offset, hi);
  writeUint32BE(bytes, offset + 4, lo);
}

function parseTopBoxHeader(bytes: Uint8Array, fileOffset: number, totalSize: number): BoxHeader {
  const size32 = readUint32BE(bytes, 0);
  const type = readFourCC(bytes, 4);
  if (size32 === 1) {
    const size64 = readUint64BE(bytes, 8);
    return {offset: fileOffset, size: size64, headerSize: 16, type};
  }
  if (size32 === 0) {
    return {offset: fileOffset, size: totalSize - fileOffset, headerSize: 8, type};
  }
  return {offset: fileOffset, size: size32, headerSize: 8, type};
}

interface ChildBox {
  type: string;
  offset: number; // relative to parent payload start or buffer start
  size: number;
  headerSize: number;
  data: Uint8Array; // full box bytes including header
}

function parseChildren(buf: Uint8Array, start: number, end: number): ChildBox[] {
  const children: ChildBox[] = [];
  let pos = start;
  while (pos + 8 <= end) {
    const size32 = readUint32BE(buf, pos);
    const type = readFourCC(buf, pos + 4);
    let headerSize = 8;
    let size = size32;
    if (size32 === 1) {
      if (pos + 16 > end) break;
      size = readUint64BE(buf, pos + 8);
      headerSize = 16;
    } else if (size32 === 0) {
      size = end - pos;
    }
    if (size < headerSize || pos + size > end) break;
    children.push({
      type,
      offset: pos,
      size,
      headerSize,
      data: buf.slice(pos, pos + size),
    });
    pos += size;
  }
  return children;
}

function wrapBox(type: string, payload: Uint8Array): Uint8Array {
  const total = 8 + payload.length;
  const out = new Uint8Array(total);
  writeUint32BE(out, 0, total);
  writeFourCC(out, 4, type);
  out.set(payload, 8);
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

interface ElstEntry {
  segmentDuration: number;
  mediaTime: number; // -1 for empty edit
  mediaRateInt: number;
  mediaRateFrac: number;
}

function parseElst(boxBytes: Uint8Array): ElstEntry[] {
  const version = boxBytes[8];
  const count = readUint32BE(boxBytes, 12);
  const entries: ElstEntry[] = [];
  let pos = 16;

  for (let i = 0; i < count; i++) {
    if (version === 1) {
      if (pos + 20 > boxBytes.length) break;
      const segDur = readUint64BE(boxBytes, pos);
      const hi = readInt32BE(boxBytes, pos + 8);
      const lo = readUint32BE(boxBytes, pos + 12);
      const mediaTime = hi === -1 && lo === 0xffffffff ? -1 : hi * 4294967296 + lo;
      const rateInt = (boxBytes[pos + 16] << 8) | boxBytes[pos + 17];
      const rateFrac = (boxBytes[pos + 18] << 8) | boxBytes[pos + 19];
      entries.push({
        segmentDuration: segDur,
        mediaTime,
        mediaRateInt: rateInt > 32767 ? rateInt - 65536 : rateInt,
        mediaRateFrac: rateFrac,
      });
      pos += 20;
    } else {
      if (pos + 12 > boxBytes.length) break;
      const segDur = readUint32BE(boxBytes, pos);
      const mediaTime = readInt32BE(boxBytes, pos + 4);
      const rateInt = (boxBytes[pos + 8] << 8) | boxBytes[pos + 9];
      const rateFrac = (boxBytes[pos + 10] << 8) | boxBytes[pos + 11];
      entries.push({
        segmentDuration: segDur,
        mediaTime,
        mediaRateInt: rateInt > 32767 ? rateInt - 65536 : rateInt,
        mediaRateFrac: rateFrac,
      });
      pos += 12;
    }
  }

  return entries;
}

function buildEdtsBox(entries: ElstEntry[]): Uint8Array {
  const needs64 = entries.some(
    (e) => e.segmentDuration > 0xffffffff || e.mediaTime > 0x7fffffff,
  );
  const version = needs64 ? 1 : 0;
  const entrySize = needs64 ? 20 : 12;
  const elstPayload = new Uint8Array(8 + entries.length * entrySize);

  elstPayload[0] = version;
  writeUint32BE(elstPayload, 4, entries.length);

  let pos = 8;
  for (const e of entries) {
    if (version === 1) {
      writeUint64BE(elstPayload, pos, Math.max(0, Math.round(e.segmentDuration)));
      if (e.mediaTime < 0) {
        writeUint32BE(elstPayload, pos + 8, 0xffffffff);
        writeUint32BE(elstPayload, pos + 12, 0xffffffff);
      } else {
        writeUint64BE(elstPayload, pos + 8, Math.round(e.mediaTime));
      }
      elstPayload[pos + 16] = (e.mediaRateInt >> 8) & 0xff;
      elstPayload[pos + 17] = e.mediaRateInt & 0xff;
      elstPayload[pos + 18] = (e.mediaRateFrac >> 8) & 0xff;
      elstPayload[pos + 19] = e.mediaRateFrac & 0xff;
      pos += 20;
    } else {
      writeUint32BE(elstPayload, pos, Math.max(0, Math.round(e.segmentDuration)) >>> 0);
      writeUint32BE(
        elstPayload,
        pos + 4,
        e.mediaTime < 0 ? 0xffffffff : Math.round(e.mediaTime) >>> 0,
      );
      elstPayload[pos + 8] = (e.mediaRateInt >> 8) & 0xff;
      elstPayload[pos + 9] = e.mediaRateInt & 0xff;
      elstPayload[pos + 10] = (e.mediaRateFrac >> 8) & 0xff;
      elstPayload[pos + 11] = e.mediaRateFrac & 0xff;
      pos += 12;
    }
  }

  const elstBox = wrapBox('elst', elstPayload);
  return wrapBox('edts', elstBox);
}

function readHeaderTimescaleDuration(fullBox: Uint8Array, isTkhd = false): {
  timescale: number;
  duration: number;
} {
  const version = fullBox[8];
  if (isTkhd) {
    if (version === 1) {
      return {timescale: 1, duration: readUint64BE(fullBox, 36)};
    }
    return {timescale: 1, duration: readUint32BE(fullBox, 28)};
  }
  if (version === 1) {
    return {
      timescale: readUint32BE(fullBox, 28),
      duration: readUint64BE(fullBox, 32),
    };
  }
  return {
    timescale: readUint32BE(fullBox, 20),
    duration: readUint32BE(fullBox, 24),
  };
}

function writeHeaderDuration(fullBox: Uint8Array, duration: number, isTkhd = false): void {
  const version = fullBox[8];
  if (isTkhd) {
    if (version === 1) {
      writeUint64BE(fullBox, 36, Math.max(0, Math.round(duration)));
    } else {
      writeUint32BE(
        fullBox,
        28,
        Math.min(0xffffffff, Math.max(0, Math.round(duration))) >>> 0,
      );
    }
    return;
  }
  if (version === 1) {
    writeUint64BE(fullBox, 32, Math.max(0, Math.round(duration)));
  } else {
    writeUint32BE(
      fullBox,
      24,
      Math.min(0xffffffff, Math.max(0, Math.round(duration))) >>> 0,
    );
  }
}

function shiftChunkOffsetsInContainer(boxBytes: Uint8Array, deltaBytes: number): Uint8Array {
  if (deltaBytes === 0) return boxBytes;
  const type = readFourCC(boxBytes, 4);

  if (type === 'stco') {
    const out = boxBytes.slice();
    const count = readUint32BE(out, 12);
    for (let i = 0; i < count; i++) {
      const pos = 16 + i * 4;
      const oldOff = readUint32BE(out, pos);
      const nextOff = oldOff + deltaBytes;
      if (nextOff > 0xffffffff) {
        throw new Error('Chunk offset exceeds 32-bit stco range.');
      }
      writeUint32BE(out, pos, nextOff >>> 0);
    }
    return out;
  }

  if (type === 'co64') {
    const out = boxBytes.slice();
    const count = readUint32BE(out, 12);
    for (let i = 0; i < count; i++) {
      const pos = 16 + i * 8;
      const oldOff = readUint64BE(out, pos);
      writeUint64BE(out, pos, oldOff + deltaBytes);
    }
    return out;
  }

  if (!CONTAINER_BOXES.has(type)) {
    return boxBytes;
  }

  const headerSize = readUint32BE(boxBytes, 0) === 1 ? 16 : 8;
  const children = parseChildren(boxBytes, headerSize, boxBytes.length);
  if (children.length === 0) return boxBytes;

  const rebuilt = children.map((child) => shiftChunkOffsetsInContainer(child.data, deltaBytes));
  return wrapBox(type, concatBytes(rebuilt));
}

function getTrackHandlerType(trakBox: Uint8Array): string | null {
  const headerSize = readUint32BE(trakBox, 0) === 1 ? 16 : 8;
  const children = parseChildren(trakBox, headerSize, trakBox.length);
  const mdia = children.find((c) => c.type === 'mdia');
  if (!mdia) return null;
  const mdiaChildren = parseChildren(mdia.data, mdia.headerSize, mdia.data.length);
  const hdlr = mdiaChildren.find((c) => c.type === 'hdlr');
  if (!hdlr || hdlr.data.length < 20) return null;
  return readFourCC(hdlr.data, 16);
}

function getTrackMediaDurationInMovieScale(
  trakBox: Uint8Array,
  movieTimescale: number,
  fallbackDuration: number,
): number {
  const headerSize = readUint32BE(trakBox, 0) === 1 ? 16 : 8;
  const children = parseChildren(trakBox, headerSize, trakBox.length);
  const mdia = children.find((c) => c.type === 'mdia');
  if (!mdia) return fallbackDuration;
  const mdiaChildren = parseChildren(mdia.data, mdia.headerSize, mdia.data.length);
  const mdhd = mdiaChildren.find((c) => c.type === 'mdhd');
  if (!mdhd) return fallbackDuration;
  const {timescale, duration} = readHeaderTimescaleDuration(mdhd.data, false);
  if (!timescale || !duration) return fallbackDuration;
  return Math.max(1, Math.round((duration / timescale) * movieTimescale));
}

/**
 * Zero-copy ISO-BMFF (MP4/MOV/M4V) audio/video offset adjuster.
 * Reads ONLY top-level box headers and the tiny `moov` metadata atom, leaving
 * multi-hundred-MB or multi-GB `mdat` media payloads untouched on disk via File.slice().
 */
export async function tryZeroCopyMp4Sync(
  file: File,
  offsetMs: number,
  onProgress?: (ratio: number) => void,
  onStatus?: (status: string) => void,
): Promise<Mp4SyncAttempt> {
  const extIdx = file.name.lastIndexOf('.');
  const ext = extIdx > 0 ? file.name.slice(extIdx).toLowerCase() : '';
  if (!['.mp4', '.m4v', '.mov'].includes(ext)) {
    return {supported: false, reason: 'Container is not MP4/MOV.'};
  }

  if (offsetMs === 0) {
    onProgress?.(1);
    return {supported: true, blob: file.slice(0, file.size, file.type || 'video/mp4')};
  }

  onStatus?.('Scanning MP4 box headers (zero-copy)...');
  onProgress?.(0.1);

  const topBoxes: BoxHeader[] = [];
  let cursor = 0;
  while (cursor + 8 <= file.size) {
    const sliceLen = Math.min(16, file.size - cursor);
    const headBytes = new Uint8Array(await file.slice(cursor, cursor + sliceLen).arrayBuffer());
    const box = parseTopBoxHeader(headBytes, cursor, file.size);
    if (box.size < box.headerSize || cursor + box.size > file.size) {
      return {supported: false, reason: 'Unrecognized top-level MP4 box layout.'};
    }
    topBoxes.push(box);
    cursor += box.size;
  }

  const hasFtyp = topBoxes.some((b) => b.type === 'ftyp');
  const moovBox = topBoxes.find((b) => b.type === 'moov');
  const firstMdat = topBoxes.find((b) => b.type === 'mdat');
  const hasMoof = topBoxes.some((b) => b.type === 'moof');

  if (!hasFtyp || !moovBox || !firstMdat || hasMoof) {
    return {
      supported: false,
      reason: hasMoof
        ? 'Fragmented MP4 requires Mediabunny remuxing.'
        : 'Standard MP4 moov/mdat structure not found.',
    };
  }

  // Safety guard: moov is typically 50 KB - 10 MB; bail gracefully if abnormal
  if (moovBox.size > 64 * 1024 * 1024) {
    return {supported: false, reason: 'MP4 moov header exceeds fast-patch threshold.'};
  }

  onStatus?.('Patching track timing offset...');
  onProgress?.(0.45);

  const moovBytes = new Uint8Array(
    await file.slice(moovBox.offset, moovBox.offset + moovBox.size).arrayBuffer(),
  );
  const moovChildren = parseChildren(moovBytes, moovBox.headerSize, moovBytes.length);

  const mvhdChild = moovChildren.find((c) => c.type === 'mvhd');
  if (!mvhdChild) {
    return {supported: false, reason: 'Missing MP4 mvhd atom.'};
  }
  const {timescale: movieTimescale, duration: movieDuration} = readHeaderTimescaleDuration(
    mvhdChild.data,
    false,
  );
  if (!movieTimescale) {
    return {supported: false, reason: 'Invalid MP4 timescale.'};
  }

  // Positive offsetMs = delay audio ('soun'). Negative offsetMs = delay video ('vide').
  const targetHandler = offsetMs > 0 ? 'soun' : 'vide';
  const delayUnits = Math.round((Math.abs(offsetMs) / 1000) * movieTimescale);

  let patchedTarget = false;
  let maxTrackDuration = movieDuration;
  const updatedMoovChildren: Uint8Array[] = [];

  for (const child of moovChildren) {
    if (child.type !== 'trak') {
      updatedMoovChildren.push(child.data);
      continue;
    }

    const handler = getTrackHandlerType(child.data);
    if (handler !== targetHandler || patchedTarget) {
      updatedMoovChildren.push(child.data);
      continue;
    }

    const trakChildren = parseChildren(child.data, child.headerSize, child.data.length);
    const tkhd = trakChildren.find((c) => c.type === 'tkhd');
    if (!tkhd) {
      updatedMoovChildren.push(child.data);
      continue;
    }

    const {duration: tkhdDuration} = readHeaderTimescaleDuration(tkhd.data, true);
    const fallbackMediaDur = getTrackMediaDurationInMovieScale(
      child.data,
      movieTimescale,
      tkhdDuration || movieDuration,
    );

    const existingEdts = trakChildren.find((c) => c.type === 'edts');
    let nextEntries: ElstEntry[] = [];

    if (existingEdts) {
      const edtsChildren = parseChildren(
        existingEdts.data,
        existingEdts.headerSize,
        existingEdts.data.length,
      );
      const existingElst = edtsChildren.find((c) => c.type === 'elst');
      if (existingElst) {
        const parsed = parseElst(existingElst.data);
        if (parsed.length > 0 && parsed[0].mediaTime < 0) {
          nextEntries = [
            {
              ...parsed[0],
              segmentDuration: parsed[0].segmentDuration + delayUnits,
            },
            ...parsed.slice(1),
          ];
        } else if (parsed.length > 0) {
          nextEntries = [
            {
              segmentDuration: delayUnits,
              mediaTime: -1,
              mediaRateInt: 1,
              mediaRateFrac: 0,
            },
            ...parsed,
          ];
        }
      }
    }

    if (nextEntries.length === 0) {
      nextEntries = [
        {
          segmentDuration: delayUnits,
          mediaTime: -1,
          mediaRateInt: 1,
          mediaRateFrac: 0,
        },
        {
          segmentDuration: fallbackMediaDur,
          mediaTime: 0,
          mediaRateInt: 1,
          mediaRateFrac: 0,
        },
      ];
    }

    const newTrackDuration = nextEntries.reduce((sum, e) => sum + e.segmentDuration, 0);
    maxTrackDuration = Math.max(maxTrackDuration, newTrackDuration);

    const updatedTkhd = tkhd.data.slice();
    writeHeaderDuration(updatedTkhd, newTrackDuration, true);
    const newEdtsBox = buildEdtsBox(nextEntries);

    const rebuiltTrakChildren: Uint8Array[] = [];
    let insertedEdts = false;
    for (const tc of trakChildren) {
      if (tc.type === 'tkhd') {
        rebuiltTrakChildren.push(updatedTkhd);
      } else if (tc.type === 'edts') {
        rebuiltTrakChildren.push(newEdtsBox);
        insertedEdts = true;
      } else {
        if (!insertedEdts && tc.type === 'mdia') {
          rebuiltTrakChildren.push(newEdtsBox);
          insertedEdts = true;
        }
        rebuiltTrakChildren.push(tc.data);
      }
    }
    if (!insertedEdts) {
      rebuiltTrakChildren.push(newEdtsBox);
    }

    updatedMoovChildren.push(wrapBox('trak', concatBytes(rebuiltTrakChildren)));
    patchedTarget = true;
  }

  if (!patchedTarget) {
    return {
      supported: false,
      reason: `Could not locate ${targetHandler === 'soun' ? 'audio' : 'video'} track inside MP4.`,
    };
  }

  // Update mvhd duration if shifted track extends total timeline
  const mvhdIdx = moovChildren.findIndex((c) => c.type === 'mvhd');
  if (mvhdIdx >= 0 && maxTrackDuration > movieDuration) {
    const updatedMvhd = updatedMoovChildren[mvhdIdx].slice();
    writeHeaderDuration(updatedMvhd, maxTrackDuration, false);
    updatedMoovChildren[mvhdIdx] = updatedMvhd;
  }

  onStatus?.('Assembling zero-copy MP4 output...');
  onProgress?.(0.8);

  let newMoovBytes = wrapBox('moov', concatBytes(updatedMoovChildren));
  const deltaBytes = newMoovBytes.length - moovBox.size;

  // If moov sits BEFORE mdat, every stco/co64 chunk offset inside moov must shift by deltaBytes
  if (moovBox.offset < firstMdat.offset && deltaBytes !== 0) {
    try {
      newMoovBytes = shiftChunkOffsetsInContainer(newMoovBytes, deltaBytes);
    } catch (err) {
      return {
        supported: false,
        reason: err instanceof Error ? err.message : 'Chunk offset update failed.',
      };
    }
  }

  const moovCopy = new Uint8Array(newMoovBytes.length);
  moovCopy.set(newMoovBytes);

  // Composite disk-backed Blob: zero copying of the multi-hundred-MB mdat payload!
  const outBlob = new Blob(
    [
      file.slice(0, moovBox.offset),
      moovCopy,
      file.slice(moovBox.offset + moovBox.size),
    ],
    {type: file.type || 'video/mp4'},
  );

  onProgress?.(1);
  return {
    supported: true,
    blob: outBlob,
  };
}

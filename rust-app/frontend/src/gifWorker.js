/**
 * Zero-dependency GIF89a Encoder Web Worker
 * - Median-Cut 256-color palette quantization
 * - Fast RGB555 lookup cache for per-pixel color indexing
 * - Spec-compliant variable-width LZW compression
 * - NETSCAPE2.0 infinite loop extension
 */

/**
 * Median-Cut quantization producing up to 256 RGB colors from sampled RGBA buffers.
 */
function buildMedianCutPalette(sampleFrames) {
  // Collect strided RGB samples (up to ~65k samples for speed & accuracy)
  const samples = [];
  for (const rgba of sampleFrames) {
    const pixelCount = rgba.length >> 2;
    const stride = Math.max(1, Math.floor(pixelCount / 24000));
    for (let i = 0; i < pixelCount; i += stride) {
      const o = i << 2;
      samples.push((rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2]);
    }
  }

  if (samples.length === 0) {
    const fallback = new Uint8Array(256 * 3);
    return fallback;
  }

  function makeBox(arr) {
    let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      const r = (c >> 16) & 255;
      const g = (c >> 8) & 255;
      const b = c & 255;
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
      if (g < gMin) gMin = g;
      if (g > gMax) gMax = g;
      if (b < bMin) bMin = b;
      if (b > bMax) bMax = b;
    }
    const rRange = rMax - rMin;
    const gRange = gMax - gMin;
    const bRange = bMax - bMin;
    const maxRange = Math.max(rRange, gRange, bRange);
    const channel = rRange >= gRange && rRange >= bRange ? 0 : gRange >= bRange ? 1 : 2;
    return { arr, maxRange, channel, score: maxRange * Math.sqrt(arr.length) };
  }

  const boxes = [makeBox(samples)];

  while (boxes.length < 256) {
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].arr.length >= 2 && boxes[i].maxRange > 0 && boxes[i].score > bestScore) {
        bestScore = boxes[i].score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;

    const box = boxes[bestIdx];
    const ch = box.channel;
    const shift = ch === 0 ? 16 : ch === 1 ? 8 : 0;
    box.arr.sort((a, b) => ((a >> shift) & 255) - ((b >> shift) & 255));

    const mid = box.arr.length >> 1;
    const left = box.arr.slice(0, mid);
    const right = box.arr.slice(mid);
    boxes.splice(bestIdx, 1, makeBox(left), makeBox(right));
  }

  const palette = new Uint8Array(256 * 3);
  for (let i = 0; i < boxes.length; i++) {
    const arr = boxes[i].arr;
    let rSum = 0, gSum = 0, bSum = 0;
    for (let j = 0; j < arr.length; j++) {
      const c = arr[j];
      rSum += (c >> 16) & 255;
      gSum += (c >> 8) & 255;
      bSum += c & 255;
    }
    const n = arr.length || 1;
    palette[i * 3] = Math.round(rSum / n);
    palette[i * 3 + 1] = Math.round(gSum / n);
    palette[i * 3 + 2] = Math.round(bSum / n);
  }
  return palette;
}

/**
 * Maps an RGBA frame to 8-bit palette indices using a lazy 15-bit RGB555 LUT.
 */
function mapFrameToIndices(rgba, palette, lut) {
  const count = rgba.length >> 2;
  const indices = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    const o = i << 2;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

    let idx = lut[key];
    if (idx === -1) {
      let best = 0;
      let bestDist = 1e12;
      for (let p = 0; p < 256; p++) {
        const p3 = p * 3;
        const dr = r - palette[p3];
        const dg = g - palette[p3 + 1];
        const db = b - palette[p3 + 2];
        const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      lut[key] = best;
      idx = best;
    }
    indices[i] = idx;
  }
  return indices;
}

/**
 * Dynamic byte buffer writer for GIF binary stream.
 */
class ByteWriter {
  constructor(initialCapacity = 65536) {
    this.buf = new Uint8Array(initialCapacity);
    this.len = 0;
  }

  _ensure(extra) {
    if (this.len + extra <= this.buf.length) return;
    let next = this.buf.length * 2;
    while (next < this.len + extra) next *= 2;
    const grown = new Uint8Array(next);
    grown.set(this.buf.subarray(0, this.len));
    this.buf = grown;
  }

  writeByte(b) {
    this._ensure(1);
    this.buf[this.len++] = b & 0xff;
  }

  writeUint16LE(v) {
    this._ensure(2);
    this.buf[this.len++] = v & 0xff;
    this.buf[this.len++] = (v >> 8) & 0xff;
  }

  writeBytes(arr) {
    this._ensure(arr.length);
    this.buf.set(arr, this.len);
    this.len += arr.length;
  }

  writeASCII(str) {
    this._ensure(str.length);
    for (let i = 0; i < str.length; i++) {
      this.buf[this.len++] = str.charCodeAt(i);
    }
  }

  toUint8Array() {
    return this.buf.slice(0, this.len);
  }
}

/**
 * GIF89a LZW encoder (minCodeSize = 8).
 * Uses an open-addressed hash table for fast dictionary lookups.
 */
const HASH_SIZE = 8192;
const HASH_MASK = HASH_SIZE - 1;
const hashKeys = new Int32Array(HASH_SIZE);
const hashVals = new Int16Array(HASH_SIZE);

function writeLzwImageData(writer, indices) {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize; // 256
  const eoiCode = clearCode + 1;      // 257

  writer.writeByte(minCodeSize);

  const subBlock = new Uint8Array(256);
  let subLen = 0;

  let bitBuf = 0;
  let bitCount = 0;

  function flushSubBlock() {
    if (subLen > 0) {
      writer.writeByte(subLen);
      for (let i = 0; i < subLen; i++) writer.writeByte(subBlock[i]);
      subLen = 0;
    }
  }

  function emitCode(code, size) {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      subBlock[subLen++] = bitBuf & 0xff;
      bitBuf >>>= 8;
      bitCount -= 8;
      if (subLen === 255) flushSubBlock();
    }
  }

  hashKeys.fill(-1);
  let nextCode = eoiCode + 1;
  let codeSize = minCodeSize + 1; // 9

  emitCode(clearCode, codeSize);

  if (indices.length > 0) {
    let prefix = indices[0];

    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const combined = (prefix << 8) | k;
      let slot = ((prefix << 5) ^ k) & HASH_MASK;

      let found = -1;
      while (hashKeys[slot] !== -1) {
        if (hashKeys[slot] === combined) {
          found = hashVals[slot];
          break;
        }
        slot = (slot + 1) & HASH_MASK;
      }

      if (found !== -1) {
        prefix = found;
      } else {
        emitCode(prefix, codeSize);

        if (nextCode < 4096) {
          hashKeys[slot] = combined;
          hashVals[slot] = nextCode;
          if (nextCode >= (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
          nextCode++;
        } else {
          emitCode(clearCode, codeSize);
          hashKeys.fill(-1);
          nextCode = eoiCode + 1;
          codeSize = minCodeSize + 1;
        }
        prefix = k;
      }
    }

    emitCode(prefix, codeSize);
  }

  emitCode(eoiCode, codeSize);
  if (bitCount > 0) {
    subBlock[subLen++] = bitBuf & 0xff;
  }
  flushSubBlock();
  writer.writeByte(0x00); // Block terminator
}

self.onmessage = (event) => {
  const { width, height, frames, delaysCs, frameOrder } = event.data;
  const order = frameOrder || frames.map((_, i) => i);
  const total = order.length;

  self.postMessage({ type: 'progress', progress: 0.05, stage: 'Building 256-color palette…' });

  // Sample start, middle, and end unique frames for a rich shared Global Color Table
  const sampleSet = [frames[0]];
  if (frames.length > 2) sampleSet.push(frames[frames.length >> 1]);
  if (frames.length > 1) sampleSet.push(frames[frames.length - 1]);
  const palette = buildMedianCutPalette(sampleSet);

  const lut = new Int16Array(32768);
  lut.fill(-1);

  // Cache quantized index arrays per unique frame (2x faster for boomerang loops!)
  const indexCache = new Array(frames.length);

  const writer = new ByteWriter(Math.max(65536, width * height * 2));

  // Header
  writer.writeASCII('GIF89a');

  // Logical Screen Descriptor
  writer.writeUint16LE(width);
  writer.writeUint16LE(height);
  writer.writeByte(0xf7); // GCT flag=1, color res=7, sort=0, size=7 (256 colors)
  writer.writeByte(0x00); // Background color index
  writer.writeByte(0x00); // Pixel aspect ratio

  // Global Color Table
  writer.writeBytes(palette);

  // NETSCAPE2.0 Infinite Loop Application Extension
  writer.writeByte(0x21);
  writer.writeByte(0xff);
  writer.writeByte(0x0b);
  writer.writeASCII('NETSCAPE2.0');
  writer.writeByte(0x03);
  writer.writeByte(0x01);
  writer.writeUint16LE(0); // 0 = loop forever
  writer.writeByte(0x00);

  for (let i = 0; i < total; i++) {
    const fIdx = order[i];
    let indices = indexCache[fIdx];
    if (!indices) {
      indices = mapFrameToIndices(frames[fIdx], palette, lut);
      indexCache[fIdx] = indices;
    }
    const delay = Math.max(2, Math.round(delaysCs[i] || 5));

    // Graphic Control Extension
    writer.writeByte(0x21);
    writer.writeByte(0xf9);
    writer.writeByte(0x04);
    writer.writeByte(0x04); // Disposal method 1 (do not dispose)
    writer.writeUint16LE(delay);
    writer.writeByte(0x00); // Transparent color index (unused)
    writer.writeByte(0x00); // Block terminator

    // Image Descriptor
    writer.writeByte(0x2c);
    writer.writeUint16LE(0);
    writer.writeUint16LE(0);
    writer.writeUint16LE(width);
    writer.writeUint16LE(height);
    writer.writeByte(0x00); // Use GCT, non-interlaced

    // LZW Image Data
    writeLzwImageData(writer, indices);

    if (i % 3 === 0 || i === total - 1) {
      self.postMessage({
        type: 'progress',
        progress: 0.12 + ((i + 1) / total) * 0.88,
        stage: `Encoding GIF frame ${i + 1} / ${total}…`,
      });
    }
  }

  // Trailer
  writer.writeByte(0x3b);

  const gifBytes = writer.toUint8Array();
  self.postMessage({ type: 'done', gifBytes }, [gifBytes.buffer]);
};

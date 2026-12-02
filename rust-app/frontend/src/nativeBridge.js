/**
 * Zero-Copy Binary Tauri v2 IPC Bridge connecting the frontend UI to the
 * native Rust + Apple Metal (wgpu) + Rayon auto-hybrid backend.
 *
 * Transfers raw ArrayBuffers / Uint8Arrays directly with zero Base64 and zero JSON array parsing.
 */

export function isTauriNative() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI__ && window.__TAURI__.core);
}

const textDecoder = new TextDecoder('utf-8');

function qualityToId(q) {
  if (q === 'fast') return 0;
  if (q === 'high') return 2;
  return 1;
}

export async function getNativeBackendInfo() {
  if (!isTauriNative()) return null;
  return window.__TAURI__.core.invoke('get_backend_info');
}

export async function solveImageNative({
  size,
  width: inW,
  height: inH,
  srcRgba,
  dstRgba,
  algorithm,
  proximityWeight,
  moveThreshold,
  quality,
}) {
  if (!isTauriNative()) return null;

  const width = inW || size;
  const height = inH || size;
  const imgBytes = width * height * 4;
  const payload = new Uint8Array(24 + imgBytes * 2);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, width, true);
  dv.setUint32(4, height, true);
  dv.setUint32(8, algorithm === 'sort' ? 1 : 0, true);
  dv.setUint32(12, qualityToId(quality), true);
  dv.setFloat32(16, proximityWeight, true);
  dv.setFloat32(20, moveThreshold, true);
  payload.set(srcRgba, 24);
  payload.set(dstRgba, 24 + imgBytes);

  const respBuf = await window.__TAURI__.core.invoke('solve_image_binary', payload);
  const rdv = new DataView(respBuf);

  const count = rdv.getUint32(0, true);
  const numSnaps = rdv.getUint32(4, true);
  const movedCount = rdv.getUint32(8, true);
  const elapsedMs = rdv.getUint32(12, true);
  const avgColorError = rdv.getFloat64(16, true);
  const engineLen = rdv.getUint32(24, true);
  const enginePadded = (engineLen + 3) & ~3;

  const engine = textDecoder.decode(new Uint8Array(respBuf, 32, engineLen));
  let offset = 32 + enginePadded;

  // Direct Int32Array views over the binary response buffer (zero JSON parsing!)
  const sourceToTarget = new Int32Array(respBuf, offset, count);
  offset += count * 4;

  const snapshots = new Array(numSnaps);
  for (let i = 0; i < numSnaps; i++) {
    snapshots[i] = new Int32Array(respBuf, offset, count);
    offset += count * 4;
  }

  return {
    sourceToTarget,
    snapshots,
    avgColorError,
    movedCount,
    elapsedMs,
    engine,
  };
}

export async function solveVideoNative({
  width,
  height,
  framesRgba,
  paletteRgba,
  includePaletteIntro,
  proximityWeight,
  quality,
}) {
  if (!isTauriNative()) return null;

  const frameBytes = width * height * 4;
  const hasPalette = Boolean(paletteRgba);
  const flags = (hasPalette ? 1 : 0) | (includePaletteIntro ? 2 : 0);

  const totalLen = 28 + (hasPalette ? frameBytes : 0) + framesRgba.length * frameBytes;
  const payload = new Uint8Array(totalLen);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, width, true);
  dv.setUint32(4, height, true);
  dv.setUint32(8, framesRgba.length, true);
  dv.setUint32(12, flags, true);
  dv.setUint32(16, qualityToId(quality), true);
  dv.setFloat32(20, proximityWeight, true);
  dv.setUint32(24, 0, true);

  let off = 28;
  if (hasPalette) {
    payload.set(paletteRgba, off);
    off += frameBytes;
  }
  for (let i = 0; i < framesRgba.length; i++) {
    payload.set(framesRgba[i], off);
    off += frameBytes;
  }

  const respBuf = await window.__TAURI__.core.invoke('solve_video_binary', payload);
  const rdv = new DataView(respBuf);

  const count = rdv.getUint32(0, true);
  const numPerms = rdv.getUint32(4, true);
  const elapsedMs = rdv.getUint32(8, true);
  const engineLen = rdv.getUint32(12, true);
  const avgColorError = rdv.getFloat64(16, true);
  const enginePadded = (engineLen + 3) & ~3;

  const engine = textDecoder.decode(new Uint8Array(respBuf, 32, engineLen));
  let offset = 32 + enginePadded;

  const perms = new Array(numPerms);
  for (let i = 0; i < numPerms; i++) {
    perms[i] = new Int32Array(respBuf, offset, count);
    offset += count * 4;
  }

  return {
    perms,
    avgColorError,
    elapsedMs,
    engine,
  };
}

export async function encodeGifNative({ width, height, framesRgba, frameOrder, delaysCs }) {
  if (!isTauriNative()) return null;

  const orderLen = frameOrder.length;
  const orderBytes = orderLen * 4;
  const delayBytes = orderLen * 2;
  const headerAndMeta = (16 + orderBytes + delayBytes + 3) & ~3;
  const frameBytes = width * height * 4;
  const payload = new Uint8Array(headerAndMeta + framesRgba.length * frameBytes);
  const dv = new DataView(payload.buffer);

  dv.setUint32(0, width, true);
  dv.setUint32(4, height, true);
  dv.setUint32(8, framesRgba.length, true);
  dv.setUint32(12, orderLen, true);

  let off = 16;
  for (let i = 0; i < orderLen; i++) {
    dv.setUint32(off, frameOrder[i], true);
    off += 4;
  }
  for (let i = 0; i < orderLen; i++) {
    dv.setUint16(off, delaysCs[i], true);
    off += 2;
  }
  off = headerAndMeta;
  for (let i = 0; i < framesRgba.length; i++) {
    payload.set(framesRgba[i], off);
    off += frameBytes;
  }

  const respBuf = await window.__TAURI__.core.invoke('encode_gif_binary', payload);
  return new Uint8Array(respBuf);
}

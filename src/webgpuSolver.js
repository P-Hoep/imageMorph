/**
 * WebGPU Compute Shader Pixel-Assignment Engine (with automatic CPU fallback)
 *
 * Uses race-free parallel disjoint strided pairwise swaps (horizontal, vertical,
 * diagonal, anti-diagonal with randomized phase offsets) to guarantee a 100%
 * strict 1-to-1 bijection across all threads with zero atomics.
 *
 * Powers both:
 *  - Image Morph Studio (Genetic Swaps + Proximity + Move Threshold + Live Snapshots)
 *  - Video Pixel-Shift (Chained Temporal Proximity + Optional Custom Palette)
 */

const SWAP_WGSL = /* wgsl */ `
struct Params {
  size: u32,
  dx: i32,
  dy: i32,
  ox: u32,
  oy: u32,
  axisMode: u32, // 0 = horizontal/diag (parity on X), 1 = vertical (parity on Y)
  stride: u32,
  _pad0: u32,
  proxK: f32,
  homeBonus: f32,
  _pad1: f32,
  _pad2: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> srcColors: array<u32>;   // packed RGBA8
@group(0) @binding(2) var<storage, read> dstColors: array<u32>;   // packed RGBA8
@group(0) @binding(3) var<storage, read> lockedMask: array<u32>;  // 1 = locked stationary
@group(0) @binding(4) var<storage, read> prevPos: array<u32>;     // packed (y << 16) | x of source pixel's origin/prev slot
@group(0) @binding(5) var<storage, read_write> perm: array<u32>;  // perm[targetSlot] = sourceIdx

fn colorDistSq(c1: u32, c2: u32) -> f32 {
  let r1 = f32(c1 & 255u);
  let g1 = f32((c1 >> 8u) & 255u);
  let b1 = f32((c1 >> 16u) & 255u);

  let r2 = f32(c2 & 255u);
  let g2 = f32((c2 >> 8u) & 255u);
  let b2 = f32((c2 >> 16u) & 255u);

  let dr = r1 - r2;
  let dg = g1 - g2;
  let db = b1 - b2;
  let rm = (r1 + r2) * 0.5;
  return (2.0 + rm * 0.00390625) * dr * dr +
         4.0 * dg * dg +
         (2.0 + (255.0 - rm) * 0.00390625) * db * db;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let size = params.size;
  let x = gid.x;
  let y = gid.y;
  if (x >= size || y >= size) {
    return;
  }

  // Disjoint leader check guarantees zero overlapping pairs across all GPU threads
  let s = params.stride;
  if (params.axisMode == 0u) {
    if ((((x + params.ox) / s) & 1u) != 0u) {
      return;
    }
  } else {
    if ((((y + params.oy) / s) & 1u) != 0u) {
      return;
    }
  }

  let bx_i = i32(x) + params.dx;
  let by_i = i32(y) + params.dy;
  if (bx_i < 0 || by_i < 0 || bx_i >= i32(size) || by_i >= i32(size)) {
    return;
  }

  let bx = u32(bx_i);
  let by = u32(by_i);
  let a = y * size + x;
  let b = by * size + bx;

  if (lockedMask[a] != 0u || lockedMask[b] != 0u) {
    return;
  }

  let sa = perm[a];
  let sb = perm[b];

  let c_sa = srcColors[sa];
  let c_sb = srcColors[sb];
  let c_da = dstColors[a];
  let c_db = dstColors[b];

  var cur = colorDistSq(c_sa, c_da) + colorDistSq(c_sb, c_db);
  var swp = colorDistSq(c_sb, c_da) + colorDistSq(c_sa, c_db);

  if (params.proxK > 0.0) {
    let pa = prevPos[sa];
    let pb = prevPos[sb];
    let pax = f32(pa & 65535u);
    let pay = f32(pa >> 16u);
    let pbx = f32(pb & 65535u);
    let pby = f32(pb >> 16u);

    let axf = f32(x);
    let ayf = f32(y);
    let bxf = f32(bx);
    let byf = f32(by);

    let dxa = pax - axf; let dya = pay - ayf;
    let dxb = pbx - bxf; let dyb = pby - byf;
    cur += params.proxK * (dxa * dxa + dya * dya + dxb * dxb + dyb * dyb);

    let sxa = pbx - axf; let sya = pby - ayf;
    let sxb = pax - bxf; let syb = pay - byf;
    swp += params.proxK * (sxa * sxa + sya * sya + sxb * sxb + syb * syb);
  }

  if (params.homeBonus > 0.0) {
    if (sa == a) { cur -= params.homeBonus; }
    if (sb == b) { cur -= params.homeBonus; }
    if (sb == a) { swp -= params.homeBonus; }
    if (sa == b) { swp -= params.homeBonus; }
  }

  if (swp < cur) {
    perm[a] = sb;
    perm[b] = sa;
  }
}
`;

const UPDATE_PREV_WGSL = /* wgsl */ `
struct SimpleParams {
  size: u32,
  count: u32,
};
@group(0) @binding(0) var<uniform> sp: SimpleParams;
@group(0) @binding(1) var<storage, read> perm: array<u32>;
@group(0) @binding(2) var<storage, read_write> prevPos: array<u32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let t = gid.x;
  if (t >= sp.count) { return; }
  let s = perm[t];
  let x = t % sp.size;
  let y = t / sp.size;
  prevPos[s] = (y << 16u) | x;
}
`;

let gpuSingleton = null;
let gpuInitPromise = null;

export async function getWebGPUEngine() {
  if (gpuSingleton) return gpuSingleton;
  if (gpuInitPromise) return gpuInitPromise;

  gpuInitPromise = (async () => {
    try {
      if (typeof navigator === 'undefined' || !navigator.gpu) return null;
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      if (!device) return null;

      const swapModule = device.createShaderModule({ code: SWAP_WGSL });
      const swapPipeline = device.createComputePipeline({
        layout: 'auto',
        compute: { module: swapModule, entryPoint: 'main' },
      });

      const prevModule = device.createShaderModule({ code: UPDATE_PREV_WGSL });
      const prevPipeline = device.createComputePipeline({
        layout: 'auto',
        compute: { module: prevModule, entryPoint: 'main' },
      });

      gpuSingleton = { device, swapPipeline, prevPipeline };
      return gpuSingleton;
    } catch (err) {
      console.warn('WebGPU unavailable, falling back to CPU workers:', err);
      return null;
    }
  })();

  return gpuInitPromise;
}

function packRgbaToU32(rgba) {
  return new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength >> 2);
}

function invertPermU32ToI32(permU32, count) {
  const sourceToTarget = new Int32Array(count);
  for (let t = 0; t < count; t++) {
    sourceToTarget[permU32[t]] = t;
  }
  return sourceToTarget;
}

function buildLockedMaskU32(srcRgba, dstRgba, count, moveThreshold) {
  const locked = new Uint32Array(count);
  if (moveThreshold <= 0.001) return locked;
  const threshSq = Math.pow(moveThreshold, 1.8) * 260000;
  for (let i = 0; i < count; i++) {
    const o = i << 2;
    const dr = srcRgba[o] - dstRgba[o];
    const dg = srcRgba[o + 1] - dstRgba[o + 1];
    const db = srcRgba[o + 2] - dstRgba[o + 2];
    const rm = (srcRgba[o] + dstRgba[o]) * 0.5;
    const d = (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;
    if (d <= threshSq) locked[i] = 1;
  }
  return locked;
}

function computeStatsFromPerm(permU32, srcRgba, dstRgba, count) {
  let errSum = 0;
  let movedCount = 0;
  for (let t = 0; t < count; t++) {
    const s = permU32[t];
    if (s !== t) movedCount++;
    const so = s << 2;
    const to = t << 2;
    const dr = srcRgba[so] - dstRgba[to];
    const dg = srcRgba[so + 1] - dstRgba[to + 1];
    const db = srcRgba[so + 2] - dstRgba[to + 2];
    errSum += Math.sqrt((dr * dr + dg * dg + db * db) / 3);
  }
  return { avgColorError: errSum / count, movedCount };
}

/**
 * Generates a coarse-to-fine schedule of disjoint GPU swap passes:
 * (dx, dy, ox, oy, axisMode, stride)
 */
function buildStrideSchedule(size, rounds, maxStrideFrac = 0.5) {
  const passes = [];
  let rng = 1234567 + size * 31;
  const randInt = (max) => {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    return (rng >>> 0) % max;
  };

  // Build geometric stride pyramid from maxStride down to 1
  const strides = [];
  let s = Math.max(1, Math.floor(size * maxStrideFrac));
  while (s >= 1) {
    strides.push(s);
    if (s === 1) break;
    s = Math.max(1, Math.floor(s * 0.62));
  }

  for (let r = 0; r < rounds; r++) {
    for (let si = 0; si < strides.length; si++) {
      const stride = strides[si];
      const ox = randInt(stride * 2);
      const oy = randInt(stride * 2);
      // 4 directions per stride: Horizontal, Vertical, Diagonal (+,+), Anti-Diagonal (+,-)
      passes.push({ dx: stride, dy: 0, ox, oy: 0, axisMode: 0, stride });
      passes.push({ dx: 0, dy: stride, ox: 0, oy, axisMode: 1, stride });
      passes.push({ dx: stride, dy: stride, ox: randInt(stride * 2), oy: 0, axisMode: 0, stride });
      passes.push({ dx: stride, dy: -stride, ox: randInt(stride * 2), oy: 0, axisMode: 0, stride });
    }
  }
  return passes;
}

/**
 * Solves a single Source -> Target image pixel assignment on WebGPU.
 */
export async function solveImageWebGPU({
  size,
  srcRgba,
  dstRgba,
  proximityWeight = 0.18,
  moveThreshold = 0,
  quality = 'balanced',
  onProgress,
  onPreview,
  isCancelled,
}) {
  const gpu = await getWebGPUEngine();
  if (!gpu) return null;

  const { device, swapPipeline } = gpu;
  const count = size * size;
  const t0 = performance.now();

  const srcU32 = packRgbaToU32(srcRgba);
  const dstU32 = packRgbaToU32(dstRgba);
  const lockedU32 = buildLockedMaskU32(srcRgba, dstRgba, count, moveThreshold);

  const initPerm = new Uint32Array(count);
  const initPrev = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    initPerm[i] = i;
    initPrev[i] = (((i / size) | 0) << 16) | (i % size);
  }

  const byteLen = count * 4;
  const mkBuf = (data, usage) => {
    const buf = device.createBuffer({ size: byteLen, usage: usage | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buf, 0, data);
    return buf;
  };

  const srcBuf = mkBuf(srcU32, GPUBufferUsage.STORAGE);
  const dstBuf = mkBuf(dstU32, GPUBufferUsage.STORAGE);
  const lockBuf = mkBuf(lockedU32, GPUBufferUsage.STORAGE);
  const prevBuf = mkBuf(initPrev, GPUBufferUsage.STORAGE);
  const permBuf = mkBuf(initPerm, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const readBuf = device.createBuffer({
    size: byteLen,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });

  const proxK = proximityWeight <= 0.001
    ? 0
    : (Math.pow(proximityWeight, 3.0) * 850000) / (2 * size * size);
  const homeBonus = Math.pow(proximityWeight, 2.5) * 1400 + Math.pow(moveThreshold, 2.0) * 1600;

  const rounds = quality === 'fast' ? 3 : quality === 'high' ? 10 : 6;
  const maxFrac = Math.max(0.15, 0.52 * (1 - Math.pow(proximityWeight, 1.5) * 0.72));
  const schedule = buildStrideSchedule(size, rounds, maxFrac);

  // Uniform buffer ring (one 48-byte uniform slice per pass in a batch)
  const UNIFORM_STRIDE = 256; // WebGPU minUniformBufferOffsetAlignment
  const batchSize = 24;
  const uniformBuf = device.createBuffer({
    size: batchSize * UNIFORM_STRIDE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const wg = Math.ceil(size / 16);
  const snapshots = [invertPermU32ToI32(initPerm, count)];
  const totalBatches = Math.ceil(schedule.length / batchSize);
  const snapStride = Math.max(1, Math.floor(totalBatches / 16));

  async function readbackPerm() {
    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(permBuf, 0, readBuf, 0, byteLen);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const copy = new Uint32Array(readBuf.getMappedRange()).slice();
    readBuf.unmap();
    return copy;
  }

  for (let b = 0; b < totalBatches; b++) {
    if (isCancelled && isCancelled()) {
      srcBuf.destroy(); dstBuf.destroy(); lockBuf.destroy(); prevBuf.destroy();
      permBuf.destroy(); readBuf.destroy(); uniformBuf.destroy();
      return null;
    }

    const startIdx = b * batchSize;
    const endIdx = Math.min(schedule.length, startIdx + batchSize);
    const n = endIdx - startIdx;

    // Pack uniforms for this batch
    const uBytes = new ArrayBuffer(n * UNIFORM_STRIDE);
    for (let i = 0; i < n; i++) {
      const step = schedule[startIdx + i];
      const base = i * UNIFORM_STRIDE;
      const u32v = new Uint32Array(uBytes, base, 12);
      const i32v = new Int32Array(uBytes, base, 12);
      const f32v = new Float32Array(uBytes, base, 12);
      u32v[0] = size;
      i32v[1] = step.dx;
      i32v[2] = step.dy;
      u32v[3] = step.ox;
      u32v[4] = step.oy;
      u32v[5] = step.axisMode;
      u32v[6] = step.stride;
      u32v[7] = 0;
      f32v[8] = proxK;
      f32v[9] = homeBonus;
      f32v[10] = 0;
      f32v[11] = 0;
    }
    device.queue.writeBuffer(uniformBuf, 0, uBytes);

    const enc = device.createCommandEncoder();
    for (let i = 0; i < n; i++) {
      const bindGroup = device.createBindGroup({
        layout: swapPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uniformBuf, offset: i * UNIFORM_STRIDE, size: 48 } },
          { binding: 1, resource: { buffer: srcBuf } },
          { binding: 2, resource: { buffer: dstBuf } },
          { binding: 3, resource: { buffer: lockBuf } },
          { binding: 4, resource: { buffer: prevBuf } },
          { binding: 5, resource: { buffer: permBuf } },
        ],
      });
      const pass = enc.beginComputePass();
      pass.setPipeline(swapPipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(wg, wg);
      pass.end();
    }
    device.queue.submit([enc.finish()]);

    if (onProgress) {
      onProgress((b + 1) / totalBatches, `WebGPU optimizing ${size}×${size}…`);
    }

    if (b % snapStride === 0 && b < totalBatches - 1) {
      const snapU32 = await readbackPerm();
      const s2t = invertPermU32ToI32(snapU32, count);
      snapshots.push(s2t);
      if (onPreview) onPreview(s2t);
    }
  }

  const finalU32 = await readbackPerm();
  const sourceToTarget = invertPermU32ToI32(finalU32, count);
  snapshots.push(sourceToTarget);
  const { avgColorError, movedCount } = computeStatsFromPerm(finalU32, srcRgba, dstRgba, count);

  srcBuf.destroy(); dstBuf.destroy(); lockBuf.destroy(); prevBuf.destroy();
  permBuf.destroy(); readBuf.destroy(); uniformBuf.destroy();

  return {
    sourceToTarget,
    snapshots,
    avgColorError,
    movedCount,
    elapsedMs: Math.round(performance.now() - t0),
    engine: 'webgpu',
  };
}

/**
 * Solves a full-length video's chained bijective pixel shifts on WebGPU.
 */
export async function solveVideoWebGPU({
  size,
  framesRgba,
  paletteRgba = null,
  includePaletteIntro = false,
  proximityWeight = 0.28,
  quality = 'balanced',
  onFrame,
  isCancelled,
}) {
  const gpu = await getWebGPUEngine();
  if (!gpu) return null;

  const { device, swapPipeline, prevPipeline } = gpu;
  const count = size * size;
  const videoFrameCount = framesRgba.length;
  const hasCustomPalette = !!paletteRgba;
  const totalOutFrames = hasCustomPalette && includePaletteIntro ? videoFrameCount + 1 : videoFrameCount;
  const t0 = performance.now();

  const conservedRgba = hasCustomPalette ? paletteRgba : framesRgba[0];
  const srcU32 = packRgbaToU32(conservedRgba);
  const emptyLock = new Uint32Array(count);

  const initPerm = new Uint32Array(count);
  const initPrev = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    initPerm[i] = i;
    initPrev[i] = (((i / size) | 0) << 16) | (i % size);
  }

  const byteLen = count * 4;
  const mkBuf = (data, usage) => {
    const buf = device.createBuffer({ size: byteLen, usage: usage | GPUBufferUsage.COPY_DST });
    if (data) device.queue.writeBuffer(buf, 0, data);
    return buf;
  };

  const srcBuf = mkBuf(srcU32, GPUBufferUsage.STORAGE);
  const dstBuf = mkBuf(null, GPUBufferUsage.STORAGE);
  const lockBuf = mkBuf(emptyLock, GPUBufferUsage.STORAGE);
  const prevBuf = mkBuf(initPrev, GPUBufferUsage.STORAGE);
  const permBuf = mkBuf(initPerm, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const readBuf = device.createBuffer({
    size: byteLen,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });

  const simpleUniform = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(simpleUniform, 0, new Uint32Array([size, count, 0, 0]));

  const prevBindGroup = device.createBindGroup({
    layout: prevPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: simpleUniform } },
      { binding: 1, resource: { buffer: permBuf } },
      { binding: 2, resource: { buffer: prevBuf } },
    ],
  });

  // Emit identity Frame 0 if using Frame 0 as palette OR if palette intro is enabled
  if (!hasCustomPalette || includePaletteIntro) {
    onFrame(0, totalOutFrames, invertPermU32ToI32(initPerm, count), 0);
  }

  const proxK = proximityWeight <= 0.001
    ? 0
    : (Math.pow(proximityWeight, 2.4) * 900000) / (2 * size * size);

  const normalRounds = quality === 'fast' ? 1 : quality === 'high' ? 4 : 2;
  const normalSchedule = buildStrideSchedule(size, normalRounds, Math.max(0.18, 0.42 - proximityWeight * 0.16));
  const firstCustomSchedule = buildStrideSchedule(size, Math.max(4, normalRounds * 2), 0.5);

  const UNIFORM_STRIDE = 256;
  const maxPasses = Math.max(normalSchedule.length, firstCustomSchedule.length);
  const uniformBuf = device.createBuffer({
    size: maxPasses * UNIFORM_STRIDE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const wg = Math.ceil(size / 16);
  const wg1d = Math.ceil(count / 256);
  const startVideoIdx = hasCustomPalette ? 0 : 1;

  for (let f = startVideoIdx; f < videoFrameCount; f++) {
    if (isCancelled && isCancelled()) {
      srcBuf.destroy(); dstBuf.destroy(); lockBuf.destroy(); prevBuf.destroy();
      permBuf.destroy(); readBuf.destroy(); uniformBuf.destroy(); simpleUniform.destroy();
      return null;
    }

    const dstRgba = framesRgba[f];
    device.queue.writeBuffer(dstBuf, 0, packRgbaToU32(dstRgba));

    const isFirstCustom = hasCustomPalette && f === 0;
    const sched = isFirstCustom ? firstCustomSchedule : normalSchedule;
    const frameProxK = isFirstCustom ? proxK * 0.35 : proxK;

    // Upload uniform table for this frame's passes
    const uBytes = new ArrayBuffer(sched.length * UNIFORM_STRIDE);
    for (let i = 0; i < sched.length; i++) {
      const step = sched[i];
      const base = i * UNIFORM_STRIDE;
      const u32v = new Uint32Array(uBytes, base, 12);
      const i32v = new Int32Array(uBytes, base, 12);
      const f32v = new Float32Array(uBytes, base, 12);
      u32v[0] = size;
      i32v[1] = step.dx;
      i32v[2] = step.dy;
      u32v[3] = step.ox;
      u32v[4] = step.oy;
      u32v[5] = step.axisMode;
      u32v[6] = step.stride;
      u32v[7] = 0;
      f32v[8] = frameProxK;
      f32v[9] = 0;
      f32v[10] = 0;
      f32v[11] = 0;
    }
    device.queue.writeBuffer(uniformBuf, 0, uBytes);

    const enc = device.createCommandEncoder();

    // Update prevPos[] on GPU from current perm[]
    const pPass = enc.beginComputePass();
    pPass.setPipeline(prevPipeline);
    pPass.setBindGroup(0, prevBindGroup);
    pPass.dispatchWorkgroups(wg1d);
    pPass.end();

    // Dispatch all disjoint pairwise swap passes for this frame
    for (let i = 0; i < sched.length; i++) {
      const bg = device.createBindGroup({
        layout: swapPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uniformBuf, offset: i * UNIFORM_STRIDE, size: 48 } },
          { binding: 1, resource: { buffer: srcBuf } },
          { binding: 2, resource: { buffer: dstBuf } },
          { binding: 3, resource: { buffer: lockBuf } },
          { binding: 4, resource: { buffer: prevBuf } },
          { binding: 5, resource: { buffer: permBuf } },
        ],
      });
      const pass = enc.beginComputePass();
      pass.setPipeline(swapPipeline);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(wg, wg);
      pass.end();
    }

    enc.copyBufferToBuffer(permBuf, 0, readBuf, 0, byteLen);
    device.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const permCopy = new Uint32Array(readBuf.getMappedRange()).slice();
    readBuf.unmap();

    const { avgColorError } = computeStatsFromPerm(permCopy, conservedRgba, dstRgba, count);
    framesRgba[f] = null; // Free frame RGBA immediately

    const outIdx = hasCustomPalette && includePaletteIntro ? f + 1 : f;
    onFrame(outIdx, totalOutFrames, invertPermU32ToI32(permCopy, count), avgColorError);
  }

  srcBuf.destroy(); dstBuf.destroy(); lockBuf.destroy(); prevBuf.destroy();
  permBuf.destroy(); readBuf.destroy(); uniformBuf.destroy(); simpleUniform.destroy();

  return {
    totalFrames: totalOutFrames,
    elapsedMs: Math.round(performance.now() - t0),
    engine: 'webgpu',
  };
}

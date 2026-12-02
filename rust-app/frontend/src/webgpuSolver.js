/**
 * High-Speed WebGPU Compute Shader Pixel-Assignment Engine (with automatic CPU fallback)
 *
 * Optimizations:
 *  - Race-free parallel disjoint strided pairwise swaps (H, V, Diag, Anti-Diag)
 *  - Dynamic uniform offsets: ONE pre-created GPUBindGroup & ONE compute pass per batch/frame
 *  - GPU-side permutation inversion (INVERT_PERM_WGSL) — eliminates CPU O(N) inversion loop
 *  - Double-buffered async readback pipelining for video (overlaps GPU solve & CPU readback)
 *  - Full rectangular (width x height) support to preserve native video aspect ratios
 */

const SWAP_WGSL = /* wgsl */ `
struct Params {
  width: u32,
  height: u32,
  dx: i32,
  dy: i32,
  ox: u32,
  oy: u32,
  axisMode: u32, // 0 = parity on X, 1 = parity on Y
  stride: u32,
  proxK: f32,
  homeBonus: f32,
  _pad0: f32,
  _pad1: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> srcColors: array<u32>;   // packed RGBA8
@group(0) @binding(2) var<storage, read> dstColors: array<u32>;   // packed RGBA8
@group(0) @binding(3) var<storage, read> lockedMask: array<u32>;  // 1 = locked stationary
@group(0) @binding(4) var<storage, read> prevPos: array<u32>;     // packed (y << 16) | x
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
  let w = params.width;
  let h = params.height;
  let x = gid.x;
  let y = gid.y;
  if (x >= w || y >= h) {
    return;
  }

  let s = params.stride;
  if (params.axisMode == 0u) {
    if ((((x + params.ox) / s) & 1u) != 0u) { return; }
  } else {
    if ((((y + params.oy) / s) & 1u) != 0u) { return; }
  }

  let bx_i = i32(x) + params.dx;
  let by_i = i32(y) + params.dy;
  if (bx_i < 0 || by_i < 0 || bx_i >= i32(w) || by_i >= i32(h)) {
    return;
  }

  let bx = u32(bx_i);
  let by = u32(by_i);
  let a = y * w + x;
  let b = by * w + bx;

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
  width: u32,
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
  let x = t % sp.width;
  let y = t / sp.width;
  prevPos[s] = (y << 16u) | x;
}
`;

const INVERT_PERM_WGSL = /* wgsl */ `
struct SimpleParams {
  width: u32,
  count: u32,
};
@group(0) @binding(0) var<uniform> sp: SimpleParams;
@group(0) @binding(1) var<storage, read> perm: array<u32>;
@group(0) @binding(2) var<storage, read_write> invPerm: array<u32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let t = gid.x;
  if (t >= sp.count) { return; }
  invPerm[perm[t]] = t;
}
`;

// GPU video frame sampler: reads GPU-copied rgba8unorm video texture (exact visible frame)
// and bilinearly downsamples into packed RGBA8 storage buffer in VRAM!
const SAMPLE_VIDEO_TEX2D_WGSL = /* wgsl */ `
struct SampleParams {
  width: u32,
  height: u32,
};
@group(0) @binding(0) var<uniform> sp: SampleParams;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var videoTex: texture_2d<f32>;
@group(0) @binding(3) var<storage, read_write> outColors: array<u32>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let x = gid.x;
  let y = gid.y;
  if (x >= sp.width || y >= sp.height) { return; }
  let uv = vec2<f32>((f32(x) + 0.5) / f32(sp.width), (f32(y) + 0.5) / f32(sp.height));
  let c = textureSampleLevel(videoTex, samp, uv, 0.0);
  let r = u32(clamp(c.r * 255.0 + 0.5, 0.0, 255.0));
  let g = u32(clamp(c.g * 255.0 + 0.5, 0.0, 255.0));
  let b = u32(clamp(c.b * 255.0 + 0.5, 0.0, 255.0));
  outColors[y * sp.width + x] = r | (g << 8u) | (b << 16u) | (255u << 24u);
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

      // Explicit bind group layout with hasDynamicOffset: true for zero-overhead pass switching
      const swapBGL = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true } },
          { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        ],
      });

      const swapPipeline = device.createComputePipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [swapBGL] }),
        compute: {
          module: device.createShaderModule({ code: SWAP_WGSL }),
          entryPoint: 'main',
        },
      });

      const prevPipeline = device.createComputePipeline({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code: UPDATE_PREV_WGSL }),
          entryPoint: 'main',
        },
      });

      const invertPipeline = device.createComputePipeline({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code: INVERT_PERM_WGSL }),
          entryPoint: 'main',
        },
      });

      const sampleTex2dPipeline = device.createComputePipeline({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code: SAMPLE_VIDEO_TEX2D_WGSL }),
          entryPoint: 'main',
        },
      });

      const linearSampler = device.createSampler({
        magFilter: 'linear',
        minFilter: 'linear',
        addressModeU: 'clamp-to-edge',
        addressModeV: 'clamp-to-edge',
      });

      gpuSingleton = {
        device,
        swapBGL,
        swapPipeline,
        prevPipeline,
        invertPipeline,
        sampleTex2dPipeline,
        linearSampler,
      };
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

/**
 * Fast strided stats estimation from GPU-inverted sourceToTarget (Int32Array).
 */
function computeFastStats(sourceToTarget, srcRgba, dstRgba, count) {
  let errSum = 0;
  let movedCount = 0;
  const stride = count > 65536 ? 4 : 1;
  let samples = 0;
  for (let s = 0; s < count; s += stride) {
    const t = sourceToTarget[s];
    if (t !== s) movedCount++;
    const so = s << 2;
    const to = t << 2;
    const dr = srcRgba[so] - dstRgba[to];
    const dg = srcRgba[so + 1] - dstRgba[to + 1];
    const db = srcRgba[so + 2] - dstRgba[to + 2];
    errSum += Math.sqrt((dr * dr + dg * dg + db * db) / 3);
    samples++;
  }
  return {
    avgColorError: errSum / Math.max(1, samples),
    movedCount: Math.min(count, movedCount * stride),
  };
}

function buildStrideSchedule(width, height, rounds, maxStrideFrac = 0.5) {
  const passes = [];
  const maxDim = Math.max(width, height);
  let rng = 1234567 + width * 31 + height * 17;
  const randInt = (max) => {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    return (rng >>> 0) % max;
  };

  const strides = [];
  let s = Math.max(1, Math.floor(maxDim * maxStrideFrac));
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
      if (stride < width) {
        passes.push({ dx: stride, dy: 0, ox, oy: 0, axisMode: 0, stride });
      }
      if (stride < height) {
        passes.push({ dx: 0, dy: stride, ox: 0, oy, axisMode: 1, stride });
      }
      if (stride < width && stride < height) {
        passes.push({ dx: stride, dy: stride, ox: randInt(stride * 2), oy: 0, axisMode: 0, stride });
        passes.push({ dx: stride, dy: -stride, ox: randInt(stride * 2), oy: 0, axisMode: 0, stride });
      }
    }
  }
  return passes;
}

function packUniformBatch(schedule, startIdx, n, width, height, proxK, homeBonus, UNIFORM_STRIDE) {
  const uBytes = new ArrayBuffer(n * UNIFORM_STRIDE);
  for (let i = 0; i < n; i++) {
    const step = schedule[startIdx + i];
    const base = i * UNIFORM_STRIDE;
    const u32v = new Uint32Array(uBytes, base, 12);
    const i32v = new Int32Array(uBytes, base, 12);
    const f32v = new Float32Array(uBytes, base, 12);
    u32v[0] = width;
    u32v[1] = height;
    i32v[2] = step.dx;
    i32v[3] = step.dy;
    u32v[4] = step.ox;
    u32v[5] = step.oy;
    u32v[6] = step.axisMode;
    u32v[7] = step.stride;
    f32v[8] = proxK;
    f32v[9] = homeBonus;
    f32v[10] = 0;
    f32v[11] = 0;
  }
  return uBytes;
}

/**
 * Solves a single Source -> Target image pixel assignment on WebGPU.
 */
export async function solveImageWebGPU({
  size,
  width: inW,
  height: inH,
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

  const { device, swapBGL, swapPipeline, invertPipeline } = gpu;
  const width = inW || size;
  const height = inH || size;
  const count = width * height;
  const t0 = performance.now();

  const srcU32 = packRgbaToU32(srcRgba);
  const dstU32 = packRgbaToU32(dstRgba);
  const lockedU32 = buildLockedMaskU32(srcRgba, dstRgba, count, moveThreshold);

  const initPerm = new Uint32Array(count);
  const initPrev = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    initPerm[i] = i;
    initPrev[i] = (((i / width) | 0) << 16) | (i % width);
  }

  const byteLen = count * 4;
  const mkBuf = (data, usage) => {
    const buf = device.createBuffer({ size: byteLen, usage: usage | GPUBufferUsage.COPY_DST });
    if (data) device.queue.writeBuffer(buf, 0, data);
    return buf;
  };

  const srcBuf = mkBuf(srcU32, GPUBufferUsage.STORAGE);
  const dstBuf = mkBuf(dstU32, GPUBufferUsage.STORAGE);
  const lockBuf = mkBuf(lockedU32, GPUBufferUsage.STORAGE);
  const prevBuf = mkBuf(initPrev, GPUBufferUsage.STORAGE);
  const permBuf = mkBuf(initPerm, GPUBufferUsage.STORAGE);
  const invBuf = mkBuf(null, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const readBuf = device.createBuffer({
    size: byteLen,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });

  const simpleUniform = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(simpleUniform, 0, new Uint32Array([width, count, 0, 0]));

  const proxK = proximityWeight <= 0.001
    ? 0
    : (Math.pow(proximityWeight, 3.0) * 850000) / (2 * count);
  const homeBonus = Math.pow(proximityWeight, 2.5) * 1400 + Math.pow(moveThreshold, 2.0) * 1600;

  const rounds = quality === 'fast' ? 3 : quality === 'high' ? 10 : 6;
  const maxFrac = Math.max(0.15, 0.52 * (1 - Math.pow(proximityWeight, 1.5) * 0.72));
  const schedule = buildStrideSchedule(width, height, rounds, maxFrac);

  const UNIFORM_STRIDE = 256;
  const batchSize = 48;
  const uniformBuf = device.createBuffer({
    size: batchSize * UNIFORM_STRIDE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  // ONE pre-created dynamic bind group for ALL swap passes!
  const swapBG = device.createBindGroup({
    layout: swapBGL,
    entries: [
      { binding: 0, resource: { buffer: uniformBuf, offset: 0, size: 48 } },
      { binding: 1, resource: { buffer: srcBuf } },
      { binding: 2, resource: { buffer: dstBuf } },
      { binding: 3, resource: { buffer: lockBuf } },
      { binding: 4, resource: { buffer: prevBuf } },
      { binding: 5, resource: { buffer: permBuf } },
    ],
  });

  const invertBG = device.createBindGroup({
    layout: invertPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: simpleUniform } },
      { binding: 1, resource: { buffer: permBuf } },
      { binding: 2, resource: { buffer: invBuf } },
    ],
  });

  const wgX = Math.ceil(width / 16);
  const wgY = Math.ceil(height / 16);
  const wg1d = Math.ceil(count / 256);

  const snapshots = [new Int32Array(initPerm)];
  const totalBatches = Math.ceil(schedule.length / batchSize);
  const maxSnaps = count > 300000 ? 5 : 9;
  const snapStride = Math.max(1, Math.floor(totalBatches / maxSnaps));

  const cleanup = () => {
    srcBuf.destroy(); dstBuf.destroy(); lockBuf.destroy(); prevBuf.destroy();
    permBuf.destroy(); invBuf.destroy(); readBuf.destroy();
    uniformBuf.destroy(); simpleUniform.destroy();
  };

  async function readbackInverted() {
    const enc = device.createCommandEncoder();
    const invPass = enc.beginComputePass();
    invPass.setPipeline(invertPipeline);
    invPass.setBindGroup(0, invertBG);
    invPass.dispatchWorkgroups(wg1d);
    invPass.end();
    enc.copyBufferToBuffer(invBuf, 0, readBuf, 0, byteLen);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const s2t = new Int32Array(readBuf.getMappedRange()).slice();
    readBuf.unmap();
    return s2t;
  }

  for (let b = 0; b < totalBatches; b++) {
    if (isCancelled && isCancelled()) {
      cleanup();
      return null;
    }

    const startIdx = b * batchSize;
    const n = Math.min(batchSize, schedule.length - startIdx);
    device.queue.writeBuffer(
      uniformBuf,
      0,
      packUniformBatch(schedule, startIdx, n, width, height, proxK, homeBonus, UNIFORM_STRIDE)
    );

    const enc = device.createCommandEncoder();
    // ONE compute pass for the entire batch!
    const pass = enc.beginComputePass();
    pass.setPipeline(swapPipeline);
    for (let i = 0; i < n; i++) {
      pass.setBindGroup(0, swapBG, [i * UNIFORM_STRIDE]);
      pass.dispatchWorkgroups(wgX, wgY);
    }
    pass.end();
    device.queue.submit([enc.finish()]);

    if (onProgress) {
      onProgress((b + 1) / totalBatches, `WebGPU optimizing ${width}×${height}…`);
    }

    if (b % snapStride === 0 && b < totalBatches - 1) {
      const s2t = await readbackInverted();
      snapshots.push(s2t);
      if (onPreview) onPreview(s2t);
    }
  }

  const sourceToTarget = await readbackInverted();
  snapshots.push(sourceToTarget);
  const { avgColorError, movedCount } = computeFastStats(sourceToTarget, srcRgba, dstRgba, count);

  cleanup();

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
 * Solves a full-length rectangular (width x height) video's chained bijective
 * pixel shifts on WebGPU using double-buffered async readback pipelining!
 */
export async function solveVideoWebGPU({
  width,
  height,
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

  const { device, swapBGL, swapPipeline, prevPipeline, invertPipeline } = gpu;
  const count = width * height;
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
    initPrev[i] = (((i / width) | 0) << 16) | (i % width);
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
  const permBuf = mkBuf(initPerm, GPUBufferUsage.STORAGE);
  const invBuf = mkBuf(null, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);

  // Double-buffered staging readback buffers so GPU & CPU overlap!
  const readBufs = [
    device.createBuffer({ size: byteLen, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
    device.createBuffer({ size: byteLen, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
  ];

  const simpleUniform = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(simpleUniform, 0, new Uint32Array([width, count, 0, 0]));

  const proxK = proximityWeight <= 0.001
    ? 0
    : (Math.pow(proximityWeight, 2.4) * 900000) / (2 * count);

  const normalRounds = quality === 'fast' ? 1 : quality === 'high' ? 4 : 2;
  const normalSchedule = buildStrideSchedule(width, height, normalRounds, Math.max(0.18, 0.42 - proximityWeight * 0.16));
  const firstCustomSchedule = buildStrideSchedule(width, height, Math.max(4, normalRounds * 2), 0.5);

  const UNIFORM_STRIDE = 256;
  const maxPasses = Math.max(normalSchedule.length, firstCustomSchedule.length);
  const uniformBuf = device.createBuffer({
    size: maxPasses * UNIFORM_STRIDE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  // Pre-build uniform bytes for normal frames ONCE (reused across all frames!)
  const normalUniformBytes = packUniformBatch(normalSchedule, 0, normalSchedule.length, width, height, proxK, 0, UNIFORM_STRIDE);
  const firstCustomUniformBytes = hasCustomPalette
    ? packUniformBatch(firstCustomSchedule, 0, firstCustomSchedule.length, width, height, proxK * 0.35, 0, UNIFORM_STRIDE)
    : null;

  const swapBG = device.createBindGroup({
    layout: swapBGL,
    entries: [
      { binding: 0, resource: { buffer: uniformBuf, offset: 0, size: 48 } },
      { binding: 1, resource: { buffer: srcBuf } },
      { binding: 2, resource: { buffer: dstBuf } },
      { binding: 3, resource: { buffer: lockBuf } },
      { binding: 4, resource: { buffer: prevBuf } },
      { binding: 5, resource: { buffer: permBuf } },
    ],
  });

  const prevBG = device.createBindGroup({
    layout: prevPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: simpleUniform } },
      { binding: 1, resource: { buffer: permBuf } },
      { binding: 2, resource: { buffer: prevBuf } },
    ],
  });

  const invertBG = device.createBindGroup({
    layout: invertPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: simpleUniform } },
      { binding: 1, resource: { buffer: permBuf } },
      { binding: 2, resource: { buffer: invBuf } },
    ],
  });

  if (!hasCustomPalette || includePaletteIntro) {
    onFrame(0, totalOutFrames, new Int32Array(initPerm), 0);
  }

  const wgX = Math.ceil(width / 16);
  const wgY = Math.ceil(height / 16);
  const wg1d = Math.ceil(count / 256);
  const startVideoIdx = hasCustomPalette ? 0 : 1;

  // Upload normal uniforms upfront if no custom first-frame override
  if (!hasCustomPalette) {
    device.queue.writeBuffer(uniformBuf, 0, normalUniformBytes);
  }

  let pending = null; // { bufIdx, outIdx, dstRgba, f }

  const flushPending = async () => {
    if (!pending) return;
    const { bufIdx, outIdx, dstRgba, f } = pending;
    pending = null;
    const rb = readBufs[bufIdx];
    await rb.mapAsync(GPUMapMode.READ);
    const s2t = new Int32Array(rb.getMappedRange()).slice();
    rb.unmap();
    const { avgColorError } = computeFastStats(s2t, conservedRgba, dstRgba, count);
    framesRgba[f] = null;
    onFrame(outIdx, totalOutFrames, s2t, avgColorError);
  };

  const cleanup = () => {
    srcBuf.destroy(); dstBuf.destroy(); lockBuf.destroy(); prevBuf.destroy();
    permBuf.destroy(); invBuf.destroy();
    readBufs[0].destroy(); readBufs[1].destroy();
    uniformBuf.destroy(); simpleUniform.destroy();
  };

  for (let f = startVideoIdx; f < videoFrameCount; f++) {
    if (isCancelled && isCancelled()) {
      if (pending) {
        try { await readBufs[pending.bufIdx].mapAsync(GPUMapMode.READ); readBufs[pending.bufIdx].unmap(); } catch {}
      }
      cleanup();
      return null;
    }

    const dstRgba = framesRgba[f];
    const isFirstCustom = hasCustomPalette && f === 0;
    const sched = isFirstCustom ? firstCustomSchedule : normalSchedule;

    if (isFirstCustom) {
      device.queue.writeBuffer(uniformBuf, 0, firstCustomUniformBytes);
    } else if (hasCustomPalette && f === 1) {
      device.queue.writeBuffer(uniformBuf, 0, normalUniformBytes);
    }

    device.queue.writeBuffer(dstBuf, 0, packRgbaToU32(dstRgba));

    const bufIdx = f & 1;
    const enc = device.createCommandEncoder();

    // ONE compute pass: update prevPos -> all strided swaps -> invert perm!
    const pass = enc.beginComputePass();
    pass.setPipeline(prevPipeline);
    pass.setBindGroup(0, prevBG);
    pass.dispatchWorkgroups(wg1d);

    pass.setPipeline(swapPipeline);
    for (let i = 0; i < sched.length; i++) {
      pass.setBindGroup(0, swapBG, [i * UNIFORM_STRIDE]);
      pass.dispatchWorkgroups(wgX, wgY);
    }

    pass.setPipeline(invertPipeline);
    pass.setBindGroup(0, invertBG);
    pass.dispatchWorkgroups(wg1d);
    pass.end();

    enc.copyBufferToBuffer(invBuf, 0, readBufs[bufIdx], 0, byteLen);
    device.queue.submit([enc.finish()]);

    // While GPU solves frame `f`, read back frame `f - 1` from the other buffer!
    await flushPending();

    const outIdx = hasCustomPalette && includePaletteIntro ? f + 1 : f;
    pending = { bufIdx, outIdx, dstRgba, f };
  }

  await flushPending();
  cleanup();

  return {
    totalFrames: totalOutFrames,
    elapsedMs: Math.round(performance.now() - t0),
    engine: 'webgpu',
  };
}

/**
 * Zero-Copy Streaming WebGPU Video Extraction + Chained Pixel-Shift Solver!
 *
 * Imports each decoded HTMLVideoElement frame directly into GPU VRAM via
 * `device.importExternalTexture({ source: video })`, downsamples it in a
 * compute shader straight into `srcBuf`/`dstBuf` without ANY Canvas2D
 * `getImageData` round-trips, and immediately runs the chained swaps in the
 * exact same command buffer!
 */
export async function solveVideoFromElementWebGPU({
  video,
  width,
  height,
  fps,
  startSec,
  durationSec,
  paletteRgba = null,
  includePaletteIntro = false,
  proximityWeight = 0.28,
  quality = 'balanced',
  seekVideoFn,
  onFrame0Ready,
  onCapturePip,
  onFrame,
  isCancelled,
}) {
  const gpu = await getWebGPUEngine();
  if (!gpu || typeof gpu.device.queue.copyExternalImageToTexture !== 'function') return null;

  const {
    device,
    swapBGL,
    swapPipeline,
    prevPipeline,
    invertPipeline,
    sampleTex2dPipeline,
    linearSampler,
  } = gpu;

  const vidW = video.videoWidth || width;
  const vidH = video.videoHeight || height;

  const count = width * height;
  const maxDur = Math.max(0.2, (video.duration || durationSec) - startSec);
  const actualDur = Math.min(durationSec, maxDur);
  const videoFrameCount = Math.max(2, Math.round(actualDur * fps) + 1);
  const hasCustomPalette = !!paletteRgba;
  const totalOutFrames = hasCustomPalette && includePaletteIntro ? videoFrameCount + 1 : videoFrameCount;
  const t0 = performance.now();

  const byteLen = count * 4;
  const mkBuf = (data, usage) => {
    const buf = device.createBuffer({ size: byteLen, usage: usage | GPUBufferUsage.COPY_DST });
    if (data) device.queue.writeBuffer(buf, 0, data);
    return buf;
  };

  // Single reusable GPU video texture sized to the exact visible video dimensions!
  // Zero per-frame bind group churn AND 100% immune to importExternalTexture UV cropping quirks!
  const videoTex = device.createTexture({
    size: [vidW, vidH, 1],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const videoTexView = videoTex.createView();

  const initPerm = new Uint32Array(count);
  const initPrev = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    initPerm[i] = i;
    initPrev[i] = (((i / width) | 0) << 16) | (i % width);
  }

  const srcBuf = mkBuf(hasCustomPalette ? packRgbaToU32(paletteRgba) : null, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const dstBuf = mkBuf(null, GPUBufferUsage.STORAGE);
  const lockBuf = mkBuf(new Uint32Array(count), GPUBufferUsage.STORAGE);
  const prevBuf = mkBuf(initPrev, GPUBufferUsage.STORAGE);
  const permBuf = mkBuf(initPerm, GPUBufferUsage.STORAGE);
  const invBuf = mkBuf(null, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);

  const readBufs = [
    device.createBuffer({ size: byteLen, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
    device.createBuffer({ size: byteLen, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
  ];

  const simpleUniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(simpleUniform, 0, new Uint32Array([width, count, 0, 0]));

  const sampleUniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(sampleUniform, 0, new Uint32Array([width, height, 0, 0]));

  // Pre-created sample bind groups (ZERO per-frame bind group allocations!)
  const sampleToSrcBG = device.createBindGroup({
    layout: sampleTex2dPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: sampleUniform } },
      { binding: 1, resource: linearSampler },
      { binding: 2, resource: videoTexView },
      { binding: 3, resource: { buffer: srcBuf } },
    ],
  });

  const sampleToDstBG = device.createBindGroup({
    layout: sampleTex2dPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: sampleUniform } },
      { binding: 1, resource: linearSampler },
      { binding: 2, resource: videoTexView },
      { binding: 3, resource: { buffer: dstBuf } },
    ],
  });

  const proxK = proximityWeight <= 0.001
    ? 0
    : (Math.pow(proximityWeight, 2.4) * 900000) / (2 * count);

  const normalRounds = quality === 'fast' ? 1 : quality === 'high' ? 4 : 2;
  const normalSchedule = buildStrideSchedule(width, height, normalRounds, Math.max(0.18, 0.42 - proximityWeight * 0.16));
  const firstCustomSchedule = buildStrideSchedule(width, height, Math.max(4, normalRounds * 2), 0.5);

  const UNIFORM_STRIDE = 256;
  const maxPasses = Math.max(normalSchedule.length, firstCustomSchedule.length);
  const uniformBuf = device.createBuffer({
    size: maxPasses * UNIFORM_STRIDE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const normalUniformBytes = packUniformBatch(normalSchedule, 0, normalSchedule.length, width, height, proxK, 0, UNIFORM_STRIDE);
  const firstCustomUniformBytes = hasCustomPalette
    ? packUniformBatch(firstCustomSchedule, 0, firstCustomSchedule.length, width, height, proxK * 0.35, 0, UNIFORM_STRIDE)
    : null;

  const swapBG = device.createBindGroup({
    layout: swapBGL,
    entries: [
      { binding: 0, resource: { buffer: uniformBuf, offset: 0, size: 48 } },
      { binding: 1, resource: { buffer: srcBuf } },
      { binding: 2, resource: { buffer: dstBuf } },
      { binding: 3, resource: { buffer: lockBuf } },
      { binding: 4, resource: { buffer: prevBuf } },
      { binding: 5, resource: { buffer: permBuf } },
    ],
  });

  const prevBG = device.createBindGroup({
    layout: prevPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: simpleUniform } },
      { binding: 1, resource: { buffer: permBuf } },
      { binding: 2, resource: { buffer: prevBuf } },
    ],
  });

  const invertBG = device.createBindGroup({
    layout: invertPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: simpleUniform } },
      { binding: 1, resource: { buffer: permBuf } },
      { binding: 2, resource: { buffer: invBuf } },
    ],
  });

  const wgX = Math.ceil(width / 16);
  const wgY = Math.ceil(height / 16);
  const wg1d = Math.ceil(count / 256);

  const cleanup = () => {
    videoTex.destroy();
    srcBuf.destroy(); dstBuf.destroy(); lockBuf.destroy(); prevBuf.destroy();
    permBuf.destroy(); invBuf.destroy();
    readBufs[0].destroy(); readBufs[1].destroy();
    uniformBuf.destroy(); simpleUniform.destroy(); sampleUniform.destroy();
  };

  if (!hasCustomPalette) {
    device.queue.writeBuffer(uniformBuf, 0, normalUniformBytes);
  } else {
    // Custom palette is already ready as the conserved pixel pool!
    if (onFrame0Ready) onFrame0Ready(paletteRgba, totalOutFrames);
    if (includePaletteIntro) {
      onFrame(0, totalOutFrames, new Int32Array(initPerm), 0);
    }
  }

  let pending = null;
  const flushPending = async () => {
    if (!pending) return;
    const { bufIdx, outIdx } = pending;
    pending = null;
    const rb = readBufs[bufIdx];
    await rb.mapAsync(GPUMapMode.READ);
    const s2t = new Int32Array(rb.getMappedRange()).slice();
    rb.unmap();
    onFrame(outIdx, totalOutFrames, s2t, 0);
  };

  try {
    for (let f = 0; f < videoFrameCount; f++) {
      if (isCancelled && isCancelled()) {
        if (pending) {
          try { await readBufs[pending.bufIdx].mapAsync(GPUMapMode.READ); readBufs[pending.bufIdx].unmap(); } catch {}
        }
        cleanup();
        return null;
      }

      const t = Math.min((video.duration || actualDur) - 0.01, startSec + (f / fps));
      await seekVideoFn(video, t);

      if (onCapturePip) {
        const outIdx = hasCustomPalette && includePaletteIntro ? f + 1 : f;
        onCapturePip(video, outIdx, f === 0);
      }

      // GPU-to-GPU copy of the exact visible video frame into videoTex (respects rotation & visibleRect!)
      device.queue.copyExternalImageToTexture(
        { source: video },
        { texture: videoTex },
        [vidW, vidH]
      );

      // If no custom palette & f === 0: sample Frame 0 directly into srcBuf on GPU and read back ONCE for WebGL2 colors
      if (!hasCustomPalette && f === 0) {
        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(sampleTex2dPipeline);
        pass.setBindGroup(0, sampleToSrcBG);
        pass.dispatchWorkgroups(wgX, wgY);
        pass.end();
        enc.copyBufferToBuffer(srcBuf, 0, readBufs[0], 0, byteLen);
        device.queue.submit([enc.finish()]);

        await readBufs[0].mapAsync(GPUMapMode.READ);
        const frame0Rgba = new Uint8ClampedArray(readBufs[0].getMappedRange().slice(0));
        readBufs[0].unmap();

        if (onFrame0Ready) onFrame0Ready(frame0Rgba, totalOutFrames);
        onFrame(0, totalOutFrames, new Int32Array(initPerm), 0);
        continue;
      }

      const isFirstCustom = hasCustomPalette && f === 0;
      const sched = isFirstCustom ? firstCustomSchedule : normalSchedule;
      if (isFirstCustom) {
        device.queue.writeBuffer(uniformBuf, 0, firstCustomUniformBytes);
      } else if (hasCustomPalette && f === 1) {
        device.queue.writeBuffer(uniformBuf, 0, normalUniformBytes);
      }

      const bufIdx = f & 1;
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();

      // 1. GPU bilinear downsample into dstBuf
      pass.setPipeline(sampleTex2dPipeline);
      pass.setBindGroup(0, sampleToDstBG);
      pass.dispatchWorkgroups(wgX, wgY);

      // 2. Update prevPos on GPU
      pass.setPipeline(prevPipeline);
      pass.setBindGroup(0, prevBG);
      pass.dispatchWorkgroups(wg1d);

      // 3. Disjoint strided pairwise swaps on GPU
      pass.setPipeline(swapPipeline);
      for (let i = 0; i < sched.length; i++) {
        pass.setBindGroup(0, swapBG, [i * UNIFORM_STRIDE]);
        pass.dispatchWorkgroups(wgX, wgY);
      }

      // 4. Invert permutation on GPU
      pass.setPipeline(invertPipeline);
      pass.setBindGroup(0, invertBG);
      pass.dispatchWorkgroups(wg1d);
      pass.end();

      enc.copyBufferToBuffer(invBuf, 0, readBufs[bufIdx], 0, byteLen);
      device.queue.submit([enc.finish()]);

      await flushPending();

      const outIdx = hasCustomPalette && includePaletteIntro ? f + 1 : f;
      pending = { bufIdx, outIdx };
    }

    await flushPending();
    cleanup();

    return {
      totalFrames: totalOutFrames,
      elapsedMs: Math.round(performance.now() - t0),
      engine: 'webgpu-zero-copy',
    };
  } catch (err) {
    console.warn('WebGPU importExternalTexture path failed, falling back:', err);
    cleanup();
    return null;
  }
}

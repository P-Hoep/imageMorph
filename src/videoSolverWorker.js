/**
 * Web Worker: Chained Bijective Video Pixel-Shift Solver
 *
 * Strictly conserves Frame 0's exact N x N pixels across every subsequent frame
 * of the video (Frame 1 .. K-1). Each frame starts from the previous frame's
 * pixel layout and minimizes perceptual color error + spatial travel from the
 * previous frame, producing fluid, temporally coherent motion.
 */

function createRng(seed = 54321) {
  let state = seed | 0;
  if (state === 0) state = 1;
  return function next() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function extractRGB(rgba, count) {
  const r = new Uint8Array(count);
  const g = new Uint8Array(count);
  const b = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const o = i << 2;
    r[i] = rgba[o];
    g[i] = rgba[o + 1];
    b[i] = rgba[o + 2];
  }
  return { r, g, b };
}

function invertPerm(targetToSource, count) {
  const sourceToTarget = new Int32Array(count);
  for (let t = 0; t < count; t++) {
    sourceToTarget[targetToSource[t]] = t;
  }
  return sourceToTarget;
}

self.onmessage = (event) => {
  const {
    jobId,
    size,
    width: inW,
    height: inH,
    framesRgba,
    paletteRgba = null,
    includePaletteIntro = false,
    proximityWeight = 0.25,
    quality = 'balanced',
  } = event.data;
  const width = inW || size;
  const height = inH || size;
  const maxDim = Math.max(width, height);
  const count = width * height;
  const videoFrameCount = framesRgba.length;
  const t0 = performance.now();

  const hasCustomPalette = !!paletteRgba;
  // Conserved pixel pool for the ENTIRE video: either custom palette image or Frame 0
  const src = extractRGB(hasCustomPalette ? paletteRgba : framesRgba[0], count);
  if (!hasCustomPalette) framesRgba[0] = null;
  const srArr = src.r, sgArr = src.g, sbArr = src.b;

  // targetToSource[t] = source pixel index sitting at slot t
  const perm = new Int32Array(count);
  for (let i = 0; i < count; i++) perm[i] = i;

  const totalOutFrames = hasCustomPalette && includePaletteIntro
    ? videoFrameCount + 1
    : videoFrameCount;

  // Emit identity frame 0 if using Frame 0 as palette OR if palette intro is enabled
  if (!hasCustomPalette || includePaletteIntro) {
    const frame0Map = invertPerm(perm, count);
    self.postMessage(
      { type: 'frame', jobId, frameIndex: 0, totalFrames: totalOutFrames, sourceToTarget: frame0Map, avgError: 0 },
      [frame0Map.buffer]
    );
  }

  // Proximity scale measured from each pixel's PREVIOUS frame position
  const proxK = proximityWeight <= 0.001
    ? 0
    : (Math.pow(proximityWeight, 2.4) * 900000) / (2 * count);

  const resScale = maxDim <= 96 ? 1.0 : maxDim <= 128 ? 0.85 : maxDim <= 192 ? 0.62 : maxDim <= 256 ? 0.45 : maxDim <= 384 ? 0.30 : maxDim <= 512 ? 0.22 : maxDim <= 768 ? 0.14 : 0.09;
  const basePasses = quality === 'fast' ? 16 : quality === 'high' ? 48 : 28;
  const passesPerFrame = Math.max(4, Math.round(basePasses * resScale));
  const attemptsPerPass = Math.round(count * (maxDim >= 512 ? 1.0 : maxDim >= 384 ? 1.15 : 1.5));

  const prevX = new Int16Array(count);
  const prevY = new Int16Array(count);
  const rng = createRng(77123 + width * 17 + height);

  // When using a custom palette image, we also solve video frame 0 (not just 1..K-1)
  const startVideoIdx = hasCustomPalette ? 0 : 1;

  for (let f = startVideoIdx; f < videoFrameCount; f++) {
    const dst = extractRGB(framesRgba[f], count);
    framesRgba[f] = null; // Free raw RGBA buffer immediately to keep RAM low on full-length videos
    const drArr = dst.r, dgArr = dst.g, dbArr = dst.b;

    // Record where every source pixel currently sits at the end of previous frame
    for (let t = 0; t < count; t++) {
      const s = perm[t];
      prevX[s] = t % width;
      prevY[s] = (t / width) | 0;
    }

    // First frame adapted from a custom palette gets extra passes & full radius for crisp convergence
    const isFirstCustomAdapt = hasCustomPalette && f === 0;
    const framePasses = isFirstCustomAdapt
      ? Math.max(passesPerFrame * 2, Math.round(64 * resScale))
      : passesPerFrame;
    const startRadius = isFirstCustomAdapt
      ? maxDim
      : Math.max(6, Math.round(maxDim * (0.55 - proximityWeight * 0.25)));
    const frameProxK = isFirstCustomAdapt ? proxK * 0.35 : proxK;

    for (let pass = 0; pass < framePasses; pass++) {
      const p = pass / framePasses;
      const maxRadius = Math.max(2, Math.round(startRadius * Math.pow(1 - p * 0.88, 1.5)));
      const globalChance = isFirstCustomAdapt
        ? (p < 0.55 ? 0.28 : 0.10)
        : (p < 0.45 ? 0.18 * (1 - proximityWeight * 0.7) : 0.06);

      for (let k = 0; k < attemptsPerPass; k++) {
        const a = (rng() * count) | 0;
        let b;
        if (rng() < globalChance) {
          b = (rng() * count) | 0;
        } else {
          let bx = (a % width) + (((rng() * 2 - 1) * maxRadius) | 0);
          let by = ((a / width) | 0) + (((rng() * 2 - 1) * maxRadius) | 0);
          if (bx < 0) bx = 0; else if (bx >= width) bx = width - 1;
          if (by < 0) by = 0; else if (by >= height) by = height - 1;
          b = by * width + bx;
        }
        if (a === b) continue;

        const sa = perm[a];
        const sb = perm[b];

        // Current cost: sa -> a, sb -> b
        let dr = srArr[sa] - drArr[a], dg = sgArr[sa] - dgArr[a], db = sbArr[sa] - dbArr[a];
        let rm = (srArr[sa] + drArr[a]) * 0.5;
        let cur = (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

        dr = srArr[sb] - drArr[b]; dg = sgArr[sb] - dgArr[b]; db = sbArr[sb] - dbArr[b];
        rm = (srArr[sb] + drArr[b]) * 0.5;
        cur += (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

        // Swapped cost: sb -> a, sa -> b
        dr = srArr[sb] - drArr[a]; dg = sgArr[sb] - dgArr[a]; db = sbArr[sb] - dbArr[a];
        rm = (srArr[sb] + drArr[a]) * 0.5;
        let swp = (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

        dr = srArr[sa] - drArr[b]; dg = sgArr[sa] - dgArr[b]; db = sbArr[sa] - dbArr[b];
        rm = (srArr[sa] + drArr[b]) * 0.5;
        swp += (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

        if (frameProxK > 0) {
          const ax = a % width, ay = (a / width) | 0;
          const bx = b % width, by = (b / width) | 0;
          const dxa = prevX[sa] - ax, dya = prevY[sa] - ay;
          const dxb = prevX[sb] - bx, dyb = prevY[sb] - by;
          cur += frameProxK * (dxa * dxa + dya * dya + dxb * dxb + dyb * dyb);

          const sxa = prevX[sb] - ax, sya = prevY[sb] - ay;
          const sxb = prevX[sa] - bx, syb = prevY[sa] - by;
          swp += frameProxK * (sxa * sxa + sya * sya + sxb * sxb + syb * syb);
        }

        if (swp < cur) {
          perm[a] = sb;
          perm[b] = sa;
        }
      }
    }

    // Compute average RGB error for this frame
    let errSum = 0;
    for (let t = 0; t < count; t++) {
      const s = perm[t];
      const dr = srArr[s] - drArr[t];
      const dg = sgArr[s] - dgArr[t];
      const db = sbArr[s] - dbArr[t];
      errSum += Math.sqrt((dr * dr + dg * dg + db * db) / 3);
    }

    const outIdx = hasCustomPalette && includePaletteIntro ? f + 1 : f;
    const frameMap = invertPerm(perm, count);
    self.postMessage(
      {
        type: 'frame',
        jobId,
        frameIndex: outIdx,
        totalFrames: totalOutFrames,
        sourceToTarget: frameMap,
        avgError: errSum / count,
      },
      [frameMap.buffer]
    );
  }

  self.postMessage({
    type: 'done',
    jobId,
    totalFrames: totalOutFrames,
    elapsedMs: Math.round(performance.now() - t0),
  });
};

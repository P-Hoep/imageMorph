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
  const { jobId, size, framesRgba, proximityWeight = 0.25, quality = 'balanced' } = event.data;
  const count = size * size;
  const totalFrames = framesRgba.length;
  const t0 = performance.now();

  // Frame 0 is the conserved pixel source for the entire video!
  const src = extractRGB(framesRgba[0], count);
  framesRgba[0] = null; // Free raw RGBA buffer immediately for long videos
  const srArr = src.r, sgArr = src.g, sbArr = src.b;

  // targetToSource[t] = source pixel index sitting at slot t
  const perm = new Int32Array(count);
  for (let i = 0; i < count; i++) perm[i] = i;

  // Frame 0 identity mapping
  const frame0Map = invertPerm(perm, count);
  self.postMessage(
    { type: 'frame', jobId, frameIndex: 0, totalFrames, sourceToTarget: frame0Map, avgError: 0 },
    [frame0Map.buffer]
  );

  // Proximity scale measured from each pixel's PREVIOUS frame position
  const proxK = proximityWeight <= 0.001
    ? 0
    : (Math.pow(proximityWeight, 2.4) * 900000) / (2 * size * size);

  // Per-frame pass count: because consecutive video frames are coherent,
  // warm-starting from the previous frame converges in far fewer passes!
  const resScale = size <= 96 ? 1.0 : size <= 128 ? 0.85 : size <= 192 ? 0.62 : size <= 256 ? 0.45 : size <= 384 ? 0.30 : 0.22;
  const basePasses = quality === 'fast' ? 16 : quality === 'high' ? 48 : 28;
  const passesPerFrame = Math.max(6, Math.round(basePasses * resScale));
  const attemptsPerPass = Math.round(count * (size >= 384 ? 1.15 : 1.5));

  const prevX = new Int16Array(count);
  const prevY = new Int16Array(count);
  const rng = createRng(77123 + size);

  for (let f = 1; f < totalFrames; f++) {
    const dst = extractRGB(framesRgba[f], count);
    framesRgba[f] = null; // Free raw RGBA buffer immediately to keep RAM low on full-length videos
    const drArr = dst.r, dgArr = dst.g, dbArr = dst.b;

    // Record where every source pixel currently sits at the end of frame f-1
    for (let t = 0; t < count; t++) {
      const s = perm[t];
      prevX[s] = t % size;
      prevY[s] = (t / size) | 0;
    }

    const startRadius = Math.max(6, Math.round(size * (0.55 - proximityWeight * 0.25)));

    for (let pass = 0; pass < passesPerFrame; pass++) {
      const p = pass / passesPerFrame;
      const maxRadius = Math.max(2, Math.round(startRadius * Math.pow(1 - p * 0.88, 1.5)));
      const globalChance = p < 0.45 ? 0.18 * (1 - proximityWeight * 0.7) : 0.06;

      for (let k = 0; k < attemptsPerPass; k++) {
        const a = (rng() * count) | 0;
        let b;
        if (rng() < globalChance) {
          b = (rng() * count) | 0;
        } else {
          let bx = (a % size) + (((rng() * 2 - 1) * maxRadius) | 0);
          let by = ((a / size) | 0) + (((rng() * 2 - 1) * maxRadius) | 0);
          if (bx < 0) bx = 0; else if (bx >= size) bx = size - 1;
          if (by < 0) by = 0; else if (by >= size) by = size - 1;
          b = by * size + bx;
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

        if (proxK > 0) {
          const ax = a % size, ay = (a / size) | 0;
          const bx = b % size, by = (b / size) | 0;
          const dxa = prevX[sa] - ax, dya = prevY[sa] - ay;
          const dxb = prevX[sb] - bx, dyb = prevY[sb] - by;
          cur += proxK * (dxa * dxa + dya * dya + dxb * dxb + dyb * dyb);

          const sxa = prevX[sb] - ax, sya = prevY[sb] - ay;
          const sxb = prevX[sa] - bx, syb = prevY[sa] - by;
          swp += proxK * (sxa * sxa + sya * sya + sxb * sxb + syb * syb);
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

    const frameMap = invertPerm(perm, count);
    self.postMessage(
      {
        type: 'frame',
        jobId,
        frameIndex: f,
        totalFrames,
        sourceToTarget: frameMap,
        avgError: errSum / count,
      },
      [frameMap.buffer]
    );
  }

  self.postMessage({
    type: 'done',
    jobId,
    totalFrames,
    elapsedMs: Math.round(performance.now() - t0),
  });
};

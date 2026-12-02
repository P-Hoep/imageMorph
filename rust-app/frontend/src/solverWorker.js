/**
 * Web Worker: Computes a bijective 1-to-1 pixel assignment (permutation)
 * mapping every pixel of the Source image onto a unique slot of the Target image.
 *
 * Supports:
 *  - High resolutions up to 512x512 (262,144 pixels)
 *  - Wide exponential Proximity Importance (Obamify-style subtle mode)
 *  - Move Threshold (locks already-close pixels in place so not every pixel has to move)
 *
 * Algorithms:
 *  - 'genetic' : Coarse-to-fine stochastic pairwise swapper (Obamify-style, fast & high-res)
 *  - 'optimal' : Epsilon-scaling Auction Algorithm (Optimal Transport) + local refinement
 *  - 'sort'    : Instant perceptual luminance + chroma sorting
 */

function perceptualColorDistSq(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const rMean = (r1 + r2) * 0.5;
  return (
    (2 + rMean * 0.00390625) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) * 0.00390625) * db * db
  );
}

// Fast deterministic PRNG (xorshift32)
function createRng(seed = 133742) {
  let state = seed | 0;
  if (state === 0) state = 1;
  return function next() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function buildPixelArrays(rgba, count) {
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

function computeStats(perm, src, dst, count) {
  let errSum = 0;
  let movedCount = 0;
  for (let t = 0; t < count; t++) {
    const s = perm[t];
    if (s !== t) movedCount++;
    const dr = src.r[s] - dst.r[t];
    const dg = src.g[s] - dst.g[t];
    const db = src.b[s] - dst.b[t];
    errSum += Math.sqrt((dr * dr + dg * dg + db * db) / 3);
  }
  return {
    avgColorError: errSum / count,
    movedCount,
  };
}

function invertPermutation(targetToSource, count) {
  const sourceToTarget = new Int32Array(count);
  for (let t = 0; t < count; t++) {
    sourceToTarget[targetToSource[t]] = t;
  }
  return sourceToTarget;
}

/**
 * Exponential proximity scale so 0% = pure color match, 20-35% = balanced,
 * 65-85% = subtle local shifts, 90-100% = ultra-subtle micro-shifts.
 */
function computeProxK(proximityWeight, size) {
  if (proximityWeight <= 0.001) return 0;
  // Exponential curve: 0% = pure color match, 45% = balanced local, 76% = subtle Obamify, 95% = ultra-subtle
  const shaped = Math.pow(proximityWeight, 3.0) * 850000;
  return shaped / (2 * size * size);
}

/**
 * Computes which pixels are locked stationary because their source color is
 * already within `moveThreshold` (0..1) of the target color at the same slot.
 */
function buildLockedMask(src, dst, count, moveThreshold) {
  const locked = new Uint8Array(count);
  if (moveThreshold <= 0.001) return { locked, freeIndices: null };

  // Max perceptual color distance squared is ~585225 (9 * 255^2).
  // Map moveThreshold (0..1) smoothly so 0.3 locks close matches, 0.7 locks most similar areas.
  const threshSq = Math.pow(moveThreshold, 1.8) * 260000;
  let freeCount = 0;
  for (let i = 0; i < count; i++) {
    const d = perceptualColorDistSq(src.r[i], src.g[i], src.b[i], dst.r[i], dst.g[i], dst.b[i]);
    if (d <= threshSq) {
      locked[i] = 1;
    } else {
      freeCount++;
    }
  }

  const freeIndices = new Int32Array(freeCount);
  let k = 0;
  for (let i = 0; i < count; i++) {
    if (!locked[i]) freeIndices[k++] = i;
  }
  return { locked, freeIndices };
}

/**
 * Algorithm 1: Genetic / Coarse-to-Fine Pairwise Swapper (Obamify-inspired)
 * Highly optimized for up to 512x512 (262,144 pixels).
 */
function solveGenetic(size, src, dst, proximityWeight, moveThreshold, quality, onProgress, onPreview) {
  const count = size * size;
  const rng = createRng(42069 + size);

  const perm = new Int32Array(count);
  for (let i = 0; i < count; i++) perm[i] = i;

  const { locked, freeIndices } = buildLockedMask(src, dst, count, moveThreshold);
  const activeCount = freeIndices ? freeIndices.length : count;

  if (activeCount < 2) {
    const snap = invertPermutation(perm, count);
    onProgress(1, 'All pixels within threshold');
    return { perm, snapshots: [snap, new Int32Array(snap)] };
  }

  const proxK = computeProxK(proximityWeight, size);
  // Subtle movement hysteresis penalty: small cost to break a pixel out of its home slot
  const homeBonus = Math.pow(proximityWeight, 2.5) * 1400 + Math.pow(moveThreshold, 2.0) * 1600;

  const srArr = src.r, sgArr = src.g, sbArr = src.b;
  const drArr = dst.r, dgArr = dst.g, dbArr = dst.b;

  // Scale pass count gracefully so high-res grids stay responsive on CPU fallback
  const resScale = size <= 128 ? 1.0 : size <= 256 ? 0.62 : size <= 384 ? 0.42 : size <= 512 ? 0.30 : size <= 768 ? 0.16 : 0.10;
  const basePasses = quality === 'fast' ? 55 : quality === 'high' ? 185 : 105;
  const totalPasses = Math.max(14, Math.round(basePasses * resScale));
  const attemptsPerPass = Math.max(activeCount, Math.round(activeCount * (size >= 384 ? 1.25 : 1.85)));

  const totalSnapshots = size >= 768 ? 6 : size >= 384 ? 14 : 22;
  const snapshots = [invertPermutation(perm, count)];
  const snapshotInterval = Math.max(1, Math.floor(totalPasses / (totalSnapshots - 1)));

  // High proximity importance shrinks the initial search radius so subtle mode focuses locally
  const startRadiusFrac = Math.max(0.12, 1.0 - Math.pow(proximityWeight, 1.4) * 0.85);
  const globalChanceBase = Math.max(0.02, 0.30 * (1 - proximityWeight * 0.92));
  let lastPreviewTime = performance.now();

  for (let pass = 0; pass < totalPasses; pass++) {
    const progress = pass / totalPasses;
    const maxRadius = Math.max(
      2,
      Math.round(size * startRadiusFrac * Math.pow(1 - progress * 0.92, 1.8))
    );
    const globalChance = progress < 0.55 ? globalChanceBase : globalChanceBase * 0.4;

    for (let k = 0; k < attemptsPerPass; k++) {
      const a = freeIndices ? freeIndices[(rng() * activeCount) | 0] : ((rng() * count) | 0);
      let b;

      if (rng() < globalChance) {
        b = freeIndices ? freeIndices[(rng() * activeCount) | 0] : ((rng() * count) | 0);
      } else {
        const ax = a % size;
        const ay = (a / size) | 0;
        let bx = ax + (((rng() * 2 - 1) * maxRadius) | 0);
        let by = ay + (((rng() * 2 - 1) * maxRadius) | 0);
        if (bx < 0) bx = 0;
        else if (bx >= size) bx = size - 1;
        if (by < 0) by = 0;
        else if (by >= size) by = size - 1;
        b = by * size + bx;
        if (locked[b]) continue;
      }

      if (a === b) continue;

      const sa = perm[a];
      const sb = perm[b];

      // Inlined perceptual color + spatial cost for maximum JS JIT speed
      const ax = a % size, ay = (a / size) | 0;
      const bx = b % size, by = (b / size) | 0;
      const sax = sa % size, say = (sa / size) | 0;
      const sbx = sb % size, sby = (sb / size) | 0;

      // Current: sa -> a, sb -> b
      let dr = srArr[sa] - drArr[a], dg = sgArr[sa] - dgArr[a], db = sbArr[sa] - dbArr[a];
      let rm = (srArr[sa] + drArr[a]) * 0.5;
      let cur = (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

      dr = srArr[sb] - drArr[b]; dg = sgArr[sb] - dgArr[b]; db = sbArr[sb] - dbArr[b];
      rm = (srArr[sb] + drArr[b]) * 0.5;
      cur += (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

      // Swapped: sb -> a, sa -> b
      dr = srArr[sb] - drArr[a]; dg = sgArr[sb] - dgArr[a]; db = sbArr[sb] - dbArr[a];
      rm = (srArr[sb] + drArr[a]) * 0.5;
      let swp = (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

      dr = srArr[sa] - drArr[b]; dg = sgArr[sa] - dgArr[b]; db = sbArr[sa] - dbArr[b];
      rm = (srArr[sa] + drArr[b]) * 0.5;
      swp += (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

      if (proxK > 0) {
        const dxa = sax - ax, dya = say - ay;
        const dxb = sbx - bx, dyb = sby - by;
        cur += proxK * (dxa * dxa + dya * dya + dxb * dxb + dyb * dyb);

        const sxa = sbx - ax, sya = sby - ay;
        const sxb = sax - bx, syb = say - by;
        swp += proxK * (sxa * sxa + sya * sya + sxb * sxb + syb * syb);
      }

      if (homeBonus > 0) {
        if (sa === a) cur -= homeBonus;
        if (sb === b) cur -= homeBonus;
        if (sb === a) swp -= homeBonus;
        if (sa === b) swp -= homeBonus;
      }

      if (swp < cur) {
        perm[a] = sb;
        perm[b] = sa;
      }
    }

    if ((pass + 1) % snapshotInterval === 0 && snapshots.length < totalSnapshots - 1) {
      snapshots.push(invertPermutation(perm, count));
    }

    if (pass % 2 === 0 || pass === totalPasses - 1) {
      onProgress((pass + 1) / totalPasses, `Optimizing ${size}×${size} pixel swaps…`);
      const now = performance.now();
      if (onPreview && now - lastPreviewTime >= 160 && pass < totalPasses - 1) {
        lastPreviewTime = now;
        onPreview(invertPermutation(perm, count));
      }
    }
  }

  snapshots.push(invertPermutation(perm, count));
  return { perm, snapshots };
}

/**
 * Algorithm 2: Instant Luminance + Hue Bucket Sorting (respects locked stationary pixels)
 */
function solveLuminanceSort(size, src, dst, proximityWeight, moveThreshold, onProgress) {
  const count = size * size;
  onProgress(0.15, 'Computing perceptual keys…');

  const { locked, freeIndices } = buildLockedMask(src, dst, count, moveThreshold);
  const perm = new Int32Array(count);
  for (let i = 0; i < count; i++) perm[i] = i;

  const active = freeIndices || (() => {
    const a = new Int32Array(count);
    for (let i = 0; i < count; i++) a[i] = i;
    return a;
  })();

  const activeCount = active.length;
  if (activeCount >= 2) {
    const srcKeys = new Float64Array(count);
    const dstKeys = new Float64Array(count);
    const srcIdx = new Int32Array(active);
    const dstIdx = new Int32Array(active);

    const spatialMix = Math.pow(proximityWeight, 1.5) * 900;

    for (let k = 0; k < activeCount; k++) {
      const i = active[k];
      const x = (i % size) / size;
      const y = ((i / size) | 0) / size;
      const spatial = (x + y * 1.37) * spatialMix;

      const sLum = 0.299 * src.r[i] + 0.587 * src.g[i] + 0.114 * src.b[i];
      const sChroma = (src.r[i] - src.b[i]) * 0.14 + (src.g[i] - src.r[i]) * 0.08;
      srcKeys[i] = sLum * 10 + sChroma + spatial;

      const dLum = 0.299 * dst.r[i] + 0.587 * dst.g[i] + 0.114 * dst.b[i];
      const dChroma = (dst.r[i] - dst.b[i]) * 0.14 + (dst.g[i] - dst.r[i]) * 0.08;
      dstKeys[i] = dLum * 10 + dChroma + spatial;
    }

    onProgress(0.55, 'Sorting source & target pixels…');
    srcIdx.sort((a, b) => srcKeys[a] - srcKeys[b]);
    dstIdx.sort((a, b) => dstKeys[a] - dstKeys[b]);

    for (let k = 0; k < activeCount; k++) {
      perm[dstIdx[k]] = srcIdx[k];
    }
  }

  const snapSteps = size >= 384 ? 12 : 18;
  const snapshots = buildSwapSnapshotsFromFinal(perm, count, snapSteps);
  onProgress(1, 'Done');
  return { perm, snapshots };
}

function buildSwapSnapshotsFromFinal(finalPerm, count, steps = 18) {
  const snapshots = [];
  const current = new Int32Array(count);
  for (let i = 0; i < count; i++) current[i] = i;
  snapshots.push(invertPermutation(current, count));

  const swaps = [];
  const sim = new Int32Array(current);
  const simPos = new Int32Array(count);
  for (let i = 0; i < count; i++) simPos[i] = i;

  for (let t = 0; t < count; t++) {
    const want = finalPerm[t];
    if (sim[t] !== want) {
      const idx = simPos[want];
      swaps.push(t, idx);
      const displaced = sim[t];
      sim[t] = want;
      sim[idx] = displaced;
      simPos[want] = t;
      simPos[displaced] = idx;
    }
  }

  const totalSwaps = swaps.length >> 1;
  for (let s = 1; s < steps; s++) {
    const targetCount = Math.floor((s / steps) * totalSwaps);
    const prevCount = Math.floor(((s - 1) / steps) * totalSwaps);
    for (let k = prevCount; k < targetCount; k++) {
      const a = swaps[k << 1];
      const b = swaps[(k << 1) + 1];
      const tmp = current[a];
      current[a] = current[b];
      current[b] = tmp;
    }
    snapshots.push(invertPermutation(current, count));
  }

  snapshots.push(invertPermutation(finalPerm, count));
  return snapshots;
}

/**
 * Algorithm 3: Hierarchical Optimal Transport (Auction Algorithm + fine refinement)
 */
function solveAuctionExact(n, src, dst, proximityWeight, onProgress, progressStart, progressEnd) {
  const count = n * n;
  const proxK = computeProxK(proximityWeight, n);

  const sx = new Int16Array(count);
  const sy = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    sx[i] = i % n;
    sy[i] = (i / n) | 0;
  }

  const maxVal = 600000 + proxK * 2 * n * n;
  const benefit = new Float32Array(count * count);
  for (let s = 0; s < count; s++) {
    const sr = src.r[s], sg = src.g[s], sb = src.b[s];
    const x1 = sx[s], y1 = sy[s];
    const row = s * count;
    for (let t = 0; t < count; t++) {
      const c = perceptualColorDistSq(sr, sg, sb, dst.r[t], dst.g[t], dst.b[t]);
      const dx = x1 - sx[t];
      const dy = y1 - sy[t];
      benefit[row + t] = maxVal - (c + proxK * (dx * dx + dy * dy));
    }
  }

  const prices = new Float64Array(count);
  const ownerOfTarget = new Int32Array(count);
  const targetOfSource = new Int32Array(count);
  const unassignedQueue = new Int32Array(count * 4);

  const epsilons = [60000, 12000, 2500, 500];
  for (let eIdx = 0; eIdx < epsilons.length; eIdx++) {
    const eps = epsilons[eIdx];
    ownerOfTarget.fill(-1);
    targetOfSource.fill(-1);

    let qHead = 0, qTail = 0;
    for (let s = 0; s < count; s++) unassignedQueue[qTail++] = s;

    let iter = 0;
    const maxIter = count * 85;
    while (qHead < qTail && iter < maxIter) {
      const s = unassignedQueue[qHead++];
      if (qHead >= unassignedQueue.length) qHead = 0;
      if (targetOfSource[s] !== -1) continue;

      const row = s * count;
      let bestT = 0, bestVal = -1e18, secondVal = -1e18;
      for (let t = 0; t < count; t++) {
        const v = benefit[row + t] - prices[t];
        if (v > bestVal) {
          secondVal = bestVal;
          bestVal = v;
          bestT = t;
        } else if (v > secondVal) {
          secondVal = v;
        }
      }

      prices[bestT] += bestVal - secondVal + eps;
      const prevOwner = ownerOfTarget[bestT];
      if (prevOwner !== -1) {
        targetOfSource[prevOwner] = -1;
        unassignedQueue[qTail++] = prevOwner;
        if (qTail >= unassignedQueue.length) qTail = 0;
      }

      ownerOfTarget[bestT] = s;
      targetOfSource[s] = bestT;
      iter++;
    }

    let nextFree = 0;
    for (let s = 0; s < count; s++) {
      if (targetOfSource[s] === -1) {
        while (ownerOfTarget[nextFree] !== -1) nextFree++;
        ownerOfTarget[nextFree] = s;
        targetOfSource[s] = nextFree;
      }
    }

    const p = progressStart + ((eIdx + 1) / epsilons.length) * (progressEnd - progressStart);
    onProgress(p, `Solving Optimal Transport (ε=${eps})…`);
  }

  return ownerOfTarget;
}

function downsampleRGB(src, size, coarseSize) {
  const count = coarseSize * coarseSize;
  const r = new Uint8Array(count);
  const g = new Uint8Array(count);
  const b = new Uint8Array(count);
  const scale = size / coarseSize;

  for (let cy = 0; cy < coarseSize; cy++) {
    for (let cx = 0; cx < coarseSize; cx++) {
      const x0 = Math.floor(cx * scale);
      const x1 = Math.min(size, Math.max(x0 + 1, Math.floor((cx + 1) * scale)));
      const y0 = Math.floor(cy * scale);
      const y1 = Math.min(size, Math.max(y0 + 1, Math.floor((cy + 1) * scale)));
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = y * size + x;
          sr += src.r[idx];
          sg += src.g[idx];
          sb += src.b[idx];
          n++;
        }
      }
      const ci = cy * coarseSize + cx;
      r[ci] = Math.round(sr / n);
      g[ci] = Math.round(sg / n);
      b[ci] = Math.round(sb / n);
    }
  }
  return { r, g, b };
}

function solveOptimalTransport(size, src, dst, proximityWeight, moveThreshold, quality, onProgress) {
  const count = size * size;
  const { locked, freeIndices } = buildLockedMask(src, dst, count, moveThreshold);

  const coarseSize = Math.min(28, size);
  onProgress(0.05, `Computing ${coarseSize}×${coarseSize} Optimal Transport…`);
  const cSrc = coarseSize === size ? src : downsampleRGB(src, size, coarseSize);
  const cDst = coarseSize === size ? dst : downsampleRGB(dst, size, coarseSize);
  const coarsePerm = solveAuctionExact(coarseSize, cSrc, cDst, proximityWeight, onProgress, 0.05, 0.45);

  const perm = new Int32Array(count);
  for (let i = 0; i < count; i++) perm[i] = i;

  // Lift coarse blocks for unlocked pixels only
  const bucketsSrc = Array.from({ length: coarseSize * coarseSize }, () => []);
  const bucketsDst = Array.from({ length: coarseSize * coarseSize }, () => []);
  for (let y = 0; y < size; y++) {
    const cy = Math.min(coarseSize - 1, Math.floor((y * coarseSize) / size));
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (locked[idx]) continue;
      const cx = Math.min(coarseSize - 1, Math.floor((x * coarseSize) / size));
      const bi = cy * coarseSize + cx;
      bucketsSrc[bi].push(idx);
      bucketsDst[bi].push(idx);
    }
  }

  const leftoverSrc = [];
  const leftoverDst = [];
  for (let ct = 0; ct < coarseSize * coarseSize; ct++) {
    const cs = coarsePerm[ct];
    const sList = bucketsSrc[cs];
    const tList = bucketsDst[ct];
    const common = Math.min(sList.length, tList.length);
    for (let i = 0; i < common; i++) perm[tList[i]] = sList[i];
    for (let i = common; i < sList.length; i++) leftoverSrc.push(sList[i]);
    for (let i = common; i < tList.length; i++) leftoverDst.push(tList[i]);
  }
  for (let i = 0; i < leftoverDst.length; i++) perm[leftoverDst[i]] = leftoverSrc[i];

  // Fine local refinement pass
  const activeCount = freeIndices ? freeIndices.length : count;
  if (activeCount >= 2) {
    const rng = createRng(99123 + size);
    const proxK = computeProxK(proximityWeight, size);
    const homeBonus = Math.pow(proximityWeight, 2.5) * 1400 + Math.pow(moveThreshold, 2.0) * 1600;
    const srArr = src.r, sgArr = src.g, sbArr = src.b;
    const drArr = dst.r, dgArr = dst.g, dbArr = dst.b;

    const resScale = size <= 128 ? 1.0 : size <= 256 ? 0.58 : size <= 384 ? 0.36 : 0.24;
    const baseRefine = quality === 'fast' ? 30 : quality === 'high' ? 95 : 58;
    const refinePasses = Math.max(16, Math.round(baseRefine * resScale));
    const attemptsPerPass = Math.round(activeCount * 1.5);

    for (let pass = 0; pass < refinePasses; pass++) {
      const progress = pass / refinePasses;
      const radius = Math.max(2, Math.round(size * 0.4 * Math.pow(1 - progress * 0.9, 1.6)));
      for (let k = 0; k < attemptsPerPass; k++) {
        const a = freeIndices ? freeIndices[(rng() * activeCount) | 0] : ((rng() * count) | 0);
        let b;
        if (rng() < 0.16 * (1 - proximityWeight * 0.85)) {
          b = freeIndices ? freeIndices[(rng() * activeCount) | 0] : ((rng() * count) | 0);
        } else {
          let bx = (a % size) + (((rng() * 2 - 1) * radius) | 0);
          let by = ((a / size) | 0) + (((rng() * 2 - 1) * radius) | 0);
          if (bx < 0) bx = 0; else if (bx >= size) bx = size - 1;
          if (by < 0) by = 0; else if (by >= size) by = size - 1;
          b = by * size + bx;
          if (locked[b]) continue;
        }
        if (a === b) continue;

        const sa = perm[a], sb = perm[b];
        let dr = srArr[sa] - drArr[a], dg = sgArr[sa] - dgArr[a], db = sbArr[sa] - dbArr[a];
        let rm = (srArr[sa] + drArr[a]) * 0.5;
        let cur = (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;
        dr = srArr[sb] - drArr[b]; dg = sgArr[sb] - dgArr[b]; db = sbArr[sb] - dbArr[b];
        rm = (srArr[sb] + drArr[b]) * 0.5;
        cur += (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

        dr = srArr[sb] - drArr[a]; dg = sgArr[sb] - dgArr[a]; db = sbArr[sb] - dbArr[a];
        rm = (srArr[sb] + drArr[a]) * 0.5;
        let swp = (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;
        dr = srArr[sa] - drArr[b]; dg = sgArr[sa] - dgArr[b]; db = sbArr[sa] - dbArr[b];
        rm = (srArr[sa] + drArr[b]) * 0.5;
        swp += (2 + rm * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rm) * 0.00390625) * db * db;

        if (proxK > 0) {
          const ax = a % size, ay = (a / size) | 0;
          const bx = b % size, by = (b / size) | 0;
          const sax = sa % size, say = (sa / size) | 0;
          const sbx = sb % size, sby = (sb / size) | 0;
          cur += proxK * ((sax - ax) ** 2 + (say - ay) ** 2 + (sbx - bx) ** 2 + (sby - by) ** 2);
          swp += proxK * ((sbx - ax) ** 2 + (sby - ay) ** 2 + (sax - bx) ** 2 + (say - by) ** 2);
        }
        if (homeBonus > 0) {
          if (sa === a) cur -= homeBonus;
          if (sb === b) cur -= homeBonus;
          if (sb === a) swp -= homeBonus;
          if (sa === b) swp -= homeBonus;
        }
        if (swp < cur) {
          perm[a] = sb;
          perm[b] = sa;
        }
      }
      if (pass % 2 === 0 || pass === refinePasses - 1) {
        onProgress(0.48 + ((pass + 1) / refinePasses) * 0.48, `Refining ${size}×${size} details…`);
      }
    }
  }

  const snapSteps = size >= 384 ? 12 : 18;
  const snapshots = buildSwapSnapshotsFromFinal(perm, count, snapSteps);
  onProgress(1, 'Done');
  return { perm, snapshots };
}

self.onmessage = (event) => {
  const {
    jobId,
    size,
    srcRgba,
    dstRgba,
    algorithm,
    proximityWeight = 0.2,
    moveThreshold = 0,
    quality = 'balanced',
  } = event.data;

  const count = size * size;
  const t0 = performance.now();

  const src = buildPixelArrays(srcRgba, count);
  const dst = buildPixelArrays(dstRgba, count);

  const onProgress = (progress, stage) => {
    self.postMessage({ type: 'progress', jobId, progress, stage });
  };

  const onPreview = (sourceToTarget) => {
    self.postMessage({ type: 'preview', jobId, size, sourceToTarget }, [sourceToTarget.buffer]);
  };

  let result;
  if (algorithm === 'sort') {
    result = solveLuminanceSort(size, src, dst, proximityWeight, moveThreshold, onProgress);
  } else if (algorithm === 'optimal') {
    result = solveOptimalTransport(size, src, dst, proximityWeight, moveThreshold, quality, onProgress);
  } else {
    result = solveGenetic(size, src, dst, proximityWeight, moveThreshold, quality, onProgress, onPreview);
  }

  const { perm, snapshots } = result;
  const sourceToTarget = invertPermutation(perm, count);
  const { avgColorError, movedCount } = computeStats(perm, src, dst, count);
  const elapsedMs = Math.round(performance.now() - t0);

  const transferables = [sourceToTarget.buffer, ...snapshots.map((s) => s.buffer)];

  self.postMessage(
    {
      type: 'done',
      jobId,
      size,
      sourceToTarget,
      snapshots,
      avgColorError,
      movedCount,
      elapsedMs,
    },
    transferables
  );
};

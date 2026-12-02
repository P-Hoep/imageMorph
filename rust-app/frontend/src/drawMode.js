/**
 * Real-Time Obamify Drawing Mode ("Draw → Target")
 *
 * Paint freely on the canvas; every frame, the engine runs real-time
 * pairwise pixel swaps strictly rearranging the exact pixels you painted
 * so your doodle organically mutates into the Target image.
 */

export class LiveDrawEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.size = 128;
    this.count = 128 * 128;

    // Offscreen 2D canvas at grid resolution, blitted crisp to display canvas
    this.gridCanvas = document.createElement('canvas');
    this.gridCanvas.width = this.size;
    this.gridCanvas.height = this.size;
    this.gridCtx = this.gridCanvas.getContext('2d', { willReadFrequently: true });
    this.imageData = this.gridCtx.createImageData(this.size, this.size);

    // Current canvas RGB
    this.r = new Uint8Array(this.count);
    this.g = new Uint8Array(this.count);
    this.b = new Uint8Array(this.count);
    // Optional mask: tracks which pixels have been painted (or all pixels)
    this.painted = new Uint8Array(this.count);

    // Target RGB
    this.tr = new Uint8Array(this.count);
    this.tg = new Uint8Array(this.count);
    this.tb = new Uint8Array(this.count);

    // Drawing settings
    this.brushColor = [244, 140, 54];
    this.brushRadius = 7; // in grid cells
    this.morphEnabled = true;
    this.morphStrength = 0.6; // 0..1 controls swaps per frame
    this.onlyMovePainted = false; // if false, entire canvas (including bg) can rearrange

    this.isDrawing = false;
    this.lastX = -1;
    this.lastY = -1;
    this.rngState = 987654321;

    this.clear('#101322');
  }

  _rand() {
    let s = this.rngState;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.rngState = s;
    return (s >>> 0) / 4294967296;
  }

  setTargetRgba(size, targetRgba) {
    if (size !== this.size) {
      this.size = size;
      this.count = size * size;
      this.gridCanvas.width = size;
      this.gridCanvas.height = size;
      this.imageData = this.gridCtx.createImageData(size, size);
      this.r = new Uint8Array(this.count);
      this.g = new Uint8Array(this.count);
      this.b = new Uint8Array(this.count);
      this.painted = new Uint8Array(this.count);
      this.tr = new Uint8Array(this.count);
      this.tg = new Uint8Array(this.count);
      this.tb = new Uint8Array(this.count);
      this.clear('#101322');
    }
    for (let i = 0; i < this.count; i++) {
      const o = i << 2;
      this.tr[i] = targetRgba[o];
      this.tg[i] = targetRgba[o + 1];
      this.tb[i] = targetRgba[o + 2];
    }
  }

  /**
   * Extracts 8 representative palette swatches from the target image so users
   * can easily paint with colors that naturally morph into the target.
   */
  extractTargetSwatches() {
    const bins = [];
    const stride = Math.max(1, Math.floor(this.count / 1200));
    for (let i = 0; i < this.count; i += stride) {
      const r = this.tr[i], g = this.tg[i], b = this.tb[i];
      // Quantize to 4-bit buckets to find distinct clusters
      const qr = r >> 5, qg = g >> 5, qb = b >> 5;
      const key = (qr << 6) | (qg << 3) | qb;
      let found = bins.find((x) => x.key === key);
      if (!found) {
        found = { key, r: 0, g: 0, b: 0, n: 0 };
        bins.push(found);
      }
      found.r += r;
      found.g += g;
      found.b += b;
      found.n++;
    }
    bins.sort((a, b) => b.n - a.n);
    const chosen = [];
    for (const bin of bins) {
      const cr = Math.round(bin.r / bin.n);
      const cg = Math.round(bin.g / bin.n);
      const cb = Math.round(bin.b / bin.n);
      // Avoid near-duplicate swatches
      const tooClose = chosen.some(
        (c) => Math.hypot(c[0] - cr, c[1] - cg, c[2] - cb) < 42
      );
      if (!tooClose) chosen.push([cr, cg, cb]);
      if (chosen.length >= 8) break;
    }
    return chosen;
  }

  clear(hex = '#101322') {
    const r = parseInt(hex.slice(1, 3), 16) || 16;
    const g = parseInt(hex.slice(3, 5), 16) || 19;
    const b = parseInt(hex.slice(5, 7), 16) || 34;
    this.r.fill(r);
    this.g.fill(g);
    this.b.fill(b);
    this.painted.fill(0);
  }

  seedRandomNoise() {
    // Fun button: scatters target-palette confetti that immediately self-assembles!
    const swatches = this.extractTargetSwatches();
    if (swatches.length === 0) return;
    for (let i = 0; i < this.count; i++) {
      const c = swatches[(this._rand() * swatches.length) | 0];
      this.r[i] = c[0];
      this.g[i] = c[1];
      this.b[i] = c[2];
      this.painted[i] = 1;
    }
  }

  setBrushHex(hex) {
    this.brushColor = [
      parseInt(hex.slice(1, 3), 16) || 255,
      parseInt(hex.slice(3, 5), 16) || 255,
      parseInt(hex.slice(5, 7), 16) || 255,
    ];
  }

  paintAtNormalized(nx, ny, isStart = false) {
    const gx = Math.floor(nx * this.size);
    const gy = Math.floor(ny * this.size);
    if (isStart || this.lastX < 0) {
      this._stampCircle(gx, gy);
    } else {
      const dx = gx - this.lastX;
      const dy = gy - this.lastY;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(1, this.brushRadius * 0.35)));
      for (let s = 1; s <= steps; s++) {
        const px = Math.round(this.lastX + (dx * s) / steps);
        const py = Math.round(this.lastY + (dy * s) / steps);
        this._stampCircle(px, py);
      }
    }
    this.lastX = gx;
    this.lastY = gy;
  }

  endStroke() {
    this.isDrawing = false;
    this.lastX = -1;
    this.lastY = -1;
  }

  _stampCircle(cx, cy) {
    const rad = this.brushRadius;
    const radSq = rad * rad;
    const [cr, cg, cb] = this.brushColor;
    const size = this.size;
    const y0 = Math.max(0, cy - rad);
    const y1 = Math.min(size - 1, cy + rad);
    const x0 = Math.max(0, cx - rad);
    const x1 = Math.min(size - 1, cx + rad);

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= radSq) {
          const idx = y * size + x;
          // Subtle organic brush variation so strokes feel painterly
          const jitter = ((this._rand() - 0.5) * 14) | 0;
          this.r[idx] = Math.max(0, Math.min(255, cr + jitter));
          this.g[idx] = Math.max(0, Math.min(255, cg + jitter));
          this.b[idx] = Math.max(0, Math.min(255, cb + jitter));
          this.painted[idx] = 1;
        }
      }
    }
  }

  /**
   * Runs one real-time frame of local + global pairwise swaps so whatever is
   * on the canvas continuously reorganizes itself toward the Target image.
   */
  step() {
    if (!this.morphEnabled || this.morphStrength <= 0.01) return;

    const count = this.count;
    const size = this.size;
    const r = this.r, g = this.g, b = this.b;
    const tr = this.tr, tg = this.tg, tb = this.tb;

    // 4,000 to 42,000 swap checks per frame depending on Morph Pull slider
    const attempts = Math.round(4000 + this.morphStrength * this.morphStrength * 38000);
    const localRadius = Math.max(4, Math.round(size * 0.22));

    for (let k = 0; k < attempts; k++) {
      const a = (this._rand() * count) | 0;
      let bIdx;
      if (this._rand() < 0.25) {
        bIdx = (this._rand() * count) | 0;
      } else {
        let bx = (a % size) + (((this._rand() * 2 - 1) * localRadius) | 0);
        let by = ((a / size) | 0) + (((this._rand() * 2 - 1) * localRadius) | 0);
        if (bx < 0) bx = 0; else if (bx >= size) bx = size - 1;
        if (by < 0) by = 0; else if (by >= size) by = size - 1;
        bIdx = by * size + bx;
      }
      if (a === bIdx) continue;

      // Perceptual RGB error before vs after swap
      const ra = r[a], ga = g[a], ba = b[a];
      const rb = r[bIdx], gb = g[bIdx], bb = b[bIdx];
      if (ra === rb && ga === gb && ba === bb) continue;

      const tra = tr[a], tga = tg[a], tba = tb[a];
      const trb = tr[bIdx], tgb = tg[bIdx], tbb = tb[bIdx];

      const cur =
        2 * (ra - tra) * (ra - tra) + 4 * (ga - tga) * (ga - tga) + 3 * (ba - tba) * (ba - tba) +
        2 * (rb - trb) * (rb - trb) + 4 * (gb - tgb) * (gb - tgb) + 3 * (bb - tbb) * (bb - tbb);

      const swp =
        2 * (rb - tra) * (rb - tra) + 4 * (gb - tga) * (gb - tga) + 3 * (bb - tba) * (bb - tba) +
        2 * (ra - trb) * (ra - trb) + 4 * (ga - tgb) * (ga - tgb) + 3 * (ba - tbb) * (ba - tbb);

      if (swp < cur) {
        r[a] = rb; g[a] = gb; b[a] = bb;
        r[bIdx] = ra; g[bIdx] = ga; b[bIdx] = ba;
      }
    }
  }

  /**
   * Renders the live drawing grid onto a 2D overlay canvas.
   */
  renderToCanvas(targetCanvas) {
    const data = this.imageData.data;
    const r = this.r, g = this.g, b = this.b;
    for (let i = 0; i < this.count; i++) {
      const o = i << 2;
      data[o] = r[i];
      data[o + 1] = g[i];
      data[o + 2] = b[i];
      data[o + 3] = 255;
    }
    this.gridCtx.putImageData(this.imageData, 0, 0);

    const ctx = targetCanvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.gridCanvas, 0, 0, targetCanvas.width, targetCanvas.height);
  }

  /**
   * Exports the current drawing as a standalone HTMLCanvasElement (so it can be used as Source).
   */
  exportAsCanvas() {
    const out = document.createElement('canvas');
    out.width = 512;
    out.height = 512;
    this.renderToCanvas(out);
    return out;
  }
}

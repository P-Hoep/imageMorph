import { MorphRenderer } from './renderer.js';
import { PRESETS, getPresetCanvas } from './presets.js';
import { loadImageFromFile, sampleImageToRect, renderThumbnailDataUrl } from './imageUtils.js';
import { solveVideoWebGPU, solveVideoFromElementWebGPU } from './webgpuSolver.js';
import { isTauriNative, solveVideoNative, encodeGifNative } from './nativeBridge.js';

const INTERP_STYLES = [
  {
    id: 'smooth',
    name: 'Smooth Eased Shift',
    badge: 'Clean',
    description: 'Silky cubic-eased pixel shifts between consecutive keyframes.',
  },
  {
    id: 'edge_cling',
    name: 'Edge Cling Magnet',
    badge: 'Edge',
    description: 'Particles magnetically snap and cling onto live moving Sobel edges, hugging silhouettes tightly.',
  },
  {
    id: 'edge_orbit',
    name: 'Contour Orbit',
    badge: 'Edge',
    description: 'Particles surf and swirl along live Sobel contour tangents, tracing kinetic outlines around motion.',
  },
  {
    id: 'edge_shatter',
    name: 'Edge Shatter & Reform',
    badge: 'Edge',
    description: 'Moving edges burst outward along Sobel normals like crystalline sparks before snapping back.',
  },
  {
    id: 'flocking',
    name: 'Boids Murmuration',
    badge: 'Swarm',
    description: 'Spatial velocity-alignment + cohesion makes nearby particles swoop together like a flock of starlings.',
  },
  {
    id: 'magnetic',
    name: 'Magnetic Filings',
    badge: 'Field',
    description: 'Dipole magnetic field lines steer moving pixels along curving iron-filing arcs between frames.',
  },
  {
    id: 'embers',
    name: 'Rising Fire Embers',
    badge: 'Thermal',
    description: 'Moving pixels ignite into buoyant embers that lift upward with turbulent thermal flicker.',
  },
  {
    id: 'blackhole',
    name: 'Gravity Well Orbit',
    badge: 'Cosmic',
    description: 'Displaced pixels spiral around a drifting gravitational attractor before slingshotting home.',
  },
  {
    id: 'pixel_rain',
    name: 'Matrix Rain Cascade',
    badge: 'Cyber',
    description: 'Column-staggered digital cascades drop moving pixels like glowing rain streams.',
  },
  {
    id: 'liquid',
    name: 'Liquid Mercury',
    badge: 'Liquidy',
    description: 'Momentum-carrying spring physics + curl turbulence so motion splashes and swirls like liquid metal.',
  },
  {
    id: 'syrup',
    name: 'Viscous Syrup Lag',
    badge: 'Laggy',
    description: 'Variable per-pixel viscosity creates syrupy, dreamy trailing inertia across frames.',
  },
  {
    id: 'drip',
    name: 'Melting Paint Drip',
    badge: 'Melting',
    description: 'Moving pixels sag and drip downward under gravity like a melting oil painting in motion.',
  },
  {
    id: 'jelly',
    name: 'Wobbly Jelly Bounce',
    badge: 'Elastic',
    description: 'Underdamped elastic springs overshoot and jiggle across frames like gelatin.',
  },
  {
    id: 'swarm',
    name: 'Repulsive Bio-Swarm',
    badge: 'Physics',
    description: 'Momentum + spatial-grid core repulsion so streams of pixels push around each other like living sand.',
  },
  {
    id: 'voronoi',
    name: 'Voronoi Cell Shift',
    badge: 'JFA GPU',
    description: 'Gap-free GPU Jump-Flood Voronoi tessellation morphing frame to frame.',
  },
  {
    id: 'ripple',
    name: 'Pond Ripple Wave',
    badge: 'Wave',
    description: 'Staggered radial phase delays make changes wash across the video in rolling liquid ripples.',
  },
  {
    id: 'vortex',
    name: 'Ink Vortex Wake',
    badge: 'Swirl',
    description: 'Moving pixels kick up rotational eddies perpendicular to travel like ink dropped in water.',
  },
  {
    id: 'glitch',
    name: 'Datamosh Smear',
    badge: 'Glitch',
    description: 'Horizontal scanline bands randomly lag and freeze before snapping forward in datamosh bursts.',
  },
  {
    id: 'fluid',
    name: 'Fluid Curl Flow',
    badge: 'Liquid',
    description: 'Adds a gentle divergence-free curl swirl as pixels flow between frames.',
  },
  {
    id: 'arc',
    name: 'Curved Arc Flow',
    badge: 'Curved',
    description: 'Pixels sweep along subtle curved Bezier arcs between frames.',
  },
  {
    id: 'depth3d',
    name: '3D Depth Pop',
    badge: 'Depth',
    description: 'Fast-moving pixels lift subtly toward the camera in perspective 3D.',
  },
  {
    id: 'linear',
    name: 'Snappy Linear',
    badge: 'Direct',
    description: 'Constant-velocity linear interpolation between keyframes.',
  },
];

// DOM Elements
const canvas = document.getElementById('videoMorphCanvas');
const canvasFrame = document.getElementById('canvasFrame');
const pipFrame = document.getElementById('pipFrame');
const pipCanvas = document.getElementById('pipCanvas');
const pipCtx = pipCanvas.getContext('2d');
const videoThumbCanvas = document.getElementById('videoThumbCanvas');
const hiddenVideo = document.getElementById('hiddenVideo');

const solveOverlay = document.getElementById('solveOverlay');
const solveStage = document.getElementById('solveStage');
const solveProgressFill = document.getElementById('solveProgressFill');
const solvePct = document.getElementById('solvePct');
const recordBadge = document.getElementById('recordBadge');

const statEngine = document.getElementById('statEngine');
const statPixels = document.getElementById('statPixels');
const statFrames = document.getElementById('statFrames');
const statTime = document.getElementById('statTime');
const statError = document.getElementById('statError');

const videoDropZone = document.getElementById('videoDropZone');
const videoFileInput = document.getElementById('videoFileInput');
const btnUploadVideo = document.getElementById('btnUploadVideo');
const demoSelect = document.getElementById('demoSelect');
const videoLabel = document.getElementById('videoLabel');
const videoMetaHint = document.getElementById('videoMetaHint');

const paletteDropZone = document.getElementById('paletteDropZone');
const paletteFileInput = document.getElementById('paletteFileInput');
const paletteThumb = document.getElementById('paletteThumb');
const palettePlaceholder = document.getElementById('palettePlaceholder');
const paletteLabel = document.getElementById('paletteLabel');
const btnUploadPalette = document.getElementById('btnUploadPalette');
const palettePresetSelect = document.getElementById('palettePresetSelect');
const paletteIntroRow = document.getElementById('paletteIntroRow');
const paletteIntroToggle = document.getElementById('paletteIntroToggle');

const fpsSlider = document.getElementById('fpsSlider');
const fpsValue = document.getElementById('fpsValue');
const startSecInput = document.getElementById('startSecInput');
const durationSlider = document.getElementById('durationSlider');
const durationValue = document.getElementById('durationValue');
const btnFullLength = document.getElementById('btnFullLength');
const frameEstimateHelp = document.getElementById('frameEstimateHelp');
const resolutionSelect = document.getElementById('resolutionSelect');
const resolutionBadge = document.getElementById('resolutionBadge');
const proximitySlider = document.getElementById('proximitySlider');
const proximityValue = document.getElementById('proximityValue');
const qualitySelect = document.getElementById('qualitySelect');
const cropModeSelect = document.getElementById('cropModeSelect');
const btnProcessVideo = document.getElementById('btnProcessVideo');

const btnPlayPause = document.getElementById('btnPlayPause');
const btnRestart = document.getElementById('btnRestart');
const btnLoop = document.getElementById('btnLoop');
const btnBoomerang = document.getElementById('btnBoomerang');
const timelineSlider = document.getElementById('timelineSlider');
const timelineFrameLabel = document.getElementById('timelineFrameLabel');
const speedSlider = document.getElementById('speedSlider');
const speedValue = document.getElementById('speedValue');

const vibePresets = document.getElementById('vibePresets');
const interpStyleList = document.getElementById('interpStyleList');
const shapeSegmented = document.getElementById('shapeSegmented');
const trailsToggle = document.getElementById('trailsToggle');
const edgeInfluenceSlider = document.getElementById('edgeInfluenceSlider');
const edgeInfluenceValue = document.getElementById('edgeInfluenceValue');
const edgeBehaviorSegmented = document.getElementById('edgeBehaviorSegmented');
const slitModeSelect = document.getElementById('slitModeSelect');
const slitDepthSlider = document.getElementById('slitDepthSlider');
const slitDepthValue = document.getElementById('slitDepthValue');
const slitStyleSegmented = document.getElementById('slitStyleSegmented');
const pipToggle = document.getElementById('pipToggle');

const btnExportPng = document.getElementById('btnExportPng');
const btnOpenGifModal = document.getElementById('btnOpenGifModal');
const btnRecordVideo = document.getElementById('btnRecordVideo');

const gifModal = document.getElementById('gifModal');
const btnCloseGifModal = document.getElementById('btnCloseGifModal');
const btnCancelGif = document.getElementById('btnCancelGif');
const btnStartGifExport = document.getElementById('btnStartGifExport');
const gifLoopSegmented = document.getElementById('gifLoopSegmented');
const gifSizeSelect = document.getElementById('gifSizeSelect');
const gifFpsSelect = document.getElementById('gifFpsSelect');

const renderer = new MorphRenderer(canvas);

const state = {
  sourceMode: 'demo', // 'demo' | 'file'
  demoId: 'solar',
  videoUrl: null,
  videoDuration: 3.0,
  videoWidth: 512,
  videoHeight: 512,

  // Optional custom palette image (null = use Video Frame 1)
  paletteImage: null,
  paletteName: 'Video Frame 1 (Default)',
  includePaletteIntro: true,

  maxRes: 128,
  gridW: 128,
  gridH: 128,
  fps: 8,
  startSec: 0,
  durationSec: 3.0,
  proximityWeight: 0.28,
  quality: 'balanced',
  cropMode: 'cover',

  // Solved data
  frame0Rgba: null,     // Full N x N RGBA of Frame 0 (conserved pixel pool)
  pipThumbs: [],        // Lightweight 64x64 RGBA thumbnails for PiP comparison (low RAM for long videos)
  perms: [],            // Array of Int32Array (sourceIdx -> targetSlot) per keyframe
  totalFrames: 0,
  interpStyle: 'smooth',

  // Playback
  playhead: 0,          // continuous frame index in [0, totalFrames - 1]
  direction: 1,
  isPlaying: true,
  loop: true,
  boomerang: false,
  speed: 1.0,

  // Async state
  worker: null,
  jobId: 0,
  isSolving: false,
  isRecording: false,
  isExportingGif: false,
  gifLoopMode: 'forward',
};

// Offscreen PiP helper canvas (aspect-aware lightweight thumbnails so full-length videos use minimal RAM)
const PIP_MAX = 80;
let pipW = PIP_MAX;
let pipH = PIP_MAX;
const pipGridCanvas = document.createElement('canvas');
pipGridCanvas.width = pipW;
pipGridCanvas.height = pipH;
const pipGridCtx = pipGridCanvas.getContext('2d', { willReadFrequently: true });

function fitCanvasFrameToAspect() {
  const w = state.gridW || 128;
  const h = state.gridH || 128;
  const aspect = w / h;

  const stageEl = canvasFrame.parentElement;
  const availW = Math.min(720, Math.max(280, (stageEl ? stageEl.clientWidth : 680) - 4));
  const availH = Math.min(680, Math.max(260, Math.round(window.innerHeight * 0.68)));

  // Exact aspect-preserving fit inside (availW x availH)
  let boxW = availW;
  let boxH = boxW / aspect;
  if (boxH > availH) {
    boxH = availH;
    boxW = boxH * aspect;
  }

  canvasFrame.style.aspectRatio = `${w} / ${h}`;
  canvasFrame.style.width = `${Math.round(boxW)}px`;
  canvasFrame.style.height = `${Math.round(boxH)}px`;
  canvasFrame.style.maxWidth = 'none';

  renderer.resize(boxW, boxH);
  renderCurrentPlayhead();
}

function computeGridDims() {
  const aspect = Math.max(0.25, Math.min(4.0, (state.videoWidth || 512) / (state.videoHeight || 512)));
  let w, h;
  if (aspect >= 1) {
    w = state.maxRes;
    h = Math.max(24, Math.round(state.maxRes / aspect));
  } else {
    h = state.maxRes;
    w = Math.max(24, Math.round(state.maxRes * aspect));
  }
  // Keep even dimensions for clean video/GIF encoding
  w = Math.max(24, w & ~1);
  h = Math.max(24, h & ~1);
  state.gridW = w;
  state.gridH = h;
  resolutionBadge.textContent = `${w} × ${h}`;

  pipW = aspect >= 1 ? PIP_MAX : Math.max(32, Math.round(PIP_MAX * aspect));
  pipH = aspect >= 1 ? Math.max(32, Math.round(PIP_MAX / aspect)) : PIP_MAX;
  pipGridCanvas.width = pipW;
  pipGridCanvas.height = pipH;
  pipCanvas.width = pipW * 2;
  pipCanvas.height = pipH * 2;
  pipFrame.style.width = `${Math.round(pipW * 1.45)}px`;
  pipFrame.style.height = `${Math.round(pipH * 1.45)}px`;

  fitCanvasFrameToAspect();
}

function drawOriginalPiP(frameIdx) {
  if (!pipToggle.checked) return;
  const thumb = state.pipThumbs[frameIdx];
  if (!thumb || thumb.length !== pipW * pipH * 4) return;
  const imgData = new ImageData(thumb, pipW, pipH);
  pipGridCtx.putImageData(imgData, 0, 0);
  pipCtx.imageSmoothingEnabled = true;
  pipCtx.drawImage(pipGridCanvas, 0, 0, pipCanvas.width, pipCanvas.height);
}

function updateFrameEstimateUI() {
  const maxDur = state.sourceMode === 'file'
    ? Math.max(0.5, state.videoDuration - state.startSec)
    : state.durationSec;
  const actualDur = Math.min(state.durationSec, maxDur);
  const estFrames = Math.max(2, Math.round(actualDur * state.fps) + (state.sourceMode === 'file' ? 1 : 0));
  frameEstimateHelp.textContent = `Estimated: ${estFrames.toLocaleString()} keyframes (${actualDur.toFixed(1)}s @ ${state.fps} fps)`;
}

// Built-in Procedural Animated Demo Videos (so the page works immediately!)
function renderDemoFrame(demoId, tNorm, size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const a = tNorm * Math.PI * 2;

  if (demoId === 'waves') {
    const bg = ctx.createLinearGradient(0, 0, 0, size);
    bg.addColorStop(0, '#0a0826');
    bg.addColorStop(0.55, '#3b0a66');
    bg.addColorStop(1, '#120524');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Moving glowing sun
    const sx = size * (0.5 + Math.sin(a) * 0.24);
    const sy = size * (0.34 + Math.cos(a) * 0.08);
    const sun = ctx.createRadialGradient(sx, sy, size * 0.03, sx, sy, size * 0.28);
    sun.addColorStop(0, '#fff7cc');
    sun.addColorStop(0.45, '#ff6d00');
    sun.addColorStop(1, 'rgba(255, 0, 128, 0)');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sx, sy, size * 0.28, 0, Math.PI * 2);
    ctx.fill();

    // Rolling neon wave ribbons
    const cols = ['#ff006e', '#00f5d4', '#ffbe0b'];
    for (let w = 0; w < 3; w++) {
      ctx.fillStyle = cols[w];
      ctx.beginPath();
      ctx.moveTo(0, size);
      for (let x = 0; x <= size; x += Math.max(2, size / 32)) {
        const y = size * (0.55 + w * 0.12) + Math.sin((x / size) * 8 + a * (w + 1) + w) * size * 0.08;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(size, size);
      ctx.closePath();
      ctx.fill();
    }
  } else if (demoId === 'bouncer') {
    ctx.fillStyle = '#0e1120';
    ctx.fillRect(0, 0, size, size);

    // Subtle backdrop grid
    ctx.fillStyle = '#1b223c';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect((i / 6) * size, 0, size * 0.02, size);
      ctx.fillRect(0, (i / 6) * size, size, size * 0.02);
    }

    // 4 vibrant bouncing spheres
    const balls = [
      { col: '#ff006e', r: 0.14, fx: 1, fy: 2, ph: 0 },
      { col: '#00f5d4', r: 0.12, fx: 2, fy: 1, ph: 1.4 },
      { col: '#ffbe0b', r: 0.13, fx: 1, fy: 1, ph: 2.8 },
      { col: '#8338ec', r: 0.11, fx: 2, fy: 2, ph: 4.1 },
    ];
    for (const b of balls) {
      const bx = size * (0.5 + Math.sin(a * b.fx + b.ph) * 0.3);
      const by = size * (0.5 + Math.cos(a * b.fy + b.ph) * 0.3);
      ctx.fillStyle = b.col;
      ctx.beginPath();
      ctx.arc(bx, by, size * b.r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (demoId === 'tunnel') {
    ctx.fillStyle = '#060414';
    ctx.fillRect(0, 0, size, size);
    const cols = ['#00f5d4', '#ff006e', '#ffbe0b', '#3a86ff', '#8338ec'];
    const rings = 12;
    for (let i = rings; i >= 0; i--) {
      const phase = ((i / rings) + tNorm) % 1;
      const r = Math.pow(phase, 1.8) * size * 0.78;
      ctx.strokeStyle = cols[i % cols.length];
      ctx.lineWidth = Math.max(2, size * (0.008 + phase * 0.032));
      ctx.beginPath();
      const sides = 6;
      const rot = a * 0.5 + i * 0.22;
      for (let s = 0; s <= sides; s++) {
        const ang = (s / sides) * Math.PI * 2 + rot;
        const px = size * 0.5 + Math.cos(ang) * r;
        const py = size * 0.5 + Math.sin(ang) * r;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  } else if (demoId === 'lava') {
    const bg = ctx.createLinearGradient(0, 0, 0, size);
    bg.addColorStop(0, '#1a0730');
    bg.addColorStop(0.5, '#3c096c');
    bg.addColorStop(1, '#10002b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    const blobs = [
      { x: 0.34, y: 0.5 + Math.sin(a) * 0.32, r: 0.19, c1: '#ffbe0b', c2: '#fb5607' },
      { x: 0.64, y: 0.5 + Math.cos(a * 1.0 + 1.2) * 0.32, r: 0.17, c1: '#ff006e', c2: '#ff7b00' },
      { x: 0.50, y: 0.5 + Math.sin(a * 2.0 + 2.4) * 0.24, r: 0.15, c1: '#ffd60a', c2: '#ff006e' },
      { x: 0.26, y: 0.5 + Math.cos(a * 2.0) * 0.26, r: 0.12, c1: '#ff9e00', c2: '#d90429' },
      { x: 0.72, y: 0.5 - Math.sin(a) * 0.28, r: 0.13, c1: '#f72585', c2: '#ffbe0b' },
    ];
    for (const b of blobs) {
      const g = ctx.createRadialGradient(size * b.x, size * b.y, size * 0.02, size * b.x, size * b.y, size * b.r);
      g.addColorStop(0, b.c1);
      g.addColorStop(0.75, b.c2);
      g.addColorStop(1, 'rgba(255, 0, 110, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(size * b.x, size * b.y, size * b.r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (demoId === 'aurora') {
    const sky = ctx.createLinearGradient(0, 0, 0, size);
    sky.addColorStop(0, '#03071e');
    sky.addColorStop(0.6, '#0a1931');
    sky.addColorStop(1, '#040914');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, size, size);

    const bands = [
      { y: 0.30, col: '#00f5d4', amp: 0.09, freq: 3 },
      { y: 0.42, col: '#38b000', amp: 0.08, freq: 4 },
      { y: 0.52, col: '#9d4edd', amp: 0.07, freq: 2 },
    ];
    for (let b = 0; b < bands.length; b++) {
      const bd = bands[b];
      ctx.strokeStyle = bd.col;
      ctx.lineWidth = size * 0.09;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      for (let x = 0; x <= size; x += Math.max(2, size / 32)) {
        const y = size * bd.y + Math.sin((x / size) * bd.freq * Math.PI + a + b * 1.4) * size * bd.amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Pine ridge silhouette
    ctx.fillStyle = '#050810';
    ctx.beginPath();
    ctx.moveTo(0, size);
    ctx.lineTo(0, size * 0.78);
    ctx.lineTo(size * 0.25, size * 0.68);
    ctx.lineTo(size * 0.55, size * 0.79);
    ctx.lineTo(size * 0.82, size * 0.66);
    ctx.lineTo(size, size * 0.76);
    ctx.lineTo(size, size);
    ctx.closePath();
    ctx.fill();
  } else if (demoId === 'kaleido') {
    ctx.fillStyle = '#0b0918';
    ctx.fillRect(0, 0, size, size);
    const cx = size * 0.5, cy = size * 0.5;
    const cols = ['#ff006e', '#ffbe0b', '#00f5d4', '#3a86ff', '#fb5607', '#8338ec'];
    const petals = 12;
    for (let layer = 3; layer >= 1; layer--) {
      const r = size * (0.14 + layer * 0.11);
      const dir = layer % 2 === 0 ? -1 : 1;
      for (let i = 0; i < petals; i++) {
        const ang = (i / petals) * Math.PI * 2 + a * dir;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang);
        ctx.fillStyle = cols[(i + layer) % cols.length];
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(r * 0.55, -r * 0.28, r, 0);
        ctx.quadraticCurveTo(r * 0.55, r * 0.28, 0, 0);
        ctx.fill();
        ctx.restore();
      }
    }
  } else if (demoId === 'fireworks') {
    ctx.fillStyle = '#070a1c';
    ctx.fillRect(0, 0, size, size);
    const bursts = [
      { cx: 0.32, cy: 0.36, col: '#ff006e', ph: 0.0 },
      { cx: 0.68, cy: 0.32, col: '#00f5d4', ph: 0.33 },
      { cx: 0.50, cy: 0.62, col: '#ffbe0b', ph: 0.66 },
    ];
    for (const b of bursts) {
      const p = (tNorm + b.ph) % 1;
      const rad = Math.sin(p * Math.PI) * size * 0.26;
      const sparks = 18;
      ctx.fillStyle = b.col;
      for (let s = 0; s < sparks; s++) {
        const ang = (s / sparks) * Math.PI * 2 + p * 0.6;
        const sx = size * b.cx + Math.cos(ang) * rad;
        const sy = size * b.cy + Math.sin(ang) * rad + p * p * size * 0.08;
        ctx.beginPath();
        ctx.arc(sx, sy, size * (0.024 * (1 - p * 0.5)), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (demoId === 'lissajous') {
    ctx.fillStyle = '#080b18';
    ctx.fillRect(0, 0, size, size);
    const steps = 120;
    for (let i = 0; i < steps; i++) {
      const u = (i / steps) * Math.PI * 2;
      const x = size * (0.5 + Math.sin(3 * u + a) * 0.38);
      const y = size * (0.5 + Math.sin(2 * u + a * 0.5) * 0.38);
      const hue = Math.round(((i / steps) * 360 + tNorm * 360) % 360);
      ctx.fillStyle = `hsl(${hue}, 95%, 60%)`;
      ctx.beginPath();
      ctx.arc(x, y, size * 0.036, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (demoId === 'jellyfish') {
    const sea = ctx.createLinearGradient(0, 0, 0, size);
    sea.addColorStop(0, '#03045e');
    sea.addColorStop(1, '#020817');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, size, size);
    const jx = size * (0.5 + Math.sin(a) * 0.16);
    const jy = size * (0.42 + Math.cos(a * 2) * 0.08);
    const pulse = 1 + Math.sin(a * 2) * 0.14;
    // Tentacles
    ctx.strokeStyle = '#ff006e';
    ctx.lineWidth = size * 0.02;
    ctx.lineCap = 'round';
    for (let t = -3; t <= 3; t++) {
      ctx.beginPath();
      ctx.moveTo(jx + t * size * 0.04, jy + size * 0.04);
      ctx.quadraticCurveTo(
        jx + t * size * 0.05 + Math.sin(a * 2 + t) * size * 0.06,
        jy + size * 0.22,
        jx + t * size * 0.06 + Math.cos(a * 2 + t) * size * 0.08,
        jy + size * 0.38
      );
      ctx.stroke();
    }
    // Glowing bell
    const bell = ctx.createRadialGradient(jx, jy - size * 0.04, size * 0.02, jx, jy, size * 0.22);
    bell.addColorStop(0, '#fff3b0');
    bell.addColorStop(0.45, '#00f5d4');
    bell.addColorStop(1, '#7209b7');
    ctx.fillStyle = bell;
    ctx.beginPath();
    ctx.ellipse(jx, jy, size * 0.2 * pulse, size * 0.15 / pulse, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
  } else {
    // 'solar' — Orbiting Solar System (vivid colors conserved nicely!)
    const bg = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.04, size * 0.5, size * 0.5, size * 0.72);
    bg.addColorStop(0, '#1e1645');
    bg.addColorStop(0.55, '#0b0e24');
    bg.addColorStop(1, '#040610');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Central glowing star
    const sun = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.02, size * 0.5, size * 0.5, size * 0.18);
    sun.addColorStop(0, '#fff9db');
    sun.addColorStop(0.55, '#ffbe0b');
    sun.addColorStop(1, '#fb5607');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, size * 0.14, 0, Math.PI * 2);
    ctx.fill();

    // Orbiting planets
    const planets = [
      { dist: 0.24, r: 0.055, speed: 2, offset: 0, col: '#00f5d4' },
      { dist: 0.34, r: 0.075, speed: 1, offset: 2.1, col: '#ff006e' },
      { dist: 0.41, r: 0.06, speed: -1, offset: 4.2, col: '#3a86ff' },
    ];
    for (const p of planets) {
      const px = size * (0.5 + Math.cos(a * p.speed + p.offset) * p.dist);
      const py = size * (0.5 + Math.sin(a * p.speed + p.offset) * p.dist);
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(px, py, size * p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return ctx.getImageData(0, 0, size, size).data;
}

// Extract frames from uploaded <video> at exact user-specified FPS
function seekVideo(video, timeSec) {
  return new Promise((resolve) => {
    const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 0) - 0.02), timeSec));
    const waitDecoded = () => {
      if (video.readyState >= 2) {
        resolve();
      } else {
        const onReady = () => {
          video.removeEventListener('loadeddata', onReady);
          video.removeEventListener('canplay', onReady);
          resolve();
        };
        video.addEventListener('loadeddata', onReady, { once: true });
        video.addEventListener('canplay', onReady, { once: true });
      }
    };

    if (Math.abs(video.currentTime - clamped) < 0.004) {
      waitDecoded();
      return;
    }

    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      waitDecoded();
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.currentTime = clamped;
  });
}

async function extractVideoFrames(gridW, gridH, fps, startSec, durationSec) {
  const frames = [];
  const pipThumbs = [];
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = gridW;
  sampleCanvas.height = gridH;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const capturePipThumb = (srcCanvas) => {
    pipGridCtx.drawImage(srcCanvas, 0, 0, pipW, pipH);
    return pipGridCtx.getImageData(0, 0, pipW, pipH).data;
  };

  if (state.sourceMode === 'demo') {
    const count = Math.max(4, Math.round(durationSec * fps));
    const tmp = document.createElement('canvas');
    tmp.width = gridW;
    tmp.height = gridH;
    const tmpCtx = tmp.getContext('2d');
    for (let i = 0; i < count; i++) {
      const rgba = renderDemoFrame(state.demoId, i / count, gridW);
      frames.push(rgba);
      tmpCtx.putImageData(new ImageData(rgba, gridW, gridH), 0, 0);
      pipThumbs.push(capturePipThumb(tmp));
      if (i === 0) {
        videoThumbCanvas.getContext('2d').drawImage(tmp, 0, 0, videoThumbCanvas.width, videoThumbCanvas.height);
      }
    }
    return { frames, pipThumbs };
  }

  // Real uploaded video extraction — preserves exact native aspect ratio & full length!
  const v = hiddenVideo;
  const maxDur = Math.max(0.2, v.duration - startSec);
  const actualDur = Math.min(durationSec, maxDur);
  const count = Math.max(2, Math.round(actualDur * fps) + 1);

  const vw = v.videoWidth || 512;
  const vh = v.videoHeight || 512;

  for (let i = 0; i < count; i++) {
    const t = Math.min(v.duration - 0.01, startSec + (i / fps));
    await seekVideo(v, t);

    ctx.drawImage(v, 0, 0, vw, vh, 0, 0, gridW, gridH);
    frames.push(ctx.getImageData(0, 0, gridW, gridH).data);
    pipThumbs.push(capturePipThumb(sampleCanvas));

    if (i === 0) {
      const tCtx = videoThumbCanvas.getContext('2d');
      tCtx.fillStyle = '#090b13';
      tCtx.fillRect(0, 0, videoThumbCanvas.width, videoThumbCanvas.height);
      const scale = Math.min(videoThumbCanvas.width / gridW, videoThumbCanvas.height / gridH);
      const dw = gridW * scale, dh = gridH * scale;
      tCtx.drawImage(sampleCanvas, (videoThumbCanvas.width - dw) * 0.5, (videoThumbCanvas.height - dh) * 0.5, dw, dh);
    }

    const pct = Math.round(((i + 1) / count) * 18);
    solveStage.textContent = `Extracting frame ${i + 1} / ${count}…`;
    solveProgressFill.style.width = `${pct}%`;
    solvePct.textContent = `${pct}%`;
  }

  return { frames, pipThumbs };
}

// Chained Video Solver Orchestration
async function processVideo() {
  if (state.worker) {
    state.worker.terminate();
    state.worker = null;
  }

  state.jobId++;
  const currentJob = state.jobId;
  state.isSolving = true;
  state.pipThumbs = [];
  computeGridDims();
  updateFrameEstimateUI();

  solveOverlay.hidden = false;
  solveStage.textContent = 'Extracting video frames…';
  solveProgressFill.style.width = '2%';
  solvePct.textContent = '2%';

  const { gridW, gridH } = state;

  // FAST PATH for uploaded videos: Zero-Copy WebGPU `importExternalTexture` streaming!
  // Decoded video frames stay on the GPU -> WGSL downsample -> WGSL swaps -> WGSL invert!
  if (state.sourceMode === 'file') {
    let customPaletteRgba = null;
    if (state.paletteImage) {
      customPaletteRgba = sampleImageToRect(state.paletteImage, gridW, gridH, state.cropMode);
    }

    const pipThumbs = [];
    if (customPaletteRgba && state.includePaletteIntro) {
      pipThumbs[0] = sampleImageToRect(state.paletteImage, pipW, pipH, state.cropMode);
    }

    const gpuStreamRes = await solveVideoFromElementWebGPU({
      video: hiddenVideo,
      width: gridW,
      height: gridH,
      fps: state.fps,
      startSec: state.startSec,
      durationSec: state.durationSec,
      paletteRgba: customPaletteRgba,
      includePaletteIntro: state.includePaletteIntro,
      proximityWeight: state.proximityWeight,
      quality: state.quality,
      seekVideoFn: seekVideo,
      isCancelled: () => currentJob !== state.jobId,
      onFrame0Ready: (conservedRgba, totalOutFrames) => {
        if (currentJob !== state.jobId) return;
        state.frame0Rgba = new Uint8ClampedArray(conservedRgba);
        state.pipThumbs = pipThumbs;
        state.perms = new Array(totalOutFrames);
        state.totalFrames = totalOutFrames;
        renderer.initVideoSource(gridW, gridH, state.frame0Rgba);
        if (!state.paletteImage) {
          updateDefaultPaletteThumb(state.frame0Rgba, gridW, gridH);
        }
      },
      onCapturePip: (videoEl, outIdx, isFirst) => {
        if (currentJob !== state.jobId) return;
        if (isFirst) {
          const tCtx = videoThumbCanvas.getContext('2d');
          tCtx.fillStyle = '#090b13';
          tCtx.fillRect(0, 0, videoThumbCanvas.width, videoThumbCanvas.height);
          const scale = Math.min(videoThumbCanvas.width / gridW, videoThumbCanvas.height / gridH);
          const dw = gridW * scale, dh = gridH * scale;
          tCtx.drawImage(videoEl, 0, 0, videoEl.videoWidth || gridW, videoEl.videoHeight || gridH,
            (videoThumbCanvas.width - dw) * 0.5, (videoThumbCanvas.height - dh) * 0.5, dw, dh);
        }
        if (pipToggle.checked) {
          pipGridCtx.drawImage(videoEl, 0, 0, videoEl.videoWidth || gridW, videoEl.videoHeight || gridH, 0, 0, pipW, pipH);
          pipThumbs[outIdx] = pipGridCtx.getImageData(0, 0, pipW, pipH).data;
        }
      },
      onFrame: (frameIndex, totalFrames, sourceToTarget) => {
        if (currentJob !== state.jobId) return;
        state.perms[frameIndex] = sourceToTarget;
        renderer.renderVideoInterpolated(sourceToTarget, sourceToTarget, 0, state.interpStyle);
        drawOriginalPiP(frameIndex);

        const pct = Math.round(((frameIndex + 1) / totalFrames) * 100);
        solveStage.textContent = `⚡ WebGPU streaming frame ${frameIndex + 1} / ${totalFrames}…`;
        solveProgressFill.style.width = `${pct}%`;
        solvePct.textContent = `${pct}%`;
      },
    });

    if (gpuStreamRes) {
      if (currentJob !== state.jobId) return;
      state.isSolving = false;
      solveOverlay.hidden = true;
      statEngine.textContent = '⚡ WebGPU Zero-Copy';
      statEngine.classList.add('gpu');
      statPixels.textContent = `${(gridW * gridH).toLocaleString()} px`;
      statFrames.textContent = `${state.totalFrames} frames @ ${state.fps} fps`;
      statTime.textContent = `${(gpuStreamRes.elapsedMs / 1000).toFixed(1)}s`;
      statError.textContent = 'GPU Stream';
      state.playhead = 0;
      state.direction = 1;
      setPlaying(true);
      syncTimelineUI();
      return;
    }
    if (currentJob !== state.jobId) return;
  }

  const { frames, pipThumbs } = await extractVideoFrames(
    gridW,
    gridH,
    state.fps,
    state.startSec,
    state.durationSec
  );

  if (currentJob !== state.jobId || frames.length < 2) {
    state.isSolving = false;
    solveOverlay.hidden = true;
    return;
  }

  // Prepare optional custom palette image RGBA sampled to exact video aspect (gridW x gridH)
  let paletteRgba = null;
  let paletteCopy = null;
  if (state.paletteImage) {
    paletteRgba = sampleImageToRect(state.paletteImage, gridW, gridH, state.cropMode);
    paletteCopy = new Uint8ClampedArray(paletteRgba);
    if (state.includePaletteIntro) {
      const introRgba = sampleImageToRect(state.paletteImage, pipW, pipH, state.cropMode);
      pipThumbs.unshift(introRgba);
    }
  }

  const totalOutFrames = paletteCopy && state.includePaletteIntro
    ? frames.length + 1
    : frames.length;

  // Keep only the conserved pixel source (palette or Frame 0) + lightweight PiP thumbs
  state.frame0Rgba = paletteCopy || new Uint8ClampedArray(frames[0]);
  state.pipThumbs = pipThumbs;
  state.perms = new Array(totalOutFrames);
  state.totalFrames = totalOutFrames;

  // Initialize GPU renderer once with the conserved pixel pool!
  renderer.initVideoSource(gridW, gridH, state.frame0Rgba);
  if (!state.paletteImage) {
    updateDefaultPaletteThumb(state.frame0Rgba, gridW, gridH);
  }
  drawOriginalPiP(0);

  let errSum = 0;
  let errCount = 0;

  const handleFrameSolved = (frameIndex, totalFrames, sourceToTarget, avgError) => {
    if (currentJob !== state.jobId) return;
    state.perms[frameIndex] = sourceToTarget;
    if (frameIndex > 0) {
      errSum += avgError;
      errCount++;
    }
    renderer.renderVideoInterpolated(sourceToTarget, sourceToTarget, 0, state.interpStyle);
    drawOriginalPiP(frameIndex);

    const pct = Math.round(18 + ((frameIndex + 1) / totalFrames) * 82);
    solveStage.textContent = `Solving frame ${frameIndex + 1} / ${totalFrames}…`;
    solveProgressFill.style.width = `${pct}%`;
    solvePct.textContent = `${pct}%`;
  };

  const handleSolveDone = (elapsedMs, engineLabel) => {
    if (currentJob !== state.jobId) return;
    state.isSolving = false;
    solveOverlay.hidden = true;

    statEngine.textContent = engineLabel === 'webgpu' ? '⚡ WebGPU' : engineLabel === 'cpu' ? 'CPU' : `⚡ ${engineLabel}`;
    statEngine.classList.toggle('gpu', engineLabel !== 'cpu');
    statPixels.textContent = `${(gridW * gridH).toLocaleString()} px`;
    statFrames.textContent = `${state.totalFrames} frames @ ${state.fps} fps`;
    statTime.textContent = `${(elapsedMs / 1000).toFixed(1)}s`;
    statError.textContent = `ΔRGB ${errCount ? (errSum / errCount).toFixed(1) : '0.0'}`;

    state.playhead = 0;
    state.direction = 1;
    setPlaying(true);
    syncTimelineUI();
  };

  // 1. Native Rust + Apple Metal (wgpu) backend when running in Tauri macOS app!
  if (isTauriNative()) {
    try {
      solveStage.textContent = `🦀 Rust Metal solving ${frames.length} frames (${gridW}×${gridH})…`;
      solveProgressFill.style.width = '55%';
      solvePct.textContent = '55%';
      const nativeRes = await solveVideoNative({
        width: gridW,
        height: gridH,
        framesRgba: frames,
        paletteRgba,
        includePaletteIntro: state.includePaletteIntro,
        proximityWeight: state.proximityWeight,
        quality: state.quality,
      });
      if (nativeRes && currentJob === state.jobId) {
        state.perms = nativeRes.perms;
        state.totalFrames = nativeRes.perms.length;
        errSum = nativeRes.avgColorError;
        errCount = 1;
        handleSolveDone(nativeRes.elapsedMs, nativeRes.engine);
        return;
      }
      if (currentJob !== state.jobId) return;
    } catch (err) {
      console.warn('Native Rust video solve failed, falling back:', err);
    }
  }

  // 2. Try WebGPU Compute first (falls back cleanly to CPU Web Worker)
  try {
    const gpuRes = await solveVideoWebGPU({
      width: gridW,
      height: gridH,
      framesRgba: frames,
      paletteRgba,
      includePaletteIntro: state.includePaletteIntro,
      proximityWeight: state.proximityWeight,
      quality: state.quality,
      isCancelled: () => currentJob !== state.jobId,
      onFrame: handleFrameSolved,
    });
    if (gpuRes) {
      handleSolveDone(gpuRes.elapsedMs, 'webgpu');
      return;
    }
    if (currentJob !== state.jobId) return;
  } catch (err) {
    console.warn('WebGPU video solve failed, falling back to CPU worker:', err);
  }

  // Fallback: CPU Web Worker
  const worker = new Worker('./src/videoSolverWorker.js');
  state.worker = worker;

  worker.onmessage = (ev) => {
    const msg = ev.data;
    if (msg.jobId !== currentJob) return;

    if (msg.type === 'frame') {
      handleFrameSolved(msg.frameIndex, msg.totalFrames, msg.sourceToTarget, msg.avgError);
    } else if (msg.type === 'done') {
      handleSolveDone(msg.elapsedMs, 'cpu');
    }
  };

  worker.onerror = (err) => {
    console.error('Video solver error:', err);
    state.isSolving = false;
    solveOverlay.hidden = true;
  };

  const transferables = frames.filter(Boolean).map((f) => f.buffer);
  if (paletteRgba) transferables.push(paletteRgba.buffer);
  worker.postMessage(
    {
      jobId: currentJob,
      width: gridW,
      height: gridH,
      framesRgba: frames,
      paletteRgba,
      includePaletteIntro: state.includePaletteIntro,
      proximityWeight: state.proximityWeight,
      quality: state.quality,
    },
    transferables
  );
}

// UI Helpers
function initInterpCards() {
  interpStyleList.innerHTML = '';
  for (const m of INTERP_STYLES) {
    const btn = document.createElement('button');
    btn.className = `mode-card${m.id === state.interpStyle ? ' active' : ''}`;
    btn.dataset.style = m.id;
    btn.innerHTML = `
      <div class="mode-card-top">
        <span class="mode-name">${m.name}</span>
        <span class="mode-badge">${m.badge}</span>
      </div>
      <div class="mode-desc">${m.description}</div>
    `;
    btn.addEventListener('click', () => {
      state.interpStyle = m.id;
      for (const el of interpStyleList.querySelectorAll('.mode-card')) {
        el.classList.toggle('active', el.dataset.style === m.id);
      }
      renderCurrentPlayhead();
    });
    interpStyleList.appendChild(btn);
  }
}

function setPlaying(playing) {
  state.isPlaying = playing;
  btnPlayPause.textContent = playing ? '⏸' : '▶';
}

function syncTimelineUI() {
  if (state.totalFrames < 2) return;
  const maxIdx = state.totalFrames - 1;
  timelineSlider.value = String(Math.round((state.playhead / maxIdx) * 1000));
  timelineFrameLabel.textContent = `${Math.floor(state.playhead) + 1}/${state.totalFrames}`;
}

function renderCurrentPlayhead(dtSec = 1 / 60) {
  if (state.totalFrames < 2 || !state.perms[0]) return;
  const maxIdx = state.totalFrames - 1;
  const clamped = Math.max(0, Math.min(maxIdx, state.playhead));
  const idxA = Math.min(maxIdx - 1, Math.floor(clamped));
  const idxB = Math.min(maxIdx, idxA + 1);
  const frac = clamped - idxA;

  if (state.perms[idxA] && state.perms[idxB]) {
    renderer.renderVideoInterpolated(
      state.perms[idxA],
      state.perms[idxB],
      frac,
      state.interpStyle,
      dtSec,
      state.perms,
      clamped,
      state.loop
    );
    drawOriginalPiP(frac < 0.5 ? idxA : idxB);
  }
}

// Video File Upload
async function handleVideoFile(file) {
  if (!file || !file.type.startsWith('video/')) return;
  if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
  state.videoUrl = URL.createObjectURL(file);
  hiddenVideo.src = state.videoUrl;

  await new Promise((resolve, reject) => {
    const onReady = () => {
      hiddenVideo.removeEventListener('loadeddata', onReady);
      hiddenVideo.removeEventListener('error', onErr);
      resolve();
    };
    const onErr = () => {
      hiddenVideo.removeEventListener('loadeddata', onReady);
      hiddenVideo.removeEventListener('error', onErr);
      reject(new Error('Could not load video'));
    };
    hiddenVideo.addEventListener('loadeddata', onReady, { once: true });
    hiddenVideo.addEventListener('error', onErr, { once: true });
    hiddenVideo.load();
  });

  state.sourceMode = 'file';
  state.videoDuration = hiddenVideo.duration || 3.0;
  state.videoWidth = hiddenVideo.videoWidth || 512;
  state.videoHeight = hiddenVideo.videoHeight || 512;
  videoLabel.textContent = file.name.replace(/\.[^.]+$/, '');
  videoMetaHint.textContent = `${state.videoWidth}×${state.videoHeight} • ${state.videoDuration.toFixed(1)}s`;

  // Support the entire full length of the uploaded video!
  const fullDur = Math.max(0.5, Math.ceil(state.videoDuration * 2) / 2);
  durationSlider.max = String(fullDur);
  durationSlider.step = state.videoDuration > 30 ? '1' : '0.5';
  state.durationSec = Number(state.videoDuration.toFixed(1));
  durationSlider.value = String(Math.min(fullDur, state.durationSec));
  durationValue.textContent = `${state.durationSec.toFixed(1)}s`;
  state.startSec = 0;
  startSecInput.value = '0';
  startSecInput.max = String(Math.max(0, Number((state.videoDuration - 0.5).toFixed(1))));
  updateFrameEstimateUI();

  processVideo();
}

btnUploadVideo.addEventListener('click', (e) => {
  e.stopPropagation();
  videoFileInput.click();
});
videoDropZone.addEventListener('click', () => videoFileInput.click());
videoFileInput.addEventListener('change', () => {
  if (videoFileInput.files && videoFileInput.files[0]) {
    handleVideoFile(videoFileInput.files[0]);
    videoFileInput.value = '';
  }
});
videoDropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  videoDropZone.classList.add('dragover');
});
videoDropZone.addEventListener('dragleave', () => videoDropZone.classList.remove('dragover'));
videoDropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  videoDropZone.classList.remove('dragover');
  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
    handleVideoFile(e.dataTransfer.files[0]);
  }
});

demoSelect.addEventListener('click', (e) => e.stopPropagation());
demoSelect.addEventListener('change', () => {
  state.sourceMode = 'demo';
  state.demoId = demoSelect.value;
  state.videoWidth = 512;
  state.videoHeight = 512;
  videoLabel.textContent = demoSelect.options[demoSelect.selectedIndex].textContent;
  videoMetaHint.textContent = 'Built-in procedural demo';
  processVideo();
});

// Palette Image Upload & Preset Wiring
function initPalettePresets() {
  const paletteGroup = document.createElement('optgroup');
  paletteGroup.label = 'All-RGB & Gradients';
  const artGroup = document.createElement('optgroup');
  artGroup.label = 'Art Presets';

  for (const preset of PRESETS) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.name;
    if (preset.category === 'palette') {
      paletteGroup.appendChild(opt);
    } else {
      artGroup.appendChild(opt);
    }
  }
  if (paletteGroup.children.length > 0) palettePresetSelect.appendChild(paletteGroup);
  if (artGroup.children.length > 0) palettePresetSelect.appendChild(artGroup);
}

function updateDefaultPaletteThumb(frame0Rgba, w, h) {
  if (state.paletteImage || !frame0Rgba) return;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(frame0Rgba), w, h), 0, 0);
  paletteThumb.src = renderThumbnailDataUrl(c, 140, 'cover');
  paletteThumb.hidden = false;
  palettePlaceholder.hidden = true;
}

function updatePaletteUI() {
  if (state.paletteImage) {
    paletteThumb.src = renderThumbnailDataUrl(state.paletteImage, 140, state.cropMode);
    paletteThumb.hidden = false;
    palettePlaceholder.hidden = true;
    paletteLabel.textContent = state.paletteName;
    paletteIntroRow.hidden = false;
  } else {
    paletteLabel.textContent = 'Video Frame 1 (Default)';
    paletteIntroRow.hidden = true;
    if (state.frame0Rgba) {
      updateDefaultPaletteThumb(state.frame0Rgba, state.gridW, state.gridH);
    } else {
      paletteThumb.hidden = true;
      palettePlaceholder.hidden = false;
    }
  }
}

async function handlePaletteFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  try {
    const img = await loadImageFromFile(file);
    state.paletteImage = img;
    state.paletteName = file.name.replace(/\.[^.]+$/, '');
    palettePresetSelect.value = '';
    updatePaletteUI();
    processVideo();
  } catch {
    alert('Could not load that image file. Please try PNG, JPG, or WebP.');
  }
}

btnUploadPalette.addEventListener('click', (e) => {
  e.stopPropagation();
  paletteFileInput.click();
});
paletteDropZone.addEventListener('click', () => paletteFileInput.click());
paletteFileInput.addEventListener('change', () => {
  if (paletteFileInput.files && paletteFileInput.files[0]) {
    handlePaletteFile(paletteFileInput.files[0]);
    paletteFileInput.value = '';
  }
});
paletteDropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  paletteDropZone.classList.add('dragover');
});
paletteDropZone.addEventListener('dragleave', () => paletteDropZone.classList.remove('dragover'));
paletteDropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  paletteDropZone.classList.remove('dragover');
  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
    handlePaletteFile(e.dataTransfer.files[0]);
  }
});

palettePresetSelect.addEventListener('click', (e) => e.stopPropagation());
palettePresetSelect.addEventListener('change', () => {
  const id = palettePresetSelect.value;
  if (!id) {
    state.paletteImage = null;
    state.paletteName = 'Video Frame 1 (Default)';
  } else {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    state.paletteImage = getPresetCanvas(id);
    state.paletteName = preset.name;
  }
  updatePaletteUI();
  processVideo();
});

paletteIntroToggle.addEventListener('change', () => {
  state.includePaletteIntro = paletteIntroToggle.checked;
  if (state.paletteImage) processVideo();
});

// Controls Listeners
fpsSlider.addEventListener('input', () => {
  fpsValue.textContent = `${fpsSlider.value} fps`;
  state.fps = parseInt(fpsSlider.value, 10);
  updateFrameEstimateUI();
});
fpsSlider.addEventListener('change', () => {
  state.fps = parseInt(fpsSlider.value, 10);
  processVideo();
});

startSecInput.addEventListener('change', () => {
  state.startSec = Math.max(0, parseFloat(startSecInput.value) || 0);
  if (state.sourceMode === 'file') {
    const remaining = Math.max(0.5, state.videoDuration - state.startSec);
    durationSlider.max = String(Math.ceil(remaining * 2) / 2);
    if (state.durationSec > remaining) {
      state.durationSec = Number(remaining.toFixed(1));
      durationSlider.value = String(state.durationSec);
      durationValue.textContent = `${state.durationSec.toFixed(1)}s`;
    }
  }
  updateFrameEstimateUI();
  processVideo();
});

durationSlider.addEventListener('input', () => {
  state.durationSec = parseFloat(durationSlider.value);
  durationValue.textContent = `${state.durationSec.toFixed(1)}s`;
  updateFrameEstimateUI();
});
durationSlider.addEventListener('change', () => {
  state.durationSec = parseFloat(durationSlider.value);
  processVideo();
});

btnFullLength.addEventListener('click', () => {
  if (state.sourceMode === 'file') {
    state.startSec = 0;
    startSecInput.value = '0';
    state.durationSec = Number(state.videoDuration.toFixed(1));
    const fullDur = Math.max(0.5, Math.ceil(state.videoDuration * 2) / 2);
    durationSlider.max = String(fullDur);
    durationSlider.value = String(Math.min(fullDur, state.durationSec));
    durationValue.textContent = `${state.durationSec.toFixed(1)}s`;
  } else {
    state.durationSec = parseFloat(durationSlider.max);
    durationSlider.value = String(state.durationSec);
    durationValue.textContent = `${state.durationSec.toFixed(1)}s`;
  }
  updateFrameEstimateUI();
  processVideo();
});

resolutionSelect.addEventListener('change', () => {
  state.maxRes = parseInt(resolutionSelect.value, 10);
  computeGridDims();
  processVideo();
});

proximitySlider.addEventListener('input', () => {
  proximityValue.textContent = `${proximitySlider.value}%`;
});
proximitySlider.addEventListener('change', () => {
  state.proximityWeight = parseInt(proximitySlider.value, 10) / 100;
  processVideo();
});

qualitySelect.addEventListener('change', () => {
  state.quality = qualitySelect.value;
  processVideo();
});

cropModeSelect.addEventListener('change', () => {
  state.cropMode = cropModeSelect.value;
  processVideo();
});

btnProcessVideo.addEventListener('click', processVideo);

// Transport Controls
btnPlayPause.addEventListener('click', () => {
  if (state.totalFrames < 2) return;
  setPlaying(!state.isPlaying);
});

btnRestart.addEventListener('click', () => {
  state.playhead = 0;
  state.direction = 1;
  syncTimelineUI();
  renderCurrentPlayhead();
  setPlaying(true);
});

btnLoop.addEventListener('click', () => {
  state.loop = !state.loop;
  btnLoop.classList.toggle('active', state.loop);
});

btnBoomerang.addEventListener('click', () => {
  state.boomerang = !state.boomerang;
  btnBoomerang.classList.toggle('active', state.boomerang);
});

timelineSlider.addEventListener('input', () => {
  if (state.totalFrames < 2) return;
  const frac = parseInt(timelineSlider.value, 10) / 1000;
  state.playhead = frac * (state.totalFrames - 1);
  setPlaying(false);
  syncTimelineUI();
  renderCurrentPlayhead();
});

speedSlider.addEventListener('input', () => {
  state.speed = parseInt(speedSlider.value, 10) / 100;
  speedValue.textContent = `${state.speed.toFixed(1)}×`;
});

// Quick 1-click Vibe Presets (Style + Pixel Shape + Trails + Sobel Edge + Slit-Scan)
vibePresets.addEventListener('click', (e) => {
  const btn = e.target.closest('.chip-btn');
  if (!btn) return;
  const style = btn.dataset.style;
  const shape = btn.dataset.shape;
  const trails = btn.dataset.trails === '1';
  const edgePct = btn.dataset.edge !== undefined ? parseInt(btn.dataset.edge, 10) : 0;
  const edgeMode = btn.dataset.edgeMode || 'contour';
  const slitMode = btn.dataset.slit || 'off';
  const slitDepthPct = btn.dataset.slitDepth !== undefined ? parseInt(btn.dataset.slitDepth, 10) : 35;
  const slitStyle = btn.dataset.slitStyle || 'smooth';

  state.interpStyle = style;
  renderer.shape = shape;
  renderer.trails = trails;
  trailsToggle.checked = trails;
  if (!trails) renderer.clearCanvas();

  renderer.edgeInfluence = edgePct / 100;
  renderer.edgeBehavior = edgeMode;
  renderer.colorsDirty = true;
  edgeInfluenceSlider.value = String(edgePct);
  edgeInfluenceValue.textContent = `${edgePct}%`;

  renderer.slitMode = slitMode;
  renderer.slitDepth = slitDepthPct / 100;
  renderer.slitStyle = slitStyle;
  slitModeSelect.value = slitMode;
  slitDepthSlider.value = String(slitDepthPct);
  slitDepthValue.textContent = `${slitDepthPct}%`;

  for (const el of vibePresets.querySelectorAll('.chip-btn')) {
    el.classList.toggle('active', el === btn);
  }
  for (const el of interpStyleList.querySelectorAll('.mode-card')) {
    el.classList.toggle('active', el.dataset.style === style);
  }
  for (const el of shapeSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el.dataset.shape === shape);
  }
  for (const el of edgeBehaviorSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el.dataset.edge === edgeMode);
  }
  for (const el of slitStyleSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el.dataset.slitStyle === slitStyle);
  }
  renderCurrentPlayhead();
});

// Visual Controls
shapeSegmented.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  renderer.shape = btn.dataset.shape;
  for (const el of shapeSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el === btn);
  }
  renderCurrentPlayhead();
});

trailsToggle.addEventListener('change', () => {
  renderer.trails = trailsToggle.checked;
  if (!renderer.trails) renderer.clearCanvas();
});

edgeInfluenceSlider.addEventListener('input', () => {
  const val = parseInt(edgeInfluenceSlider.value, 10);
  edgeInfluenceValue.textContent = `${val}%`;
  renderer.edgeInfluence = val / 100;
  renderer.colorsDirty = true;
  renderCurrentPlayhead();
});

edgeBehaviorSegmented.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  renderer.edgeBehavior = btn.dataset.edge;
  renderer.colorsDirty = true;
  for (const el of edgeBehaviorSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el === btn);
  }
  renderCurrentPlayhead();
});

slitModeSelect.addEventListener('change', () => {
  renderer.slitMode = slitModeSelect.value;
  renderCurrentPlayhead();
});

slitDepthSlider.addEventListener('input', () => {
  const val = parseInt(slitDepthSlider.value, 10);
  slitDepthValue.textContent = `${val}%`;
  renderer.slitDepth = val / 100;
  renderCurrentPlayhead();
});

slitStyleSegmented.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  renderer.slitStyle = btn.dataset.slitStyle;
  for (const el of slitStyleSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el === btn);
  }
  renderCurrentPlayhead();
});

pipToggle.addEventListener('change', () => {
  pipFrame.hidden = !pipToggle.checked;
  if (pipToggle.checked) renderCurrentPlayhead();
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    btnPlayPause.click();
  } else if (e.key === 'r' || e.key === 'R') {
    btnRestart.click();
  }
});

// Export PNG
btnExportPng.addEventListener('click', () => {
  if (state.totalFrames < 2) return;
  renderCurrentPlayhead();
  const a = document.createElement('a');
  a.download = `video-pixelshift-f${Math.floor(state.playhead) + 1}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
});

// Export Looping / Boomerang GIF (reusing src/gifWorker.js!)
btnOpenGifModal.addEventListener('click', () => {
  if (state.totalFrames < 2 || state.isSolving || state.isExportingGif) return;
  gifModal.hidden = false;
});
btnCloseGifModal.addEventListener('click', () => (gifModal.hidden = true));
btnCancelGif.addEventListener('click', () => (gifModal.hidden = true));
gifModal.addEventListener('click', (e) => {
  if (e.target === gifModal) gifModal.hidden = true;
});

gifLoopSegmented.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  state.gifLoopMode = btn.dataset.loop;
  for (const el of gifLoopSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el === btn);
  }
});

btnStartGifExport.addEventListener('click', async () => {
  if (state.totalFrames < 2 || state.isExportingGif) return;
  gifModal.hidden = true;

  const gifMax = parseInt(gifSizeSelect.value, 10);
  const aspect = state.gridW / Math.max(1, state.gridH);
  const gifW = aspect >= 1 ? gifMax : Math.max(32, Math.round(gifMax * aspect) & ~1);
  const gifH = aspect >= 1 ? Math.max(32, Math.round(gifMax / aspect) & ~1) : gifMax;
  const outFps = parseInt(gifFpsSelect.value, 10);
  const isBoomerang = state.gifLoopMode === 'boomerang';
  const wasPlaying = state.isPlaying;
  const savedPlayhead = state.playhead;

  state.isExportingGif = true;
  setPlaying(false);
  btnOpenGifModal.disabled = true;

  solveOverlay.hidden = false;
  solveStage.textContent = 'Capturing interpolated video frames…';
  solveProgressFill.style.width = '2%';
  solvePct.textContent = '2%';
  await new Promise((r) => requestAnimationFrame(r));

  const clipDuration = (state.totalFrames - 1) / (state.fps * state.speed);
  const outCount = Math.max(8, Math.round(clipDuration * outFps));
  const delayCs = Math.max(2, Math.round(100 / outFps));

  const capCanvas = document.createElement('canvas');
  capCanvas.width = gifW;
  capCanvas.height = gifH;
  const capCtx = capCanvas.getContext('2d', { willReadFrequently: true });
  capCtx.imageSmoothingEnabled = true;
  capCtx.imageSmoothingQuality = 'high';

  const uniqueFrames = [];
  for (let i = 0; i <= outCount; i++) {
    state.playhead = (i / outCount) * (state.totalFrames - 1);
    renderCurrentPlayhead();
    capCtx.drawImage(canvas, 0, 0, gifW, gifH);
    uniqueFrames.push(capCtx.getImageData(0, 0, gifW, gifH).data);

    if (i % 4 === 0 || i === outCount) {
      const pct = Math.round((i / outCount) * 20);
      solveProgressFill.style.width = `${pct}%`;
      solvePct.textContent = `${pct}%`;
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const frameOrder = [];
  const delaysCs = [];
  for (let i = 0; i <= outCount; i++) {
    frameOrder.push(i);
    delaysCs.push(delayCs);
  }
  if (isBoomerang) {
    for (let i = outCount - 1; i >= 1; i--) {
      frameOrder.push(i);
      delaysCs.push(delayCs);
    }
  }

  if (isTauriNative()) {
    try {
      solveStage.textContent = '🦀 Native Rust encoding GIF…';
      solveProgressFill.style.width = '65%';
      solvePct.textContent = '65%';
      const gifBytes = await encodeGifNative({
        width: gifW,
        height: gifH,
        framesRgba: uniqueFrames,
        frameOrder,
        delaysCs,
      });
      if (gifBytes) {
        state.isExportingGif = false;
        btnOpenGifModal.disabled = false;
        solveOverlay.hidden = true;
        const blob = new Blob([gifBytes], { type: 'image/gif' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `video-pixelshift-${isBoomerang ? 'boomerang' : 'loop'}.gif`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        state.playhead = savedPlayhead;
        renderCurrentPlayhead();
        setPlaying(wasPlaying);
        return;
      }
    } catch (err) {
      console.warn('Native Rust GIF encode failed, falling back to JS worker:', err);
    }
  }

  const gifWorker = new Worker('./src/gifWorker.js');
  const transferables = uniqueFrames.map((f) => f.buffer);

  gifWorker.onmessage = (ev) => {
    const msg = ev.data;
    if (msg.type === 'progress') {
      const pct = Math.round(20 + msg.progress * 80);
      solveStage.textContent = msg.stage;
      solveProgressFill.style.width = `${pct}%`;
      solvePct.textContent = `${pct}%`;
    } else if (msg.type === 'done') {
      gifWorker.terminate();
      state.isExportingGif = false;
      btnOpenGifModal.disabled = false;
      solveOverlay.hidden = true;

      const blob = new Blob([msg.gifBytes], { type: 'image/gif' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `video-pixelshift-${isBoomerang ? 'boomerang' : 'loop'}.gif`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);

      state.playhead = savedPlayhead;
      renderCurrentPlayhead();
      setPlaying(wasPlaying);
    }
  };

  gifWorker.postMessage(
    { width: gifW, height: gifH, frames: uniqueFrames, frameOrder, delaysCs },
    transferables
  );
});

// Export Pixel-Shifted Video as WebM (with original video audio track synced!)
btnRecordVideo.addEventListener('click', async () => {
  if (state.totalFrames < 2 || state.isRecording || state.isSolving) return;
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    alert('WebM recording is not supported in this browser.');
    return;
  }

  const videoStream = canvas.captureStream(60);
  const tracks = [...videoStream.getVideoTracks()];

  // Attach original audio track via Web Audio API when exporting an uploaded video
  let audioCtx = null;
  let audioEl = null;
  const withAudio = state.sourceMode === 'file' && !!state.videoUrl;

  if (withAudio) {
    try {
      audioEl = document.createElement('video');
      audioEl.src = state.videoUrl;
      audioEl.crossOrigin = 'anonymous';
      audioEl.playsInline = true;
      audioEl.muted = false;
      audioEl.volume = 1.0;
      audioEl.playbackRate = state.speed;

      await new Promise((resolve, reject) => {
        audioEl.addEventListener('loadeddata', resolve, { once: true });
        audioEl.addEventListener('error', reject, { once: true });
        audioEl.load();
      });

      audioEl.currentTime = Math.max(0, state.startSec);
      await new Promise((resolve) => {
        if (Math.abs(audioEl.currentTime - state.startSec) < 0.02) return resolve();
        audioEl.addEventListener('seeked', resolve, { once: true });
      });

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      const sourceNode = audioCtx.createMediaElementSource(audioEl);
      const destNode = audioCtx.createMediaStreamDestination();
      sourceNode.connect(destNode);
      // Also route softly to speakers or keep silent during export (silent capture is cleaner)
      tracks.push(...destNode.stream.getAudioTracks());
    } catch (err) {
      console.warn('Could not attach original audio track, exporting video only:', err);
      if (audioCtx) { try { audioCtx.close(); } catch {} audioCtx = null; }
      audioEl = null;
    }
  }

  const combinedStream = new MediaStream(tracks);
  const mimeCandidates = audioEl
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));

  const recorder = new MediaRecorder(
    combinedStream,
    mime ? { mimeType: mime, videoBitsPerSecond: 8000000 } : undefined
  );
  const chunks = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.onstop = () => {
    if (audioEl) {
      audioEl.pause();
      audioEl.src = '';
    }
    if (audioCtx) {
      try { audioCtx.close(); } catch {}
    }
    state.isRecording = false;
    recordBadge.hidden = true;
    btnRecordVideo.disabled = false;
    const blob = new Blob(chunks, { type: mime || 'video/webm' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `video-pixelshift-${state.fps}fps${audioEl ? '-audio' : ''}.webm`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  state.isRecording = true;
  recordBadge.hidden = false;
  recordBadge.innerHTML = `<span class="rec-dot"></span> Exporting WebM${audioEl ? ' + Audio' : ''}…`;
  btnRecordVideo.disabled = true;
  state.playhead = 0;
  state.direction = 1;
  setPlaying(true);

  recorder.start();
  if (audioEl) {
    try {
      await audioEl.play();
    } catch (err) {
      console.warn('Audio playback failed during export:', err);
    }
  }

  const watcher = setInterval(() => {
    if (!state.isRecording) {
      clearInterval(watcher);
      return;
    }
    if (state.playhead >= state.totalFrames - 1.02) {
      clearInterval(watcher);
      setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, 120);
    }
  }, 50);
});

// Responsive rectangular canvas sizing
function syncCanvasSize() {
  fitCanvasFrameToAspect();
}
window.addEventListener('resize', syncCanvasSize);

// Main 60fps Sub-Frame Interpolation Loop
let lastTime = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (state.totalFrames >= 2 && !state.isSolving && !state.isExportingGif && state.isPlaying) {
    const maxIdx = state.totalFrames - 1;
    state.playhead += dt * state.fps * state.speed * state.direction;

    if (state.playhead >= maxIdx) {
      if (state.isRecording) {
        state.playhead = maxIdx;
      } else if (state.boomerang) {
        state.playhead = maxIdx;
        state.direction = -1;
      } else if (state.loop) {
        state.playhead = 0;
      } else {
        state.playhead = maxIdx;
        setPlaying(false);
      }
    } else if (state.playhead <= 0) {
      state.playhead = 0;
      if (state.boomerang && state.loop) {
        state.direction = 1;
      } else if (!state.loop) {
        setPlaying(false);
      }
    }

    renderCurrentPlayhead(dt);
    syncTimelineUI();
  }

  requestAnimationFrame(tick);
}

// Boot
initPalettePresets();
initInterpCards();
syncCanvasSize();
processVideo();
requestAnimationFrame(tick);

import { PRESETS, getPresetCanvas } from './presets.js';
import { loadImageFromFile, sampleImageToGrid, sampleImageToRect, renderThumbnailDataUrl } from './imageUtils.js';
import { MorphRenderer, ANIMATION_MODES } from './renderer.js';
import { LiveDrawEngine } from './drawMode.js';
import { getWebGPUEngine, solveImageWebGPU } from './webgpuSolver.js';
import { isTauriNative, solveImageNative, encodeGifNative } from './nativeBridge.js';
import {
  saveUploadedImageToLibrary,
  getLibraryItems,
  getLibraryItemById,
  deleteLibraryItem,
  clearLibrary,
  saveActiveSelection,
  loadActiveSelection,
  loadImageFromDataUrl,
} from './storage.js';

// DOM Elements
const canvas = document.getElementById('morphCanvas');
const drawCanvas = document.getElementById('drawCanvas');
const canvasFrame = document.getElementById('canvasFrame');
const workspaceTabs = document.getElementById('workspaceTabs');
const morphTransport = document.getElementById('morphTransport');
const drawToolbar = document.getElementById('drawToolbar');
const drawSwatches = document.getElementById('drawSwatches');
const drawColorPicker = document.getElementById('drawColorPicker');
const drawBrushSlider = document.getElementById('drawBrushSlider');
const drawPullSlider = document.getElementById('drawPullSlider');
const btnDrawMorphToggle = document.getElementById('btnDrawMorphToggle');
const btnDrawConfetti = document.getElementById('btnDrawConfetti');
const btnDrawClear = document.getElementById('btnDrawClear');
const btnDrawToMorph = document.getElementById('btnDrawToMorph');
const solveOverlay = document.getElementById('solveOverlay');
const solveStage = document.getElementById('solveStage');
const solveProgressFill = document.getElementById('solveProgressFill');
const solvePct = document.getElementById('solvePct');
const recordBadge = document.getElementById('recordBadge');

const statEngine = document.getElementById('statEngine');
const statPixels = document.getElementById('statPixels');
const statMoved = document.getElementById('statMoved');
const statTime = document.getElementById('statTime');
const statError = document.getElementById('statError');

const sourceDropZone = document.getElementById('sourceDropZone');
const targetDropZone = document.getElementById('targetDropZone');
const sourceFileInput = document.getElementById('sourceFileInput');
const targetFileInput = document.getElementById('targetFileInput');
const sourceThumb = document.getElementById('sourceThumb');
const targetThumb = document.getElementById('targetThumb');
const sourceLabel = document.getElementById('sourceLabel');
const targetLabel = document.getElementById('targetLabel');
const btnUploadSource = document.getElementById('btnUploadSource');
const btnUploadTarget = document.getElementById('btnUploadTarget');
const sourcePresetSelect = document.getElementById('sourcePresetSelect');
const targetPresetSelect = document.getElementById('targetPresetSelect');
const btnRandomPair = document.getElementById('btnRandomPair');
const btnSwapImages = document.getElementById('btnSwapImages');
const libraryBox = document.getElementById('libraryBox');
const libraryCount = document.getElementById('libraryCount');
const libraryGrid = document.getElementById('libraryGrid');
const btnClearLibrary = document.getElementById('btnClearLibrary');

const algorithmSelect = document.getElementById('algorithmSelect');
const resolutionSelect = document.getElementById('resolutionSelect');
const resolutionBadge = document.getElementById('resolutionBadge');
const subtlePresets = document.getElementById('subtlePresets');
const proximitySlider = document.getElementById('proximitySlider');
const proximityValue = document.getElementById('proximityValue');
const moveThresholdSlider = document.getElementById('moveThresholdSlider');
const moveThresholdValue = document.getElementById('moveThresholdValue');
const qualitySelect = document.getElementById('qualitySelect');
const cropModeSelect = document.getElementById('cropModeSelect');
const btnRecompute = document.getElementById('btnRecompute');

const btnPlayPause = document.getElementById('btnPlayPause');
const btnRestart = document.getElementById('btnRestart');
const btnFlipDir = document.getElementById('btnFlipDir');
const btnLoop = document.getElementById('btnLoop');
const timelineSlider = document.getElementById('timelineSlider');
const timelinePct = document.getElementById('timelinePct');
const speedSlider = document.getElementById('speedSlider');
const speedValue = document.getElementById('speedValue');

const modeList = document.getElementById('modeList');
const shapeSegmented = document.getElementById('shapeSegmented');
const trailsToggle = document.getElementById('trailsToggle');
const edgeInfluenceSlider = document.getElementById('edgeInfluenceSlider');
const edgeInfluenceValue = document.getElementById('edgeInfluenceValue');
const edgeBehaviorSegmented = document.getElementById('edgeBehaviorSegmented');
const colorAssistSlider = document.getElementById('colorAssistSlider');
const colorAssistValue = document.getElementById('colorAssistValue');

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
const gifHoldSlider = document.getElementById('gifHoldSlider');
const gifHoldValue = document.getElementById('gifHoldValue');

// Application State
const renderer = new MorphRenderer(canvas);
const drawEngine = new LiveDrawEngine(drawCanvas);

const state = {
  activeTab: 'morph', // 'morph' | 'draw'
  sourceImage: null,
  targetImage: null,
  sourceName: 'Sunset Peaks',
  targetName: 'Pop Portrait',
  sourceRef: { type: 'preset', id: 'sunset' },
  targetRef: { type: 'preset', id: 'portrait' },
  maxRes: 128,
  gridW: 128,
  gridH: 128,
  algorithm: 'genetic',
  proximityWeight: 0.18,
  moveThreshold: 0,
  quality: 'balanced',
  cropMode: 'cover',

  // Playback
  progress: 0,      // 0..1
  direction: 1,     // 1 = source->target, -1 = target->source
  isPlaying: true,
  loop: true,
  speed: 1.0,       // base duration ~3.4s at 1.0x
  holdTimer: 0.6,   // brief pause at endpoints so user sees the crisp image
  holdDuration: 0.85,

  // Solver worker
  worker: null,
  jobId: 0,
  isSolving: false,
  hasData: false,

  // Recording / Exporting
  isRecording: false,
  isExportingGif: false,
  gifLoopMode: 'boomerang',
};

// Populate Preset Dropdowns
function initPresetsUI() {
  for (const preset of PRESETS) {
    const optS = document.createElement('option');
    optS.value = preset.id;
    optS.textContent = preset.name;
    sourcePresetSelect.appendChild(optS);

    const optT = document.createElement('option');
    optT.value = preset.id;
    optT.textContent = preset.name;
    targetPresetSelect.appendChild(optT);
  }
  sourcePresetSelect.value = 'sunset';
  targetPresetSelect.value = 'portrait';

  state.sourceImage = getPresetCanvas('sunset');
  state.targetImage = getPresetCanvas('portrait');
  updateThumbnails();
}

function updateThumbnails() {
  if (state.sourceImage) {
    sourceThumb.src = renderThumbnailDataUrl(state.sourceImage, 160, state.cropMode);
    sourceLabel.textContent = state.sourceName;
  }
  if (state.targetImage) {
    targetThumb.src = renderThumbnailDataUrl(state.targetImage, 160, state.cropMode);
    targetLabel.textContent = state.targetName;
  }
}

// Populate Animation Mode Cards
function initModeCards() {
  modeList.innerHTML = '';
  for (const m of ANIMATION_MODES) {
    const btn = document.createElement('button');
    btn.className = `mode-card${m.id === renderer.mode ? ' active' : ''}`;
    btn.dataset.mode = m.id;
    btn.innerHTML = `
      <div class="mode-card-top">
        <span class="mode-name">${m.name}</span>
        <span class="mode-badge">${m.badge}</span>
      </div>
      <div class="mode-desc">${m.description}</div>
    `;
    btn.addEventListener('click', () => {
      renderer.mode = m.id;
      for (const el of modeList.querySelectorAll('.mode-card')) {
        el.classList.toggle('active', el.dataset.mode === m.id);
      }
      renderer.clearCanvas();
      renderer.resetPhysics(state.progress);
      // If paused at an endpoint, kick off playback so user immediately sees the new animation!
      if (!state.isPlaying) {
        if (state.progress >= 0.99) {
          state.progress = 0;
          state.direction = 1;
        }
        setPlaying(true);
      }
      renderer.renderFrame(state.progress, 1 / 60, false);
    });
    modeList.appendChild(btn);
  }
}

function setPlaying(playing) {
  state.isPlaying = playing;
  btnPlayPause.textContent = playing ? '⏸' : '▶';
}

function syncTimelineUI() {
  const val = Math.round(state.progress * 1000);
  timelineSlider.value = String(val);
  timelinePct.textContent = `${Math.round(state.progress * 100)}%`;
}

function persistSelection() {
  saveActiveSelection({
    source: state.sourceRef,
    target: state.targetRef,
  });
}

async function applyLibraryItem(item, isSource) {
  try {
    const img = await loadImageFromDataUrl(item.dataUrl);
    if (isSource) {
      state.sourceImage = img;
      state.sourceName = item.name;
      state.sourceRef = { type: 'library', id: item.id };
    } else {
      state.targetImage = img;
      state.targetName = item.name;
      state.targetRef = { type: 'library', id: item.id };
    }
    persistSelection();
    updateThumbnails();
    triggerSolve();
  } catch (err) {
    console.warn('Failed to load library item:', err);
  }
}

async function refreshLibraryUI() {
  const items = await getLibraryItems();
  libraryCount.textContent = String(items.length);
  libraryBox.hidden = items.length === 0;
  libraryGrid.innerHTML = '';

  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'lib-item';
    card.title = item.name;

    const img = document.createElement('img');
    img.src = item.thumbUrl || item.dataUrl;
    img.alt = item.name;
    card.appendChild(img);

    const overlay = document.createElement('div');
    overlay.className = 'lib-overlay';

    const btnSrc = document.createElement('button');
    btnSrc.className = 'lib-act-btn lib-act-src';
    btnSrc.textContent = 'SRC';
    btnSrc.title = `Set "${item.name}" as Source`;
    btnSrc.addEventListener('click', (e) => {
      e.stopPropagation();
      applyLibraryItem(item, true);
    });

    const btnTgt = document.createElement('button');
    btnTgt.className = 'lib-act-btn lib-act-tgt';
    btnTgt.textContent = 'TGT';
    btnTgt.title = `Set "${item.name}" as Target`;
    btnTgt.addEventListener('click', (e) => {
      e.stopPropagation();
      applyLibraryItem(item, false);
    });

    const btnDel = document.createElement('button');
    btnDel.className = 'lib-del-btn';
    btnDel.textContent = '×';
    btnDel.title = 'Remove from library';
    btnDel.addEventListener('click', async (e) => {
      e.stopPropagation();
      await deleteLibraryItem(item.id);
      await refreshLibraryUI();
    });

    overlay.appendChild(btnSrc);
    overlay.appendChild(btnTgt);
    overlay.appendChild(btnDel);
    card.appendChild(overlay);
    libraryGrid.appendChild(card);
  }
}

btnClearLibrary.addEventListener('click', async () => {
  await clearLibrary();
  await refreshLibraryUI();
});

// Upload & Drag-and-Drop Wiring
function wireUploadZone(dropZone, fileInput, uploadBtn, presetSelect, isSource) {
  const handleFile = async (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const img = await loadImageFromFile(file);
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const saved = await saveUploadedImageToLibrary(img, cleanName);
      if (isSource) {
        state.sourceImage = img;
        state.sourceName = cleanName;
        if (saved) state.sourceRef = { type: 'library', id: saved.id };
      } else {
        state.targetImage = img;
        state.targetName = cleanName;
        if (saved) state.targetRef = { type: 'library', id: saved.id };
      }
      persistSelection();
      updateThumbnails();
      triggerSolve();
      refreshLibraryUI();
    } catch (err) {
      alert('Could not load that image file. Please try a PNG, JPG, or WebP image.');
    }
  };

  uploadBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  presetSelect.addEventListener('click', (e) => e.stopPropagation());
  presetSelect.addEventListener('change', (e) => {
    const id = e.target.value;
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    const c = getPresetCanvas(id);
    if (isSource) {
      state.sourceImage = c;
      state.sourceName = preset.name;
      state.sourceRef = { type: 'preset', id };
    } else {
      state.targetImage = c;
      state.targetName = preset.name;
      state.targetRef = { type: 'preset', id };
    }
    persistSelection();
    updateThumbnails();
    triggerSolve();
  });

  dropZone.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) {
      handleFile(fileInput.files[0]);
      fileInput.value = '';
    }
  });

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
  });
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  });
}

function syncDrawTarget() {
  if (!state.targetImage) return;
  const drawSize = 128;
  const targetRgba = sampleImageToGrid(state.targetImage, drawSize, state.cropMode);
  drawEngine.setTargetRgba(drawSize, targetRgba);

  // Render target-extracted color swatches
  const swatches = drawEngine.extractTargetSwatches();
  drawSwatches.innerHTML = '';
  swatches.forEach((rgb, idx) => {
    const hex = '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
    const btn = document.createElement('button');
    btn.className = `swatch-btn${idx === 0 ? ' active' : ''}`;
    btn.style.background = hex;
    btn.title = `Target swatch ${hex}`;
    btn.addEventListener('click', () => {
      drawEngine.setBrushHex(hex);
      drawColorPicker.value = hex;
      for (const el of drawSwatches.querySelectorAll('.swatch-btn')) {
        el.classList.toggle('active', el === btn);
      }
    });
    drawSwatches.appendChild(btn);
    if (idx === 0) {
      drawEngine.setBrushHex(hex);
      drawColorPicker.value = hex;
    }
  });
}

function setActiveTab(tab) {
  state.activeTab = tab;
  for (const el of workspaceTabs.querySelectorAll('.tab-pill')) {
    el.classList.toggle('active', el.dataset.tab === tab);
  }
  const isDraw = tab === 'draw';
  canvas.hidden = isDraw;
  drawCanvas.hidden = !isDraw;
  morphTransport.hidden = isDraw;
  drawToolbar.hidden = !isDraw;
  if (isDraw) {
    syncDrawTarget();
    drawEngine.renderToCanvas(drawCanvas);
  }
}

workspaceTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab-pill');
  if (!btn) return;
  setActiveTab(btn.dataset.tab);
});

// Pointer drawing handlers for Live Draw Mode
function getNormalizedCanvasPos(ev) {
  const rect = drawCanvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height)),
  };
}

drawCanvas.addEventListener('pointerdown', (ev) => {
  drawCanvas.setPointerCapture(ev.pointerId);
  drawEngine.isDrawing = true;
  const p = getNormalizedCanvasPos(ev);
  drawEngine.paintAtNormalized(p.x, p.y, true);
});

drawCanvas.addEventListener('pointermove', (ev) => {
  if (!drawEngine.isDrawing) return;
  const p = getNormalizedCanvasPos(ev);
  drawEngine.paintAtNormalized(p.x, p.y, false);
});

drawCanvas.addEventListener('pointerup', () => drawEngine.endStroke());
drawCanvas.addEventListener('pointercancel', () => drawEngine.endStroke());

drawColorPicker.addEventListener('input', () => {
  drawEngine.setBrushHex(drawColorPicker.value);
  for (const el of drawSwatches.querySelectorAll('.swatch-btn')) el.classList.remove('active');
});

drawBrushSlider.addEventListener('input', () => {
  drawEngine.brushRadius = parseInt(drawBrushSlider.value, 10);
});

drawPullSlider.addEventListener('input', () => {
  drawEngine.morphStrength = parseInt(drawPullSlider.value, 10) / 100;
});

btnDrawMorphToggle.addEventListener('click', () => {
  drawEngine.morphEnabled = !drawEngine.morphEnabled;
  btnDrawMorphToggle.classList.toggle('active', drawEngine.morphEnabled);
  btnDrawMorphToggle.textContent = drawEngine.morphEnabled ? 'Live Morph: ON' : 'Live Morph: PAUSED';
});

btnDrawConfetti.addEventListener('click', () => {
  drawEngine.seedRandomNoise();
});

btnDrawClear.addEventListener('click', () => {
  drawEngine.clear('#101322');
});

btnDrawToMorph.addEventListener('click', async () => {
  const drawingCanvas = drawEngine.exportAsCanvas();
  const saved = await saveUploadedImageToLibrary(drawingCanvas, 'Live Drawing');
  state.sourceImage = drawingCanvas;
  state.sourceName = 'Live Drawing';
  if (saved) state.sourceRef = { type: 'library', id: saved.id };
  persistSelection();
  updateThumbnails();
  refreshLibraryUI();
  setActiveTab('morph');
  triggerSolve();
});

function fitCanvasFrameToAspect() {
  const w = state.gridW || 128;
  const h = state.gridH || 128;
  const aspect = w / h;

  const stageEl = canvasFrame.parentElement;
  const availW = Math.min(720, Math.max(280, (stageEl ? stageEl.clientWidth : 680) - 4));
  const availH = Math.min(680, Math.max(260, Math.round(window.innerHeight * 0.68)));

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
  if (state.hasData) {
    renderer.renderFrame(state.progress, 1 / 60, false);
  }
}

function computeImageGridDims() {
  const mainImg = state.targetImage || state.sourceImage;
  const nw = mainImg ? (mainImg.naturalWidth || mainImg.width || 512) : 512;
  const nh = mainImg ? (mainImg.naturalHeight || mainImg.height || 512) : 512;
  const aspect = Math.max(0.25, Math.min(4.0, nw / Math.max(1, nh)));

  let w, h;
  if (aspect >= 1) {
    w = state.maxRes;
    h = Math.max(24, Math.round(state.maxRes / aspect));
  } else {
    h = state.maxRes;
    w = Math.max(24, Math.round(state.maxRes * aspect));
  }
  w = Math.max(24, w & ~1);
  h = Math.max(24, h & ~1);
  state.gridW = w;
  state.gridH = h;
  resolutionBadge.textContent = `${w} × ${h}`;
  fitCanvasFrameToAspect();
}

// Worker / WebGPU Orchestration
async function triggerSolve() {
  if (!state.sourceImage || !state.targetImage) return;
  if (state.activeTab === 'draw') {
    syncDrawTarget();
  }

  if (state.worker) {
    state.worker.terminate();
    state.worker = null;
  }

  state.jobId++;
  const currentJob = state.jobId;
  state.isSolving = true;
  computeImageGridDims();

  solveOverlay.hidden = false;
  solveStage.textContent = 'Sampling image grids…';
  solveProgressFill.style.width = '4%';
  solvePct.textContent = '4%';

  const { gridW, gridH } = state;
  const count = gridW * gridH;
  const srcRgba = sampleImageToRect(state.sourceImage, gridW, gridH, state.cropMode);
  const dstRgba = sampleImageToRect(state.targetImage, gridW, gridH, state.cropMode);

  // Keep copies for the renderer after solver finishes
  const srcCopy = new Uint8ClampedArray(srcRgba);
  const dstCopy = new Uint8ClampedArray(dstRgba);

  const finishSolve = (sourceToTarget, snapshots, avgColorError, movedCount, elapsedMs, engineLabel) => {
    if (currentJob !== state.jobId) return;
    state.isSolving = false;
    state.hasData = true;
    solveOverlay.hidden = true;

    renderer.setData(gridW, gridH, srcCopy, dstCopy, sourceToTarget, snapshots);

    statEngine.textContent = engineLabel === 'webgpu' ? '⚡ WebGPU' : engineLabel === 'cpu' ? 'CPU' : `⚡ ${engineLabel}`;
    statEngine.classList.toggle('gpu', engineLabel !== 'cpu');
    statPixels.textContent = `${count.toLocaleString()} px`;
    const movedPct = Math.round((movedCount / count) * 100);
    statMoved.textContent = `Moved ${movedPct}%`;
    statTime.textContent = `${elapsedMs} ms`;
    statError.textContent = `ΔRGB ${avgColorError.toFixed(1)}`;

    state.progress = 0;
    state.direction = 1;
    state.holdTimer = 0.55;
    renderer.clearCanvas();
    renderer.resetPhysics(0);
    renderer.renderFrame(0, 1 / 60, false);
    syncTimelineUI();
    setPlaying(true);
  };

  // 1. Native Rust + Apple Metal (wgpu) / Rayon backend when running in Tauri macOS app!
  if (isTauriNative() && state.algorithm !== 'optimal') {
    try {
      solveStage.textContent = `🦀 Rust Metal solving ${gridW}×${gridH}…`;
      solveProgressFill.style.width = '55%';
      solvePct.textContent = '55%';
      const nativeRes = await solveImageNative({
        width: gridW,
        height: gridH,
        srcRgba,
        dstRgba,
        algorithm: state.algorithm,
        proximityWeight: state.proximityWeight,
        moveThreshold: state.moveThreshold,
        quality: state.quality,
      });
      if (nativeRes && currentJob === state.jobId) {
        finishSolve(
          nativeRes.sourceToTarget,
          nativeRes.snapshots,
          nativeRes.avgColorError,
          nativeRes.movedCount,
          nativeRes.elapsedMs,
          nativeRes.engine
        );
        return;
      }
      if (currentJob !== state.jobId) return;
    } catch (err) {
      console.warn('Native Rust image solve failed, falling back:', err);
    }
  }

  // 2. Try WebGPU Compute first for Genetic Swaps (falls back cleanly to CPU Web Worker)
  if (state.algorithm === 'genetic') {
    try {
      const gpuResult = await solveImageWebGPU({
        width: gridW,
        height: gridH,
        srcRgba,
        dstRgba,
        proximityWeight: state.proximityWeight,
        moveThreshold: state.moveThreshold,
        quality: state.quality,
        isCancelled: () => currentJob !== state.jobId,
        onProgress: (p, stage) => {
          if (currentJob !== state.jobId) return;
          const pct = Math.round(p * 100);
          solveStage.textContent = stage;
          solveProgressFill.style.width = `${pct}%`;
          solvePct.textContent = `${pct}%`;
        },
        onPreview: (s2t) => {
          if (currentJob !== state.jobId) return;
          if (state.activeTab === 'morph' && !state.isExportingGif) {
            renderer.setData(gridW, gridH, srcCopy, dstCopy, s2t, []);
            renderer.renderFrame(1.0, 1 / 60, false);
          }
        },
      });
      if (gpuResult) {
        finishSolve(
          gpuResult.sourceToTarget,
          gpuResult.snapshots,
          gpuResult.avgColorError,
          gpuResult.movedCount,
          gpuResult.elapsedMs,
          'webgpu'
        );
        return;
      }
      if (currentJob !== state.jobId) return;
    } catch (err) {
      console.warn('WebGPU image solve failed, falling back to CPU worker:', err);
    }
  }

  // Fallback: CPU Web Worker
  const worker = new Worker('./src/solverWorker.js');
  state.worker = worker;

  worker.onmessage = (event) => {
    const msg = event.data;
    if (msg.jobId !== currentJob) return;

    if (msg.type === 'progress') {
      const pct = Math.round(msg.progress * 100);
      solveStage.textContent = msg.stage;
      solveProgressFill.style.width = `${pct}%`;
      solvePct.textContent = `${pct}%`;
    } else if (msg.type === 'preview') {
      if (state.activeTab === 'morph' && !state.isExportingGif) {
        renderer.setData(gridW, gridH, srcCopy, dstCopy, msg.sourceToTarget, []);
        renderer.renderFrame(1.0, 1 / 60, false);
      }
    } else if (msg.type === 'done') {
      finishSolve(
        msg.sourceToTarget,
        msg.snapshots,
        msg.avgColorError,
        msg.movedCount,
        msg.elapsedMs,
        'cpu'
      );
    }
  };

  worker.onerror = (err) => {
    console.error('Solver worker error:', err);
    state.isSolving = false;
    solveOverlay.hidden = true;
  };

  worker.postMessage(
    {
      jobId: currentJob,
      width: gridW,
      height: gridH,
      srcRgba,
      dstRgba,
      algorithm: state.algorithm,
      proximityWeight: state.proximityWeight,
      moveThreshold: state.moveThreshold,
      quality: state.quality,
    },
    [srcRgba.buffer, dstRgba.buffer]
  );
}

// Responsive Canvas Sizing
function syncCanvasSize() {
  fitCanvasFrameToAspect();
}

window.addEventListener('resize', syncCanvasSize);

// Controls Event Listeners
btnRandomPair.addEventListener('click', () => {
  const i = Math.floor(Math.random() * PRESETS.length);
  let j = Math.floor(Math.random() * (PRESETS.length - 1));
  if (j >= i) j++;
  const pSrc = PRESETS[i];
  const pTgt = PRESETS[j];
  state.sourceImage = getPresetCanvas(pSrc.id);
  state.sourceName = pSrc.name;
  state.sourceRef = { type: 'preset', id: pSrc.id };
  state.targetImage = getPresetCanvas(pTgt.id);
  state.targetName = pTgt.name;
  state.targetRef = { type: 'preset', id: pTgt.id };
  sourcePresetSelect.value = pSrc.id;
  targetPresetSelect.value = pTgt.id;
  persistSelection();
  updateThumbnails();
  triggerSolve();
});

btnSwapImages.addEventListener('click', () => {
  const tmpImg = state.sourceImage;
  const tmpName = state.sourceName;
  const tmpRef = state.sourceRef;
  const tmpPreset = sourcePresetSelect.value;

  state.sourceImage = state.targetImage;
  state.sourceName = state.targetName;
  state.sourceRef = state.targetRef;
  sourcePresetSelect.value = targetPresetSelect.value;

  state.targetImage = tmpImg;
  state.targetName = tmpName;
  state.targetRef = tmpRef;
  targetPresetSelect.value = tmpPreset;

  persistSelection();
  updateThumbnails();
  triggerSolve();
});

algorithmSelect.addEventListener('change', () => {
  state.algorithm = algorithmSelect.value;
  triggerSolve();
});

resolutionSelect.addEventListener('change', () => {
  state.maxRes = parseInt(resolutionSelect.value, 10);
  computeImageGridDims();
  triggerSolve();
});

function clearSubtlePresetHighlight() {
  for (const el of subtlePresets.querySelectorAll('.chip-btn')) {
    el.classList.remove('active');
  }
}

subtlePresets.addEventListener('click', (e) => {
  const btn = e.target.closest('.chip-btn');
  if (!btn) return;
  const prox = parseInt(btn.dataset.prox, 10);
  const lock = parseInt(btn.dataset.lock, 10);

  proximitySlider.value = String(prox);
  proximityValue.textContent = `${prox}%`;
  state.proximityWeight = prox / 100;

  moveThresholdSlider.value = String(lock);
  moveThresholdValue.textContent = `${lock}%`;
  state.moveThreshold = lock / 100;

  for (const el of subtlePresets.querySelectorAll('.chip-btn')) {
    el.classList.toggle('active', el === btn);
  }
  triggerSolve();
});

proximitySlider.addEventListener('input', () => {
  proximityValue.textContent = `${proximitySlider.value}%`;
  clearSubtlePresetHighlight();
});
proximitySlider.addEventListener('change', () => {
  state.proximityWeight = parseInt(proximitySlider.value, 10) / 100;
  triggerSolve();
});

moveThresholdSlider.addEventListener('input', () => {
  moveThresholdValue.textContent = `${moveThresholdSlider.value}%`;
  clearSubtlePresetHighlight();
});
moveThresholdSlider.addEventListener('change', () => {
  state.moveThreshold = parseInt(moveThresholdSlider.value, 10) / 100;
  triggerSolve();
});

qualitySelect.addEventListener('change', () => {
  state.quality = qualitySelect.value;
  triggerSolve();
});

cropModeSelect.addEventListener('change', () => {
  state.cropMode = cropModeSelect.value;
  updateThumbnails();
  triggerSolve();
});

btnRecompute.addEventListener('click', triggerSolve);

// Transport Controls
btnPlayPause.addEventListener('click', () => {
  if (!state.hasData) return;
  if (!state.isPlaying && !state.loop) {
    if (state.direction === 1 && state.progress >= 0.999) state.progress = 0;
    if (state.direction === -1 && state.progress <= 0.001) state.progress = 1;
  }
  state.holdTimer = 0;
  setPlaying(!state.isPlaying);
});

btnRestart.addEventListener('click', () => {
  state.progress = 0;
  state.direction = 1;
  state.holdTimer = 0.25;
  renderer.clearCanvas();
  renderer.resetPhysics(0);
  syncTimelineUI();
  renderer.renderFrame(0, 1 / 60, false);
  setPlaying(true);
});

btnFlipDir.addEventListener('click', () => {
  state.direction *= -1;
  state.holdTimer = 0;
  if (!state.isPlaying) setPlaying(true);
});

btnLoop.addEventListener('click', () => {
  state.loop = !state.loop;
  btnLoop.classList.toggle('active', state.loop);
});

timelineSlider.addEventListener('input', () => {
  state.progress = parseInt(timelineSlider.value, 10) / 1000;
  state.holdTimer = 0;
  setPlaying(false);
  syncTimelineUI();
  if (state.hasData) {
    renderer.renderFrame(state.progress, 1 / 60, false);
  }
});

speedSlider.addEventListener('input', () => {
  state.speed = parseInt(speedSlider.value, 10) / 100;
  speedValue.textContent = `${state.speed.toFixed(1)}×`;
});

// Visual Controls
shapeSegmented.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  renderer.shape = btn.dataset.shape;
  for (const el of shapeSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el === btn);
  }
  if (state.hasData) renderer.renderFrame(state.progress, 1 / 60, false);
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
  if (state.hasData) renderer.renderFrame(state.progress, 1 / 60, false);
});

edgeBehaviorSegmented.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  renderer.edgeBehavior = btn.dataset.edge;
  renderer.colorsDirty = true;
  for (const el of edgeBehaviorSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el === btn);
  }
  if (state.hasData) renderer.renderFrame(state.progress, 1 / 60, false);
});

colorAssistSlider.addEventListener('input', () => {
  const val = parseInt(colorAssistSlider.value, 10);
  colorAssistValue.textContent = `${val}%`;
  renderer.colorAssist = val / 100;
  renderer.colorsDirty = true;
  if (state.hasData) renderer.renderFrame(state.progress, 1 / 60, false);
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    btnPlayPause.click();
  } else if (e.key === 'r' || e.key === 'R') {
    btnRestart.click();
  }
});

// Export PNG Snapshot
btnExportPng.addEventListener('click', () => {
  if (!state.hasData) return;
  renderer.renderFrame(state.progress, 1 / 60, false);
  const link = document.createElement('a');
  link.download = `imagemorph-${renderer.mode}-${Math.round(state.progress * 100)}pct.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
});

// Export Looping / Boomerang GIF
function openGifModal() {
  if (!state.hasData || state.isSolving || state.isExportingGif) return;
  gifModal.hidden = false;
}

function closeGifModal() {
  gifModal.hidden = true;
}

btnOpenGifModal.addEventListener('click', openGifModal);
btnCloseGifModal.addEventListener('click', closeGifModal);
btnCancelGif.addEventListener('click', closeGifModal);
gifModal.addEventListener('click', (e) => {
  if (e.target === gifModal) closeGifModal();
});

gifLoopSegmented.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  state.gifLoopMode = btn.dataset.loop;
  for (const el of gifLoopSegmented.querySelectorAll('.seg-btn')) {
    el.classList.toggle('active', el === btn);
  }
});

gifHoldSlider.addEventListener('input', () => {
  const sec = parseInt(gifHoldSlider.value, 10) / 10;
  gifHoldValue.textContent = `${sec.toFixed(1)}s`;
});

btnStartGifExport.addEventListener('click', async () => {
  if (!state.hasData || state.isExportingGif) return;
  closeGifModal();

  const gifMax = parseInt(gifSizeSelect.value, 10);
  const aspect = state.gridW / Math.max(1, state.gridH);
  const gifW = aspect >= 1 ? gifMax : Math.max(32, Math.round(gifMax * aspect) & ~1);
  const gifH = aspect >= 1 ? Math.max(32, Math.round(gifMax / aspect) & ~1) : gifMax;
  const fps = parseInt(gifFpsSelect.value, 10);
  const holdSec = parseInt(gifHoldSlider.value, 10) / 10;
  const isBoomerang = state.gifLoopMode === 'boomerang';

  const wasPlaying = state.isPlaying;
  const savedProgress = state.progress;

  state.isExportingGif = true;
  setPlaying(false);
  btnOpenGifModal.disabled = true;

  solveOverlay.hidden = false;
  solveStage.textContent = 'Capturing animation frames…';
  solveProgressFill.style.width = '2%';
  solvePct.textContent = '2%';

  // Allow overlay to paint before capturing
  await new Promise((r) => requestAnimationFrame(r));

  // Duration scaled by current playback speed (clamped to keep GIF snappy)
  const morphDurationSec = Math.min(4.0, Math.max(1.2, 2.4 / state.speed));
  const steps = Math.max(16, Math.round(morphDurationSec * fps));
  const dt = 1 / fps;
  const frameDelayCs = Math.max(2, Math.round(100 / fps));
  const holdCs = Math.max(frameDelayCs, Math.round(holdSec * 100));

  const captureCanvas = document.createElement('canvas');
  captureCanvas.width = gifW;
  captureCanvas.height = gifH;
  const capCtx = captureCanvas.getContext('2d', { willReadFrequently: true });
  capCtx.imageSmoothingEnabled = true;
  capCtx.imageSmoothingQuality = 'high';

  const uniqueFrames = [];
  renderer.clearCanvas();
  renderer.resetPhysics(0);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    renderer.renderFrame(t, dt, i > 0 && i < steps);
    capCtx.drawImage(canvas, 0, 0, gifW, gifH);
    uniqueFrames.push(capCtx.getImageData(0, 0, gifW, gifH).data);

    if (i % 4 === 0 || i === steps) {
      const pct = Math.round((i / steps) * 20);
      solveProgressFill.style.width = `${pct}%`;
      solvePct.textContent = `${pct}%`;
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // Assemble frame order & per-frame delays
  const frameOrder = [];
  const delaysCs = [];

  for (let i = 0; i <= steps; i++) {
    frameOrder.push(i);
    delaysCs.push(i === 0 || i === steps ? holdCs : frameDelayCs);
  }

  if (isBoomerang) {
    // Seamlessly reverse back from Target -> Source without duplicating endpoints
    for (let i = steps - 1; i >= 1; i--) {
      frameOrder.push(i);
      delaysCs.push(frameDelayCs);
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
        a.download = `imagemorph-${renderer.mode}-${isBoomerang ? 'boomerang' : 'loop'}.gif`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        state.progress = savedProgress;
        renderer.clearCanvas();
        renderer.resetPhysics(savedProgress);
        renderer.renderFrame(savedProgress, 1 / 60, false);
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
      a.download = `imagemorph-${renderer.mode}-${isBoomerang ? 'boomerang' : 'loop'}.gif`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);

      // Restore live playback state
      state.progress = savedProgress;
      renderer.clearCanvas();
      renderer.resetPhysics(savedProgress);
      renderer.renderFrame(savedProgress, 1 / 60, false);
      setPlaying(wasPlaying);
    }
  };

  gifWorker.onerror = (err) => {
    console.error('GIF encoder error:', err);
    gifWorker.terminate();
    state.isExportingGif = false;
    btnOpenGifModal.disabled = false;
    solveOverlay.hidden = true;
    setPlaying(wasPlaying);
  };

  gifWorker.postMessage(
    {
      width: gifW,
      height: gifH,
      frames: uniqueFrames,
      frameOrder,
      delaysCs,
    },
    transferables
  );
});

// Record WebM Video of a clean Source -> Target morph
btnRecordVideo.addEventListener('click', () => {
  if (!state.hasData || state.isRecording) return;
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    alert('WebM video recording is not supported in this browser.');
    return;
  }

  const stream = canvas.captureStream(60);
  const mimeCandidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

  const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 6000000 } : undefined);
  const chunks = [];

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  recorder.onstop = () => {
    state.isRecording = false;
    recordBadge.hidden = true;
    btnRecordVideo.disabled = false;
    const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `imagemorph-${renderer.mode}.webm`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  state.isRecording = true;
  recordBadge.hidden = false;
  btnRecordVideo.disabled = true;

  // Reset cleanly to Source, hold briefly, morph to Target, hold briefly, stop
  state.progress = 0;
  state.direction = 1;
  state.holdTimer = 0.45;
  renderer.clearCanvas();
  renderer.resetPhysics(0);
  setPlaying(true);

  recorder.start();

  const stopWatcher = setInterval(() => {
    if (!state.isRecording) {
      clearInterval(stopWatcher);
      return;
    }
    if (state.progress >= 0.999 && state.holdTimer <= 0.15) {
      clearInterval(stopWatcher);
      recorder.stop();
    }
  }, 60);
});

// Main Animation Loop (60 FPS)
let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (state.activeTab === 'draw') {
    drawEngine.step();
    drawEngine.renderToCanvas(drawCanvas);
    requestAnimationFrame(tick);
    return;
  }

  if (state.hasData && !state.isSolving && !state.isExportingGif) {
    if (state.isPlaying) {
      if (state.holdTimer > 0) {
        state.holdTimer -= dt;
      } else {
        // Base morph duration = 3.4 seconds at 1.0x speed
        const delta = (dt / 3.4) * state.speed * state.direction;
        state.progress += delta;

        if (state.progress >= 1) {
          state.progress = 1;
          if (state.isRecording) {
            state.holdTimer = 0.65;
          } else if (state.loop) {
            state.direction = -1;
            state.holdTimer = state.holdDuration;
          } else {
            setPlaying(false);
          }
        } else if (state.progress <= 0) {
          state.progress = 0;
          if (state.loop) {
            state.direction = 1;
            state.holdTimer = state.holdDuration;
          } else {
            setPlaying(false);
          }
        }
        syncTimelineUI();
      }

      renderer.renderFrame(state.progress, dt, state.holdTimer <= 0);
    }
  }

  requestAnimationFrame(tick);
}

// Boot: restore cached images & recent uploads library before first solve
async function boot() {
  initPresetsUI();
  initModeCards();
  wireUploadZone(sourceDropZone, sourceFileInput, btnUploadSource, sourcePresetSelect, true);
  wireUploadZone(targetDropZone, targetFileInput, btnUploadTarget, targetPresetSelect, false);
  syncCanvasSize();

  const savedSel = await loadActiveSelection();
  if (savedSel) {
    const restoreSlot = async (ref, isSource) => {
      if (!ref) return;
      if (ref.type === 'library') {
        const item = await getLibraryItemById(ref.id);
        if (item) {
          const img = await loadImageFromDataUrl(item.dataUrl);
          if (isSource) {
            state.sourceImage = img;
            state.sourceName = item.name;
            state.sourceRef = ref;
          } else {
            state.targetImage = img;
            state.targetName = item.name;
            state.targetRef = ref;
          }
        }
      } else if (ref.type === 'preset') {
        const preset = PRESETS.find((p) => p.id === ref.id);
        if (preset) {
          const c = getPresetCanvas(preset.id);
          if (isSource) {
            state.sourceImage = c;
            state.sourceName = preset.name;
            state.sourceRef = ref;
            sourcePresetSelect.value = preset.id;
          } else {
            state.targetImage = c;
            state.targetName = preset.name;
            state.targetRef = ref;
            targetPresetSelect.value = preset.id;
          }
        }
      }
    };
    await restoreSlot(savedSel.source, true);
    await restoreSlot(savedSel.target, false);
    updateThumbnails();
  }

  await refreshLibraryUI();
  triggerSolve();
  requestAnimationFrame(tick);
}

boot();

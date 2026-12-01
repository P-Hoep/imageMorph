/**
 * Built-in procedural sample artworks so the studio works immediately
 * without requiring an upload, and can also be paired with uploaded photos.
 */

function createCanvas(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function drawSunsetMountain(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  // Rich sunset sky
  const sky = ctx.createLinearGradient(0, 0, 0, size * 0.72);
  sky.addColorStop(0, '#121331');
  sky.addColorStop(0.32, '#4c1d57');
  sky.addColorStop(0.62, '#c83e4d');
  sky.addColorStop(0.86, '#f48c36');
  sky.addColorStop(1, '#ffd97d');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, size, size);

  // Glowing sun
  const sunGlow = ctx.createRadialGradient(
    size * 0.5, size * 0.52, size * 0.04,
    size * 0.5, size * 0.52, size * 0.34
  );
  sunGlow.addColorStop(0, 'rgba(255, 250, 210, 1)');
  sunGlow.addColorStop(0.35, 'rgba(255, 200, 95, 0.85)');
  sunGlow.addColorStop(0.7, 'rgba(244, 110, 60, 0.25)');
  sunGlow.addColorStop(1, 'rgba(244, 110, 60, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, size, size);

  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.52, size * 0.13, 0, Math.PI * 2);
  ctx.fillStyle = '#fff5c8';
  ctx.fill();

  // Far mountain range
  ctx.beginPath();
  ctx.moveTo(0, size * 0.72);
  ctx.lineTo(size * 0.16, size * 0.48);
  ctx.lineTo(size * 0.34, size * 0.62);
  ctx.lineTo(size * 0.54, size * 0.43);
  ctx.lineTo(size * 0.76, size * 0.58);
  ctx.lineTo(size * 0.92, size * 0.46);
  ctx.lineTo(size, size * 0.56);
  ctx.lineTo(size, size * 0.74);
  ctx.lineTo(0, size * 0.74);
  ctx.closePath();
  ctx.fillStyle = '#3b1d4a';
  ctx.fill();

  // Near mountain range
  ctx.beginPath();
  ctx.moveTo(0, size * 0.74);
  ctx.lineTo(size * 0.22, size * 0.56);
  ctx.lineTo(size * 0.42, size * 0.71);
  ctx.lineTo(size * 0.68, size * 0.53);
  ctx.lineTo(size * 0.88, size * 0.68);
  ctx.lineTo(size, size * 0.61);
  ctx.lineTo(size, size * 0.75);
  ctx.lineTo(0, size * 0.75);
  ctx.closePath();
  ctx.fillStyle = '#1b102c';
  ctx.fill();

  // Water reflection
  const water = ctx.createLinearGradient(0, size * 0.74, 0, size);
  water.addColorStop(0, '#2a163d');
  water.addColorStop(0.5, '#190f2b');
  water.addColorStop(1, '#0b0817');
  ctx.fillStyle = water;
  ctx.fillRect(0, size * 0.74, size, size * 0.26);

  // Sun reflection ripples
  for (let i = 0; i < 18; i++) {
    const y = size * (0.755 + i * 0.013);
    const w = size * (0.24 - i * 0.009) * (0.8 + 0.4 * Math.sin(i * 1.9));
    ctx.fillStyle = `rgba(255, 200, 110, ${0.7 - i * 0.032})`;
    ctx.fillRect(size * 0.5 - w * 0.5, y, w, size * 0.006);
  }

  return c;
}

function drawPopPortrait(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  // Split Hope-poster inspired duotone background
  ctx.fillStyle = '#153243';
  ctx.fillRect(0, 0, size * 0.5, size);
  ctx.fillStyle = '#c83e3b';
  ctx.fillRect(size * 0.5, 0, size * 0.5, size);

  // Subtle radial vignette
  const glow = ctx.createRadialGradient(
    size * 0.5, size * 0.44, size * 0.06,
    size * 0.5, size * 0.44, size * 0.56
  );
  glow.addColorStop(0, 'rgba(255, 238, 195, 0.24)');
  glow.addColorStop(1, 'rgba(10, 18, 28, 0.35)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // Shoulders / Suit
  ctx.beginPath();
  ctx.moveTo(size * 0.08, size);
  ctx.quadraticCurveTo(size * 0.22, size * 0.75, size * 0.5, size * 0.74);
  ctx.quadraticCurveTo(size * 0.78, size * 0.75, size * 0.92, size);
  ctx.closePath();
  ctx.fillStyle = '#102130';
  ctx.fill();

  // Shirt & Tie
  ctx.beginPath();
  ctx.moveTo(size * 0.41, size * 0.74);
  ctx.lineTo(size * 0.5, size * 0.96);
  ctx.lineTo(size * 0.59, size * 0.74);
  ctx.closePath();
  ctx.fillStyle = '#f2e8cf';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(size * 0.48, size * 0.79);
  ctx.lineTo(size * 0.52, size * 0.79);
  ctx.lineTo(size * 0.535, size);
  ctx.lineTo(size * 0.465, size);
  ctx.closePath();
  ctx.fillStyle = '#c83e3b';
  ctx.fill();

  // Neck
  ctx.fillStyle = '#b67d56';
  ctx.fillRect(size * 0.42, size * 0.62, size * 0.16, size * 0.16);

  // Ears
  ctx.fillStyle = '#c98e62';
  ctx.beginPath();
  ctx.ellipse(size * 0.295, size * 0.46, size * 0.036, size * 0.068, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(size * 0.705, size * 0.46, size * 0.036, size * 0.068, 0.1, 0, Math.PI * 2);
  ctx.fill();

  // Face base
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.44, size * 0.195, size * 0.245, 0, 0, Math.PI * 2);
  const faceGrad = ctx.createLinearGradient(size * 0.3, size * 0.35, size * 0.7, size * 0.55);
  faceGrad.addColorStop(0, '#f3dfc1');
  faceGrad.addColorStop(0.48, '#d99f72');
  faceGrad.addColorStop(0.54, '#79a7b8');
  faceGrad.addColorStop(1, '#2d576e');
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Hair cap
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.27, size * 0.19, size * 0.12, 0, Math.PI, Math.PI * 2);
  ctx.lineTo(size * 0.69, size * 0.36);
  ctx.quadraticCurveTo(size * 0.5, size * 0.28, size * 0.31, size * 0.36);
  ctx.closePath();
  ctx.fillStyle = '#121923';
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = '#141d26';
  ctx.lineWidth = size * 0.022;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.36, size * 0.39);
  ctx.quadraticCurveTo(size * 0.415, size * 0.368, size * 0.465, size * 0.39);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(size * 0.535, size * 0.39);
  ctx.quadraticCurveTo(size * 0.585, size * 0.368, size * 0.64, size * 0.39);
  ctx.stroke();

  // Eyes
  const drawEye = (cx) => {
    ctx.fillStyle = '#f8f2e4';
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.43, size * 0.036, size * 0.019, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#121820';
    ctx.beginPath();
    ctx.arc(cx, size * 0.43, size * 0.015, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - size * 0.005, size * 0.425, size * 0.005, 0, Math.PI * 2);
    ctx.fill();
  };
  drawEye(size * 0.415);
  drawEye(size * 0.585);

  // Nose shadow
  ctx.strokeStyle = 'rgba(20, 32, 46, 0.72)';
  ctx.lineWidth = size * 0.014;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.43);
  ctx.lineTo(size * 0.485, size * 0.52);
  ctx.lineTo(size * 0.525, size * 0.525);
  ctx.stroke();

  // Confident smile
  ctx.beginPath();
  ctx.moveTo(size * 0.42, size * 0.575);
  ctx.quadraticCurveTo(size * 0.5, size * 0.63, size * 0.58, size * 0.575);
  ctx.quadraticCurveTo(size * 0.5, size * 0.6, size * 0.42, size * 0.575);
  ctx.fillStyle = '#f8f4e8';
  ctx.fill();
  ctx.strokeStyle = '#182430';
  ctx.lineWidth = size * 0.01;
  ctx.stroke();

  return c;
}

function drawStarryVortex(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  const bg = ctx.createRadialGradient(
    size * 0.5, size * 0.45, size * 0.05,
    size * 0.5, size * 0.45, size * 0.72
  );
  bg.addColorStop(0, '#1f4e8c');
  bg.addColorStop(0.5, '#122952');
  bg.addColorStop(1, '#081229');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Painterly swirling bands
  const colors = ['#3882c4', '#72b5e8', '#f5cb5c', '#e8a838', '#2a629a'];
  for (let s = 0; s < 42; s++) {
    ctx.beginPath();
    const cx = size * (0.2 + (s % 5) * 0.16);
    const cy = size * (0.25 + Math.floor(s / 5) * 0.08);
    const r = size * (0.06 + (s % 4) * 0.035);
    ctx.strokeStyle = colors[s % colors.length];
    ctx.lineWidth = size * 0.018;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.65;
    ctx.arc(cx, cy, r, s * 0.4, s * 0.4 + Math.PI * 1.15);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Crescent Moon
  ctx.beginPath();
  ctx.arc(size * 0.78, size * 0.22, size * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe17d';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(size * 0.74, size * 0.2, size * 0.092, 0, Math.PI * 2);
  ctx.fillStyle = '#122952';
  ctx.fill();

  // Glowing stars
  const stars = [
    [0.2, 0.22, 0.045],
    [0.42, 0.18, 0.038],
    [0.56, 0.36, 0.05],
    [0.25, 0.52, 0.036],
    [0.72, 0.54, 0.042],
  ];
  for (const [sx, sy, sr] of stars) {
    const g = ctx.createRadialGradient(size * sx, size * sy, 0, size * sx, size * sy, size * sr * 2.2);
    g.addColorStop(0, '#fff7cc');
    g.addColorStop(0.45, 'rgba(255, 214, 92, 0.7)');
    g.addColorStop(1, 'rgba(255, 214, 92, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(size * sx, size * sy, size * sr * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rolling dark cypress & hills at bottom
  ctx.fillStyle = '#070e1c';
  ctx.beginPath();
  ctx.moveTo(0, size);
  ctx.lineTo(0, size * 0.78);
  ctx.quadraticCurveTo(size * 0.3, size * 0.68, size * 0.55, size * 0.79);
  ctx.quadraticCurveTo(size * 0.8, size * 0.88, size, size * 0.74);
  ctx.lineTo(size, size);
  ctx.closePath();
  ctx.fill();

  return c;
}

function drawCosmicCat(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  // Vibrant nebula backdrop
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, '#09152b');
  bg.addColorStop(0.4, '#3a1c71');
  bg.addColorStop(0.75, '#d76d77');
  bg.addColorStop(1, '#ffaf7b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Halo ring
  ctx.strokeStyle = 'rgba(255, 232, 163, 0.8)';
  ctx.lineWidth = size * 0.025;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.52, size * 0.35, 0, Math.PI * 2);
  ctx.stroke();

  // Cat ears
  ctx.fillStyle = '#12131c';
  ctx.beginPath();
  ctx.moveTo(size * 0.27, size * 0.44);
  ctx.lineTo(size * 0.24, size * 0.18);
  ctx.lineTo(size * 0.45, size * 0.33);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(size * 0.73, size * 0.44);
  ctx.lineTo(size * 0.76, size * 0.18);
  ctx.lineTo(size * 0.55, size * 0.33);
  ctx.closePath();
  ctx.fill();

  // Inner ears
  ctx.fillStyle = '#f28482';
  ctx.beginPath();
  ctx.moveTo(size * 0.295, size * 0.39);
  ctx.lineTo(size * 0.28, size * 0.24);
  ctx.lineTo(size * 0.41, size * 0.34);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(size * 0.705, size * 0.39);
  ctx.lineTo(size * 0.72, size * 0.24);
  ctx.lineTo(size * 0.59, size * 0.34);
  ctx.closePath();
  ctx.fill();

  // Cat head
  ctx.fillStyle = '#141622';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.54, size * 0.26, size * 0.23, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cat body
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.86, size * 0.22, size * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glowing amber eyes
  const drawCatEye = (cx) => {
    ctx.fillStyle = '#ffbe0b';
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.51, size * 0.056, size * 0.044, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0d0e15';
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.51, size * 0.015, size * 0.038, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - size * 0.014, size * 0.495, size * 0.01, 0, Math.PI * 2);
    ctx.fill();
  };
  drawCatEye(size * 0.39);
  drawCatEye(size * 0.61);

  // Cute pink nose
  ctx.fillStyle = '#ff758f';
  ctx.beginPath();
  ctx.moveTo(size * 0.475, size * 0.585);
  ctx.lineTo(size * 0.525, size * 0.585);
  ctx.lineTo(size * 0.5, size * 0.615);
  ctx.closePath();
  ctx.fill();

  // Whiskers
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = size * 0.008;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(size * (0.5 + side * 0.09), size * (0.61 + i * 0.02));
      ctx.lineTo(size * (0.5 + side * 0.29), size * (0.59 + i * 0.045));
      ctx.stroke();
    }
  }

  return c;
}

function drawBauhausBlocks(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#f4f1de';
  ctx.fillRect(0, 0, size, size);

  const rects = [
    [0, 0, 0.38, 0.42, '#e63946'],
    [0.38, 0, 0.62, 0.28, '#1d3557'],
    [0.38, 0.28, 0.34, 0.42, '#f4a261'],
    [0.72, 0.28, 0.28, 0.42, '#2a9d8f'],
    [0, 0.42, 0.38, 0.32, '#e9c46a'],
    [0, 0.74, 0.54, 0.26, '#264653'],
    [0.54, 0.7, 0.46, 0.3, '#e76f51'],
  ];
  for (const [x, y, w, h, col] of rects) {
    ctx.fillStyle = col;
    ctx.fillRect(x * size, y * size, w * size, h * size);
  }

  // Bold Mondrian grid lines
  ctx.strokeStyle = '#111116';
  ctx.lineWidth = size * 0.025;
  ctx.beginPath();
  ctx.moveTo(size * 0.38, 0);
  ctx.lineTo(size * 0.38, size * 0.74);
  ctx.moveTo(size * 0.72, size * 0.28);
  ctx.lineTo(size * 0.72, size * 0.7);
  ctx.moveTo(size * 0.54, size * 0.7);
  ctx.lineTo(size * 0.54, size);
  ctx.moveTo(0, size * 0.42);
  ctx.lineTo(size * 0.38, size * 0.42);
  ctx.moveTo(size * 0.38, size * 0.28);
  ctx.lineTo(size, size * 0.28);
  ctx.moveTo(0, size * 0.74);
  ctx.lineTo(size * 0.54, size * 0.74);
  ctx.moveTo(size * 0.38, size * 0.7);
  ctx.lineTo(size, size * 0.7);
  ctx.stroke();

  // Accent circle
  ctx.beginPath();
  ctx.arc(size * 0.55, size * 0.49, size * 0.1, 0, Math.PI * 2);
  ctx.fillStyle = '#f1faee';
  ctx.fill();
  ctx.stroke();

  return c;
}

function drawNeonSynthwave(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  const sky = ctx.createLinearGradient(0, 0, 0, size * 0.62);
  sky.addColorStop(0, '#09021f');
  sky.addColorStop(0.55, '#3b0a66');
  sky.addColorStop(1, '#ff2a85');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, size, size * 0.62);

  // Striped retro sun
  const sunGrad = ctx.createLinearGradient(0, size * 0.16, 0, size * 0.56);
  sunGrad.addColorStop(0, '#fff275');
  sunGrad.addColorStop(0.5, '#ff7b00');
  sunGrad.addColorStop(1, '#ff007f');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.38, size * 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Horizontal scan cuts through sun
  ctx.fillStyle = '#3b0a66';
  for (let i = 0; i < 6; i++) {
    const y = size * (0.37 + i * 0.032);
    ctx.fillRect(size * 0.28, y, size * 0.44, size * (0.005 + i * 0.0022));
  }

  // Horizon floor
  const floor = ctx.createLinearGradient(0, size * 0.62, 0, size);
  floor.addColorStop(0, '#190538');
  floor.addColorStop(1, '#070112');
  ctx.fillStyle = floor;
  ctx.fillRect(0, size * 0.62, size, size * 0.38);

  // Neon cyan perspective grid
  ctx.strokeStyle = '#00f5d4';
  ctx.lineWidth = size * 0.006;
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(size * 0.5 + i * size * 0.04, size * 0.62);
    ctx.lineTo(size * 0.5 + i * size * 0.24, size);
    ctx.stroke();
  }
  for (let j = 0; j < 9; j++) {
    const t = Math.pow(j / 8, 1.7);
    const y = size * (0.62 + t * 0.38);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  return c;
}

export const PRESETS = [
  { id: 'sunset', name: 'Sunset Peaks', render: drawSunsetMountain },
  { id: 'portrait', name: 'Pop Portrait', render: drawPopPortrait },
  { id: 'cat', name: 'Cosmic Cat', render: drawCosmicCat },
  { id: 'starry', name: 'Starry Vortex', render: drawStarryVortex },
  { id: 'bauhaus', name: 'Bauhaus Grid', render: drawBauhausBlocks },
  { id: 'synthwave', name: 'Neon Horizon', render: drawNeonSynthwave },
];

const cache = new Map();

export function getPresetCanvas(id) {
  if (cache.has(id)) return cache.get(id);
  const preset = PRESETS.find((p) => p.id === id) || PRESETS[0];
  const canvas = preset.render(512);
  cache.set(id, canvas);
  return canvas;
}

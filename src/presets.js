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

function drawGreatWave(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  // Warm parchment sky
  const sky = ctx.createLinearGradient(0, 0, 0, size * 0.65);
  sky.addColorStop(0, '#f3e5c8');
  sky.addColorStop(0.55, '#e8cfa0');
  sky.addColorStop(1, '#d8b47c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, size, size);

  // Soft rising sun disc
  ctx.fillStyle = '#d9534f';
  ctx.beginPath();
  ctx.arc(size * 0.72, size * 0.24, size * 0.085, 0, Math.PI * 2);
  ctx.fill();

  // Distant Mount Fuji
  ctx.fillStyle = '#1d3557';
  ctx.beginPath();
  ctx.moveTo(size * 0.42, size * 0.72);
  ctx.lineTo(size * 0.68, size * 0.48);
  ctx.lineTo(size * 0.74, size * 0.48);
  ctx.lineTo(size, size * 0.72);
  ctx.closePath();
  ctx.fill();
  // Snow cap
  ctx.fillStyle = '#f8f4e8';
  ctx.beginPath();
  ctx.moveTo(size * 0.62, size * 0.54);
  ctx.lineTo(size * 0.68, size * 0.48);
  ctx.lineTo(size * 0.74, size * 0.48);
  ctx.lineTo(size * 0.80, size * 0.54);
  ctx.lineTo(size * 0.74, size * 0.52);
  ctx.lineTo(size * 0.71, size * 0.55);
  ctx.lineTo(size * 0.66, size * 0.52);
  ctx.closePath();
  ctx.fill();

  // Deep ocean base
  ctx.fillStyle = '#102542';
  ctx.fillRect(0, size * 0.68, size, size * 0.32);

  // Great curling wave body
  ctx.fillStyle = '#1b4965';
  ctx.beginPath();
  ctx.moveTo(0, size);
  ctx.lineTo(0, size * 0.45);
  ctx.bezierCurveTo(size * 0.14, size * 0.14, size * 0.56, size * 0.12, size * 0.62, size * 0.34);
  ctx.bezierCurveTo(size * 0.48, size * 0.32, size * 0.36, size * 0.44, size * 0.44, size * 0.62);
  ctx.bezierCurveTo(size * 0.58, size * 0.76, size * 0.84, size * 0.68, size, size * 0.58);
  ctx.lineTo(size, size);
  ctx.closePath();
  ctx.fill();

  // Lighter turquoise wave striations
  ctx.strokeStyle = '#5fa8d3';
  ctx.lineWidth = size * 0.016;
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(size * (0.04 + i * 0.04), size * (0.86 - i * 0.04));
    ctx.quadraticCurveTo(size * (0.18 + i * 0.03), size * (0.36 + i * 0.03), size * (0.48 + i * 0.02), size * (0.28 + i * 0.02));
    ctx.stroke();
  }

  // White seafoam claws
  ctx.fillStyle = '#f8f9fa';
  const foamSpots = [
    [0.54, 0.24, 0.042], [0.60, 0.28, 0.038], [0.64, 0.34, 0.032],
    [0.46, 0.21, 0.036], [0.38, 0.22, 0.032], [0.30, 0.26, 0.028],
    [0.67, 0.39, 0.022], [0.58, 0.38, 0.020], [0.22, 0.33, 0.026],
  ];
  for (const [fx, fy, fr] of foamSpots) {
    ctx.beginPath();
    ctx.arc(size * fx, size * fy, size * fr, 0, Math.PI * 2);
    ctx.fill();
  }

  return c;
}

function drawCyberSkull(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  // Dark cyberpunk circuit background
  const bg = ctx.createRadialGradient(size * 0.5, size * 0.48, size * 0.05, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, '#1e1038');
  bg.addColorStop(0.6, '#0b091c');
  bg.addColorStop(1, '#04050c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Neon circuit traces
  ctx.strokeStyle = 'rgba(0, 245, 212, 0.25)';
  ctx.lineWidth = size * 0.006;
  for (let i = 1; i < 8; i++) {
    const p = (i / 8) * size;
    ctx.beginPath();
    ctx.moveTo(0, p); ctx.lineTo(size, p);
    ctx.moveTo(p, 0); ctx.lineTo(p, size);
    ctx.stroke();
  }

  // Magenta/Cyan neon aura
  const aura = ctx.createLinearGradient(size * 0.2, size * 0.2, size * 0.8, size * 0.8);
  aura.addColorStop(0, '#ff007f');
  aura.addColorStop(0.5, '#7209b7');
  aura.addColorStop(1, '#00f5d4');
  ctx.strokeStyle = aura;
  ctx.lineWidth = size * 0.022;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.48, size * 0.39, 0, Math.PI * 2);
  ctx.stroke();

  // Cranium
  const skullGrad = ctx.createLinearGradient(size * 0.25, size * 0.2, size * 0.75, size * 0.75);
  skullGrad.addColorStop(0, '#f0f7ff');
  skullGrad.addColorStop(0.5, '#a8dadc');
  skullGrad.addColorStop(1, '#4895ef');
  ctx.fillStyle = skullGrad;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.41, size * 0.25, size * 0.23, 0, 0, Math.PI * 2);
  ctx.fill();

  // Jaw
  ctx.beginPath();
  ctx.roundRect(size * 0.33, size * 0.55, size * 0.34, size * 0.22, size * 0.06);
  ctx.fill();

  // Glowing eye sockets
  const drawSocket = (cx, col) => {
    ctx.fillStyle = '#090617';
    ctx.beginPath();
    ctx.ellipse(cx, size * 0.45, size * 0.078, size * 0.068, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(cx, size * 0.45, size * 0.032, 0, Math.PI * 2);
    ctx.fill();
  };
  drawSocket(size * 0.39, '#ff007f');
  drawSocket(size * 0.61, '#00f5d4');

  // Nasal cavity
  ctx.fillStyle = '#090617';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.51);
  ctx.lineTo(size * 0.46, size * 0.59);
  ctx.lineTo(size * 0.54, size * 0.59);
  ctx.closePath();
  ctx.fill();

  // Teeth grid
  ctx.strokeStyle = '#090617';
  ctx.lineWidth = size * 0.014;
  ctx.beginPath();
  ctx.moveTo(size * 0.36, size * 0.68);
  ctx.lineTo(size * 0.64, size * 0.68);
  for (let i = 0; i < 5; i++) {
    const tx = size * (0.40 + i * 0.05);
    ctx.moveTo(tx, size * 0.63);
    ctx.lineTo(tx, size * 0.74);
  }
  ctx.stroke();

  return c;
}

function drawStainedGlass(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const cx = size * 0.5, cy = size * 0.5;

  ctx.fillStyle = '#0d0d14';
  ctx.fillRect(0, 0, size, size);

  const jewelColors = [
    '#e63946', '#f77f00', '#fcbf49', '#2a9d8f',
    '#0077b6', '#7209b7', '#f72585', '#4cc9f0',
  ];

  // Concentric Gothic rose petals
  const rings = [
    { r: size * 0.47, petals: 16, offset: 0 },
    { r: size * 0.34, petals: 12, offset: Math.PI / 12 },
    { r: size * 0.21, petals: 8, offset: 0 },
  ];

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const { r, petals, offset } = rings[rIdx];
    const step = (Math.PI * 2) / petals;
    for (let i = 0; i < petals; i++) {
      const a0 = i * step + offset;
      const a1 = a0 + step;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, a0, a1);
      ctx.closePath();
      ctx.fillStyle = jewelColors[(i + rIdx * 3) % jewelColors.length];
      ctx.fill();
      ctx.strokeStyle = '#0c0c12';
      ctx.lineWidth = size * 0.014;
      ctx.stroke();
    }
  }

  // Luminous golden center medallion
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.095, 0, Math.PI * 2);
  ctx.fillStyle = '#fff3b0';
  ctx.fill();
  ctx.strokeStyle = '#0c0c12';
  ctx.lineWidth = size * 0.018;
  ctx.stroke();

  return c;
}

function drawSunflower(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const cx = size * 0.5, cy = size * 0.5;

  // Crisp summer sky blue
  const sky = ctx.createRadialGradient(cx, cy, size * 0.1, cx, cy, size * 0.72);
  sky.addColorStop(0, '#48cae4');
  sky.addColorStop(1, '#023e8a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, size, size);

  // Green stem & leaves
  ctx.strokeStyle = '#2d6a4f';
  ctx.lineWidth = size * 0.045;
  ctx.beginPath();
  ctx.moveTo(cx, cy + size * 0.15);
  ctx.lineTo(cx, size);
  ctx.stroke();

  // Back & front golden petals
  const drawPetalRing = (count, len, wid, color, rotOffset) => {
    ctx.fillStyle = color;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rotOffset;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(len * 0.62, 0, len * 0.45, wid, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };
  drawPetalRing(20, size * 0.43, size * 0.048, '#f48c06', 0.15);
  drawPetalRing(20, size * 0.39, size * 0.042, '#ffba08', 0);
  drawPetalRing(16, size * 0.32, size * 0.035, '#ffd60a', 0.1);

  // Dark espresso center disc
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.185, 0, Math.PI * 2);
  ctx.fillStyle = '#2b1810';
  ctx.fill();

  // Golden-angle Fibonacci seeds
  const goldenAngle = 2.3999632;
  for (let i = 0; i < 190; i++) {
    const r = Math.sqrt(i / 190) * size * 0.172;
    const theta = i * goldenAngle;
    const sx = cx + Math.cos(theta) * r;
    const sy = cy + Math.sin(theta) * r;
    ctx.fillStyle = i % 3 === 0 ? '#9c6644' : '#582f0e';
    ctx.beginPath();
    ctx.arc(sx, sy, size * 0.010, 0, Math.PI * 2);
    ctx.fill();
  }

  return c;
}

function drawKoiPond(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const cx = size * 0.5, cy = size * 0.5;

  // Deep emerald/teal pond water
  const water = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.72);
  water.addColorStop(0, '#0a4f5c');
  water.addColorStop(0.65, '#062c38');
  water.addColorStop(1, '#03161e');
  ctx.fillStyle = water;
  ctx.fillRect(0, 0, size, size);

  // Ripples
  ctx.strokeStyle = 'rgba(144, 224, 239, 0.22)';
  ctx.lineWidth = size * 0.008;
  for (let r = 0.14; r <= 0.44; r += 0.1) {
    ctx.beginPath();
    ctx.arc(cx, cy, size * r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Lily pads
  const drawPad = (x, y, r, notch) => {
    ctx.fillStyle = '#2d6a4f';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r, notch, notch + Math.PI * 1.82);
    ctx.closePath();
    ctx.fill();
  };
  drawPad(size * 0.17, size * 0.2, size * 0.11, 0.4);
  drawPad(size * 0.84, size * 0.8, size * 0.12, 3.6);
  drawPad(size * 0.82, size * 0.19, size * 0.08, 2.2);

  // Yin-yang curving Koi fish
  const drawKoi = (rot, bodyCol, spotCol) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    // Sweeping tail
    ctx.fillStyle = bodyCol;
    ctx.beginPath();
    ctx.moveTo(-size * 0.02, -size * 0.24);
    ctx.quadraticCurveTo(-size * 0.16, -size * 0.34, -size * 0.22, -size * 0.22);
    ctx.quadraticCurveTo(-size * 0.12, -size * 0.16, -size * 0.02, -size * 0.18);
    ctx.closePath();
    ctx.fill();

    // Curving fish body along orbit
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.22, -Math.PI * 0.48, Math.PI * 0.32);
    ctx.arc(0, 0, size * 0.11, Math.PI * 0.32, -Math.PI * 0.48, true);
    ctx.closePath();
    ctx.fill();

    // Accent koi spots
    ctx.fillStyle = spotCol;
    ctx.beginPath();
    ctx.arc(size * 0.165, -size * 0.06, size * 0.042, 0, Math.PI * 2);
    ctx.arc(size * 0.15, size * 0.07, size * 0.034, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    ctx.fillStyle = '#090d14';
    ctx.beginPath();
    ctx.arc(size * 0.13, size * 0.13, size * 0.012, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  drawKoi(0, '#ff5900', '#fff8f0');
  drawKoi(Math.PI, '#f8f9fa', '#e63946');

  return c;
}

function drawAstronaut(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  // Deep space
  ctx.fillStyle = '#060814';
  ctx.fillRect(0, 0, size, size);

  // Stars
  for (let i = 0; i < 90; i++) {
    const sx = ((i * 73) % 100) / 100 * size;
    const sy = ((i * 137) % 100) / 100 * size;
    const sr = (i % 4 === 0 ? 0.005 : 0.0025) * size;
    ctx.fillStyle = i % 5 === 0 ? '#90e0ef' : '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Suit shoulders
  ctx.fillStyle = '#e5e7eb';
  ctx.beginPath();
  ctx.moveTo(size * 0.1, size);
  ctx.quadraticCurveTo(size * 0.22, size * 0.72, size * 0.5, size * 0.72);
  ctx.quadraticCurveTo(size * 0.78, size * 0.72, size * 0.9, size);
  ctx.closePath();
  ctx.fill();

  // Orange NASA-style collar stripe
  ctx.fillStyle = '#f77f00';
  ctx.fillRect(size * 0.34, size * 0.72, size * 0.32, size * 0.06);

  // Helmet shell
  const helmGrad = ctx.createRadialGradient(size * 0.42, size * 0.34, size * 0.04, size * 0.5, size * 0.46, size * 0.3);
  helmGrad.addColorStop(0, '#ffffff');
  helmGrad.addColorStop(0.75, '#cbd5e1');
  helmGrad.addColorStop(1, '#64748b');
  ctx.fillStyle = helmGrad;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.45, size * 0.275, 0, Math.PI * 2);
  ctx.fill();

  // Gold/cosmic reflective visor
  const visorGrad = ctx.createLinearGradient(size * 0.28, size * 0.28, size * 0.72, size * 0.62);
  visorGrad.addColorStop(0, '#03045e');
  visorGrad.addColorStop(0.35, '#7209b7');
  visorGrad.addColorStop(0.68, '#f72585');
  visorGrad.addColorStop(1, '#ffbe0b');
  ctx.fillStyle = visorGrad;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.46, size * 0.205, size * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();

  // Specular visor highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.ellipse(size * 0.41, size * 0.37, size * 0.058, size * 0.025, -0.45, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

function drawVolcano(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  // Dramatic twilight sky
  const sky = ctx.createLinearGradient(0, 0, 0, size * 0.75);
  sky.addColorStop(0, '#0b132b');
  sky.addColorStop(0.5, '#3a0ca3');
  sky.addColorStop(0.85, '#b5179e');
  sky.addColorStop(1, '#ff6d00');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, size, size);

  // Glowing ash & magma plume
  const plume = ctx.createRadialGradient(size * 0.5, size * 0.34, size * 0.02, size * 0.5, size * 0.3, size * 0.32);
  plume.addColorStop(0, '#fff3b0');
  plume.addColorStop(0.28, '#ff7b00');
  plume.addColorStop(0.62, 'rgba(214, 40, 40, 0.75)');
  plume.addColorStop(1, 'rgba(30, 18, 40, 0)');
  ctx.fillStyle = plume;
  ctx.fillRect(0, 0, size, size * 0.7);

  // Volcano cone
  ctx.fillStyle = '#1b1b28';
  ctx.beginPath();
  ctx.moveTo(size * 0.05, size * 0.8);
  ctx.lineTo(size * 0.42, size * 0.38);
  ctx.lineTo(size * 0.58, size * 0.38);
  ctx.lineTo(size * 0.95, size * 0.8);
  ctx.closePath();
  ctx.fill();

  // Glowing lava rivers
  ctx.strokeStyle = '#ff9e00';
  ctx.lineWidth = size * 0.024;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.39);
  ctx.quadraticCurveTo(size * 0.43, size * 0.56, size * 0.34, size * 0.78);
  ctx.moveTo(size * 0.52, size * 0.39);
  ctx.quadraticCurveTo(size * 0.61, size * 0.58, size * 0.70, size * 0.78);
  ctx.stroke();

  // Turquoise sea at base
  const sea = ctx.createLinearGradient(0, size * 0.78, 0, size);
  sea.addColorStop(0, '#0077b6');
  sea.addColorStop(1, '#03045e');
  ctx.fillStyle = sea;
  ctx.fillRect(0, size * 0.78, size, size * 0.22);

  return c;
}

function drawClassicPortrait(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');

  // Renaissance sfumato olive/amber landscape backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, '#5c7c68');
  bg.addColorStop(0.45, '#8a9a6e');
  bg.addColorStop(0.75, '#6b5b3e');
  bg.addColorStop(1, '#2b2419');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Dark cloak & hair
  ctx.fillStyle = '#1c1612';
  ctx.beginPath();
  ctx.moveTo(size * 0.12, size);
  ctx.quadraticCurveTo(size * 0.2, size * 0.62, size * 0.5, size * 0.62);
  ctx.quadraticCurveTo(size * 0.8, size * 0.62, size * 0.88, size);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.44, size * 0.24, size * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Warm illuminated face
  const face = ctx.createRadialGradient(size * 0.47, size * 0.38, size * 0.03, size * 0.5, size * 0.42, size * 0.21);
  face.addColorStop(0, '#f7dec0');
  face.addColorStop(0.65, '#d4a373');
  face.addColorStop(1, '#7f5539');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.41, size * 0.155, size * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Neck & collarbone
  ctx.fillStyle = '#cfa073';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.66, size * 0.14, size * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle enigmatic eyes & smile
  ctx.fillStyle = '#261a12';
  ctx.beginPath();
  ctx.ellipse(size * 0.435, size * 0.395, size * 0.024, size * 0.013, 0, 0, Math.PI * 2);
  ctx.ellipse(size * 0.565, size * 0.395, size * 0.024, size * 0.013, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#6c3c29';
  ctx.lineWidth = size * 0.01;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.44, size * 0.51);
  ctx.quadraticCurveTo(size * 0.5, size * 0.535, size * 0.56, size * 0.505);
  ctx.stroke();

  return c;
}

function drawButterfly(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const cx = size * 0.5, cy = size * 0.5;

  // Deep velvet indigo background
  const bg = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.7);
  bg.addColorStop(0, '#240046');
  bg.addColorStop(1, '#080514');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const drawWingSide = (dir) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(dir, 1);

    // Upper wing
    const g1 = ctx.createLinearGradient(0, -size * 0.32, size * 0.42, 0);
    g1.addColorStop(0, '#00f5d4');
    g1.addColorStop(0.5, '#3a86ff');
    g1.addColorStop(1, '#ff006e');
    ctx.fillStyle = g1;
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.04);
    ctx.bezierCurveTo(size * 0.16, -size * 0.42, size * 0.48, -size * 0.36, size * 0.42, -size * 0.04);
    ctx.bezierCurveTo(size * 0.36, size * 0.08, size * 0.14, size * 0.06, 0, size * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#090514';
    ctx.lineWidth = size * 0.02;
    ctx.stroke();

    // Lower wing
    const g2 = ctx.createLinearGradient(0, 0, size * 0.32, size * 0.36);
    g2.addColorStop(0, '#ffbe0b');
    g2.addColorStop(0.55, '#fb5607');
    g2.addColorStop(1, '#ff006e');
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.moveTo(0, size * 0.02);
    ctx.bezierCurveTo(size * 0.24, size * 0.04, size * 0.38, size * 0.26, size * 0.22, size * 0.37);
    ctx.bezierCurveTo(size * 0.10, size * 0.40, size * 0.02, size * 0.22, 0, size * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Luminous eyespots
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.arc(size * 0.28, -size * 0.16, size * 0.04, 0, Math.PI * 2);
    ctx.arc(size * 0.18, size * 0.22, size * 0.03, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  drawWingSide(1);
  drawWingSide(-1);

  // Body
  ctx.fillStyle = '#0f0a1e';
  ctx.beginPath();
  ctx.ellipse(cx, cy + size * 0.02, size * 0.028, size * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

function drawOpticalVortex(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const cx = size * 0.5, cy = size * 0.5;
  const rings = 12;
  const wedges = 16;

  ctx.fillStyle = '#111116';
  ctx.fillRect(0, 0, size, size);

  for (let r = rings; r >= 1; r--) {
    const radius = (r / rings) * size * 0.72;
    const twist = r * 0.16;
    for (let w = 0; w < wedges; w++) {
      const a0 = (w / wedges) * Math.PI * 2 + twist;
      const a1 = ((w + 1) / wedges) * Math.PI * 2 + twist;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, a0, a1);
      ctx.closePath();
      const parity = (r + w) % 2;
      if (parity === 0) {
        ctx.fillStyle = (r + w) % 4 === 0 ? '#e63946' : '#f8f9fa';
      } else {
        ctx.fillStyle = '#11131c';
      }
      ctx.fill();
    }
  }

  return c;
}

function drawAllRgbCube(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const tiles = 16;
  const tileSize = size / tiles;
  const denom = Math.max(1, tileSize - 1);

  for (let y = 0; y < size; y++) {
    const ty = Math.min(tiles - 1, Math.floor(y / tileSize));
    const ly = Math.min(1, Math.max(0, (y - ty * tileSize) / denom));
    const b = Math.round(ly * 255);
    const rowOff = y * size * 4;
    for (let x = 0; x < size; x++) {
      const tx = Math.min(tiles - 1, Math.floor(x / tileSize));
      const lx = Math.min(1, Math.max(0, (x - tx * tileSize) / denom));
      const r = ty * tiles + tx;
      const g = Math.round(lx * 255);
      const p = rowOff + x * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c;
}

function hslToRgb255(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (h % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0, g1 = 0, b1 = 0;
  if (hp < 1) { r1 = c; g1 = x; }
  else if (hp < 2) { r1 = x; g1 = c; }
  else if (hp < 3) { g1 = c; b1 = x; }
  else if (hp < 4) { g1 = x; b1 = c; }
  else if (hp < 5) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  const m = l - c * 0.5;
  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

function drawFullSpectrumGradient(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const inv = 1 / Math.max(1, size - 1);

  for (let y = 0; y < size; y++) {
    const ny = y * inv;
    // Left 88% full hue/lightness sweep; right 12% neutral grayscale ramp for balanced whites/grays/blacks
    const rowOff = y * size * 4;
    for (let x = 0; x < size; x++) {
      const nx = x * inv;
      const p = rowOff + x * 4;
      if (nx < 0.88) {
        const h = (nx / 0.88) * 360;
        // Vary saturation slightly across vertical bands to cover muted + vivid tones
        const s = 0.25 + 0.75 * Math.sin(Math.min(1, ny) * Math.PI);
        const [r, g, b] = hslToRgb255(h, s, ny);
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
      } else {
        const v = Math.round(ny * 255);
        data[p] = v;
        data[p + 1] = v;
        data[p + 2] = v;
      }
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c;
}

function drawMultiGradientPrism(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const bands = [
    ['#000000', '#1e293b', '#64748b', '#cbd5e1', '#ffffff'],
    ['#1a002b', '#7c3aed', '#ec4899', '#fb7185', '#ffe4e6'],
    ['#041b2d', '#0284c7', '#06b6d4', '#5eead4', '#ecfeff'],
    ['#052e16', '#16a34a', '#84cc16', '#facc15', '#fef9c3'],
    ['#2b0904', '#dc2626', '#f97316', '#fbbf24', '#fffbeb'],
    ['#1f130c', '#7c4a2d', '#c68642', '#f1c27d', '#ffdbac'],
    ['#090d16', '#312e81', '#2563eb', '#38bdf8', '#e0f2fe'],
    ['#180424', '#9333ea', '#e11d48', '#fb923c', '#fef08a'],
  ];
  const bandH = size / bands.length;
  for (let i = 0; i < bands.length; i++) {
    const y0 = i * bandH;
    const grad = ctx.createLinearGradient(0, y0, size, y0 + bandH * 0.35);
    const stops = bands[i];
    for (let s = 0; s < stops.length; s++) {
      grad.addColorStop(s / (stops.length - 1), stops[s]);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, Math.floor(y0), size, Math.ceil(bandH) + 1);
  }
  return c;
}

function drawColorWheelSpectrum(size = 512) {
  const c = createCanvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size * 0.5;
  const maxR = Math.SQRT2 * half;

  for (let y = 0; y < size; y++) {
    const dy = y - half;
    const rowOff = y * size * 4;
    for (let x = 0; x < size; x++) {
      const dx = x - half;
      const dist = Math.hypot(dx, dy) / maxR;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
      // Center is pure white, mid-ring is vivid full-saturation hues, corners fade to pure black
      const l = Math.max(0, Math.min(1, 1 - dist * 1.05));
      const s = Math.sin(Math.min(1, dist * 1.15) * Math.PI);
      const [r, g, b] = hslToRgb255(angle, s, l);
      const p = rowOff + x * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c;
}

export const PRESETS = [
  { id: 'allrgb', name: 'All-RGB Color Cube', category: 'palette', render: drawAllRgbCube },
  { id: 'spectrum', name: 'Full HSL Spectrum', category: 'palette', render: drawFullSpectrumGradient },
  { id: 'prism_grad', name: 'Multi-Gradient Prism', category: 'palette', render: drawMultiGradientPrism },
  { id: 'colorwheel', name: 'Radial Color Wheel', category: 'palette', render: drawColorWheelSpectrum },
  { id: 'sunset', name: 'Sunset Peaks', render: drawSunsetMountain },
  { id: 'portrait', name: 'Pop Portrait', render: drawPopPortrait },
  { id: 'wave', name: 'Great Wave', render: drawGreatWave },
  { id: 'cat', name: 'Cosmic Cat', render: drawCosmicCat },
  { id: 'starry', name: 'Starry Vortex', render: drawStarryVortex },
  { id: 'skull', name: 'Cyber Skull', render: drawCyberSkull },
  { id: 'glass', name: 'Stained Glass', render: drawStainedGlass },
  { id: 'sunflower', name: 'Golden Sunflower', render: drawSunflower },
  { id: 'koi', name: 'Yin-Yang Koi', render: drawKoiPond },
  { id: 'astronaut', name: 'Cosmic Astronaut', render: drawAstronaut },
  { id: 'volcano', name: 'Volcanic Plume', render: drawVolcano },
  { id: 'classic', name: 'Renaissance Bust', render: drawClassicPortrait },
  { id: 'butterfly', name: 'Prism Butterfly', render: drawButterfly },
  { id: 'bauhaus', name: 'Bauhaus Grid', render: drawBauhausBlocks },
  { id: 'synthwave', name: 'Neon Horizon', render: drawNeonSynthwave },
  { id: 'vortex', name: 'Optical Vortex', render: drawOpticalVortex },
];

const cache = new Map();

export function getPresetCanvas(id) {
  if (cache.has(id)) return cache.get(id);
  const preset = PRESETS.find((p) => p.id === id) || PRESETS[0];
  const canvas = preset.render(512);
  cache.set(id, canvas);
  return canvas;
}

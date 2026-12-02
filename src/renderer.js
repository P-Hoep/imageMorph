/**
 * High-FPS WebGL2 (with Canvas2D fallback) pixel-morph renderer & 7 animation modes.
 *
 * Optimized for high resolutions up to 512x512 (262,144 pixels):
 *  - Separates stationary pixels (drawn first, locked in place) from moving pixels
 *    (drawn cleanly on top, animated only if they actually relocate).
 *  - Skips redundant color buffer uploads when Target Color Assist is 0%.
 */

export const ANIMATION_MODES = [
  {
    id: 'fluid',
    name: 'Fluid Swarm',
    badge: 'Physics',
    description: 'Obamify-style spring attraction with grid repulsion so moving pixels flow like liquid.',
  },
  {
    id: 'voronoi',
    name: 'Voronoi Cell Shift',
    badge: 'JFA GPU',
    description: 'Jump-Flood Voronoi mosaic where organic polygonal cells shear, stretch, and morph with zero gaps.',
  },
  {
    id: 'direct',
    name: 'Direct Flow',
    badge: 'Smooth',
    description: 'Clean quintic-eased direct trajectories from every moving pixel to its target slot.',
  },
  {
    id: 'vortex',
    name: 'Swirl Vortex',
    badge: 'Curved',
    description: 'Moving pixels sweep along curved Bezier arcs with a rotational galaxy vortex twist.',
  },
  {
    id: 'wave',
    name: 'Wave Sweep',
    badge: 'Staggered',
    description: 'A sweeping ripple front detaches moving pixels in waves, popping them into the target.',
  },
  {
    id: 'gravity',
    name: 'Gravity Sandfall',
    badge: 'Cascade',
    description: 'Moving pixels crumble downward like falling sand before rising magnetically into place.',
  },
  {
    id: 'depth3d',
    name: '3D Flyover',
    badge: 'Depth',
    description: 'Moving pixels launch toward the camera in perspective 3D arcs before landing flush.',
  },
  {
    id: 'evolution',
    name: 'Live Swap Evolution',
    badge: 'Algorithm',
    description: 'Watch the actual pairwise-swap solver mutate the source image step-by-step into the target.',
  },
  {
    id: 'blackhole',
    name: 'Black Hole Singularity',
    badge: 'Astrophysics',
    description: 'Pixels spiral into a relativistic accretion disk around a central singularity before bursting into the target.',
  },
  {
    id: 'magnetic',
    name: 'Magnetic Field Lines',
    badge: 'Dipole',
    description: 'Pixels snap along curved north–south dipole magnetic field lines like iron filings in a field.',
  },
  {
    id: 'flocking',
    name: 'Murmuration Boids',
    badge: 'Flock',
    description: 'Coherent starling-like ribbons of pixels bank, weave, and swoop in synchronized aerial streams.',
  },
  {
    id: 'explosion',
    name: 'Supernova Shockwave',
    badge: 'Blast',
    description: 'A radial shockwave blasts pixels outward into zero-G drift before imploding cleanly into the target.',
  },
  {
    id: 'quantum',
    name: 'Quantum Teleport',
    badge: 'Sci-Fi',
    description: 'Heisenberg position jitter and horizontal phase-quantized scanlines dematerialize and reform the image.',
  },
  {
    id: 'origami',
    name: '3D Ribbon Fold',
    badge: 'Geometric',
    description: 'Horizontal strips twist and flip 180° in 3D perspective like mechanical split-flap origami ribbons.',
  },
  {
    id: 'matrix',
    name: 'Matrix Rain Cascade',
    badge: 'Cyber',
    description: 'Staggered digital rain columns stream downward in glowing vertical streaks before locking into place.',
  },
  {
    id: 'elastic',
    name: 'Elastic Slingshot',
    badge: 'Spring',
    description: 'Pixels pull backward in elastic anticipation, then snap into their target slots with damped spring bounce.',
  },
  {
    id: 'particlelife',
    name: 'Particle Life (Species)',
    badge: 'A-Life',
    description: '6 color-based species chase, cluster, and repel each other with an asymmetric attraction/repulsion matrix.',
  },
  {
    id: 'conway',
    name: "Conway's Game of Life",
    badge: 'Cellular',
    description: 'A live B3/S23 Game of Life automaton ripples across the canvas, carrying and morphing pixels in living waves.',
  },
  {
    id: 'physarum',
    name: 'Slime Mold (Physarum)',
    badge: 'Bio-Net',
    description: 'Chemotaxis agents deposit and follow diffusing pheromone trails, forming organic vein networks into the target.',
  },
  {
    id: 'mitosis',
    name: 'Cellular Mitosis',
    badge: 'Biology',
    description: 'Pixels cluster into soft dividing cell colonies that split and push apart with strong core repulsion.',
  },
];

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeInOutQuint(t) {
  return t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const VERT_SRC = `#version 300 es
precision highp float;

in vec2 a_pos;
in vec3 a_color;
in float a_scale;

uniform float u_basePointSize;

out vec3 v_color;

void main() {
  gl_Position = vec4(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0, 0.0, 1.0);
  gl_PointSize = max(1.0, u_basePointSize * a_scale);
  v_color = a_color;
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec3 v_color;
uniform int u_shape; // 0 = square, 1 = rounded, 2 = circle

out vec4 outColor;

void main() {
  vec2 p = gl_PointCoord - 0.5;
  if (u_shape == 2) {
    float r = length(p);
    if (r > 0.5) discard;
    float alpha = smoothstep(0.5, 0.36, r);
    outColor = vec4(v_color, alpha);
  } else if (u_shape == 1) {
    vec2 q = abs(p) - vec2(0.32);
    float d = length(max(q, 0.0)) - 0.18;
    if (d > 0.0) discard;
    float alpha = smoothstep(0.0, -0.08, d);
    outColor = vec4(v_color, alpha);
  } else {
    outColor = vec4(v_color, 1.0);
  }
}
`;

const FADE_VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

const FADE_FRAG_SRC = `#version 300 es
precision highp float;
uniform float u_fadeAlpha;
out vec4 outColor;
void main() {
  outColor = vec4(0.035, 0.043, 0.075, u_fadeAlpha);
}
`;

// --- GPU Jump Flood Algorithm (JFA) Voronoi Shaders ---
const JFA_SEED_VERT_SRC = `#version 300 es
precision highp float;
in vec2 a_pos;
in vec3 a_color;
out vec2 v_uv;
out vec3 v_color;
void main() {
  v_uv = a_pos;
  v_color = a_color;
  // Flip Y so texture UV (0,0) = top-left matching canvas coords
  gl_Position = vec4(a_pos.x * 2.0 - 1.0, a_pos.y * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}
`;

const JFA_SEED_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec3 v_color;
layout(location = 0) out vec4 outPos;
layout(location = 1) out vec4 outCol;

vec2 encode16(float v) {
  float q = floor(clamp(v, 0.0, 1.0) * 65535.0 + 0.5);
  float hi = floor(q / 256.0);
  float lo = q - hi * 256.0;
  return vec2(hi / 255.0, lo / 255.0);
}

void main() {
  outPos = vec4(encode16(v_uv.x), encode16(v_uv.y));
  outCol = vec4(v_color, 1.0);
}
`;

const JFA_FLOOD_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_posTex;
uniform sampler2D u_colTex;
uniform float u_jfaSize;
uniform float u_step;

layout(location = 0) out vec4 outPos;
layout(location = 1) out vec4 outCol;

float decode16(vec2 rg) {
  float hi = floor(rg.x * 255.0 + 0.5);
  float lo = floor(rg.y * 255.0 + 0.5);
  return (hi * 256.0 + lo) / 65535.0;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / u_jfaSize;

  float bestDist = 1e9;
  vec4 bestPos = vec4(0.0);
  vec4 bestCol = vec4(0.0);

  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 samplePx = frag + vec2(float(dx), float(dy)) * u_step;
      if (samplePx.x < 0.0 || samplePx.y < 0.0 || samplePx.x >= u_jfaSize || samplePx.y >= u_jfaSize) {
        continue;
      }
      vec2 suv = samplePx / u_jfaSize;
      vec4 c = texture(u_colTex, suv);
      if (c.a > 0.5) {
        vec4 p = texture(u_posTex, suv);
        vec2 seedUv = vec2(decode16(p.rg), decode16(p.ba));
        vec2 diff = seedUv - uv;
        float d2 = dot(diff, diff);
        if (d2 < bestDist) {
          bestDist = d2;
          bestPos = p;
          bestCol = c;
        }
      }
    }
  }

  outPos = bestPos;
  outCol = bestCol;
}
`;

const JFA_SHADE_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_posTex;
uniform sampler2D u_colTex;
uniform vec2 u_canvasSize;
uniform float u_jfaSize;
uniform float u_edgeStrength;

out vec4 outColor;

void main() {
  // Flip Y so top of image (a_pos.y = 0) renders at top of canvas
  vec2 uv = vec2(gl_FragCoord.x / u_canvasSize.x, 1.0 - gl_FragCoord.y / u_canvasSize.y);
  vec4 col = texture(u_colTex, uv);
  vec3 rgb = col.a > 0.5 ? col.rgb : vec3(0.035, 0.043, 0.075);

  if (u_edgeStrength > 0.001 && col.a > 0.5) {
    float texel = 1.0 / u_jfaSize;
    vec4 p0 = texture(u_posTex, uv);
    vec4 px = texture(u_posTex, clamp(uv + vec2(texel, 0.0), 0.0, 1.0));
    vec4 py = texture(u_posTex, clamp(uv + vec2(0.0, texel), 0.0, 1.0));
    float diff = step(0.002, length(p0 - px) + length(p0 - py));
    // Subtle crystalline dark-edge bevel on Voronoi polygon boundaries
    rgb *= (1.0 - diff * u_edgeStrength * 0.14);
  }

  outColor = vec4(rgb, 1.0);
}
`;

export class MorphRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.size = 0;
    this.gridW = 0;
    this.gridH = 0;
    this.count = 0;
    this.stationaryCount = 0; // indices [0 .. stationaryCount - 1] never move
    this.cssWidth = 680;
    this.cssHeight = 680;

    // Geometry & color data (ordered: stationary first, then moving)
    this.sx = null;
    this.sy = null;
    this.tx = null;
    this.ty = null;
    this.srcRgb = null;
    this.dstRgb = null;
    this.seeds = null;
    this.origIndexOf = null; // maps render index -> original source pixel index
    this.snapshots = [];

    // Dynamic per-frame buffers
    this.posBuf = null;
    this.colBuf = null;
    this.scaleBuf = null;
    this.colorsDirty = true;

    // Physics state for Fluid Swarm (only moving pixels need physics!)
    this.physX = null;
    this.physY = null;
    this.physVx = null;
    this.physVy = null;
    this.physGridSize = 48;
    this.physGridCount = null;
    this.physGridSumX = null;
    this.physGridSumY = null;
    this.lastFluidProgress = -1;

    // Artificial-Life & Biological Simulation state
    this.species = null;          // Uint8Array (0..5) per pixel based on hue/luma
    this.speciesMatrix = [
      // 6x6 asymmetric attraction/repulsion matrix for Particle Life
      [ 0.45,  0.75, -0.55,  0.15, -0.70,  0.30],
      [-0.60,  0.40,  0.80, -0.45,  0.20, -0.35],
      [ 0.25, -0.65,  0.50,  0.75, -0.40,  0.15],
      [-0.50,  0.30, -0.70,  0.45,  0.80, -0.30],
      [ 0.70, -0.35,  0.20, -0.60,  0.40,  0.75],
      [-0.40,  0.65, -0.30,  0.25, -0.75,  0.50],
    ];
    this.plGridSize = 32;
    this.plCellSpeciesCount = new Int32Array(32 * 32 * 6);
    this.plCellSumX = new Float32Array(32 * 32 * 6);
    this.plCellSumY = new Float32Array(32 * 32 * 6);

    // Conway's Game of Life (64x64 live automaton)
    this.lifeSize = 64;
    this.lifeGrid = new Uint8Array(64 * 64);
    this.lifeNext = new Uint8Array(64 * 64);
    this.lifeAge = new Float32Array(64 * 64);
    this.lifeAccum = 0;

    // Physarum Slime Mold pheromone trail map (96x96)
    this.trailSize = 96;
    this.trailMap = new Float32Array(96 * 96);
    this.trailNext = new Float32Array(96 * 96);
    this.agentHeading = null; // Float32Array per pixel

    // Render settings
    this.mode = 'fluid';
    this.shape = 'square';
    this.trails = false;
    this.colorAssist = 0;

    // Optional Sobel Edge Detection particle influence
    this.edgeInfluence = 0;       // 0..1 (0 = off)
    this.edgeBehavior = 'contour'; // 'contour' | 'cling' | 'stagger' | 'glow'
    this.edgeMag = null;          // Float32Array (count) in 0..1
    this.edgeTx = null;           // Float32Array (count) contour tangent X
    this.edgeTy = null;           // Float32Array (count) contour tangent Y

    // Live per-frame video Sobel edge & attraction field (reused typed arrays)
    this.srcLum = null;
    this._lastLiveEdgePerm = null;
    this.liveLum = null;
    this.liveEdgeMag = null;
    this.liveEdgeNx = null;
    this.liveEdgeNy = null;
    this.liveEdgeTx = null;
    this.liveEdgeTy = null;
    this.liveBlurTmp = null;
    this.liveAttractX = null;
    this.liveAttractY = null;
    this.physGridSumVx = null;
    this.physGridSumVy = null;

    // Optional composable Slit-Scan time-displacement settings for video
    this.slitMode = 'off';       // 'off' | 'vertical' | 'horizontal' | 'radial' | 'spiral' | 'wave' | 'luma' | 'edge'
    this.slitDepth = 0.35;       // 0..1 fraction of clip timeline
    this.slitStyle = 'smooth';   // 'smooth' | 'strips' | 'mirror'
    this.slitPermA = null;
    this.slitPermB = null;
    this.slitFrac = null;

    this.gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    this.ctx2d = null;

    if (this.gl) {
      this._initWebGL();
    } else {
      this.ctx2d = canvas.getContext('2d');
    }
  }

  _compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  _createProgram(gl, vSrc, fSrc) {
    const vs = this._compileShader(gl, gl.VERTEX_SHADER, vSrc);
    const fs = this._compileShader(gl, gl.FRAGMENT_SHADER, fSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(prog));
      return null;
    }
    return prog;
  }

  _initWebGL() {
    const gl = this.gl;
    this.program = this._createProgram(gl, VERT_SRC, FRAG_SRC);
    this.fadeProgram = this._createProgram(gl, FADE_VERT_SRC, FADE_FRAG_SRC);

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.glPosBuf = gl.createBuffer();
    const posLoc = gl.getAttribLocation(this.program, 'a_pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glPosBuf);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    this.glColBuf = gl.createBuffer();
    const colLoc = gl.getAttribLocation(this.program, 'a_color');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glColBuf);
    gl.enableVertexAttribArray(colLoc);
    gl.vertexAttribPointer(colLoc, 3, gl.FLOAT, false, 0, 0);

    this.glScaleBuf = gl.createBuffer();
    const scaleLoc = gl.getAttribLocation(this.program, 'a_scale');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glScaleBuf);
    gl.enableVertexAttribArray(scaleLoc);
    gl.vertexAttribPointer(scaleLoc, 1, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);

    this.fadeVao = gl.createVertexArray();

    this.uBasePointSize = gl.getUniformLocation(this.program, 'u_basePointSize');
    this.uShape = gl.getUniformLocation(this.program, 'u_shape');
    this.uFadeAlpha = gl.getUniformLocation(this.fadeProgram, 'u_fadeAlpha');

    this._initJFA();

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0.035, 0.043, 0.075, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  _createNearestTex(gl, size) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  _initJFA() {
    const gl = this.gl;
    this.jfaSize = 512;

    this.jfaSeedProgram = this._createProgram(gl, JFA_SEED_VERT_SRC, JFA_SEED_FRAG_SRC);
    this.jfaFloodProgram = this._createProgram(gl, FADE_VERT_SRC, JFA_FLOOD_FRAG_SRC);
    this.jfaShadeProgram = this._createProgram(gl, FADE_VERT_SRC, JFA_SHADE_FRAG_SRC);

    // VAO for JFA seed pass (shares glPosBuf and glColBuf)
    this.jfaSeedVao = gl.createVertexArray();
    gl.bindVertexArray(this.jfaSeedVao);
    const seedPosLoc = gl.getAttribLocation(this.jfaSeedProgram, 'a_pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glPosBuf);
    gl.enableVertexAttribArray(seedPosLoc);
    gl.vertexAttribPointer(seedPosLoc, 2, gl.FLOAT, false, 0, 0);

    const seedColLoc = gl.getAttribLocation(this.jfaSeedProgram, 'a_color');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glColBuf);
    gl.enableVertexAttribArray(seedColLoc);
    gl.vertexAttribPointer(seedColLoc, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // Ping-pong MRT framebuffers: [0] and [1], each with posTex (att0) + colTex (att1)
    this.jfaPosTex = [this._createNearestTex(gl, this.jfaSize), this._createNearestTex(gl, this.jfaSize)];
    this.jfaColTex = [this._createNearestTex(gl, this.jfaSize), this._createNearestTex(gl, this.jfaSize)];
    this.jfaFbo = [gl.createFramebuffer(), gl.createFramebuffer()];

    for (let i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.jfaFbo[i]);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.jfaPosTex[i], 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.jfaColTex[i], 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Uniform locations
    this.uJfaFloodPos = gl.getUniformLocation(this.jfaFloodProgram, 'u_posTex');
    this.uJfaFloodCol = gl.getUniformLocation(this.jfaFloodProgram, 'u_colTex');
    this.uJfaFloodSize = gl.getUniformLocation(this.jfaFloodProgram, 'u_jfaSize');
    this.uJfaFloodStep = gl.getUniformLocation(this.jfaFloodProgram, 'u_step');

    this.uJfaShadePos = gl.getUniformLocation(this.jfaShadeProgram, 'u_posTex');
    this.uJfaShadeCol = gl.getUniformLocation(this.jfaShadeProgram, 'u_colTex');
    this.uJfaShadeCanvasSize = gl.getUniformLocation(this.jfaShadeProgram, 'u_canvasSize');
    this.uJfaShadeJfaSize = gl.getUniformLocation(this.jfaShadeProgram, 'u_jfaSize');
    this.uJfaShadeEdge = gl.getUniformLocation(this.jfaShadeProgram, 'u_edgeStrength');
  }

  resize(cssWidth, cssHeight = cssWidth) {
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let pxW, pxH;
    if (this.gridW > 0 && this.gridH > 0) {
      // Scale (gridW, gridH) uniformly so backing store ALWAYS matches exact grid aspect ratio!
      const targetScale = Math.max(1, (cssWidth * dpr) / this.gridW, (cssHeight * dpr) / this.gridH);
      const maxScale = 1536 / Math.max(this.gridW, this.gridH);
      const scale = Math.min(maxScale, targetScale);
      pxW = Math.max(64, Math.round(this.gridW * scale));
      pxH = Math.max(64, Math.round(this.gridH * scale));
    } else {
      pxW = Math.max(128, Math.min(1536, Math.round(cssWidth * dpr)));
      pxH = Math.max(128, Math.min(1536, Math.round(cssHeight * dpr)));
    }
    if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
      this.canvas.width = pxW;
      this.canvas.height = pxH;
      if (this.gl) {
        this.gl.viewport(0, 0, pxW, pxH);
      }
    }
  }

  setData(gridW, gridH, srcRgba, dstRgba, sourceToTarget, snapshots) {
    this.gridW = gridW;
    this.gridH = gridH;
    this.size = Math.max(gridW, gridH);
    const count = gridW * gridH;
    this.count = count;
    this.snapshots = snapshots || [];

    // Re-check canvas backing resolution for high-res rectangular grids
    this.resize(this.cssWidth, this.cssHeight);

    // Partition into stationary pixels [0..stationaryCount-1] and moving pixels [stationaryCount..count-1]
    // so stationary pixels stay rock-solid underneath and moving pixels glide cleanly on top!
    let stationaryCount = 0;
    for (let s = 0; s < count; s++) {
      if (sourceToTarget[s] === s) stationaryCount++;
    }
    this.stationaryCount = stationaryCount;

    this.sx = new Float32Array(count);
    this.sy = new Float32Array(count);
    this.tx = new Float32Array(count);
    this.ty = new Float32Array(count);
    this.srcRgb = new Float32Array(count * 3);
    this.dstRgb = new Float32Array(count * 3);
    this.seeds = new Float32Array(count);
    this.origIndexOf = new Int32Array(count);

    this.posBuf = new Float32Array(count * 2);
    this.colBuf = new Float32Array(count * 3);
    this.scaleBuf = new Float32Array(count);

    this.physX = new Float32Array(count);
    this.physY = new Float32Array(count);
    this.physVx = new Float32Array(count);
    this.physVy = new Float32Array(count);
    this.species = new Uint8Array(count);
    this.agentHeading = new Float32Array(count);

    this.physGridSize = Math.min(64, Math.max(20, Math.floor(this.size * 0.35)));
    const gTotal = this.physGridSize * this.physGridSize;
    this.physGridCount = new Int32Array(gTotal);
    this.physGridSumX = new Float32Array(gTotal);
    this.physGridSumY = new Float32Array(gTotal);

    const invW = 1 / gridW;
    const invH = 1 / gridH;
    let rng = 2463534242;
    let statPtr = 0;
    let movePtr = stationaryCount;

    for (let s = 0; s < count; s++) {
      const t = sourceToTarget[s];
      const idx = t === s ? statPtr++ : movePtr++;
      this.origIndexOf[idx] = s;

      const gx = s % gridW;
      const gy = (s / gridW) | 0;
      const sxVal = (gx + 0.5) * invW;
      const syVal = (gy + 0.5) * invH;
      this.sx[idx] = sxVal;
      this.sy[idx] = syVal;

      const tgx = t % gridW;
      const tgy = (t / gridW) | 0;
      this.tx[idx] = (tgx + 0.5) * invW;
      this.ty[idx] = (tgy + 0.5) * invH;

      // Pre-fill stationary positions & scales once — they never need to change!
      const i2 = idx << 1;
      this.posBuf[i2] = sxVal;
      this.posBuf[i2 + 1] = syVal;
      this.scaleBuf[idx] = 1.0;

      const so = s << 2;
      const c3 = idx * 3;
      this.srcRgb[c3] = srcRgba[so] / 255;
      this.srcRgb[c3 + 1] = srcRgba[so + 1] / 255;
      this.srcRgb[c3 + 2] = srcRgba[so + 2] / 255;

      const to = t << 2;
      this.dstRgb[c3] = dstRgba[to] / 255;
      this.dstRgb[c3 + 1] = dstRgba[to + 1] / 255;
      this.dstRgb[c3 + 2] = dstRgba[to + 2] / 255;

      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      this.seeds[idx] = (rng >>> 0) / 4294967296;

      // Assign biological species (0..5) from RGB hue/luminance for Particle Life
      const rr = this.srcRgb[c3], gg = this.srcRgb[c3 + 1], bb = this.srcRgb[c3 + 2];
      const maxC = Math.max(rr, gg, bb);
      const minC = Math.min(rr, gg, bb);
      let sp = 0;
      if (maxC - minC < 0.08) {
        sp = Math.min(5, Math.floor((rr + gg + bb) * 2.0));
      } else {
        let h = 0;
        if (maxC === rr) h = ((gg - bb) / (maxC - minC) + 6) % 6;
        else if (maxC === gg) h = (bb - rr) / (maxC - minC) + 2;
        else h = (rr - gg) / (maxC - minC) + 4;
        sp = Math.min(5, Math.floor(h));
      }
      this.species[idx] = sp;
      this.agentHeading[idx] = Math.atan2(this.ty[idx] - syVal, this.tx[idx] - sxVal);
    }

    this._seedConwayFromSource();
    this.trailMap.fill(0);

    // Precompute Sobel edge magnitude & contour tangent field from source + target
    this._computeSobelEdges(gridW, gridH, srcRgba, dstRgba, this.origIndexOf, sourceToTarget);

    this.resetPhysics(0);
    this.colorsDirty = true;
    this._uploadInitialBuffers();
  }

  _uploadInitialBuffers() {
    if (!this.colBuf) return;
    this.colBuf.set(this.srcRgb);
    if (this.gl) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.posBuf, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.colBuf, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glScaleBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.scaleBuf, gl.DYNAMIC_DRAW);
    }
    this.colorsDirty = false;
  }

  _seedConwayFromSource() {
    const L = this.lifeSize;
    this.lifeGrid.fill(0);
    this.lifeAge.fill(0);
    this.lifeAccum = 0;
    if (!this.count) return;

    // Seed Conway's Game of Life from bright/contrasting pixels of the source image
    for (let i = this.stationaryCount; i < this.count; i++) {
      const gx = Math.min(L - 1, (this.sx[i] * L) | 0);
      const gy = Math.min(L - 1, (this.sy[i] * L) | 0);
      const c3 = i * 3;
      const lum = 0.299 * this.srcRgb[c3] + 0.587 * this.srcRgb[c3 + 1] + 0.114 * this.srcRgb[c3 + 2];
      // Threshold + checker hash creates lively glider/colony soup
      if ((lum > 0.35 && lum < 0.78) || this.seeds[i] > 0.76) {
        const cell = gy * L + gx;
        this.lifeGrid[cell] = 1;
        this.lifeAge[cell] = 1.0;
      }
    }
  }

  _stepConway() {
    const L = this.lifeSize;
    const grid = this.lifeGrid;
    const next = this.lifeNext;
    const age = this.lifeAge;
    let aliveTotal = 0;

    for (let y = 0; y < L; y++) {
      const ym = ((y - 1 + L) % L) * L;
      const y0 = y * L;
      const yp = ((y + 1) % L) * L;
      for (let x = 0; x < L; x++) {
        const xm = (x - 1 + L) % L;
        const xp = (x + 1) % L;
        const n =
          grid[ym + xm] + grid[ym + x] + grid[ym + xp] +
          grid[y0 + xm] +                grid[y0 + xp] +
          grid[yp + xm] + grid[yp + x] + grid[yp + xp];
        const idx = y0 + x;
        const alive = grid[idx] ? (n === 2 || n === 3 ? 1 : 0) : (n === 3 ? 1 : 0);
        next[idx] = alive;
        aliveTotal += alive;
        age[idx] = alive ? Math.min(1.0, age[idx] + 0.35) : age[idx] * 0.82;
      }
    }

    // Swap grids
    this.lifeGrid = next;
    this.lifeNext = grid;

    // Reseed a few gliders if population gets low
    if (aliveTotal < 80) {
      this._seedConwayFromSource();
    }
  }

  /**
   * Computes a fast 3x3 Sobel edge magnitude & unit contour-tangent field
   * (tangent = (-Gy, Gx) / |G|) so particles can flow along, stagger by, or highlight edges.
   */
  _computeSobelEdges(w, h, srcRgba, dstRgba, origIndexOf = null, sourceToTarget = null) {
    const count = w * h;
    this.edgeMag = new Float32Array(count);
    this.edgeTx = new Float32Array(count);
    this.edgeTy = new Float32Array(count);

    const lumSrc = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const o = i << 2;
      lumSrc[i] = (0.299 * srcRgba[o] + 0.587 * srcRgba[o + 1] + 0.114 * srcRgba[o + 2]) / 255;
    }

    let lumDst = null;
    if (dstRgba) {
      lumDst = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const o = i << 2;
        lumDst[i] = (0.299 * dstRgba[o] + 0.587 * dstRgba[o + 1] + 0.114 * dstRgba[o + 2]) / 255;
      }
    }

    const sampleSobel = (lum, x, y) => {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const ym = (y > 0 ? y - 1 : 0) * w;
      const y0 = y * w;
      const yp = (y < h - 1 ? y + 1 : h - 1) * w;

      const gx =
        -lum[ym + xm] + lum[ym + xp]
        - 2 * lum[y0 + xm] + 2 * lum[y0 + xp]
        - lum[yp + xm] + lum[yp + xp];
      const gy =
        -lum[ym + xm] - 2 * lum[ym + x] - lum[ym + xp]
        + lum[yp + xm] + 2 * lum[yp + x] + lum[yp + xp];
      return [gx, gy];
    };

    for (let idx = 0; idx < count; idx++) {
      const s = origIndexOf ? origIndexOf[idx] : idx;
      const sx = s % w;
      const sy = (s / w) | 0;
      let [gx, gy] = sampleSobel(lumSrc, sx, sy);

      if (lumDst && sourceToTarget) {
        const t = sourceToTarget[s];
        const tx = t % w;
        const ty = (t / w) | 0;
        const [dgx, dgy] = sampleSobel(lumDst, tx, ty);
        gx = (gx + dgx) * 0.5;
        gy = (gy + dgy) * 0.5;
      }

      const mag = Math.hypot(gx, gy);
      const normMag = Math.min(1.0, mag * 1.45);
      this.edgeMag[idx] = normMag;
      if (mag > 0.001) {
        // Contour tangent = perpendicular to gradient (-gy, gx)
        this.edgeTx[idx] = -gy / mag;
        this.edgeTy[idx] = gx / mag;
      }
    }
  }

  /**
   * Computes a fast live 3×3 Sobel edge + smoothed edge-attraction field for the
   * current video keyframe `permB`, cached per keyframe transition.
   */
  _ensureLiveVideoEdges(permB) {
    if (!permB || !this.srcLum || !this.liveLum) return;
    if (this._lastLiveEdgePerm === permB) return;
    this._lastLiveEdgePerm = permB;

    const w = this.gridW || this.size;
    const h = this.gridH || this.size;
    const count = w * h;
    const lum = this.liveLum;
    const srcLum = this.srcLum;

    for (let s = 0; s < count; s++) {
      lum[permB[s]] = srcLum[s];
    }

    const eMag = this.liveEdgeMag;
    const eNx = this.liveEdgeNx;
    const eNy = this.liveEdgeNy;
    const eTx = this.liveEdgeTx;
    const eTy = this.liveEdgeTy;

    for (let y = 0; y < h; y++) {
      const ym = (y > 0 ? y - 1 : 0) * w;
      const y0 = y * w;
      const yp = (y < h - 1 ? y + 1 : h - 1) * w;
      for (let x = 0; x < w; x++) {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x < w - 1 ? x + 1 : w - 1;
        const idx = y0 + x;

        const gx =
          -lum[ym + xm] + lum[ym + xp]
          - 2 * lum[y0 + xm] + 2 * lum[y0 + xp]
          - lum[yp + xm] + lum[yp + xp];
        const gy =
          -lum[ym + xm] - 2 * lum[ym + x] - lum[ym + xp]
          + lum[yp + xm] + 2 * lum[yp + x] + lum[yp + xp];

        const mag = Math.hypot(gx, gy);
        eMag[idx] = Math.min(1.0, mag * 1.55);
        if (mag > 0.001) {
          const invM = 1 / mag;
          eNx[idx] = gx * invM;
          eNy[idx] = gy * invM;
          eTx[idx] = -gy * invM;
          eTy[idx] = gx * invM;
        } else {
          eNx[idx] = 0;
          eNy[idx] = 0;
          eTx[idx] = 0;
          eTy[idx] = 0;
        }
      }
    }

    // Separable 5-tap blur of edge magnitude to build a smooth edge-attraction potential
    const tmp = this.liveBlurTmp;
    for (let y = 0; y < h; y++) {
      const y0 = y * w;
      for (let x = 0; x < w; x++) {
        const x1 = x > 1 ? x - 2 : 0;
        const x2 = x > 0 ? x - 1 : 0;
        const x4 = x < w - 1 ? x + 1 : w - 1;
        const x5 = x < w - 2 ? x + 2 : w - 1;
        tmp[y0 + x] = (eMag[y0 + x1] + 2 * eMag[y0 + x2] + 3 * eMag[y0 + x] + 2 * eMag[y0 + x4] + eMag[y0 + x5]) / 9;
      }
    }

    // Uphill gradient of blurred edge field -> pulls nearby particles directly onto edges!
    const ax = this.liveAttractX;
    const ay = this.liveAttractY;
    for (let y = 0; y < h; y++) {
      const ym2 = (y > 1 ? y - 2 : 0) * w;
      const ym1 = (y > 0 ? y - 1 : 0) * w;
      const y0 = y * w;
      const yp1 = (y < h - 1 ? y + 1 : h - 1) * w;
      const yp2 = (y < h - 2 ? y + 2 : h - 1) * w;
      for (let x = 0; x < w; x++) {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x < w - 1 ? x + 1 : w - 1;
        const idx = y0 + x;
        const left = (tmp[ym1 + xm] + 2 * tmp[y0 + xm] + tmp[yp1 + xm]) * 0.25;
        const right = (tmp[ym1 + xp] + 2 * tmp[y0 + xp] + tmp[yp1 + xp]) * 0.25;
        const up = (tmp[ym2 + x] + 2 * tmp[ym1 + x] + tmp[y0 + x]) * 0.25;
        const down = (tmp[y0 + x] + 2 * tmp[yp1 + x] + tmp[yp2 + x]) * 0.25;
        ax[idx] = right - left;
        ay[idx] = down - up;
      }
    }
  }

  /**
   * Modulates current frame positions/scales/colors using the Sobel edge field.
   */
  _applyEdgeInfluence(progress, isVideo = false) {
    if (this.edgeInfluence <= 0.001) return false;
    const useLive = isVideo && this.liveEdgeMag && this.liveAttractX;
    if (!useLive && !this.edgeMag) return false;

    const strength = this.edgeInfluence;
    const env = Math.sin(Math.PI * clamp01(progress));
    if (env <= 0.001 && !isVideo) return false;
    const activeEnv = isVideo ? Math.max(0.55, env) : env;

    const start = isVideo ? 0 : this.stationaryCount;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const w = this.gridW || this.size;
    const h = this.gridH || this.size;
    const wm1 = w - 1;
    const hm1 = h - 1;

    const mag = useLive ? this.liveEdgeMag : this.edgeMag;
    const etx = useLive ? this.liveEdgeTx : this.edgeTx;
    const ety = useLive ? this.liveEdgeTy : this.edgeTy;

    if (this.edgeBehavior === 'cling') {
      // Magnetically pull nearby particles onto live Sobel edge ridges so they hug silhouettes
      const pullAmp = (useLive ? 0.095 : 0.045) * strength * activeEnv;
      const attX = this.liveAttractX;
      const attY = this.liveAttractY;
      for (let i = start; i < this.count; i++) {
        const i2 = i << 1;
        if (useLive) {
          let gx = (pos[i2] * w) | 0;
          let gy = (pos[i2 + 1] * h) | 0;
          if (gx < 0) gx = 0; else if (gx > wm1) gx = wm1;
          if (gy < 0) gy = 0; else if (gy > hm1) gy = hm1;
          const slot = gy * w + gx;
          const m = mag[slot];
          pos[i2] = clamp01(pos[i2] + attX[slot] * pullAmp);
          pos[i2 + 1] = clamp01(pos[i2 + 1] + attY[slot] * pullAmp);
          scl[i] += m * 0.34 * strength * activeEnv;
        } else {
          const m = mag[i];
          if (m > 0.1) {
            // Static image: thicken edges and pull slightly inward along normal
            pos[i2] = clamp01(pos[i2] + ety[i] * m * pullAmp * 0.45);
            pos[i2 + 1] = clamp01(pos[i2 + 1] - etx[i] * m * pullAmp * 0.45);
            scl[i] += m * 0.34 * strength * activeEnv;
          }
        }
      }
      return false;
    } else if (this.edgeBehavior === 'contour') {
      // Flow particles smoothly along Sobel contour tangents
      const amp = 0.048 * strength * activeEnv;
      for (let i = start; i < this.count; i++) {
        const i2 = i << 1;
        let idx = i;
        if (useLive) {
          let gx = (pos[i2] * w) | 0;
          let gy = (pos[i2 + 1] * h) | 0;
          if (gx < 0) gx = 0; else if (gx > wm1) gx = wm1;
          if (gy < 0) gy = 0; else if (gy > hm1) gy = hm1;
          idx = gy * w + gx;
        }
        const m = mag[idx];
        if (m < 0.08) continue;
        pos[i2] = clamp01(pos[i2] + etx[idx] * m * amp);
        pos[i2 + 1] = clamp01(pos[i2 + 1] + ety[idx] * m * amp);
        scl[i] += m * 0.22 * strength * activeEnv;
      }
      return false;
    } else if (this.edgeBehavior === 'stagger') {
      // Edges race ahead to sketch the target silhouette first, interior fills trail behind!
      if (!isVideo && this.tx && this.ty) {
        for (let i = start; i < this.count; i++) {
          const m = mag[i];
          const pull = (m - 0.25) * 0.55 * strength * activeEnv;
          const i2 = i << 1;
          if (pull > 0) {
            pos[i2] += (this.tx[i] - pos[i2]) * pull;
            pos[i2 + 1] += (this.ty[i] - pos[i2 + 1]) * pull;
            scl[i] += m * 0.28 * strength * activeEnv;
          } else {
            pos[i2] += (this.sx[i] - pos[i2]) * (-pull * 0.65);
            pos[i2 + 1] += (this.sy[i] - pos[i2 + 1]) * (-pull * 0.65);
          }
        }
      } else {
        // Video stagger: high-edge pixels pop sharply while smooth areas softly drift along contours
        const amp = 0.03 * strength * activeEnv;
        for (let i = 0; i < this.count; i++) {
          const i2 = i << 1;
          let idx = i;
          if (useLive) {
            let gx = (pos[i2] * w) | 0;
            let gy = (pos[i2 + 1] * h) | 0;
            if (gx < 0) gx = 0; else if (gx > wm1) gx = wm1;
            if (gy < 0) gy = 0; else if (gy > hm1) gy = hm1;
            idx = gy * w + gx;
          }
          const m = mag[idx];
          pos[i2] = clamp01(pos[i2] + etx[idx] * (1.0 - m) * amp);
          pos[i2 + 1] = clamp01(pos[i2 + 1] + ety[idx] * (1.0 - m) * amp);
          scl[i] += m * 0.35 * strength * activeEnv;
        }
      }
      return false;
    } else if (this.edgeBehavior === 'glow') {
      // Swell & subtly illuminate Sobel edge particles mid-morph while interior recedes
      const col = this.colBuf;
      const boost = 0.48 * strength * activeEnv;
      for (let i = 0; i < this.count; i++) {
        let idx = i;
        if (useLive) {
          const i2 = i << 1;
          let gx = (pos[i2] * w) | 0;
          let gy = (pos[i2 + 1] * h) | 0;
          if (gx < 0) gx = 0; else if (gx > wm1) gx = wm1;
          if (gy < 0) gy = 0; else if (gy > hm1) gy = hm1;
          idx = gy * w + gx;
        }
        const m = mag[idx];
        scl[i] += m * 0.42 * strength * activeEnv;
        if (m > 0.14) {
          const c3 = i * 3;
          const b = m * boost;
          col[c3] = Math.min(1.0, col[c3] + b);
          col[c3 + 1] = Math.min(1.0, col[c3 + 1] + b);
          col[c3 + 2] = Math.min(1.0, col[c3 + 2] + b);
        }
      }
      return true; // signal color buffer needs upload
    }
    return false;
  }

  resetPhysics(progress = 0) {
    if (!this.count) return;
    const u = easeInOutCubic(clamp01(progress));
    for (let i = this.stationaryCount; i < this.count; i++) {
      this.physX[i] = this.sx[i] + (this.tx[i] - this.sx[i]) * u;
      this.physY[i] = this.sy[i] + (this.ty[i] - this.sy[i]) * u;
      this.physVx[i] = 0;
      this.physVy[i] = 0;
      this.agentHeading[i] = Math.atan2(this.ty[i] - this.sy[i], this.tx[i] - this.sx[i]);
    }
    this.trailMap.fill(0);
    this._seedConwayFromSource();
    this.lastFluidProgress = progress;
  }

  clearCanvas() {
    if (this.gl) {
      this.gl.clearColor(0.035, 0.043, 0.075, 1.0);
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    } else if (this.ctx2d) {
      this.ctx2d.fillStyle = '#090b13';
      this.ctx2d.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  renderFrame(t, dtSec = 1 / 60, isPlaying = false) {
    if (!this.count) return;
    const progress = clamp01(t);

    switch (this.mode) {
      case 'fluid':
        this._computeFluidSwarm(progress, dtSec, isPlaying);
        break;
      case 'voronoi':
        this._computeVoronoiShift(progress);
        break;
      case 'vortex':
        this._computeSwirlVortex(progress);
        break;
      case 'wave':
        this._computeWaveSweep(progress);
        break;
      case 'gravity':
        this._computeGravitySandfall(progress);
        break;
      case 'depth3d':
        this._computeDepth3D(progress);
        break;
      case 'evolution':
        this._computeLiveEvolution(progress);
        break;
      case 'blackhole':
        this._computeBlackHole(progress);
        break;
      case 'magnetic':
        this._computeMagneticField(progress);
        break;
      case 'flocking':
        this._computeMurmuration(progress);
        break;
      case 'explosion':
        this._computeSupernova(progress);
        break;
      case 'quantum':
        this._computeQuantumTeleport(progress);
        break;
      case 'origami':
        this._computeRibbonFold(progress);
        break;
      case 'matrix':
        this._computeMatrixRain(progress);
        break;
      case 'elastic':
        this._computeElasticSlingshot(progress);
        break;
      case 'particlelife':
        this._computeParticleLife(progress, dtSec, isPlaying);
        break;
      case 'conway':
        this._computeConwayLife(progress, dtSec, isPlaying);
        break;
      case 'physarum':
        this._computePhysarumSlime(progress, dtSec, isPlaying);
        break;
      case 'mitosis':
        this._computeMitosis(progress, dtSec, isPlaying);
        break;
      case 'direct':
      default:
        this._computeDirectFlow(progress);
        break;
    }

    // Only update & upload color buffer when colorAssist > 0, edge glow active, or colorsDirty
    let uploadColors = this.colorsDirty;
    if (this.colorAssist > 0.0001) {
      const assist = this.colorAssist * easeInOutCubic(progress);
      const invA = 1 - assist;
      const n3 = this.count * 3;
      const col = this.colBuf, src = this.srcRgb, dst = this.dstRgb;
      for (let i = 0; i < n3; i++) {
        col[i] = src[i] * invA + dst[i] * assist;
      }
      uploadColors = true;
    } else if (this.colorsDirty || (this.edgeInfluence > 0.001 && this.edgeBehavior === 'glow')) {
      this.colBuf.set(this.srcRgb);
      this.colorsDirty = false;
      uploadColors = true;
    }

    if (this._applyEdgeInfluence(progress, false)) {
      uploadColors = true;
    }

    if (this.gl) {
      this._drawWebGL(progress, uploadColors);
    } else {
      this._drawCanvas2D(progress);
    }
  }

  _computeDirectFlow(t) {
    const u = easeInOutQuint(t);
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty;
    for (let i = this.stationaryCount; i < this.count; i++) {
      const i2 = i << 1;
      pos[i2] = sx[i] + (tx[i] - sx[i]) * u;
      pos[i2 + 1] = sy[i] + (ty[i] - sy[i]) * u;
      scl[i] = 1.0;
    }
  }

  /**
   * Voronoi Cell Shift motion:
   * Groups nearby seeds into coherent cellular plates that breathe, shear,
   * and slide past each other organically while JFA fills the Voronoi polygons.
   */
  _computeVoronoiShift(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;
    const env = Math.sin(Math.PI * t);

    for (let i = this.stationaryCount; i < this.count; i++) {
      // Quantized cellular phase so neighboring pixels shift in organic Voronoi pockets
      const cellX = Math.floor(sx[i] * 7.0);
      const cellY = Math.floor(sy[i] * 7.0);
      const cellPhase = Math.sin(cellX * 12.9898 + cellY * 78.233) * 0.5 + 0.5;
      const delay = cellPhase * 0.24;
      const localT = clamp01((t - delay) / (1.0 - delay));
      const u = easeInOutCubic(localT);

      const dx = tx[i] - sx[i];
      const dy = ty[i] - sy[i];
      const bx = sx[i] + dx * u;
      const by = sy[i] + dy * u;

      // Cellular tectonic shear + subtle organic breathing so Voronoi facets morph dramatically
      const localEnv = Math.sin(Math.PI * localT);
      const shearAngle = (cellPhase * 6.28318) + (Math.sin(bx * 6.0) - Math.cos(by * 6.0)) * 1.1;
      const amp = 0.036 * localEnv * (0.65 + 0.7 * seeds[i]);

      const i2 = i << 1;
      pos[i2] = clamp01(bx + Math.cos(shearAngle) * amp);
      pos[i2 + 1] = clamp01(by + Math.sin(shearAngle) * amp);
      scl[i] = 1.0 + 0.14 * env;
    }
  }

  _computeFluidSwarm(t, dtSec, isPlaying) {
    const start = this.stationaryCount;
    const count = this.count;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty;

    const jump = Math.abs(t - this.lastFluidProgress);
    if (!isPlaying || jump > 0.06 || t <= 0.002 || t >= 0.998) {
      const u = easeInOutCubic(t);
      const envelope = Math.sin(Math.PI * t);
      const seeds = this.seeds;
      for (let i = start; i < count; i++) {
        const dx = tx[i] - sx[i];
        const dy = ty[i] - sy[i];
        const travel = Math.hypot(dx, dy);
        const bx = sx[i] + dx * u;
        const by = sy[i] + dy * u;
        const angle = (Math.sin(bx * 8.5 + t * 3.1) + Math.cos(by * 8.5 - t * 2.7)) * Math.PI;
        // Scale swirl amplitude by travel distance so short subtle shifts stay calm & local
        const amp = Math.min(0.045, travel * 0.28) * envelope * (0.65 + 0.7 * seeds[i]);
        const fx = bx + Math.cos(angle) * amp;
        const fy = by + Math.sin(angle) * amp;
        this.physX[i] = fx;
        this.physY[i] = fy;
        this.physVx[i] = 0;
        this.physVy[i] = 0;
        const i2 = i << 1;
        pos[i2] = fx;
        pos[i2 + 1] = fy;
        scl[i] = 1.0 + 0.08 * envelope;
      }
      this.lastFluidProgress = t;
      return;
    }

    const dt = Math.min(0.032, Math.max(0.008, dtSec));
    const G = this.physGridSize;
    const gCount = this.physGridCount;
    const gSumX = this.physGridSumX;
    const gSumY = this.physGridSumY;
    gCount.fill(0);
    gSumX.fill(0);
    gSumY.fill(0);

    const px = this.physX;
    const py = this.physY;
    const vx = this.physVx;
    const vy = this.physVy;

    for (let i = start; i < count; i++) {
      let gx = (px[i] * G) | 0;
      let gy = (py[i] * G) | 0;
      if (gx < 0) gx = 0; else if (gx >= G) gx = G - 1;
      if (gy < 0) gy = 0; else if (gy >= G) gy = G - 1;
      const cell = gy * G + gx;
      gCount[cell]++;
      gSumX[cell] += px[i];
      gSumY[cell] += py[i];
    }

    const movingCount = Math.max(1, count - start);
    const avgPerCell = movingCount / (G * G);
    const u = easeInOutCubic(t);
    const envelope = Math.sin(Math.PI * t);
    const springK = 14.0 + 38.0 * (1 - envelope);
    const repulsionK = 0.52 * envelope;
    const damping = Math.pow(0.08, dt);
    const endSnap = t > 0.88 ? easeInOutCubic((t - 0.88) / 0.12) : t < 0.08 ? easeInOutCubic((0.08 - t) / 0.08) : 0;

    for (let i = start; i < count; i++) {
      const goalX = sx[i] + (tx[i] - sx[i]) * u;
      const goalY = sy[i] + (ty[i] - sy[i]) * u;

      let ax = (goalX - px[i]) * springK;
      let ay = (goalY - py[i]) * springK;

      if (repulsionK > 0.001) {
        let gx = (px[i] * G) | 0;
        let gy = (py[i] * G) | 0;
        if (gx < 0) gx = 0; else if (gx >= G) gx = G - 1;
        if (gy < 0) gy = 0; else if (gy >= G) gy = G - 1;
        const cell = gy * G + gx;
        const c = gCount[cell];
        if (c > avgPerCell * 0.85) {
          const cx = gSumX[cell] / c;
          const cy = gSumY[cell] / c;
          const dx = px[i] - cx;
          const dy = py[i] - cy;
          const dist = Math.hypot(dx, dy) + 0.004;
          const pressure = Math.min(3.2, (c / avgPerCell - 0.7)) * repulsionK;
          ax += ((dx / dist) * 0.85 - (dy / dist) * 0.45) * pressure;
          ay += ((dy / dist) * 0.85 + (dx / dist) * 0.45) * pressure;
        }
      }

      vx[i] = (vx[i] + ax * dt) * damping;
      vy[i] = (vy[i] + ay * dt) * damping;
      px[i] += vx[i] * dt;
      py[i] += vy[i] * dt;

      if (px[i] < 0.002) { px[i] = 0.002; vx[i] *= -0.3; }
      else if (px[i] > 0.998) { px[i] = 0.998; vx[i] *= -0.3; }
      if (py[i] < 0.002) { py[i] = 0.002; vy[i] *= -0.3; }
      else if (py[i] > 0.998) { py[i] = 0.998; vy[i] *= -0.3; }

      const i2 = i << 1;
      pos[i2] = px[i] + (goalX - px[i]) * endSnap;
      pos[i2 + 1] = py[i] + (goalY - py[i]) * endSnap;
      scl[i] = 1.0 + 0.08 * envelope;
    }

    this.lastFluidProgress = t;
  }

  _computeSwirlVortex(t) {
    const u = easeInOutCubic(t);
    const arc = Math.sin(Math.PI * t);
    const twistAngle = arc * 2.15;
    const cosA = Math.cos(twistAngle);
    const sinA = Math.sin(twistAngle);

    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const dx = tx[i] - sx[i];
      const dy = ty[i] - sy[i];
      const bend = (seeds[i] - 0.5) * 0.42 * arc;
      const x = sx[i] + dx * u - dy * bend;
      const y = sy[i] + dy * u + dx * bend;

      const rx = x - 0.5;
      const ry = y - 0.5;
      const r = Math.hypot(rx, ry);
      const localSwirl = Math.exp(-r * 1.45) * arc;
      const ca = 1 - localSwirl + localSwirl * cosA;
      const sa = localSwirl * sinA;

      const i2 = i << 1;
      pos[i2] = 0.5 + rx * ca - ry * sa;
      pos[i2 + 1] = 0.5 + rx * sa + ry * ca;
      scl[i] = 1.0 + 0.12 * arc;
    }
  }

  _computeWaveSweep(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty;
    const span = 0.48;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const distCenter = Math.hypot(sx[i] - 0.5, sy[i] - 0.5) / 0.7071;
      const diag = (sx[i] + sy[i]) * 0.5;
      const delay = (diag * 0.65 + distCenter * 0.35) * (1 - span);

      const localT = clamp01((t - delay) / span);
      const u = easeInOutQuint(localT);
      const pop = Math.sin(Math.PI * localT);

      const i2 = i << 1;
      pos[i2] = sx[i] + (tx[i] - sx[i]) * u;
      pos[i2 + 1] = sy[i] + (ty[i] - sy[i]) * u - 0.03 * pop;
      scl[i] = 1.0 + 0.3 * pop;
    }
  }

  _computeGravitySandfall(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const delay = (1 - sy[i]) * 0.22 + seeds[i] * 0.06;
      const localT = clamp01((t - delay) / (1 - delay));

      let x, y;
      if (localT < 0.45) {
        const p = localT / 0.45;
        const fall = p * p;
        const dropTargetY = Math.min(0.97, sy[i] + (0.97 - sy[i]) * 0.85);
        x = clamp01(sx[i] + (seeds[i] - 0.5) * 0.14 * fall);
        y = sy[i] + (dropTargetY - sy[i]) * fall;
      } else {
        const p = (localT - 0.45) / 0.55;
        const u = easeInOutCubic(p);
        const startX = clamp01(sx[i] + (seeds[i] - 0.5) * 0.14);
        const startY = Math.min(0.97, sy[i] + (0.97 - sy[i]) * 0.85);
        x = startX + (tx[i] - startX) * u;
        y = startY + (ty[i] - startY) * u;
      }

      const i2 = i << 1;
      pos[i2] = x;
      pos[i2 + 1] = y;
      scl[i] = 1.0 + 0.12 * Math.sin(Math.PI * localT);
    }
  }

  _computeDepth3D(t) {
    const u = easeInOutCubic(t);
    const arc = Math.sin(Math.PI * t);
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const dx = tx[i] - sx[i];
      const dy = ty[i] - sy[i];
      const travel = Math.hypot(dx, dy);

      const bx = sx[i] + dx * u;
      const by = sy[i] + dy * u;

      const z = arc * (0.1 + travel * 0.44 + seeds[i] * 0.16);
      const persp = 1 / Math.max(0.35, 1 - z * 0.65);

      const i2 = i << 1;
      pos[i2] = 0.5 + (bx - 0.5) * persp;
      pos[i2 + 1] = 0.5 + (by - 0.5) * persp;
      scl[i] = 1.0 + (persp - 1.0) * 0.9;
    }
  }

  _computeLiveEvolution(t) {
    const snaps = this.snapshots;
    if (!snaps || snaps.length < 2) {
      this._computeDirectFlow(t);
      return;
    }

    const totalSegs = snaps.length - 1;
    const scaled = t * totalSegs;
    const idxA = Math.min(totalSegs - 1, Math.floor(scaled));
    const idxB = Math.min(totalSegs, idxA + 1);
    const frac = easeInOutCubic(scaled - idxA);

    const snapA = snaps[idxA];
    const snapB = snaps[idxB];
    const gridW = this.gridW || this.size;
    const gridH = this.gridH || this.size;
    const invW = 1 / gridW;
    const invH = 1 / gridH;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const orig = this.origIndexOf;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const s = orig[i];
      const a = snapA[s];
      const b = snapB[s];
      const ax = ((a % gridW) + 0.5) * invW;
      const ay = (((a / gridW) | 0) + 0.5) * invH;
      const bx = ((b % gridW) + 0.5) * invW;
      const by = (((b / gridW) | 0) + 0.5) * invH;

      const i2 = i << 1;
      pos[i2] = ax + (bx - ax) * frac;
      pos[i2 + 1] = ay + (by - ay) * frac;
      scl[i] = a === b ? 1.0 : 1.0 + 0.25 * Math.sin(Math.PI * frac);
    }
  }

  /**
   * 9. Black Hole Singularity (Astrophysics)
   * Pulls moving pixels inward toward a central event horizon with relativistic
   * angular velocity (faster near the core!), then slingshots them out to target.
   */
  _computeBlackHole(t) {
    const u = easeInOutCubic(t);
    const pull = Math.pow(Math.sin(Math.PI * t), 1.45);
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const bx = sx[i] + (tx[i] - sx[i]) * u;
      const by = sy[i] + (ty[i] - sy[i]) * u;

      const rx = bx - 0.5;
      const ry = by - 0.5;
      const r = Math.hypot(rx, ry) + 0.0001;
      const baseAngle = Math.atan2(ry, rx);

      // Contract toward an accretion ring (r ~ 0.07..0.16) at peak gravity
      const ringR = 0.055 + seeds[i] * 0.11;
      const newR = r * (1 - pull * 0.82) + ringR * (pull * 0.82);

      // Keplerian/relativistic spin: inner orbits whip around much faster
      const spin = pull * (2.6 + 1.8 / (r + 0.18));
      const angle = baseAngle + spin;

      const i2 = i << 1;
      pos[i2] = 0.5 + Math.cos(angle) * newR;
      pos[i2 + 1] = 0.5 + Math.sin(angle) * newR;
      // Gravitational lensing scale pulse near the ring
      scl[i] = 1.0 + 0.35 * pull * (1 - Math.min(1, r * 1.4));
    }
  }

  /**
   * 10. Magnetic Field Lines (Electromagnetism Dipole)
   * Curves pixel trajectories along dipole field loops between a left/right
   * north–south magnetic axis.
   */
  _computeMagneticField(t) {
    const u = easeInOutQuint(t);
    const env = Math.sin(Math.PI * t);
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const bx = sx[i] + (tx[i] - sx[i]) * u;
      const by = sy[i] + (ty[i] - sy[i]) * u;

      // Dipole magnetic field B(r) around poles at (0.28, 0.5) and (0.72, 0.5)
      const dx1 = bx - 0.28, dy1 = by - 0.5;
      const dx2 = bx - 0.72, dy2 = by - 0.5;
      const r1 = dx1 * dx1 + dy1 * dy1 + 0.045;
      const r2 = dx2 * dx2 + dy2 * dy2 + 0.045;

      const fx = dx1 / r1 - dx2 / r2;
      const fy = dy1 / r1 - dy2 / r2;
      const mag = Math.hypot(fx, fy) + 0.001;

      // Arch outward along the field vector + subtle harmonic hum
      const arch = 0.075 * env * Math.sin((bx + by) * 6.28318);
      const i2 = i << 1;
      pos[i2] = clamp01(bx + (fx / mag) * arch);
      pos[i2 + 1] = clamp01(by + (fy / mag) * arch);
      scl[i] = 1.0 + 0.16 * env;
    }
  }

  /**
   * 11. Murmuration Boids (Emergent Flock Ribbons)
   * Pixels join coherent sinusoidal bird-flock streams that bank and weave
   * across the sky in sweeping aerial arcs.
   */
  _computeMurmuration(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;

    for (let i = this.stationaryCount; i < this.count; i++) {
      // Assign pixel to one of 5 coherent murmuration flock streams by spatial band
      const flockId = ((Math.floor(sx[i] * 3) + Math.floor(sy[i] * 3)) % 5);
      const delay = flockId * 0.065 + seeds[i] * 0.04;
      const localT = clamp01((t - delay) / (1.0 - delay));
      const u = easeInOutCubic(localT);
      const env = Math.sin(Math.PI * localT);

      const bx = sx[i] + (tx[i] - sx[i]) * u;
      const by = sy[i] + (ty[i] - sy[i]) * u;

      // Sweeping figure-8 / banking flock wave
      const phase = flockId * 1.2566 + localT * 5.2;
      const waveX = Math.sin(phase + by * 4.5) * 0.085 * env;
      const waveY = Math.cos(phase * 1.3 + bx * 4.5) * 0.075 * env;

      const i2 = i << 1;
      pos[i2] = clamp01(bx + waveX);
      pos[i2 + 1] = clamp01(by + waveY);
      scl[i] = 1.0 + 0.18 * env;
    }
  }

  /**
   * 12. Supernova Shockwave (Ballistic Blast & Implosion)
   * Blasts pixels radially outward from center with ballistic momentum,
   * then reverses gravity to implode cleanly into the target.
   */
  _computeSupernova(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const rx = sx[i] - 0.5;
      const ry = sy[i] - 0.5;
      const dist = Math.hypot(rx, ry) + 0.001;

      // Shockwave expands from center outward
      const delay = Math.min(0.24, dist * 0.34);
      const localT = clamp01((t - delay) / (1.0 - delay));

      const blastPower = 0.22 + seeds[i] * 0.32;
      const dirX = rx / dist;
      const dirY = ry / dist;
      const apexX = clamp01(sx[i] + dirX * blastPower);
      const apexY = clamp01(sy[i] + dirY * blastPower);

      let x, y;
      if (localT < 0.42) {
        // Explosive outward deceleration (easeOutCubic)
        const p = localT / 0.42;
        const e = 1 - Math.pow(1 - p, 3);
        x = sx[i] + (apexX - sx[i]) * e;
        y = sy[i] + (apexY - sy[i]) * e;
      } else {
        // Magnetic implosion into target
        const p = (localT - 0.42) / 0.58;
        const e = easeInOutCubic(p);
        x = apexX + (tx[i] - apexX) * e;
        y = apexY + (ty[i] - apexY) * e;
      }

      const i2 = i << 1;
      pos[i2] = x;
      pos[i2 + 1] = y;
      scl[i] = 1.0 + 0.45 * Math.sin(Math.PI * localT);
    }
  }

  /**
   * 13. Quantum Teleport (Heisenberg Uncertainty & Scanline Quanta)
   * Pixels jitter in quantized horizontal probability bands, phase-jump to
   * their target coordinates, and collapse back to sharp eigenstates.
   */
  _computeQuantumTeleport(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;

    // Quantize time slightly for crisp quantum flicker feel
    const qStep = Math.floor(t * 28);

    for (let i = this.stationaryCount; i < this.count; i++) {
      // Each pixel teleports at its own staggered quantum threshold
      const jumpPoint = 0.22 + seeds[i] * 0.56;
      const env = Math.sin(Math.PI * t);

      // Deterministic high-frequency hash for quantum jitter
      const hash = Math.sin(i * 12.9898 + qStep * 78.233) * 43758.5453;
      const jitter = (hash - Math.floor(hash)) - 0.5;

      const nearJump = Math.exp(-Math.pow((t - jumpPoint) * 7.5, 2));
      const baseX = t < jumpPoint ? sx[i] : tx[i];
      const baseY = t < jumpPoint ? sy[i] : ty[i];

      // Horizontal scanline phase smear right around the teleport instant
      const i2 = i << 1;
      pos[i2] = clamp01(baseX + jitter * 0.24 * nearJump);
      pos[i2 + 1] = clamp01(baseY + (seeds[i] - 0.5) * 0.04 * nearJump);
      scl[i] = 1.0 + 0.55 * nearJump + 0.08 * env;
    }
  }

  /**
   * 14. 3D Ribbon Fold (Mechanical Split-Flap / Origami Strips)
   * Slices the image into horizontal ribbons that flip 180° in 3D perspective
   * in a staggered cascade while pixels glide along the turning strips.
   */
  _computeRibbonFold(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty;
    const numRibbons = 10;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const ribbonIdx = Math.min(numRibbons - 1, Math.floor(sy[i] * numRibbons));
      const delay = (ribbonIdx / numRibbons) * 0.34;
      const localT = clamp01((t - delay) / (1.0 - delay));
      const u = easeInOutCubic(localT);

      const bx = sx[i] + (tx[i] - sx[i]) * u;
      const by = sy[i] + (ty[i] - sy[i]) * u;

      // Ribbon center Y and local offset inside the ribbon
      const ribbonCenterY = (ribbonIdx + 0.5) / numRibbons;
      const localOffsetY = by - ribbonCenterY;

      // Rotate ribbon 180 degrees around its horizontal midline
      const angle = localT * Math.PI;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const persp = 1.0 / (1.0 - sinA * 0.26);

      const i2 = i << 1;
      pos[i2] = 0.5 + (bx - 0.5) * persp;
      pos[i2 + 1] = clamp01(ribbonCenterY + localOffsetY * Math.abs(cosA) * persp);
      scl[i] = Math.max(0.45, Math.abs(cosA) * persp);
    }
  }

  /**
   * 15. Matrix Rain Cascade (Digital Column Streams)
   * Columns detach at staggered hashes and stream downward in digital rain
   * before wrapping/rising smoothly into the target image.
   */
  _computeMatrixRain(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;
    const cols = 32;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const col = Math.floor(sx[i] * cols);
      const colHash = Math.sin(col * 91.7 + 13.3) * 0.5 + 0.5;
      const delay = colHash * 0.28;
      const localT = clamp01((t - delay) / (1.0 - delay));
      const u = easeInOutCubic(localT);
      const env = Math.sin(Math.PI * localT);

      // Vertical rain streak drop before locking into target Y
      const rainDrop = env * (0.28 + seeds[i] * 0.22);
      let y = sy[i] + (ty[i] - sy[i]) * u + rainDrop;
      // Soft wrap around bottom -> top like falling digital rain
      if (y > 1.0) y = y - 1.0;

      const i2 = i << 1;
      pos[i2] = sx[i] + (tx[i] - sx[i]) * u;
      pos[i2 + 1] = clamp01(y);
      scl[i] = 1.0 + 0.14 * env;
    }
  }

  /**
   * 16. Elastic Slingshot (Anticipation Recoil + Damped Harmonic Spring)
   * Pulls pixels backward in anticipation, then snaps them forward with
   * spring overshoot oscillation into their target homes.
   */
  _computeElasticSlingshot(t) {
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const delay = seeds[i] * 0.18;
      const localT = clamp01((t - delay) / (1.0 - delay));

      let p;
      if (localT < 0.22) {
        // Anticipation pull-back (-0.18)
        const k = localT / 0.22;
        p = -0.18 * Math.sin(k * Math.PI * 0.5);
      } else {
        // Snappy damped harmonic spring from -0.18 -> 1.0 with overshoot
        const k = (localT - 0.22) / 0.78;
        const decay = Math.exp(-5.8 * k);
        const osc = Math.cos(k * Math.PI * 3.5);
        p = 1.0 - 1.18 * decay * osc;
        // Ensure exact 1.0 at localT = 1
        if (k > 0.92) {
          const snap = (k - 0.92) / 0.08;
          p = p * (1 - snap) + 1.0 * snap;
        }
      }

      const i2 = i << 1;
      pos[i2] = clamp01(sx[i] + (tx[i] - sx[i]) * p);
      pos[i2 + 1] = clamp01(sy[i] + (ty[i] - sy[i]) * p);
      scl[i] = 1.0 + 0.16 * Math.sin(Math.PI * localT);
    }
  }

  /**
   * 17. Particle Life (Multi-Species Asymmetric Attraction / Repulsion)
   * 6 color-based species interact via an asymmetric 6x6 matrix on a fast
   * spatial grid: short-range core repulsion + medium-range species chasing/fleeing.
   */
  _computeParticleLife(t, dtSec, isPlaying) {
    const start = this.stationaryCount;
    const count = this.count;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty;
    const px = this.physX, py = this.physY, vx = this.physVx, vy = this.physVy;
    const species = this.species;

    const jump = Math.abs(t - this.lastFluidProgress);
    if (!isPlaying || jump > 0.06 || t <= 0.002 || t >= 0.998) {
      const u = easeInOutCubic(t);
      const env = Math.sin(Math.PI * t);
      for (let i = start; i < count; i++) {
        const sp = species[i];
        const angle = sp * 1.0472 + t * 4.2 + (sx[i] + sy[i]) * 3.14;
        const amp = 0.055 * env;
        const fx = clamp01(sx[i] + (tx[i] - sx[i]) * u + Math.cos(angle) * amp);
        const fy = clamp01(sy[i] + (ty[i] - sy[i]) * u + Math.sin(angle) * amp);
        px[i] = fx; py[i] = fy; vx[i] = 0; vy[i] = 0;
        const i2 = i << 1;
        pos[i2] = fx; pos[i2 + 1] = fy;
        scl[i] = 1.0 + 0.14 * env;
      }
      this.lastFluidProgress = t;
      return;
    }

    const dt = Math.min(0.032, Math.max(0.008, dtSec));
    const G = this.plGridSize;
    const cCount = this.plCellSpeciesCount;
    const cSumX = this.plCellSumX;
    const cSumY = this.plCellSumY;
    cCount.fill(0);
    cSumX.fill(0);
    cSumY.fill(0);

    // 1. Bin moving pixels by (grid cell, species) in O(N)
    for (let i = start; i < count; i++) {
      let gx = (px[i] * G) | 0;
      let gy = (py[i] * G) | 0;
      if (gx < 0) gx = 0; else if (gx >= G) gx = G - 1;
      if (gy < 0) gy = 0; else if (gy >= G) gy = G - 1;
      const slot = (gy * G + gx) * 6 + species[i];
      cCount[slot]++;
      cSumX[slot] += px[i];
      cSumY[slot] += py[i];
    }

    const u = easeInOutCubic(t);
    const env = Math.sin(Math.PI * t);
    const matrix = this.speciesMatrix;
    const springK = 10.0 + 44.0 * (1 - env);
    const bioK = 1.15 * env;
    const damping = Math.pow(0.05, dt);
    const endSnap = t > 0.86 ? easeInOutCubic((t - 0.86) / 0.14) : t < 0.06 ? easeInOutCubic((0.06 - t) / 0.06) : 0;

    // 2. Apply asymmetric species forces across 3x3 neighborhood + core repulsion
    for (let i = start; i < count; i++) {
      const goalX = sx[i] + (tx[i] - sx[i]) * u;
      const goalY = sy[i] + (ty[i] - sy[i]) * u;
      let ax = (goalX - px[i]) * springK;
      let ay = (goalY - py[i]) * springK;

      if (bioK > 0.01) {
        const mySp = species[i];
        const row = matrix[mySp];
        let gx = (px[i] * G) | 0;
        let gy = (py[i] * G) | 0;
        if (gx < 0) gx = 0; else if (gx >= G) gx = G - 1;
        if (gy < 0) gy = 0; else if (gy >= G) gy = G - 1;

        for (let oy = -1; oy <= 1; oy++) {
          const ny = gy + oy;
          if (ny < 0 || ny >= G) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = gx + ox;
            if (nx < 0 || nx >= G) continue;
            const base = (ny * G + nx) * 6;
            for (let sp = 0; sp < 6; sp++) {
              const cnt = cCount[base + sp];
              if (cnt === 0) continue;
              const cx = cSumX[base + sp] / cnt;
              const cy = cSumY[base + sp] / cnt;
              const dx = cx - px[i];
              const dy = cy - py[i];
              const dist = Math.hypot(dx, dy) + 0.006;

              // Strong short-range steric repulsion + medium-range species matrix force
              let f;
              if (dist < 0.022) {
                f = -1.6 * (1.0 - dist / 0.022);
              } else {
                f = row[sp] * (1.0 - Math.min(1.0, dist / 0.095));
              }
              const weight = Math.min(2.5, cnt * 0.12) * bioK;
              ax += (dx / dist) * f * weight;
              ay += (dy / dist) * f * weight;
            }
          }
        }
      }

      vx[i] = (vx[i] + ax * dt) * damping;
      vy[i] = (vy[i] + ay * dt) * damping;
      px[i] = clamp01(px[i] + vx[i] * dt);
      py[i] = clamp01(py[i] + vy[i] * dt);

      const i2 = i << 1;
      pos[i2] = px[i] + (goalX - px[i]) * endSnap;
      pos[i2 + 1] = py[i] + (goalY - py[i]) * endSnap;
      scl[i] = 1.0 + 0.14 * env;
    }

    this.lastFluidProgress = t;
  }

  /**
   * 18. Conway's Game of Life (B3/S23 Cellular Automaton Transfer)
   * Living Game of Life cells pulse and propel pixels across the canvas in
   * expanding biological waves; cells born along the frontier trigger motion.
   */
  _computeConwayLife(t, dtSec, isPlaying) {
    const start = this.stationaryCount;
    const count = this.count;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty;
    const L = this.lifeSize;

    // Step Conway's Game of Life at ~14 generations/sec while playing
    if (isPlaying && t > 0.01 && t < 0.99) {
      this.lifeAccum += dtSec;
      while (this.lifeAccum >= 0.07) {
        this.lifeAccum -= 0.07;
        this._stepConway();
      }
    } else if (t <= 0.005) {
      this._seedConwayFromSource();
    }

    const lifeAge = this.lifeAge;
    const lifeGrid = this.lifeGrid;
    const env = Math.sin(Math.PI * t);

    for (let i = start; i < count; i++) {
      const gx = Math.min(L - 1, (sx[i] * L) | 0);
      const gy = Math.min(L - 1, (sy[i] * L) | 0);
      const cell = gy * L + gx;
      const aliveVal = lifeAge[cell]; // 0..1 smooth cell vitality

      // Living cells accelerate ahead of dead cells, creating organic Game of Life waves!
      const waveBoost = aliveVal * 0.28 * env;
      const localT = clamp01(t + waveBoost - 0.14 * env);
      const u = easeInOutCubic(localT);

      // Compute local cellular gradient so pixels ride along living wavefronts
      const gxR = (gx + 1) % L;
      const gyD = (gy + 1) % L;
      const gradX = lifeAge[gy * L + gxR] - aliveVal;
      const gradY = lifeAge[gyD * L + gx] - aliveVal;

      const i2 = i << 1;
      pos[i2] = clamp01(sx[i] + (tx[i] - sx[i]) * u + gradX * 0.032 * env);
      pos[i2 + 1] = clamp01(sy[i] + (ty[i] - sy[i]) * u + gradY * 0.032 * env);
      scl[i] = 1.0 + (lifeGrid[cell] ? 0.34 : 0.05) * env;
    }
  }

  /**
   * 19. Slime Mold (Physarum Chemotaxis Network)
   * Agents deposit pheromones onto a diffusing 96x96 trail map and steer
   * toward the strongest nearby scent while homing toward the target image.
   */
  _computePhysarumSlime(t, dtSec, isPlaying) {
    const start = this.stationaryCount;
    const count = this.count;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty;
    const px = this.physX, py = this.physY, heading = this.agentHeading;
    const M = this.trailSize;
    const trail = this.trailMap;

    const jump = Math.abs(t - this.lastFluidProgress);
    if (!isPlaying || jump > 0.06 || t <= 0.002 || t >= 0.998) {
      const u = easeInOutCubic(t);
      const env = Math.sin(Math.PI * t);
      for (let i = start; i < count; i++) {
        // Branching organic vein curves when scrubbed
        const bx = sx[i] + (tx[i] - sx[i]) * u;
        const by = sy[i] + (ty[i] - sy[i]) * u;
        const vein = Math.sin(bx * 18.0 + Math.cos(by * 14.0) * 2.2) * 0.025 * env;
        const fx = clamp01(bx + vein);
        const fy = clamp01(by - vein * 0.7);
        px[i] = fx; py[i] = fy;
        heading[i] = Math.atan2(ty[i] - fy, tx[i] - fx);
        const i2 = i << 1;
        pos[i2] = fx; pos[i2 + 1] = fy;
        scl[i] = 1.0 + 0.12 * env;
      }
      if (t <= 0.005) trail.fill(0);
      this.lastFluidProgress = t;
      return;
    }

    const dt = Math.min(0.032, Math.max(0.008, dtSec));
    const env = Math.sin(Math.PI * t);
    const u = easeInOutCubic(t);
    const endSnap = t > 0.85 ? easeInOutCubic((t - 0.85) / 0.15) : t < 0.06 ? easeInOutCubic((0.06 - t) / 0.06) : 0;

    // 1. Diffuse & decay pheromone trail map (fast 3x3 box blur + evaporation)
    const next = this.trailNext;
    for (let y = 0; y < M; y++) {
      const ym = Math.max(0, y - 1) * M;
      const y0 = y * M;
      const yp = Math.min(M - 1, y + 1) * M;
      for (let x = 0; x < M; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(M - 1, x + 1);
        const avg = (
          trail[ym + xm] + trail[ym + x] + trail[ym + xp] +
          trail[y0 + xm] + trail[y0 + x] + trail[y0 + xp] +
          trail[yp + xm] + trail[yp + x] + trail[yp + xp]
        ) * 0.111111;
        next[y0 + x] = avg * 0.88;
      }
    }
    this.trailMap = next;
    this.trailNext = trail;
    const curTrail = this.trailMap;

    const sensorDist = 0.032;
    const sensorAngle = 0.55;
    const turnSpeed = 5.5 * dt;
    const moveSpeed = (0.34 * env + 0.05) * dt;

    // 2. Sense pheromones (Left / Center / Right) + blend toward target heading + deposit trail
    for (let i = start; i < count; i++) {
      const x = px[i], y = py[i];
      let ang = heading[i];

      const sampleT = (a) => {
        const sxp = Math.min(M - 1, Math.max(0, ((x + Math.cos(a) * sensorDist) * M) | 0));
        const syp = Math.min(M - 1, Math.max(0, ((y + Math.sin(a) * sensorDist) * M) | 0));
        return curTrail[syp * M + sxp];
      };

      const fl = sampleT(ang - sensorAngle);
      const fc = sampleT(ang);
      const fr = sampleT(ang + sensorAngle);

      if (fl > fc && fl > fr) ang -= turnSpeed;
      else if (fr > fc && fr > fl) ang += turnSpeed;

      // Gently steer heading toward moving goal along source->target path
      const goalX = sx[i] + (tx[i] - sx[i]) * u;
      const goalY = sy[i] + (ty[i] - sy[i]) * u;
      const targetAng = Math.atan2(goalY - y, goalX - x);
      let diff = targetAng - ang;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      ang += diff * Math.min(1.0, (2.8 + 6.5 * (1 - env)) * dt);
      heading[i] = ang;

      // Advance agent + spring pull to goal so it never drifts away
      const nx = clamp01(x + Math.cos(ang) * moveSpeed + (goalX - x) * (4.5 * dt));
      const ny = clamp01(y + Math.sin(ang) * moveSpeed + (goalY - y) * (4.5 * dt));
      px[i] = nx;
      py[i] = ny;

      // Deposit pheromone
      const txp = Math.min(M - 1, Math.max(0, (nx * M) | 0));
      const typ = Math.min(M - 1, Math.max(0, (ny * M) | 0));
      const idx = typ * M + txp;
      curTrail[idx] = Math.min(1.0, curTrail[idx] + 0.18);

      const i2 = i << 1;
      pos[i2] = nx + (goalX - nx) * endSnap;
      pos[i2 + 1] = ny + (goalY - ny) * endSnap;
      scl[i] = 1.0 + 0.14 * env;
    }

    this.lastFluidProgress = t;
  }

  /**
   * 20. Cellular Mitosis & Strong Core Repulsion
   * Groups pixels into soft organic cell colonies that pinch, divide via
   * mitosis, and strongly repel neighboring cells so pixels flow like living tissue.
   */
  _computeMitosis(t, dtSec, isPlaying) {
    const start = this.stationaryCount;
    const count = this.count;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const sx = this.sx, sy = this.sy, tx = this.tx, ty = this.ty, seeds = this.seeds;
    const u = easeInOutCubic(t);
    const env = Math.sin(Math.PI * t);

    // 4x4 grid of organic biological colonies that pinch & split into daughter cells
    const cols = 4;
    for (let i = start; i < count; i++) {
      const cxIdx = Math.min(cols - 1, Math.floor(sx[i] * cols));
      const cyIdx = Math.min(cols - 1, Math.floor(sy[i] * cols));
      const cellCenterX = (cxIdx + 0.5) / cols;
      const cellCenterY = (cyIdx + 0.5) / cols;

      // Which daughter nucleus does this pixel belong to during mitosis?
      const daughter = seeds[i] < 0.5 ? -1 : 1;
      const splitAngle = (cxIdx * 1.7 + cyIdx * 2.3);

      // Phase 1: Contract into mother cell membrane; Phase 2: Pinch & split into 2 daughter nuclei
      const contract = Math.sin(Math.PI * clamp01(t * 1.6)) * 0.38;
      const splitOffset = Math.sin(Math.PI * t) * 0.068 * daughter;

      const ox = (sx[i] - cellCenterX) * (1 - contract);
      const oy = (sy[i] - cellCenterY) * (1 - contract);

      const bioX = cellCenterX + ox + Math.cos(splitAngle) * splitOffset;
      const bioY = cellCenterY + oy + Math.sin(splitAngle) * splitOffset;

      // Blend smoothly from dividing source cell -> target position with soft membrane repulsion
      const bx = bioX + (tx[i] - bioX) * u;
      const by = bioY + (ty[i] - bioY) * u;

      // Short-range organic membrane wobble
      const wobble = 0.018 * env;
      const i2 = i << 1;
      pos[i2] = clamp01(bx + Math.cos(seeds[i] * 6.28318 + t * 6.0) * wobble);
      pos[i2 + 1] = clamp01(by + Math.sin(seeds[i] * 6.28318 + t * 6.0) * wobble);
      scl[i] = 1.0 + 0.22 * env;
    }
  }

  _drawWebGL(progress, uploadColors) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    // Upload dynamic buffers once
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glPosBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.posBuf);
    if (uploadColors) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glColBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.colBuf);
    }

    // Use GPU Jump Flood Voronoi whenever shape is 'voronoi' OR mode is 'voronoi'
    const useVoronoi = (this.shape === 'voronoi' || this.mode === 'voronoi') && progress > 0.002 && progress < 0.998;
    if (useVoronoi) {
      this._drawVoronoiJFA(progress);
      return;
    }

    if (this.trails && progress > 0.005 && progress < 0.995) {
      gl.useProgram(this.fadeProgram);
      gl.uniform1f(this.uFadeAlpha, 0.22);
      gl.bindVertexArray(this.fadeVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      gl.clearColor(0.035, 0.043, 0.075, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    gl.useProgram(this.program);

    const cellPx = Math.max(
      this.canvas.width / Math.max(1, this.gridW || this.size),
      this.canvas.height / Math.max(1, this.gridH || this.size)
    );
    const baseSize = this.shape === 'square' || this.shape === 'voronoi'
      ? Math.max(1.0, Math.ceil(cellPx * 1.04))
      : Math.max(1.0, cellPx * 1.08);
    const shapeInt = this.shape === 'circle' ? 2 : this.shape === 'rounded' ? 1 : 0;

    gl.uniform1f(this.uBasePointSize, baseSize);
    gl.uniform1i(this.uShape, shapeInt);

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glScaleBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.scaleBuf);

    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.bindVertexArray(null);
  }

  _drawVoronoiJFA(progress) {
    const gl = this.gl;
    const N = this.jfaSize;

    gl.disable(gl.BLEND);
    gl.viewport(0, 0, N, N);

    // Pass 0: Splat all pixel seeds into FBO[0]
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.jfaFbo[0]);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.jfaSeedProgram);
    gl.bindVertexArray(this.jfaSeedVao);
    gl.drawArrays(gl.POINTS, 0, this.count);

    // Passes 1..log2(N): Jump Flood Algorithm
    gl.useProgram(this.jfaFloodProgram);
    gl.uniform1f(this.uJfaFloodSize, N);
    gl.uniform1i(this.uJfaFloodPos, 0);
    gl.uniform1i(this.uJfaFloodCol, 1);
    gl.bindVertexArray(this.fadeVao);

    let readIdx = 0;
    for (let step = N >> 1; step >= 1; step >>= 1) {
      const writeIdx = 1 - readIdx;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.jfaFbo[writeIdx]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.jfaPosTex[readIdx]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.jfaColTex[readIdx]);
      gl.uniform1f(this.uJfaFloodStep, step);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      readIdx = writeIdx;
    }

    // Final Pass: Render Voronoi tessellation to canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.jfaShadeProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.jfaPosTex[readIdx]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.jfaColTex[readIdx]);
    gl.uniform1i(this.uJfaShadePos, 0);
    gl.uniform1i(this.uJfaShadeCol, 1);
    gl.uniform2f(this.uJfaShadeCanvasSize, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.uJfaShadeJfaSize, N);
    // Subtle polygon edge bevel peaks mid-morph and fades cleanly to 0 at endpoints
    gl.uniform1f(this.uJfaShadeEdge, Math.sin(Math.PI * progress));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
  }

  _drawCanvas2D(progress) {
    const ctx = this.ctx2d;
    const W = this.canvas.width;
    const H = this.canvas.height;

    if (this.trails && progress > 0.005 && progress < 0.995) {
      ctx.fillStyle = 'rgba(9, 11, 19, 0.22)';
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.fillStyle = '#090b13';
      ctx.fillRect(0, 0, W, H);
    }

    const cell = Math.max(
      1,
      Math.ceil(Math.max(W / Math.max(1, this.gridW || this.size), H / Math.max(1, this.gridH || this.size)) * 1.05)
    );
    const pos = this.posBuf;
    const col = this.colBuf;
    const scl = this.scaleBuf;

    for (let i = 0; i < this.count; i++) {
      const i2 = i << 1;
      const i3 = i * 3;
      const x = pos[i2] * W;
      const y = pos[i2 + 1] * H;
      const s = cell * scl[i];
      const r = (col[i3] * 255) | 0;
      const g = (col[i3 + 1] * 255) | 0;
      const b = (col[i3 + 2] * 255) | 0;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      if (this.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(x, y, s * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s);
      }
    }
  }

  /**
   * Initializes GPU buffers once for a rectangular (gridW x gridH) video where
   * EVERY frame uses the exact pixel colors from the conserved source (`frame0Rgba`).
   */
  initVideoSource(gridW, gridH, frame0Rgba) {
    this.gridW = gridW;
    this.gridH = gridH;
    this.size = Math.max(gridW, gridH);
    const count = gridW * gridH;
    this.count = count;
    this.stationaryCount = 0;

    this.resize(this.cssWidth, this.cssHeight);

    this.srcRgb = new Float32Array(count * 3);
    this.seeds = new Float32Array(count);
    this.posBuf = new Float32Array(count * 2);
    this.colBuf = new Float32Array(count * 3);
    this.scaleBuf = new Float32Array(count);

    // Stateful momentum & liquid inertia buffers for video interpolation
    this.vidX = new Float32Array(count);
    this.vidY = new Float32Array(count);
    this.vidVx = new Float32Array(count);
    this.vidVy = new Float32Array(count);
    this.vidTime = 0;

    // Spatial repulsion & flocking grid for video bio-swarm / murmuration
    this.physGridSize = 40;
    const gTotal = this.physGridSize * this.physGridSize;
    this.physGridCount = new Int32Array(gTotal);
    this.physGridSumX = new Float32Array(gTotal);
    this.physGridSumY = new Float32Array(gTotal);
    this.physGridSumVx = new Float32Array(gTotal);
    this.physGridSumVy = new Float32Array(gTotal);

    // Live per-frame Sobel edge & attraction buffers
    this.srcLum = new Float32Array(count);
    this._lastLiveEdgePerm = null;
    this.liveLum = new Float32Array(count);
    this.liveEdgeMag = new Float32Array(count);
    this.liveEdgeNx = new Float32Array(count);
    this.liveEdgeNy = new Float32Array(count);
    this.liveEdgeTx = new Float32Array(count);
    this.liveEdgeTy = new Float32Array(count);
    this.liveBlurTmp = new Float32Array(count);
    this.liveAttractX = new Float32Array(count);
    this.liveAttractY = new Float32Array(count);

    // Reusable slit-scan per-pixel time-slice buffers
    this.slitPermA = new Int32Array(count);
    this.slitPermB = new Int32Array(count);
    this.slitFrac = new Float32Array(count);

    const invW = 1 / gridW;
    const invH = 1 / gridH;
    let rng = 135792468;
    for (let s = 0; s < count; s++) {
      const gx = s % gridW;
      const gy = (s / gridW) | 0;
      const px0 = (gx + 0.5) * invW;
      const py0 = (gy + 0.5) * invH;
      const i2 = s << 1;
      this.posBuf[i2] = px0;
      this.posBuf[i2 + 1] = py0;
      this.vidX[s] = px0;
      this.vidY[s] = py0;
      this.scaleBuf[s] = 1.0;

      const so = s << 2;
      const c3 = s * 3;
      const r = frame0Rgba[so] / 255;
      const g = frame0Rgba[so + 1] / 255;
      const b = frame0Rgba[so + 2] / 255;
      this.srcRgb[c3] = r;
      this.srcRgb[c3 + 1] = g;
      this.srcRgb[c3 + 2] = b;
      this.srcLum[s] = 0.299 * r + 0.587 * g + 0.114 * b;

      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      this.seeds[s] = (rng >>> 0) / 4294967296;
    }

    this._computeSobelEdges(gridW, gridH, frame0Rgba, null, null, null);
    this._uploadInitialBuffers();
  }

  /**
   * Renders a smooth sub-frame interpolation between two rectangular keyframe permutations
   * `permA` and `permB` (both Int32Array mapping sourceIdx -> targetSlot) at `frac` in [0, 1].
   * Supports both stateless analytical styles and stateful liquid/inertia/laggy physics!
   */
  renderVideoInterpolated(permA, permB, frac, style = 'smooth', dtSec = 1 / 60, allPerms = null, playhead = 0, loopWrap = true) {
    if (!this.count || !permA || !permB) return;
    const gridW = this.gridW || this.size;
    const gridH = this.gridH || this.size;
    const invW = 1 / gridW;
    const invH = 1 / gridH;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const seeds = this.seeds;
    const vx = this.vidX;
    const vy = this.vidY;
    const vvx = this.vidVx;
    const vvy = this.vidVy;

    const dt = Math.min(0.04, Math.max(0.004, dtSec));
    this.vidTime += dt;
    const tClock = this.vidTime;

    const f = clamp01(frac);
    const u = style === 'linear' ? f : easeInOutCubic(f);
    const env = Math.sin(Math.PI * f);

    const useSlit =
      this.slitMode !== 'off'
      && this.slitDepth > 0.001
      && allPerms
      && allPerms.length >= 2
      && this.slitPermA;

    const needsLiveEdges =
      this.edgeInfluence > 0.001
      || style === 'edge_cling'
      || style === 'edge_orbit'
      || style === 'edge_shatter'
      || (useSlit && this.slitMode === 'edge');
    if (needsLiveEdges) {
      this._ensureLiveVideoEdges(permB);
    }

    let pA = permA;
    let pB = permB;
    const slitF = this.slitFrac;

    if (useSlit) {
      const sA = this.slitPermA;
      const sB = this.slitPermB;
      const mode = this.slitMode;
      const sStyle = this.slitStyle;
      const maxIdx = allPerms.length - 1;
      const lagFrames = this.slitDepth * maxIdx;
      const srcLum = this.srcLum;
      const eMag = this.liveEdgeMag;

      for (let s = 0; s < this.count; s++) {
        const refSlot = permA[s];
        const rx = ((refSlot % gridW) + 0.5) * invW;
        const ry = (((refSlot / gridW) | 0) + 0.5) * invH;
        let d = 0;
        if (mode === 'vertical') {
          d = ry;
        } else if (mode === 'horizontal') {
          d = rx;
        } else if (mode === 'radial') {
          d = Math.min(1, Math.hypot(rx - 0.5, ry - 0.5) * 1.41421356);
        } else if (mode === 'spiral') {
          const ang = (Math.atan2(ry - 0.5, rx - 0.5) / (Math.PI * 2) + 1) % 1;
          const rad = Math.min(1, Math.hypot(rx - 0.5, ry - 0.5) * 1.41421356);
          d = rad * 0.65 + ang * 0.35;
        } else if (mode === 'wave') {
          d = 0.5 + 0.5 * Math.sin(ry * Math.PI * 4.0 + Math.sin(rx * Math.PI * 2.0) * 1.8);
        } else if (mode === 'luma') {
          d = 1.0 - (srcLum ? srcLum[s] : 0.5);
        } else if (mode === 'edge') {
          d = 1.0 - (eMag ? eMag[refSlot] : 0);
        }

        if (sStyle === 'strips') {
          d = Math.floor(d * 24) / 23;
        } else if (sStyle === 'mirror') {
          d = Math.abs(d * 2 - 1);
        }

        let localT = playhead - d * lagFrames;
        if (loopWrap) {
          localT = ((localT % maxIdx) + maxIdx) % maxIdx;
        } else {
          if (localT < 0) localT = 0;
          else if (localT > maxIdx) localT = maxIdx;
        }
        const fA = Math.min(maxIdx - 1, localT | 0);
        const fB = fA + 1;
        const pAf = allPerms[fA] || permA;
        const pBf = allPerms[fB] || permB;
        sA[s] = pAf[s];
        sB[s] = pBf[s];
        slitF[s] = localT - fA;
      }
      pA = sA;
      pB = sB;
    }

    // Stateful Swarm / Flocking spatial-grid styles
    if (style === 'swarm' || style === 'flocking') {
      const isFlock = style === 'flocking';
      const G = this.physGridSize;
      const gCount = this.physGridCount;
      const gSumX = this.physGridSumX;
      const gSumY = this.physGridSumY;
      const gSumVx = this.physGridSumVx;
      const gSumVy = this.physGridSumVy;
      gCount.fill(0);
      gSumX.fill(0);
      gSumY.fill(0);
      if (isFlock) {
        gSumVx.fill(0);
        gSumVy.fill(0);
      }
      for (let s = 0; s < this.count; s++) {
        let gx = (vx[s] * G) | 0;
        let gy = (vy[s] * G) | 0;
        if (gx < 0) gx = 0; else if (gx >= G) gx = G - 1;
        if (gy < 0) gy = 0; else if (gy >= G) gy = G - 1;
        const cell = gy * G + gx;
        gCount[cell]++;
        gSumX[cell] += vx[s];
        gSumY[cell] += vy[s];
        if (isFlock) {
          gSumVx[cell] += vvx[s];
          gSumVy[cell] += vvy[s];
        }
      }

      const avgPerCell = this.count / (G * G);
      const damp = isFlock ? Math.pow(0.08, dt) : Math.pow(0.04, dt);
      for (let s = 0; s < this.count; s++) {
        const a = pA[s], b = pB[s];
        const lu = useSlit ? easeInOutCubic(slitF[s]) : u;
        const goalX = ((a % gridW) + 0.5) * invW + (((b % gridW) - (a % gridW)) * invW) * lu;
        const goalY = (((a / gridW) | 0) + 0.5) * invH + ((((b / gridW) | 0) - ((a / gridW) | 0)) * invH) * lu;

        let ax = (goalX - vx[s]) * (isFlock ? 24.0 : 28.0);
        let ay = (goalY - vy[s]) * (isFlock ? 24.0 : 28.0);

        let gx = (vx[s] * G) | 0;
        let gy = (vy[s] * G) | 0;
        if (gx < 0) gx = 0; else if (gx >= G) gx = G - 1;
        if (gy < 0) gy = 0; else if (gy >= G) gy = G - 1;
        const cell = gy * G + gx;
        const c = gCount[cell];
        if (isFlock && c > 1) {
          // Boids alignment + gentle cohesion + core separation
          const invC = 1 / c;
          const avgVx = gSumVx[cell] * invC;
          const avgVy = gSumVy[cell] * invC;
          const avgX = gSumX[cell] * invC;
          const avgY = gSumY[cell] * invC;
          ax += (avgVx - vvx[s]) * 5.2 + (avgX - vx[s]) * 4.0;
          ay += (avgVy - vvy[s]) * 5.2 + (avgY - vy[s]) * 4.0;
          if (c > avgPerCell * 1.35) {
            const dx = vx[s] - avgX;
            const dy = vy[s] - avgY;
            const d = Math.hypot(dx, dy) + 0.004;
            ax += (dx / d) * 0.45;
            ay += (dy / d) * 0.45;
          }
        } else if (!isFlock && c > avgPerCell * 1.05) {
          const dx = vx[s] - gSumX[cell] / c;
          const dy = vy[s] - gSumY[cell] / c;
          const d = Math.hypot(dx, dy) + 0.004;
          const p = Math.min(2.8, c / avgPerCell - 0.9) * 0.65;
          ax += ((dx / d) * 0.85 - (dy / d) * 0.45) * p;
          ay += ((dy / d) * 0.85 + (dx / d) * 0.45) * p;
        }

        vvx[s] = (vvx[s] + ax * dt) * damp;
        vvy[s] = (vvy[s] + ay * dt) * damp;
        vx[s] = clamp01(vx[s] + vvx[s] * dt);
        vy[s] = clamp01(vy[s] + vvy[s] * dt);

        const i2 = s << 1;
        pos[i2] = vx[s];
        pos[i2 + 1] = vy[s];
        scl[s] = 1.0 + Math.min(0.32, Math.hypot(vvx[s], vvy[s]) * 0.5);
      }
    } else if (
      style === 'syrup'
      || style === 'liquid'
      || style === 'jelly'
      || style === 'drip'
      || style === 'edge_cling'
      || style === 'edge_orbit'
      || style === 'embers'
    ) {
      const isSyrup = style === 'syrup';
      const isLiquid = style === 'liquid';
      const isJelly = style === 'jelly';
      const isDrip = style === 'drip';
      const isEdgeCling = style === 'edge_cling';
      const isEdgeOrbit = style === 'edge_orbit';
      const isEmbers = style === 'embers';

      const damp = isJelly
        ? Math.pow(0.18, dt)
        : (isLiquid || isEdgeOrbit || isEmbers)
          ? Math.pow(0.06, dt)
          : isEdgeCling
            ? Math.pow(0.04, dt)
            : Math.pow(0.02, dt);

      const wm1 = gridW - 1;
      const hm1 = gridH - 1;
      const eMag = this.liveEdgeMag;
      const eTx = this.liveEdgeTx;
      const eTy = this.liveEdgeTy;
      const attX = this.liveAttractX;
      const attY = this.liveAttractY;

      for (let s = 0; s < this.count; s++) {
        const a = pA[s], b = pB[s];
        const lu = useSlit ? easeInOutCubic(slitF[s]) : u;
        const ax0 = ((a % gridW) + 0.5) * invW;
        const ay0 = (((a / gridW) | 0) + 0.5) * invH;
        const bx0 = ((b % gridW) + 0.5) * invW;
        const by0 = (((b / gridW) | 0) + 0.5) * invH;
        const goalX = ax0 + (bx0 - ax0) * lu;
        const goalY = ay0 + (by0 - ay0) * lu;

        if (isSyrup) {
          // Per-pixel variable viscous lag: thick syrupy trailing inertia
          const follow = 1.0 - Math.exp(-(2.4 + seeds[s] * 5.8) * dt);
          vx[s] += (goalX - vx[s]) * follow;
          vy[s] += (goalY - vy[s]) * follow;
          const lagDist = Math.hypot(goalX - vx[s], goalY - vy[s]);
          scl[s] = 1.0 + Math.min(0.35, lagDist * 1.4);
        } else if (isLiquid) {
          // Liquid Mercury: momentum across keyframes + curl-noise fluid swirl
          const dx = goalX - vx[s];
          const dy = goalY - vy[s];
          const dist = Math.hypot(dx, dy);
          const angle = (Math.sin(vx[s] * 11.0 + tClock * 2.4) + Math.cos(vy[s] * 11.0 - tClock * 2.1)) * Math.PI;
          const swirl = Math.min(0.9, dist * 7.5);
          const fx = dx * 22.0 + Math.cos(angle) * swirl;
          const fy = dy * 22.0 + Math.sin(angle) * swirl;
          vvx[s] = (vvx[s] + fx * dt) * damp;
          vvy[s] = (vvy[s] + fy * dt) * damp;
          vx[s] = clamp01(vx[s] + vvx[s] * dt);
          vy[s] = clamp01(vy[s] + vvy[s] * dt);
          scl[s] = 1.0 + Math.min(0.28, Math.hypot(vvx[s], vvy[s]) * 0.45);
        } else if (isJelly) {
          // Wobbly Jelly: underdamped elastic spring overshoot across keyframes
          const k = 32.0 + seeds[s] * 18.0;
          vvx[s] = (vvx[s] + (goalX - vx[s]) * k * dt) * damp;
          vvy[s] = (vvy[s] + (goalY - vy[s]) * k * dt) * damp;
          vx[s] = clamp01(vx[s] + vvx[s] * dt);
          vy[s] = clamp01(vy[s] + vvy[s] * dt);
          scl[s] = 1.0 + Math.min(0.32, Math.hypot(vvx[s], vvy[s]) * 0.4);
        } else if (isDrip) {
          // Melting Paint Drip: displaced pixels sag downward under gravity before flowing home
          const dx = goalX - vx[s];
          const dy = goalY - vy[s];
          const dist = Math.hypot(dx, dy);
          const gravityPull = Math.min(0.75, dist * 5.5) * (0.5 + seeds[s]);
          const follow = 1.0 - Math.exp(-(4.2 + seeds[s] * 4.0) * dt);
          vx[s] = clamp01(vx[s] + dx * follow);
          vy[s] = clamp01(vy[s] + dy * follow + gravityPull * dt * 0.45);
          scl[s] = 1.0 + Math.min(0.35, dist * 1.5);
        } else if (isEdgeCling) {
          // Edge Cling Magnet: particles magnetically snap & cling onto live Sobel edge ridges
          let gx = (vx[s] * gridW) | 0;
          let gy = (vy[s] * gridH) | 0;
          if (gx < 0) gx = 0; else if (gx > wm1) gx = wm1;
          if (gy < 0) gy = 0; else if (gy > hm1) gy = hm1;
          const slot = gy * gridW + gx;
          const m = eMag ? eMag[slot] : 0;
          // High-edge pixels snap rapidly; interior pixels flow with gentle inertia and get pulled toward nearby edges
          const kGoal = 14.0 + m * 24.0;
          const fx = (goalX - vx[s]) * kGoal + (attX ? attX[slot] * 3.8 : 0);
          const fy = (goalY - vy[s]) * kGoal + (attY ? attY[slot] * 3.8 : 0);
          vvx[s] = (vvx[s] + fx * dt) * damp;
          vvy[s] = (vvy[s] + fy * dt) * damp;
          vx[s] = clamp01(vx[s] + vvx[s] * dt);
          vy[s] = clamp01(vy[s] + vvy[s] * dt);
          scl[s] = 0.92 + m * 0.52 + Math.min(0.2, Math.hypot(vvx[s], vvy[s]) * 0.35);
        } else if (isEdgeOrbit) {
          // Contour Orbit: particles surf & swirl along live Sobel contour tangents around silhouettes
          let gx = (vx[s] * gridW) | 0;
          let gy = (vy[s] * gridH) | 0;
          if (gx < 0) gx = 0; else if (gx > wm1) gx = wm1;
          if (gy < 0) gy = 0; else if (gy > hm1) gy = hm1;
          const slot = gy * gridW + gx;
          const m = eMag ? eMag[slot] : 0;
          const dir = seeds[s] < 0.5 ? 1 : -1;
          const surf = (0.45 + m * 2.4) * dir;
          const fx = (goalX - vx[s]) * 18.0 + (eTx ? eTx[slot] * surf : 0) + (attX ? attX[slot] * 1.9 : 0);
          const fy = (goalY - vy[s]) * 18.0 + (eTy ? eTy[slot] * surf : 0) + (attY ? attY[slot] * 1.9 : 0);
          vvx[s] = (vvx[s] + fx * dt) * damp;
          vvy[s] = (vvy[s] + fy * dt) * damp;
          vx[s] = clamp01(vx[s] + vvx[s] * dt);
          vy[s] = clamp01(vy[s] + vvy[s] * dt);
          scl[s] = 0.95 + m * 0.48 + Math.min(0.25, Math.hypot(vvx[s], vvy[s]) * 0.35);
        } else if (isEmbers) {
          // Rising Fire Embers: displaced pixels lift upward with turbulent thermal flicker
          const dx = goalX - vx[s];
          const dy = goalY - vy[s];
          const dist = Math.hypot(dx, dy);
          const heat = Math.min(1.0, dist * 7.0);
          const flickerX = Math.sin(tClock * 9.0 + seeds[s] * 40.0 + vy[s] * 14.0) * 0.65 * heat;
          const liftY = -(0.55 + seeds[s] * 0.95) * heat;
          const fx = dx * 20.0 + flickerX;
          const fy = dy * 20.0 + liftY;
          vvx[s] = (vvx[s] + fx * dt) * damp;
          vvy[s] = (vvy[s] + fy * dt) * damp;
          vx[s] = clamp01(vx[s] + vvx[s] * dt);
          vy[s] = clamp01(vy[s] + vvy[s] * dt);
          scl[s] = 1.0 + heat * (0.28 + 0.16 * Math.sin(tClock * 16.0 + seeds[s] * 20.0));
        }

        const i2 = s << 1;
        pos[i2] = vx[s];
        pos[i2 + 1] = vy[s];
      }
    } else {
      // Stateless analytical styles (also sync vidX/vidY for seamless live style switching)
      const eMag = this.liveEdgeMag;
      const eNx = this.liveEdgeNx;
      const eNy = this.liveEdgeNy;
      const pole1X = 0.3 + 0.12 * Math.sin(tClock * 0.9);
      const pole1Y = 0.5 + 0.16 * Math.cos(tClock * 0.7);
      const pole2X = 0.7 - 0.12 * Math.sin(tClock * 0.9);
      const pole2Y = 0.5 - 0.16 * Math.cos(tClock * 0.7);
      const bhX = 0.5 + 0.14 * Math.cos(tClock * 0.8);
      const bhY = 0.5 + 0.14 * Math.sin(tClock * 0.65);

      for (let s = 0; s < this.count; s++) {
        const a = pA[s];
        const b = pB[s];
        const lf = useSlit ? slitF[s] : f;
        const lu = useSlit ? (style === 'linear' ? lf : easeInOutCubic(lf)) : u;
        const lenv = useSlit ? Math.sin(Math.PI * lf) : env;
        const ax = ((a % gridW) + 0.5) * invW;
        const ay = (((a / gridW) | 0) + 0.5) * invH;

        const i2 = s << 1;
        if (a === b || lf <= 0.0001) {
          pos[i2] = ax;
          pos[i2 + 1] = ay;
          vx[s] = ax; vy[s] = ay; vvx[s] = 0; vvy[s] = 0;
          scl[s] = 1.0;
          continue;
        }

        const bx = ((b % gridW) + 0.5) * invW;
        const by = (((b / gridW) | 0) + 0.5) * invH;
        const dx = bx - ax;
        const dy = by - ay;
        let x = ax + dx * lu;
        let y = ay + dy * lu;
        let sc = 1.0 + 0.12 * lenv;

        if (style === 'arc') {
          const bend = (seeds[s] - 0.5) * 0.45 * lenv;
          x = clamp01(x - dy * bend);
          y = clamp01(y + dx * bend);
        } else if (style === 'fluid') {
          const travel = Math.hypot(dx, dy);
          const angle = (Math.sin(x * 10.0 + lf * 3.0) + Math.cos(y * 10.0 - lf * 2.5)) * Math.PI;
          const amp = Math.min(0.035, travel * 0.32) * lenv;
          x = clamp01(x + Math.cos(angle) * amp);
          y = clamp01(y + Math.sin(angle) * amp);
        } else if (style === 'edge_shatter') {
          // Moving edges burst outward along Sobel normals like crystalline sparks then snap home
          const m = eMag ? eMag[b] : 0;
          const burst = (0.015 + m * 0.085) * lenv * (0.6 + 0.8 * seeds[s]);
          const nx = eNx ? eNx[b] : 0;
          const ny = eNy ? eNy[b] : 0;
          x = clamp01(x + nx * burst);
          y = clamp01(y + ny * burst);
          sc = 1.0 + m * 0.45 * lenv;
        } else if (style === 'magnetic') {
          // Dipole magnetic field lines steer moving pixels along smooth iron-filing arcs
          const r1x = x - pole1X, r1y = y - pole1Y;
          const r2x = x - pole2X, r2y = y - pole2Y;
          const d1 = Math.pow(r1x * r1x + r1y * r1y + 0.025, 1.5);
          const d2 = Math.pow(r2x * r2x + r2y * r2y + 0.025, 1.5);
          const fx = r1x / d1 - r2x / d2;
          const fy = r1y / d1 - r2y / d2;
          const fn = Math.hypot(fx, fy) + 1e-4;
          const travel = Math.hypot(dx, dy);
          const amp = Math.min(0.055, travel * 0.48 + 0.012) * lenv;
          x = clamp01(x + (fx / fn) * amp);
          y = clamp01(y + (fy / fn) * amp);
          sc = 1.0 + 0.2 * lenv;
        } else if (style === 'blackhole') {
          // Orbital slingshot around a gently drifting gravitational well
          const rx = x - bhX;
          const ry = y - bhY;
          const dist = Math.hypot(rx, ry) + 0.03;
          const travel = Math.hypot(dx, dy);
          const twist = Math.min(2.2, (0.45 + travel * 2.5) / (dist + 0.25)) * lenv;
          const ca = Math.cos(twist);
          const sa = Math.sin(twist);
          const pull = 1.0 - 0.16 * lenv / (dist + 0.35);
          x = clamp01(bhX + (rx * ca - ry * sa) * pull);
          y = clamp01(bhY + (rx * sa + ry * ca) * pull);
          sc = 1.0 + Math.min(0.38, 0.18 * lenv / (dist + 0.25));
        } else if (style === 'pixel_rain') {
          // Column-staggered Matrix digital rain cascade
          const col = Math.floor(ax * 28.0);
          const colHash = Math.sin(col * 91.7 + Math.floor(tClock * 2.0) * 13.3) * 0.5 + 0.5;
          const localU = easeInOutCubic(clamp01(lf * 1.45 - colHash * 0.45));
          const drop = lenv * (0.04 + 0.06 * colHash) * Math.min(1.0, Math.hypot(dx, dy) * 6.0 + 0.3);
          x = ax + dx * localU;
          y = clamp01(ay + dy * localU + drop);
          sc = 1.0 + 0.22 * lenv * colHash;
        } else if (style === 'ripple') {
          // Staggered radial/diagonal pond ripple phase delay
          const wave = Math.sin(Math.hypot(ax - 0.5, ay - 0.5) * 14.0 - tClock * 4.0) * 0.5 + 0.5;
          const localU = easeInOutCubic(clamp01(lf * 1.35 - wave * 0.35));
          x = ax + dx * localU;
          y = ay + dy * localU + Math.sin(wave * Math.PI) * 0.012 * lenv;
          sc = 1.0 + 0.18 * lenv * wave;
        } else if (style === 'vortex') {
          // Rotational ink-in-water eddy swirl perpendicular to motion
          const swirl = (seeds[s] < 0.5 ? 1 : -1) * 0.72 * lenv;
          const travel = Math.hypot(dx, dy);
          const ca = Math.cos(swirl * Math.min(1.5, travel * 6.0));
          const sa = Math.sin(swirl * Math.min(1.5, travel * 6.0));
          const mx = (ax + bx) * 0.5;
          const my = (ay + by) * 0.5;
          const rx = x - mx, ry = y - my;
          x = clamp01(mx + rx * ca - ry * sa);
          y = clamp01(my + rx * sa + ry * ca);
          sc = 1.0 + 0.18 * lenv;
        } else if (style === 'glitch') {
          // Datamosh horizontal scanline bands that lag & snap
          const band = Math.floor(ay * 18.0);
          const bandHash = Math.sin(band * 73.1 + Math.floor(tClock * 4.0) * 19.7) * 0.5 + 0.5;
          const lagU = bandHash > 0.62 ? easeInOutCubic(clamp01((lf - 0.35) / 0.65)) : lu;
          const smearX = bandHash > 0.72 ? (bandHash - 0.72) * 0.22 * lenv : 0;
          x = clamp01(ax + dx * lagU + smearX);
          y = ay + dy * lagU;
          sc = 1.0 + (bandHash > 0.72 ? 0.22 * lenv : 0);
        } else if (style === 'depth3d') {
          const travel = Math.hypot(dx, dy);
          const z = lenv * (0.06 + travel * 0.35);
          const persp = 1 / Math.max(0.45, 1 - z * 0.6);
          x = 0.5 + (x - 0.5) * persp;
          y = 0.5 + (y - 0.5) * persp;
          sc = 1.0 + (persp - 1.0) * 0.75;
        }

        pos[i2] = x;
        pos[i2 + 1] = y;
        vx[s] = x; vy[s] = y; vvx[s] = 0; vvy[s] = 0;
        scl[s] = sc;
      }
    }

    let uploadColors = this.colorsDirty;
    if (this.edgeInfluence > 0.001 && this.edgeBehavior === 'glow') {
      this.colBuf.set(this.srcRgb);
      uploadColors = true;
    } else if (this.colorsDirty) {
      this.colBuf.set(this.srcRgb);
      this.colorsDirty = false;
      uploadColors = true;
    }

    if (this._applyEdgeInfluence(f, true)) {
      uploadColors = true;
    }

    if (this.gl) {
      const prevMode = this.mode;
      this.mode = style === 'voronoi' ? 'voronoi' : 'direct';
      const isStateful =
        useSlit
        || style === 'syrup'
        || style === 'liquid'
        || style === 'jelly'
        || style === 'drip'
        || style === 'swarm'
        || style === 'flocking'
        || style === 'edge_cling'
        || style === 'edge_orbit'
        || style === 'embers';
      const activeProg = isStateful
        ? 0.5
        : (f > 0.002 && f < 0.998 ? f : (this.shape === 'voronoi' || style === 'voronoi' ? 0.5 : 0));
      this._drawWebGL(activeProg, uploadColors);
      this.mode = prevMode;
    } else {
      this._drawCanvas2D(f);
    }
  }
}

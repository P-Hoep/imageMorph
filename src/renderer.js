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
uniform float u_canvasSize;
uniform float u_jfaSize;
uniform float u_edgeStrength;

out vec4 outColor;

void main() {
  // Flip Y so top of image (a_pos.y = 0) renders at top of canvas
  vec2 uv = vec2(gl_FragCoord.x / u_canvasSize, 1.0 - gl_FragCoord.y / u_canvasSize);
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
    this.count = 0;
    this.stationaryCount = 0; // indices [0 .. stationaryCount - 1] never move
    this.cssPixels = 680;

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

    // Render settings
    this.mode = 'fluid';
    this.shape = 'square';
    this.trails = false;
    this.colorAssist = 0;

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

  resize(cssPixels) {
    this.cssPixels = cssPixels;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Ensure canvas backing store is at least as sharp as the grid resolution (up to 1024px)
    const desired = Math.min(1024, Math.max(this.size || 256, Math.round(cssPixels * dpr)));
    const px = Math.max(256, desired);
    if (this.canvas.width !== px || this.canvas.height !== px) {
      this.canvas.width = px;
      this.canvas.height = px;
      if (this.gl) {
        this.gl.viewport(0, 0, px, px);
      }
    }
  }

  setData(size, srcRgba, dstRgba, sourceToTarget, snapshots) {
    this.size = size;
    const count = size * size;
    this.count = count;
    this.snapshots = snapshots || [];

    // Re-check canvas backing resolution for high-res grids (e.g. 512x512)
    this.resize(this.cssPixels);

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

    this.physGridSize = Math.min(64, Math.max(20, Math.floor(size * 0.35)));
    const gTotal = this.physGridSize * this.physGridSize;
    this.physGridCount = new Int32Array(gTotal);
    this.physGridSumX = new Float32Array(gTotal);
    this.physGridSumY = new Float32Array(gTotal);

    const invN = 1 / size;
    let rng = 2463534242;
    let statPtr = 0;
    let movePtr = stationaryCount;

    for (let s = 0; s < count; s++) {
      const t = sourceToTarget[s];
      const idx = t === s ? statPtr++ : movePtr++;
      this.origIndexOf[idx] = s;

      const gx = s % size;
      const gy = (s / size) | 0;
      const sxVal = (gx + 0.5) * invN;
      const syVal = (gy + 0.5) * invN;
      this.sx[idx] = sxVal;
      this.sy[idx] = syVal;

      const tgx = t % size;
      const tgy = (t / size) | 0;
      this.tx[idx] = (tgx + 0.5) * invN;
      this.ty[idx] = (tgy + 0.5) * invN;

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
    }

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

  resetPhysics(progress = 0) {
    if (!this.count) return;
    const u = easeInOutCubic(clamp01(progress));
    for (let i = this.stationaryCount; i < this.count; i++) {
      this.physX[i] = this.sx[i] + (this.tx[i] - this.sx[i]) * u;
      this.physY[i] = this.sy[i] + (this.ty[i] - this.sy[i]) * u;
      this.physVx[i] = 0;
      this.physVy[i] = 0;
    }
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
      case 'direct':
      default:
        this._computeDirectFlow(progress);
        break;
    }

    // Only update & upload color buffer when colorAssist > 0 or colorsDirty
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
    } else if (this.colorsDirty) {
      this.colBuf.set(this.srcRgb);
      this.colorsDirty = false;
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
    const size = this.size;
    const invN = 1 / size;
    const pos = this.posBuf;
    const scl = this.scaleBuf;
    const orig = this.origIndexOf;

    for (let i = this.stationaryCount; i < this.count; i++) {
      const s = orig[i];
      const a = snapA[s];
      const b = snapB[s];
      const ax = ((a % size) + 0.5) * invN;
      const ay = (((a / size) | 0) + 0.5) * invN;
      const bx = ((b % size) + 0.5) * invN;
      const by = (((b / size) | 0) + 0.5) * invN;

      const i2 = i << 1;
      pos[i2] = ax + (bx - ax) * frac;
      pos[i2 + 1] = ay + (by - ay) * frac;
      scl[i] = a === b ? 1.0 : 1.0 + 0.25 * Math.sin(Math.PI * frac);
    }
  }

  _drawWebGL(progress, uploadColors) {
    const gl = this.gl;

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

    const cellPx = this.canvas.width / this.size;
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
    gl.uniform1f(this.uJfaShadeCanvasSize, this.canvas.width);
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

    const cell = Math.max(1, Math.ceil((W / this.size) * 1.05));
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
}

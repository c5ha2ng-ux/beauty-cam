/* 뷰티캠 — 실시간 보정 카메라 (100% 기기 내 처리, 서버 전송 없음) */
(() => {
  'use strict';

  /* ───────────────────────── 공통 유틸 ───────────────────────── */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

  /* ───────────────────────── 필터 프리셋 10종 ───────────────────────── */
  const NEUTRAL_F = { sat: 1, contrast: 0, bright: 0, lift: [0, 0, 0], gain: [1, 1, 1], gamma: 1, mono: 0, fade: 0, grain: 0, vig: 0 };
  const P = (id, name, dot, p) => ({ id, name, dot, p: Object.assign({}, NEUTRAL_F, p || {}) });

  const PRESETS = [
    P('orig', '원본', 'linear-gradient(135deg,#8f8fa3,#c9c9d6)', {}),
    P('natural', '맑은 내추럴', 'linear-gradient(135deg,#7fd4c1,#d9f2c9)', { sat: 1.06, contrast: 0.03, bright: 0.015, gamma: 0.985, lift: [0.004, 0.007, 0.012] }),
    P('tone', '뽀샤시 톤업', 'linear-gradient(135deg,#ffd3e0,#fff3e6)', { sat: 0.95, contrast: -0.02, bright: 0.055, gamma: 0.92, lift: [0.022, 0.014, 0.020], gain: [1.02, 1.005, 1.0] }),
    P('peach', '복숭아 생기', 'linear-gradient(135deg,#ff9f8a,#ffd0a8)', { sat: 1.10, contrast: 0.02, bright: 0.03, gamma: 0.96, lift: [0.020, 0.006, 0.008], gain: [1.05, 0.985, 0.975] }),
    P('kodak', '필름 코닥', 'linear-gradient(135deg,#d8a25e,#6f8f8a)', { sat: 1.08, contrast: 0.10, bright: 0.0, gamma: 1.02, lift: [0.012, 0.020, 0.035], gain: [1.03, 1.0, 0.95], fade: 0.30, grain: 0.55, vig: 0.18 }),
    P('cool', '시원한 쿨톤', 'linear-gradient(135deg,#7fb6ff,#cfe6ff)', { sat: 0.98, contrast: 0.02, bright: 0.02, gamma: 0.98, lift: [0.0, 0.008, 0.022], gain: [0.965, 1.0, 1.05] }),
    P('golden', '따뜻한 골든', 'linear-gradient(135deg,#ffb347,#ffd98a)', { sat: 1.05, contrast: 0.03, bright: 0.02, gamma: 1.0, lift: [0.022, 0.012, 0.0], gain: [1.06, 1.02, 0.92] }),
    P('idphoto', '증명사진 클린', 'linear-gradient(135deg,#e8eef7,#b9c8de)', { sat: 1.04, contrast: 0.05, bright: 0.03, gamma: 0.96, lift: [0.006, 0.008, 0.010] }),
    P('mono', '흑백 무드', 'linear-gradient(135deg,#5b5b66,#cfcfd6)', { sat: 1.0, contrast: 0.14, bright: 0.01, gamma: 1.02, mono: 1.0, fade: 0.22, grain: 0.4, vig: 0.25 }),
    P('night', '야경 클리어', 'linear-gradient(135deg,#39406b,#8fa4ff)', { sat: 1.05, contrast: 0.08, bright: 0.075, gamma: 0.87, lift: [0.0, 0.004, 0.012], gain: [0.98, 1.0, 1.06], grain: 0.15 }),
  ];

  function blendFilter(p, k) {
    const n = NEUTRAL_F;
    const L = (a, b) => a + (b - a) * k;
    return {
      sat: L(n.sat, p.sat),
      contrast: L(n.contrast, p.contrast),
      bright: L(n.bright, p.bright),
      lift: [L(0, p.lift[0]), L(0, p.lift[1]), L(0, p.lift[2])],
      gain: [L(1, p.gain[0]), L(1, p.gain[1]), L(1, p.gain[2])],
      gamma: L(1, p.gamma),
      mono: L(0, p.mono),
      fade: L(0, p.fade),
      grain: L(0, p.grain),
      vig: L(0, p.vig),
    };
  }

  /* ───────────────────────── 상태 ───────────────────────── */
  const DEFAULT_ADJ = { smooth: 40, tone: 25, bright: 0, warm: 0, contrast: 0, sharp: 0, glow: 20 };
  const STORE_KEY = 'beautycam_v1';

  const state = {
    mode: 'camera', // 'camera' | 'photo'
    facing: 'user',
    mirror: true,
    grid: false,
    timer: 0,
    presetId: 'tone',
    presetStrength: 65,
    adj: Object.assign({}, DEFAULT_ADJ),
    compare: false,
    tab: 'filter',
    sheetOpen: false,   // 하단 필터/보정 패널: 평상시 접힘(슬림 탭 바)
    fit: 'cover',       // 앨범 사진 화면 맞춤: 'cover'(꽉 채우기, 기본) | 'contain'(전체 맞춤)
    cameraReady: false,
    resultOpen: false,
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s.facing === 'user' || s.facing === 'environment') state.facing = s.facing;
      if (typeof s.mirror === 'boolean') state.mirror = s.mirror;
      if (typeof s.grid === 'boolean') state.grid = s.grid;
      if (typeof s.presetId === 'string' && PRESETS.some((p) => p.id === s.presetId)) state.presetId = s.presetId;
      if (typeof s.presetStrength === 'number') state.presetStrength = clamp(Math.round(s.presetStrength), 0, 100);
      if (s.adj && typeof s.adj === 'object') {
        for (const k of Object.keys(DEFAULT_ADJ)) {
          if (typeof s.adj[k] === 'number' && isFinite(s.adj[k])) state.adj[k] = s.adj[k];
        }
      }
    } catch (e) { /* private mode etc. */ }
  }
  let saveTimer = 0;
  function saveSettings() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify({
          facing: state.facing, mirror: state.mirror, grid: state.grid,
          presetId: state.presetId, presetStrength: state.presetStrength, adj: state.adj,
        }));
      } catch (e) { /* ignore */ }
    }, 150);
  }

  /* ───────────────────────── WebGL 렌더러 ───────────────────────── */
  const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

  const FRAG_HEAD = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

  // 에지 보존 쌍방향 필터 (분리형 bilateral, 한 방향 패스)
  const FRAG_BILATERAL = FRAG_HEAD + `
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uStepScale;
uniform float uSigmaS;
uniform float uSigmaR;
uniform float uFlipX;
uniform float uTaps;

void main() {
  vec2 uv = vec2(uFlipX > 0.5 ? 1.0 - vUv.x : vUv.x, vUv.y);
  vec3 c0 = texture2D(uTex, uv).rgb;
  float invSr2 = 1.0 / (2.0 * uSigmaR * uSigmaR);
  vec3 acc = c0;
  float wsum = 1.0;
  for (int i = 1; i <= 7; i++) {
    float fi = float(i);
    float on = step(fi, uTaps + 0.25);
    float ws = exp(-(fi * fi) / (2.0 * uSigmaS * uSigmaS)) * on;
    vec2 off = uStep * (fi * uStepScale);
    vec3 cp = texture2D(uTex, clamp(uv + off, vec2(0.0), vec2(1.0))).rgb;
    vec3 cm = texture2D(uTex, clamp(uv - off, vec2(0.0), vec2(1.0))).rgb;
    vec3 dp = cp - c0;
    vec3 dm = cm - c0;
    float wp = ws * exp(-dot(dp, dp) * invSr2);
    float wm = ws * exp(-dot(dm, dm) * invSr2);
    acc += cp * wp + cm * wm;
    wsum += wp + wm;
  }
  gl_FragColor = vec4(acc / wsum, 1.0);
}`;

  // 1/4 해상도 다운샘플 + 하이라이트 브라이트 패스
  const FRAG_BRIGHT = FRAG_HEAD + `
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uFlipX;
void main() {
  vec2 uv = vec2(uFlipX > 0.5 ? 1.0 - vUv.x : vUv.x, vUv.y);
  vec3 c = vec3(0.0);
  c += texture2D(uTex, uv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(uTex, uv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture2D(uTex, uv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture2D(uTex, uv + uTexel * vec2( 1.0,  1.0)).rgb;
  c *= 0.25;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  float hi = smoothstep(0.42, 0.98, lum);
  vec3 h = c * (0.35 + 0.65 * hi);
  gl_FragColor = vec4(h, 1.0);
}`;

  // 1/4 해상도 가우시안 블러 (분리형)
  const FRAG_BLUR = FRAG_HEAD + `
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
void main() {
  vec3 c = texture2D(uTex, vUv).rgb * 0.227027;
  c += (texture2D(uTex, vUv + uDir * 1.3846).rgb + texture2D(uTex, vUv - uDir * 1.3846).rgb) * 0.316216;
  c += (texture2D(uTex, vUv + uDir * 3.2308).rgb + texture2D(uTex, vUv - uDir * 3.2308).rgb) * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}`;

  // 최종 합성: 피부 마스크 보정 + 글로우 + 선명도 + 수동 보정 + 필터 등급
  const FRAG_MAIN = FRAG_HEAD + `
varying vec2 vUv;
uniform sampler2D uSrc;
uniform sampler2D uSmooth;
uniform sampler2D uBlur;
uniform float uMirror;
uniform float uCompare;
uniform float uSmoothAmt;
uniform float uToneUp;
uniform float uBright;
uniform float uWarmth;
uniform float uContrast;
uniform float uSharpAmt;
uniform float uGlowAmt;
uniform float uFSat;
uniform float uFContrast;
uniform float uFBright;
uniform float uFGamma;
uniform float uFMono;
uniform float uFFade;
uniform float uFGrain;
uniform float uFVig;
uniform vec3 uFLift;
uniform vec3 uFGain;

void main() {
  vec2 suv = vec2(uMirror > 0.5 ? 1.0 - vUv.x : vUv.x, vUv.y);
  vec3 base = texture2D(uSrc, suv).rgb;
  if (uCompare > 0.5) {
    gl_FragColor = vec4(base, 1.0);
    return;
  }
  vec3 sm = texture2D(uSmooth, vUv).rgb;
  vec3 bl = texture2D(uBlur, vUv).rgb;

  // 피부 영역 소프트 마스크 (YCbCr 계열 휴리스틱)
  float y = dot(base, vec3(0.299, 0.587, 0.114));
  float cb = base.b - y;
  float cr = base.r - y;
  float mCb = smoothstep(-0.34, -0.24, cb) * (1.0 - smoothstep(-0.02, 0.06, cb));
  float mCr = smoothstep(0.005, 0.055, cr) * (1.0 - smoothstep(0.24, 0.34, cr));
  float skin = mCb * mCr * smoothstep(0.10, 0.28, y);

  // 윤곽 보호: base와 smooth의 차이가 큰 곳(눈·눈썹·입술 경계)은 덜 섞음
  float diff = length(base - sm);
  float edgeKeep = 1.0 - smoothstep(0.10, 0.30, diff);
  float amt = uSmoothAmt * mix(0.28, 1.0, skin) * mix(0.30, 1.0, edgeKeep);
  vec3 col = mix(base, sm, clamp(amt, 0.0, 1.0));

  // 선명도: base - smooth 디테일 성분(윤곽선)을 되살림
  vec3 detail = clamp(base - sm, vec3(-0.16), vec3(0.16));
  col += detail * (uSharpAmt * 1.7) * (1.0 - 0.55 * skin);

  // 은은한 글로우 (스크린 블렌드)
  if (uGlowAmt > 0.001) {
    vec3 g = clamp(bl * uGlowAmt, 0.0, 1.0);
    col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - g * 0.9);
  }

  // 밝기 (노출 정규화)
  col *= exp2(uBright * 0.85);

  // 톤업·화사함 (화사하게 올리고 노란기 살짝 정리)
  if (uToneUp > 0.001) {
    float t = uToneUp;
    vec3 c = clamp(col, 0.0, 1.0);
    col += t * 0.16 * (1.0 - c) * vec3(1.0, 0.985, 0.95);
    col.b += t * 0.018 * (1.0 - clamp(col.b, 0.0, 1.0));
    col.r += t * 0.010 * (1.0 - clamp(col.r, 0.0, 1.0));
  }

  // 따뜻함 (색온도)
  col *= vec3(1.0 + 0.14 * uWarmth, 1.0 + 0.035 * uWarmth, 1.0 - 0.14 * uWarmth);

  // 대비
  col = (col - 0.5) * (1.0 + 0.75 * uContrast) + 0.5;

  // ── 필터 등급 ──
  col = clamp(col, 0.0, 1.0);
  col = col * (1.0 - 0.12 * uFFade) + uFLift + 0.045 * uFFade;
  col *= uFGain;
  col = pow(max(col, vec3(0.0001)), vec3(uFGamma));
  col = (col - 0.5) * (1.0 + uFContrast) + 0.5 + uFBright;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, uFSat);
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), uFMono);

  if (uFVig > 0.001) {
    vec2 q = vUv - 0.5;
    col *= 1.0 - uFVig * smoothstep(0.18, 1.0, dot(q, q) * 2.4);
  }
  if (uFGrain > 0.001) {
    vec2 cell = floor(vUv * vec2(1280.0, 960.0));
    float n = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    col += n * uFGrain * 0.07;
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  class GLBeautyRenderer {
    constructor(canvas, opts = {}) {
      this.kind = 'webgl';
      this.isWebGL = true;
      this.canvas = canvas;
      const attrs = {
        alpha: false, antialias: false, depth: false, stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: !!opts.preserveDrawingBuffer,
        powerPreference: 'high-performance',
      };
      const gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
      if (!gl) throw new Error('webgl unavailable');
      this.gl = gl;

      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      this.gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER) || '');
      this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
      this.w = 0; this.h = 0; this.qw = 0; this.qh = 0;

      // 셰이더 프로그램
      this.pBi = this._program(VERT_SRC, FRAG_BILATERAL);
      this.uBi = this._uniforms(this.pBi, ['uTex', 'uStep', 'uStepScale', 'uSigmaS', 'uSigmaR', 'uFlipX', 'uTaps']);
      this.pBright = this._program(VERT_SRC, FRAG_BRIGHT);
      this.uBright = this._uniforms(this.pBright, ['uTex', 'uTexel', 'uFlipX']);
      this.pBlur = this._program(VERT_SRC, FRAG_BLUR);
      this.uBlur = this._uniforms(this.pBlur, ['uTex', 'uDir']);
      this.pMain = this._program(VERT_SRC, FRAG_MAIN);
      this.uMain = this._uniforms(this.pMain, [
        'uSrc', 'uSmooth', 'uBlur', 'uMirror', 'uCompare', 'uSmoothAmt', 'uToneUp', 'uBright', 'uWarmth',
        'uContrast', 'uSharpAmt', 'uGlowAmt', 'uFSat', 'uFContrast', 'uFBright', 'uFGamma', 'uFMono',
        'uFFade', 'uFGrain', 'uFVig', 'uFLift', 'uFGain',
      ]);

      // 풀스크린 쿼드
      this.vbuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      // 원본 텍스처
      this.srcTex = this._tex();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

      this.fH = null; this.fS = null; this.fQ = null; this.fQ2 = null;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 1);
    }

    _tex() {
      const gl = this.gl;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    }

    _shader(type, src) {
      const gl = this.gl;
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error('shader compile failed: ' + log);
      }
      return sh;
    }

    _program(vs, fs) {
      const gl = this.gl;
      const p = gl.createProgram();
      gl.attachShader(p, this._shader(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, this._shader(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(p, 0, 'aPos');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error('program link failed: ' + gl.getProgramInfoLog(p));
      }
      return p;
    }

    _uniforms(p, names) {
      const out = {};
      for (const n of names) out[n] = this.gl.getUniformLocation(p, n);
      return out;
    }

    _target(w, h) {
      const gl = this.gl;
      const tex = this._tex();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('framebuffer incomplete');
      }
      return { tex, fbo, w, h };
    }

    _freeTarget(t) {
      if (!t) return;
      this.gl.deleteFramebuffer(t.fbo);
      this.gl.deleteTexture(t.tex);
    }

    ensureSize(w, h) {
      if (this.w === w && this.h === h && this.fH) return;
      this._freeTarget(this.fH); this._freeTarget(this.fS); this._freeTarget(this.fQ); this._freeTarget(this.fQ2);
      this.w = w; this.h = h;
      this.fH = this._target(w, h);
      this.fS = this._target(w, h);
      this.qw = Math.max(8, Math.round(w / 4));
      this.qh = Math.max(8, Math.round(h / 4));
      this.fQ = this._target(this.qw, this.qh);
      this.fQ2 = this._target(this.qw, this.qh);
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    }

    _bindTarget(t) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.w, t.h);
    }

    _drawQuad() {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    render(source, w, h, look, opts = {}) {
      const gl = this.gl;
      w = Math.max(2, Math.round(w));
      h = Math.max(2, Math.round(h));
      this.ensureSize(w, h);
      if (this.canvas.width !== w) this.canvas.width = w;
      if (this.canvas.height !== h) this.canvas.height = h;

      // 소스 텍스처 업로드 (상하 반전 저장 → v=0이 아래쪽)
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      } catch (e) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        return;
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

      const iterations = opts.iterations || 1;
      const mirror = look.mirror ? 1 : 0;
      const f = look.f;
      const needSmooth = !look.compare && (look.smooth > 0.0005 || look.sharp > 0.0005);
      const needGlow = !look.compare && look.glow > 0.0005;

      // 1) 쌍방향(에지 보존) 스무딩 — 분리형 H/V
      if (needSmooth) {
        gl.useProgram(this.pBi);
        const ub = this.uBi;
        gl.uniform1i(ub.uTex, 0);
        gl.uniform1f(ub.uSigmaS, 4.0);
        gl.uniform1f(ub.uSigmaR, 0.085);
        gl.uniform1f(ub.uTaps, 7.0);
        gl.uniform1f(ub.uStepScale, clamp(Math.max(w, h) / 720, 1.0, 3.0));
        for (let it = 0; it < iterations; it++) {
          const first = it === 0;
          this._bindTarget(this.fH);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, first ? this.srcTex : this.fS.tex);
          gl.uniform1f(ub.uFlipX, first ? mirror : 0);
          gl.uniform2f(ub.uStep, 1 / w, 0);
          this._drawQuad();

          this._bindTarget(this.fS);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.fH.tex);
          gl.uniform1f(ub.uFlipX, 0);
          gl.uniform2f(ub.uStep, 0, 1 / h);
          this._drawQuad();
        }
      }

      // 2) 글로우용 1/4 해상도 브라이트 + 블러
      if (needGlow) {
        gl.useProgram(this.pBright);
        this._bindTarget(this.fQ);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
        gl.uniform1i(this.uBright.uTex, 0);
        gl.uniform2f(this.uBright.uTexel, 1 / w, 1 / h);
        gl.uniform1f(this.uBright.uFlipX, mirror);
        this._drawQuad();

        gl.useProgram(this.pBlur);
        gl.uniform1i(this.uBlur.uTex, 0);
        this._bindTarget(this.fQ2);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.fQ.tex);
        gl.uniform2f(this.uBlur.uDir, 1.4 / this.qw, 0);
        this._drawQuad();

        this._bindTarget(this.fQ);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.fQ2.tex);
        gl.uniform2f(this.uBlur.uDir, 0, 1.4 / this.qh);
        this._drawQuad();
      }

      // 3) 최종 합성 → 화면
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.pMain);
      const u = this.uMain;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.srcTex); gl.uniform1i(u.uSrc, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.fS.tex); gl.uniform1i(u.uSmooth, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.fQ.tex); gl.uniform1i(u.uBlur, 2);
      gl.uniform1f(u.uMirror, mirror);
      gl.uniform1f(u.uCompare, look.compare ? 1 : 0);
      gl.uniform1f(u.uSmoothAmt, look.smooth);
      gl.uniform1f(u.uToneUp, look.tone);
      gl.uniform1f(u.uBright, look.bright);
      gl.uniform1f(u.uWarmth, look.warm);
      gl.uniform1f(u.uContrast, look.contrast);
      gl.uniform1f(u.uSharpAmt, look.sharp);
      gl.uniform1f(u.uGlowAmt, look.glow);
      gl.uniform1f(u.uFSat, f.sat);
      gl.uniform1f(u.uFContrast, f.contrast);
      gl.uniform1f(u.uFBright, f.bright);
      gl.uniform1f(u.uFGamma, f.gamma);
      gl.uniform1f(u.uFMono, f.mono);
      gl.uniform1f(u.uFFade, f.fade);
      gl.uniform1f(u.uFGrain, f.grain);
      gl.uniform1f(u.uFVig, f.vig);
      gl.uniform3f(u.uFLift, f.lift[0], f.lift[1], f.lift[2]);
      gl.uniform3f(u.uFGain, f.gain[0], f.gain[1], f.gain[2]);
      this._drawQuad();
      gl.activeTexture(gl.TEXTURE0);
    }
  }

  /* ───────────────────────── Canvas 2D 폴백 렌더러 ───────────────────────── */
  class Canvas2DRenderer {
    constructor(canvas) {
      this.kind = '2d';
      this.isWebGL = false;
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.gpu = 'canvas2d';
      this.maxTextureSize = 4096;
    }

    render(source, w, h, look, opts = {}) {
      w = Math.max(2, Math.round(w));
      h = Math.max(2, Math.round(h));
      if (this.canvas.width !== w) this.canvas.width = w;
      if (this.canvas.height !== h) this.canvas.height = h;
      const ctx = this.ctx;
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.filter = 'none';

      const drawSource = (filter) => {
        ctx.save();
        if (look.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
        if (filter) ctx.filter = filter;
        try { ctx.drawImage(source, 0, 0, w, h); } catch (e) { /* ignore */ }
        ctx.restore();
      };

      if (look.compare) {
        drawSource('none');
        ctx.restore();
        return;
      }

      const f = look.f;
      const brightFactor = Math.pow(2, look.bright * 0.85) * (1 + look.tone * 0.10 + f.bright) * (1 + f.fade * 0.04);
      const contrastPct = Math.max(0.05, (1 + look.contrast * 0.75) * (1 + f.contrast));
      const satPct = Math.max(0, f.sat * (1 - f.mono));
      const gray = clamp(f.mono, 0, 1);
      let filt = 'brightness(' + brightFactor.toFixed(3) + ') contrast(' + contrastPct.toFixed(3) + ') saturate(' + satPct.toFixed(3) + ')';
      if (gray > 0.001) filt += ' grayscale(' + gray.toFixed(3) + ')';
      if (Math.abs(look.warm) > 0.001) filt += ' sepia(' + Math.min(1, Math.abs(look.warm) * 0.28).toFixed(3) + ') hue-rotate(' + (-look.warm * 14).toFixed(1) + 'deg)';

      // 기본(디테일 유지) 드로우
      drawSource(filt);

      // 스무딩: 블러본을 반투명 합성
      const blurPx = Math.max(0.1, look.smooth * 3.4 * (w / 720));
      if (look.smooth > 0.001) {
        ctx.save();
        ctx.globalAlpha = look.smooth * 0.72;
        drawSource(filt + ' blur(' + blurPx.toFixed(2) + 'px)');
        ctx.restore();
        ctx.globalAlpha = 1;
      }
      // 선명도: 대비 높인 원본을 약하게 겹침(screen 대신 source-over 낮은 알파)
      if (look.sharp > 0.001) {
        ctx.save();
        ctx.globalAlpha = look.sharp * 0.35;
        ctx.globalCompositeOperation = 'overlay';
        drawSource(filt + ' contrast(' + (1 + look.sharp * 0.5).toFixed(2) + ')');
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      // 글로우
      if (look.glow > 0.001) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = look.glow * 0.5;
        drawSource('blur(' + Math.max(6, w * 0.016).toFixed(1) + 'px) brightness(1.28)');
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      // 톤업
      if (look.tone > 0.001) {
        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        ctx.globalAlpha = look.tone * 0.55;
        ctx.fillStyle = '#fff6f1';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      // 비네트
      if (f.vig > 0.001) {
        const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.78);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,' + (f.vig * 0.6).toFixed(3) + ')');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }
  }

  function createRenderer(canvas, opts) {
    try {
      return new GLBeautyRenderer(canvas, opts);
    } catch (e) {
      console.warn('[beautycam] WebGL 사용 불가 → Canvas 2D 폴백:', e && e.message);
      return new Canvas2DRenderer(canvas);
    }
  }

  /* ───────────────────────── DOM ───────────────────────── */
  const viewCanvas = $('#viewCanvas');
  const resultCanvas = $('#resultCanvas');
  const resultCtx = resultCanvas.getContext('2d');
  const videoEl = $('#camVideo');
  const gridOverlay = $('#gridOverlay');
  const flashEl = $('#flash');
  const compareBadge = $('#compareBadge');
  const photoChip = $('#photoChip');
  const countdownEl = $('#countdown');
  const countdownNum = $('#countdownNum');
  const stageMsg = $('#stageMsg');
  const msgTitle = $('#msgTitle');
  const msgSub = $('#msgSub');
  const msgRetryBtn = $('#msgRetryBtn');
  const msgAlbumBtn = $('#msgAlbumBtn');
  const resultModal = $('#resultModal');
  const helpModal = $('#helpModal');
  const closeResultBtn = $('#closeResult');
  const closeHelpBtn = $('#closeHelp');
  const retakeBtn = $('#retakeBtn');
  const saveBtn = $('#saveBtn');
  const downloadBtn = $('#downloadBtn');
  const toastEl = $('#toast');
  const errorToastEl = $('#errorToast');
  const fileInput = $('#fileInput');
  const shutterBtn = $('#shutterBtn');
  const btnCompare = $('#btnCompare');
  const btnMirror = $('#btnMirror');
  const btnGrid = $('#btnGrid');
  const btnFlip = $('#btnFlip');
  const btnHelp = $('#btnHelp');
  const btnAlbum = $('#btnAlbum');
  const btnBackCam = $('#btnBackCam');
  const filterChipsEl = $('#filterChips');
  const presetStrengthEl = $('#presetStrength');
  const resetBtn = $('#resetBtn');
  const timerSeg = $('#timerSeg');
  const tgGrid = $('#tgGrid');
  const tgMirror = $('#tgMirror');
  const tgFlip = $('#tgFlip');
  const tgAlbum = $('#tgAlbum');
  const dockEl = $('#dock');
  const panelBodyEl = $('#panelBody');
  const btnSheet = $('#btnSheet');
  const fitSeg = $('#fitSeg');

  loadSettings();

  const rendererA = createRenderer(viewCanvas, { preserveDrawingBuffer: false });
  const exportCanvas = document.createElement('canvas');
  const rendererB = createRenderer(exportCanvas, { preserveDrawingBuffer: true });

  const IS_SOFTWARE = /swiftshader|llvmpipe|software|basic render/i.test(String(rendererA.gpu || ''));
  const PV_OVERRIDE = (() => {
    try {
      const v = parseInt(new URLSearchParams(location.search).get('pv') || '', 10);
      return isFinite(v) && v >= 240 && v <= 1080 ? v : 0;
    } catch (e) { return 0; }
  })();
  let previewLong = PV_OVERRIDE || (IS_SOFTWARE ? 480 : ((window.devicePixelRatio || 1) >= 2 ? 960 : 720));
  const PHOTO_PREVIEW_LONG = 960;

  /* ───────────────────────── 보정값 → 셰이더 파라미터 ───────────────────────── */
  let resultMirror = false;

  function buildLook(mirrorOverride) {
    const a = state.adj;
    const preset = PRESETS.find((p) => p.id === state.presetId) || PRESETS[0];
    const f = blendFilter(preset.p, state.presetStrength / 100);
    const mirror = mirrorOverride !== undefined ? !!mirrorOverride : (state.mode === 'camera' && state.mirror);
    return {
      compare: !!state.compare,
      mirror,
      smooth: clamp(a.smooth / 100, 0, 1),
      tone: clamp(a.tone / 100, 0, 1),
      bright: clamp(a.bright / 50, -1, 1),
      warm: clamp(a.warm / 50, -1, 1),
      contrast: clamp(a.contrast / 50, -1, 1),
      sharp: clamp(a.sharp / 50, 0, 1),
      glow: clamp(a.glow / 100, 0, 1),
      f,
    };
  }

  /* ───────────────────────── 미리보기 렌더 ───────────────────────── */
  let photoRaw = null;       // 앨범 사진(정규화 캔버스)
  let resultRaw = null;      // 촬영 원본(보정 전, 고해상도)
  let photoRaf = 0, resultRaf = 0;

  function previewDims() {
    if (state.mode === 'photo' && photoRaw) {
      const sw = photoRaw.width, sh = photoRaw.height;
      const s = Math.min(1, PHOTO_PREVIEW_LONG / Math.max(sw, sh));
      return { w: Math.max(2, Math.round(sw * s)), h: Math.max(2, Math.round(sh * s)) };
    }
    const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
    if (!vw || !vh) return null;
    const s = previewLong / Math.max(vw, vh);
    return { w: Math.max(2, Math.round(vw * s)), h: Math.max(2, Math.round(vh * s)) };
  }

  function renderPhotoPreview() {
    if (state.mode !== 'photo' || !photoRaw) return;
    const d = previewDims();
    if (!d) return;
    rendererA.render(photoRaw, d.w, d.h, buildLook(false), { iterations: 1 });
  }

  function renderResultPreview() {
    if (!resultRaw) return;
    const sw = resultRaw.width, sh = resultRaw.height;
    const s = Math.min(1, 1080 / Math.max(sw, sh));
    const w = Math.max(2, Math.round(sw * s)), h = Math.max(2, Math.round(sh * s));
    const look = buildLook(resultMirror);
    look.compare = false;
    rendererB.render(resultRaw, w, h, look, { iterations: 1 });
    resultCanvas.width = rendererB.canvas.width;
    resultCanvas.height = rendererB.canvas.height;
    resultCtx.drawImage(rendererB.canvas, 0, 0);
  }

  function schedulePhotoPreview() {
    if (photoRaf) return;
    photoRaf = requestAnimationFrame(() => { photoRaf = 0; renderPhotoPreview(); });
  }
  function scheduleResultPreview() {
    if (resultRaf) return;
    resultRaf = requestAnimationFrame(() => { resultRaf = 0; if (state.resultOpen) renderResultPreview(); });
  }

  function onLookChanged() {
    if (state.resultOpen) scheduleResultPreview();
    else if (state.mode === 'photo') schedulePhotoPreview();
    saveSettings();
  }

  function renderNow() {
    if (state.resultOpen) { renderResultPreview(); return true; }
    if (state.mode === 'photo' && photoRaw) { renderPhotoPreview(); return true; }
    if (state.mode === 'camera' && state.cameraReady && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
      const d = previewDims();
      if (d) { rendererA.render(videoEl, d.w, d.h, buildLook(), { iterations: 1 }); return true; }
    }
    return false;
  }

  /* ───────────────────────── UI 동기화 ───────────────────────── */
  const SLIDERS = [
    { id: 'sldSmooth', out: 'outSmooth', key: 'smooth', min: 0, max: 100 },
    { id: 'sldTone', out: 'outTone', key: 'tone', min: 0, max: 100 },
    { id: 'sldBright', out: 'outBright', key: 'bright', min: -50, max: 50 },
    { id: 'sldWarm', out: 'outWarm', key: 'warm', min: -50, max: 50 },
    { id: 'sldContrast', out: 'outContrast', key: 'contrast', min: -50, max: 50 },
    { id: 'sldSharp', out: 'outSharp', key: 'sharp', min: 0, max: 50 },
    { id: 'sldGlow', out: 'outGlow', key: 'glow', min: 0, max: 100 },
  ];
  const TWEAKS = [
    { id: 'twSmooth', out: 'twSmoothOut', kind: 'adj', key: 'smooth', min: 0, max: 100 },
    { id: 'twTone', out: 'twToneOut', kind: 'adj', key: 'tone', min: 0, max: 100 },
    { id: 'twBright', out: 'twBrightOut', kind: 'adj', key: 'bright', min: -50, max: 50 },
    { id: 'twStrength', out: 'twStrengthOut', kind: 'strength', key: 'presetStrength', min: 0, max: 100 },
  ];

  function paintRange(el, out, value, min, max) {
    el.value = String(value);
    const pct = ((value - min) / (max - min)) * 100;
    el.style.setProperty('--fill', pct.toFixed(1) + '%');
    if (out) out.textContent = String(Math.round(value));
  }

  function buildChips() {
    filterChipsEl.innerHTML = '';
    PRESETS.forEach((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (p.id === state.presetId ? ' active' : '');
      b.dataset.preset = p.id;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', p.id === state.presetId ? 'true' : 'false');
      const dot = document.createElement('span');
      dot.className = 'chip-dot';
      dot.style.background = p.dot;
      const nm = document.createElement('span');
      nm.className = 'chip-name';
      nm.textContent = p.name;
      b.appendChild(dot);
      b.appendChild(nm);
      b.addEventListener('click', () => selectPreset(p.id));
      filterChipsEl.appendChild(b);
    });
  }

  function syncUI() {
    // 칩
    $$('#filterChips .chip').forEach((c) => {
      const on = c.dataset.preset === state.presetId;
      c.classList.toggle('active', on);
      c.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    // 보정 슬라이더
    for (const s of SLIDERS) {
      paintRange($('#' + s.id), $('#' + s.out), state.adj[s.key], s.min, s.max);
    }
    // 필터 강도
    paintRange(presetStrengthEl, $('#presetStrengthOut'), state.presetStrength, 0, 100);
    // 미세 보정 슬라이더
    for (const t of TWEAKS) {
      const v = t.kind === 'adj' ? state.adj[t.key] : state.presetStrength;
      paintRange($('#' + t.id), $('#' + t.out), v, t.min, t.max);
    }
    // 토글들
    btnMirror.classList.toggle('active', state.mirror);
    btnMirror.setAttribute('aria-pressed', state.mirror ? 'true' : 'false');
    tgMirror.classList.toggle('active', state.mirror);
    tgMirror.setAttribute('aria-pressed', state.mirror ? 'true' : 'false');
    btnGrid.classList.toggle('active', state.grid);
    btnGrid.setAttribute('aria-pressed', state.grid ? 'true' : 'false');
    tgGrid.classList.toggle('active', state.grid);
    tgGrid.setAttribute('aria-pressed', state.grid ? 'true' : 'false');
    gridOverlay.classList.toggle('on', state.grid);
    // 타이머
    $$('#timerSeg button').forEach((b) => {
      const on = Number(b.dataset.timer) === state.timer;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    // 모드 표시
    photoChip.hidden = state.mode !== 'photo';
    shutterBtn.classList.toggle('mode-save', state.mode === 'photo');
    shutterBtn.setAttribute('aria-label', state.mode === 'photo' ? '보정한 사진 완성' : '촬영');
    // 화면 맞춤(사진 모드): 기본 꽉 채우기(cover), 전체 맞춤이면 contain
    const contain = state.mode === 'photo' && state.fit === 'contain';
    viewCanvas.classList.toggle('fit-contain', contain);
    fitSeg.hidden = state.mode !== 'photo';
    $$('#fitSeg button').forEach((b) => {
      const on = b.dataset.fit === state.fit;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  /* ───────────────────────── 조정 액션 ───────────────────────── */
  function selectPreset(id) {
    if (!PRESETS.some((p) => p.id === id)) return;
    state.presetId = id;
    syncUI();
    onLookChanged();
  }

  function setAdj(key, value) {
    if (!(key in state.adj)) return;
    state.adj[key] = Math.round(clamp(value, -50, 100));
    syncUI();
    onLookChanged();
  }

  function setStrength(v) {
    state.presetStrength = Math.round(clamp(v, 0, 100));
    syncUI();
    onLookChanged();
  }

  function resetAll() {
    state.adj = Object.assign({}, { smooth: 0, tone: 0, bright: 0, warm: 0, contrast: 0, sharp: 0, glow: 0 });
    state.presetId = 'orig';
    syncUI();
    onLookChanged();
  }

  function setMirror(on) {
    state.mirror = !!on;
    syncUI();
    onLookChanged();
  }

  function setGrid(on) {
    state.grid = !!on;
    syncUI();
    saveSettings();
  }

  function setTimer(sec) {
    state.timer = sec;
    if (countdownTimer && sec === 0) cancelCountdown();
    syncUI();
  }

  function switchTab(name, opts) {
    state.tab = name;
    $$('#tabs .tab').forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#panelBody .pane').forEach((p) => p.classList.toggle('active', p.id === 'pane-' + name));
    if (opts && opts.open) setSheet(true);
  }

  /* 하단 패널 접기/펼치기 (접힘: 슬림 탭 바만 → 뷰파인더가 화면 대부분을 차지) */
  function setSheet(open) {
    state.sheetOpen = !!open;
    panelBodyEl.hidden = !state.sheetOpen;
    dockEl.classList.toggle('open', state.sheetOpen);
    btnSheet.setAttribute('aria-expanded', state.sheetOpen ? 'true' : 'false');
    btnSheet.setAttribute('aria-label', state.sheetOpen ? '보정 패널 접기' : '보정 패널 펼치기');
  }

  /* 앨범 사진 화면 맞춤 토글 (저장은 항상 원본 고해상도 그대로) */
  function setFit(mode) {
    state.fit = mode === 'contain' ? 'contain' : 'cover';
    syncUI();
  }

  /* ───────────────────────── 토스트 ───────────────────────── */
  let toastTimer = 0, errToastTimer = 0;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms || 3200);
  }
  function globalToast(msg, ms) {
    errorToastEl.textContent = msg;
    errorToastEl.hidden = false;
    clearTimeout(errToastTimer);
    errToastTimer = setTimeout(() => { errorToastEl.hidden = true; }, ms || 2800);
  }

  /* ───────────────────────── 카메라 ───────────────────────── */
  let stream = null;
  let rafId = 0;
  let lastFrameT = 0;
  let slowAcc = 0, slowN = 0;
  let streamGen = 0;

  function stopCamera() {
    streamGen++;
    if (stream) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
    }
    stream = null;
    try { videoEl.srcObject = null; } catch (e) { /* ignore */ }
    state.cameraReady = false;
  }

  function showStageMsg(title, sub, showRetry) {
    msgTitle.textContent = title;
    msgSub.textContent = sub;
    msgRetryBtn.hidden = !showRetry;
    stageMsg.hidden = false;
  }
  function hideStageMsg() { stageMsg.hidden = true; }

  function cameraFail(err) {
    const name = err && err.name ? String(err.name) : '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
      showStageMsg('카메라 권한이 막혀 있어요',
        '아이폰은 설정 › Safari › 카메라에서 허용하거나, 앨범 사진을 불러와 같은 보정을 그대로 쓸 수 있어요.', false);
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
      showStageMsg('카메라를 찾을 수 없어요', '앨범 사진을 불러와 보정해 보세요. 같은 필터와 보정을 그대로 쓸 수 있어요.', false);
    } else if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
      showStageMsg('카메라를 열지 못했어요', '다른 앱이 카메라를 쓰고 있다면 잠시 뒤 다시 시도해 주세요. 앨범 사진도 괜찮아요.', true);
    } else if (name === 'unsupported') {
      showStageMsg('이 화면에서는 카메라를 열 수 없어요', '앨범 사진을 불러와 같은 보정·비교·저장을 그대로 쓸 수 있어요.', false);
    } else {
      showStageMsg('카메라를 열 수 없어요', '앨범 사진을 불러와 보정해 보세요. 같은 필터와 보정을 그대로 쓸 수 있어요.', true);
    }
  }

  async function startCamera(facing) {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      cameraFail({ name: 'unsupported' });
      return false;
    }
    stopCamera();
    hideStageMsg();
    const gen = streamGen;
    let s = null, err = null;
    const tries = [
      { audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } },
      { audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } },
      { audio: false, video: { facingMode: { ideal: facing } } },
      { audio: false, video: true },
    ];
    for (const c of tries) {
      try { s = await navigator.mediaDevices.getUserMedia(c); break; } catch (e) {
        err = e;
        const n = e && e.name;
        if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError' || n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'NotReadableError') break;
      }
    }
    if (gen !== streamGen) { // 그 사이 다른 요청이 끼어듦
      if (s) { try { s.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ } }
      return false;
    }
    if (!s) {
      cameraFail(err || {});
      return false;
    }
    stream = s;
    try {
      videoEl.srcObject = s;
      videoEl.setAttribute('playsinline', '');
      videoEl.muted = true;
      await videoEl.play();
    } catch (e) { /* autoplay policy etc. */ }
    // 메타데이터 대기
    const t0 = performance.now();
    while (!(videoEl.videoWidth > 0) && performance.now() - t0 < 4000) {
      await new Promise((r) => setTimeout(r, 60));
    }
    if (gen !== streamGen) return false;
    if (!(videoEl.videoWidth > 0)) {
      cameraFail(new Error('novideo'));
      return false;
    }
    state.mode = 'camera';
    state.facing = facing;
    state.cameraReady = true;
    photoRaw = null;
    syncUI();
    hideStageMsg();
    return true;
  }

  async function onFlip() {
    const next = state.facing === 'user' ? 'environment' : 'user';
    const ok = await startCamera(next);
    if (ok) {
      setMirror(next === 'user');
      globalToast(next === 'user' ? '전면 카메라' : '후면 카메라', 1200);
    }
  }

  /* ───────────────────────── 렌더 루프 ───────────────────────── */
  function loop(t) {
    rafId = requestAnimationFrame(loop);
    if (state.mode !== 'camera' || !state.cameraReady || !stream || state.resultOpen) { lastFrameT = 0; return; }
    if (videoEl.readyState < 2) return;
    const d = previewDims();
    if (!d) return;
    rendererA.render(videoEl, d.w, d.h, buildLook(), { iterations: 1 });
    // 적응형 화질: 프레임이 오래 걸리면 미리보기 해상도를 낮춤
    if (lastFrameT) {
      const dt = t - lastFrameT;
      if (dt > 0 && dt < 500) { slowAcc += dt; slowN++; }
      if (slowN >= 30) {
        const avg = slowAcc / slowN;
        slowAcc = 0; slowN = 0;
        if (avg > 34 && previewLong > 420) {
          previewLong = Math.max(420, Math.floor(previewLong * 0.8));
        }
      }
    }
    lastFrameT = t;
  }

  /* ───────────────────────── 타이머 & 촬영 ───────────────────────── */
  let countdownTimer = 0, countdownLeft = 0;
  let captureBusy = false;

  function triggerFlash() {
    flashEl.classList.remove('fire');
    void flashEl.offsetWidth;
    flashEl.classList.add('fire');
  }

  function startCountdown(sec) {
    cancelCountdown();
    countdownLeft = sec;
    countdownEl.hidden = false;
    for (const b of $$('#timerSeg button')) if (Number(b.dataset.timer) === state.timer) b.classList.add('active');
    const paint = () => {
      countdownNum.textContent = String(countdownLeft);
      countdownEl.classList.remove('pop');
      void countdownEl.offsetWidth;
      countdownEl.classList.add('pop');
    };
    paint();
    countdownTimer = setInterval(() => {
      countdownLeft -= 1;
      if (countdownLeft <= 0) {
        clearInterval(countdownTimer);
        countdownTimer = 0;
        countdownEl.hidden = true;
        doCapture();
      } else {
        paint();
      }
    }, 1000);
  }

  function cancelCountdown() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = 0; }
    countdownEl.hidden = true;
  }

  function doCapture() {
    if (captureBusy || state.resultOpen) return;
    if (state.mode === 'camera') {
      if (!state.cameraReady || !stream || !videoEl.videoWidth) return;
      captureBusy = true;
      const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
      const raw = document.createElement('canvas');
      raw.width = vw; raw.height = vh;
      raw.getContext('2d').drawImage(videoEl, 0, 0, vw, vh);
      triggerFlash();
      const mirrorAtCapture = state.mirror;
      setTimeout(() => {
        captureBusy = false;
        openResult(raw, mirrorAtCapture);
      }, 150);
    } else if (state.mode === 'photo' && photoRaw) {
      openResult(photoRaw, false);
    }
  }

  function onShutter() {
    if (countdownTimer) { cancelCountdown(); return; }
    if (state.resultOpen) return;
    if (state.mode === 'photo') { doCapture(); return; }
    if (!state.cameraReady || !stream) { return; }
    if (state.timer > 0) startCountdown(state.timer);
    else doCapture();
  }

  /* ───────────────────────── 결과 모달 ───────────────────────── */
  function openResult(raw, mirror) {
    resultRaw = raw;
    resultMirror = !!mirror;
    state.resultOpen = true;
    state.compare = false;
    compareBadge.hidden = true;
    btnCompare.classList.remove('active');
    retakeBtn.textContent = state.mode === 'camera' ? '다시 찍기' : '돌아가기';
    syncUI();
    // 미세 보정 UI 동기화
    for (const t of TWEAKS) {
      const v = t.kind === 'adj' ? state.adj[t.key] : state.presetStrength;
      paintRange($('#' + t.id), $('#' + t.out), v, t.min, t.max);
    }
    resultModal.hidden = false;
    renderResultPreview();
  }

  function closeResult() {
    resultModal.hidden = true;
    state.resultOpen = false;
    resultRaw = null;
    toastEl.hidden = true;
    if (state.mode === 'photo' && photoRaw) {
      renderPhotoPreview();
    } else if (state.mode === 'camera') {
      lastFrameT = 0;
    }
  }

  function makeFilename() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return '뷰티캠_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.jpg';
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 6000);
  }

  async function renderResultBlob() {
    if (!resultRaw) throw new Error('no result');
    const sw = resultRaw.width, sh = resultRaw.height;
    const cap = Math.min(4096, rendererB.maxTextureSize || 4096);
    const s = Math.min(1, cap / Math.max(sw, sh));
    const w = Math.max(2, Math.round(sw * s)), h = Math.max(2, Math.round(sh * s));
    const look = buildLook(resultMirror);
    look.compare = false;
    rendererB.render(resultRaw, w, h, look, { iterations: 2 });
    return await new Promise((resolve, reject) => {
      try {
        rendererB.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.95);
      } catch (e) { reject(e); }
    });
  }

  let saving = false;
  function setSaving(on) {
    saving = on;
    saveBtn.disabled = on;
    downloadBtn.disabled = on;
    saveBtn.textContent = on ? '저장 준비 중…' : '저장하기';
  }

  async function onSave(mode) {
    if (saving || !resultRaw) return;
    setSaving(true);
    try {
      const blob = await renderResultBlob();
      const filename = makeFilename();
      if (mode === 'file') {
        downloadBlob(blob, filename);
        toast('파일로 저장했어요. 다운로드·파일 앱에서 확인하세요.');
        return;
      }
      let canShare = false;
      try {
        if (typeof navigator.canShare === 'function' && typeof File === 'function') {
          const f = new File([blob], filename, { type: 'image/jpeg' });
          canShare = !!navigator.canShare({ files: [f] });
        }
      } catch (e) { canShare = false; }
      if (canShare) {
        try {
          const f = new File([blob], filename, { type: 'image/jpeg' });
          await navigator.share({ files: [f], title: '뷰티캠 사진' });
          toast('공유 시트에서 "이미지 저장"을 고르면 사진 앱에 저장돼요.');
        } catch (err) {
          if (err && err.name === 'AbortError') { /* 취소 */ }
          else {
            downloadBlob(blob, filename);
            toast('파일로 저장했어요. 다운로드·파일 앱에서 확인하세요.');
          }
        }
      } else {
        downloadBlob(blob, filename);
        toast('사진을 저장했어요! 다운로드(파일 앱)에서 확인하세요.');
      }
    } catch (err) {
      console.warn('[beautycam] save failed', err);
      toast('저장에 실패했어요. 다시 한 번 눌러 주세요.');
    } finally {
      setSaving(false);
    }
  }

  /* ───────────────────────── 앨범 불러오기 ───────────────────────── */
  function pickFile() {
    try { fileInput.value = ''; } catch (e) { /* ignore */ }
    fileInput.click();
  }

  async function loadAlbumFile(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) {
      globalToast('이미지 파일을 골라 주세요.');
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error('image decode failed'));
        img.src = url;
      });
      const nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
      if (!nw || !nh) throw new Error('empty image');
      const maxDim = Math.min(4096, rendererA.maxTextureSize || 4096);
      const sc = Math.min(1, maxDim / Math.max(nw, nh));
      const cw = Math.max(2, Math.round(nw * sc)), ch = Math.max(2, Math.round(nh * sc));
      const raw = document.createElement('canvas');
      raw.width = cw; raw.height = ch;
      const rctx = raw.getContext('2d');
      rctx.fillStyle = '#000';
      rctx.fillRect(0, 0, cw, ch);
      rctx.drawImage(img, 0, 0, cw, ch);
      // 카메라 정지 후 사진 모드로
      cancelCountdown();
      stopCamera();
      hideStageMsg();
      photoRaw = raw;
      state.mode = 'photo';
      state.fit = 'cover';   // 새 사진은 기본 꽉 채우기
      state.compare = false;
      compareBadge.hidden = true;
      btnCompare.classList.remove('active');
      syncUI();
      renderPhotoPreview();
      globalToast('앨범 사진을 불러왔어요. 필터와 보정을 바로 적용해 보세요.', 2200);
    } catch (e) {
      console.warn('[beautycam] album load failed', e);
      globalToast('사진을 불러오지 못했어요. 다른 사진으로 다시 시도해 주세요.');
    } finally {
      try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
    }
  }

  async function backToCamera() {
    const ok = await startCamera(state.facing);
    if (!ok) { /* 안내 메시지는 startCamera에서 표시 */ }
  }

  /* ───────────────────────── 비교(꾹 누르기) ───────────────────────── */
  function setCompare(on) {
    if (state.compare === on) return;
    state.compare = !!on;
    compareBadge.hidden = !state.compare;
    btnCompare.classList.toggle('active', state.compare);
    if (state.mode === 'photo' && !state.resultOpen) schedulePhotoPreview();
  }

  /* ───────────────────────── 이벤트 바인딩 ───────────────────────── */
  function bindEvents() {
    $$('#tabs .tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab, { open: true })));
    btnSheet.addEventListener('click', () => setSheet(!state.sheetOpen));
    fitSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-fit]');
      if (b) setFit(b.dataset.fit);
    });

    filterChipsEl.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (chip) selectPreset(chip.dataset.preset);
    });

    presetStrengthEl.addEventListener('input', () => setStrength(Number(presetStrengthEl.value)));

    for (const s of SLIDERS) {
      const el = $('#' + s.id);
      el.addEventListener('input', () => setAdj(s.key, Number(el.value)));
    }
    for (const t of TWEAKS) {
      const el = $('#' + t.id);
      el.addEventListener('input', () => {
        const v = Number(el.value);
        if (t.kind === 'adj') setAdj(t.key, v); else setStrength(v);
        if (state.resultOpen) scheduleResultPreview();
      });
    }

    resetBtn.addEventListener('click', resetAll);

    // 타이머
    timerSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-timer]');
      if (b) setTimer(Number(b.dataset.timer));
    });

    tgGrid.addEventListener('click', () => setGrid(!state.grid));
    btnGrid.addEventListener('click', () => setGrid(!state.grid));
    tgMirror.addEventListener('click', () => setMirror(!state.mirror));
    btnMirror.addEventListener('click', () => setMirror(!state.mirror));
    tgFlip.addEventListener('click', onFlip);
    btnFlip.addEventListener('click', onFlip);
    tgAlbum.addEventListener('click', pickFile);
    btnAlbum.addEventListener('click', pickFile);
    msgAlbumBtn.addEventListener('click', pickFile);
    msgRetryBtn.addEventListener('click', () => startCamera(state.facing));
    btnBackCam.addEventListener('click', backToCamera);

    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      if (f) loadAlbumFile(f);
    });

    shutterBtn.addEventListener('click', onShutter);
    countdownEl.addEventListener('click', cancelCountdown);

    // 비교 버튼: 꾹 누르는 동안 원본
    btnCompare.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      setCompare(true);
      try { btnCompare.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    const endCompare = () => setCompare(false);
    btnCompare.addEventListener('pointerup', endCompare);
    btnCompare.addEventListener('pointercancel', endCompare);
    btnCompare.addEventListener('lostpointercapture', endCompare);
    btnCompare.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', endCompare);
    document.addEventListener('visibilitychange', () => { if (document.hidden) endCompare(); });

    // 결과 모달
    closeResultBtn.addEventListener('click', closeResult);
    retakeBtn.addEventListener('click', closeResult);
    saveBtn.addEventListener('click', () => onSave('share'));
    downloadBtn.addEventListener('click', () => onSave('file'));

    // 도움말
    btnHelp.addEventListener('click', () => { helpModal.hidden = false; });
    closeHelpBtn.addEventListener('click', () => { helpModal.hidden = true; });

    // 키보드: Esc로 모달 닫기
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!resultModal.hidden) closeResult();
        else if (!helpModal.hidden) helpModal.hidden = true;
      }
    });
  }

  /* ───────────────────────── 서비스워커 ───────────────────────── */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => { /* ignored */ });
    });
  }

  /* ───────────────────────── 디버그/검증 API ───────────────────────── */
  function snapshotDataURL() {
    const ok = renderNow();
    if (!ok) return null;
    return viewCanvas.toDataURL('image/png');
  }
  function resultDataURL() {
    if (!state.resultOpen) return null;
    renderResultPreview();
    return resultCanvas.toDataURL('image/png');
  }

  window.__beautycam = {
    get state() { return JSON.parse(JSON.stringify({
      mode: state.mode, facing: state.facing, mirror: state.mirror, grid: state.grid, timer: state.timer,
      presetId: state.presetId, presetStrength: state.presetStrength, adj: state.adj,
      compare: state.compare, tab: state.tab, sheetOpen: state.sheetOpen, fit: state.fit,
      cameraReady: state.cameraReady, resultOpen: state.resultOpen,
    })); },
    get isWebGL() { return !!rendererA.isWebGL; },
    get gpu() { return rendererA.gpu; },
    get previewLong() { return previewLong; },
    get previewSize() { return { w: viewCanvas.width, h: viewCanvas.height }; },
    get resultSize() { return { w: resultCanvas.width, h: resultCanvas.height }; },
    get videoInfo() { return { w: videoEl.videoWidth, h: videoEl.videoHeight, ready: videoEl.readyState, paused: videoEl.paused }; },
    snapshotDataURL,
    resultDataURL,
    renderNow,
    selectPreset, setAdj, setStrength, resetAll, setMirror, setGrid, setTimer, switchTab, setCompare,
    setSheet, setFit,
    openHelp() { helpModal.hidden = false; },
  };

  /* ───────────────────────── 시작 ───────────────────────── */
  async function init() {
    buildChips();
    syncUI();
    setSheet(false);
    bindEvents();
    registerSW();
    rafId = requestAnimationFrame(loop);
    await startCamera(state.facing);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

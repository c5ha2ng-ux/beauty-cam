/* 뷰티캠 — 실시간 보정 카메라 (100% 기기 내 처리, 서버 전송 없음) */
(() => {
  'use strict';

  /* ───────────────────────── 공통 유틸 ───────────────────────── */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

  /* 아이폰·아이패드 감지 — iOS에서는 a[download]가 iOS '미리보기' 파일 페이지를 띄우므로 절대 쓰지 않는다 */
  function isIOSDevice() {
    try {
      const ua = navigator.userAgent || '';
      if (/iPhone|iPad|iPod/i.test(ua)) return true;
      // iPadOS 13+ 데스크톱 UA(맥이지만 터치 지원)
      if (/MacIntel/i.test(navigator.platform || '') && (navigator.maxTouchPoints || 0) > 1) return true;
    } catch (e) { /* ignore */ }
    return false;
  }
  const IS_IOS = isIOSDevice();

  /* ───────────────────────── 필터 프리셋 11종 (v3.5) ───────────────────────── */
  const NEUTRAL_F = { sat: 1, contrast: 0, bright: 0, lift: [0, 0, 0], gain: [1, 1, 1], gamma: 1, mono: 0, fade: 0, grain: 0, vig: 0 };
  /* v3.5: 프리셋마다 '피부 보정 성향'(b)을 함께 가진다 — 필터 색감(p)과 합쳐져 원터치로 눈에 띄게 다른 인물 표현이 된다.
     toneMul: 톤업 배수 · blushMul: 생기 블러쉬/립 틴트 배수 · smoothMul: 피부결 매끈 배수 · sharpMul: 선명도 배수 (1 = 변화 없음, 필터 강도 k만큼 블렌드) */
  const NEUTRAL_B = { toneMul: 1, blushMul: 1, smoothMul: 1, sharpMul: 1 };
  const P = (id, name, dot, p, b) => ({ id, name, dot, p: Object.assign({}, NEUTRAL_F, p || {}), b: Object.assign({}, NEUTRAL_B, b || {}) });

  /* v3.5: 앞의 4종(맑은 생기 · 도자기 피부 · 복숭아 화사 · 시크 선명)은 인기 원터치 뷰티 프리셋 — 색감·피부가 한눈에 구별되게.
     lift(암부 들뜸)는 0에 가깝게 잠가 검은 머리·그림자·블랙을 절대 들뜨리지 않는다(v3.3 뿌연 안개 재발 방지). */
  const PRESETS = [
    P('orig', '원본', 'linear-gradient(135deg,#8f8fa3,#c9c9d6)', {}),
    P('natural', '맑은 생기', 'linear-gradient(135deg,#7fd4c1,#d9f2c9)', { sat: 1.07, contrast: 0.05, bright: 0.006, gamma: 1.0, lift: [0.0, 0.0004, 0.0016], gain: [1.02, 1.005, 0.99] },
      { toneMul: 1.30, blushMul: 0.80, smoothMul: 1.00, sharpMul: 1.10 }),
    P('tone', '도자기 피부', 'linear-gradient(135deg,#ffd3e0,#fff3e6)', { sat: 0.95, contrast: 0.05, bright: 0.010, gamma: 1.0, lift: [0.0, 0.0, 0.0008], gain: [1.04, 1.02, 1.055] },
      { toneMul: 1.70, blushMul: 0.22, smoothMul: 1.25, sharpMul: 0.92 }),
    P('peach', '복숭아 화사', 'linear-gradient(135deg,#ff9f8a,#ffd0a8)', { sat: 1.14, contrast: 0.04, bright: 0.004, gamma: 1.0, lift: [0.0, 0.0, 0.0], gain: [1.085, 0.985, 0.93] },
      { toneMul: 1.22, blushMul: 1.75, smoothMul: 1.05, sharpMul: 1.00 }),
    P('chic', '시크 선명', 'linear-gradient(135deg,#7184b8,#b9c6e6)', { sat: 0.94, contrast: 0.18, bright: 0.0, gamma: 1.0, lift: [0.0, 0.0, 0.0], gain: [0.975, 1.0, 1.04] },
      { toneMul: 0.60, blushMul: 0.05, smoothMul: 0.82, sharpMul: 1.70 }),
    P('kodak', '필름 코닥', 'linear-gradient(135deg,#d8a25e,#6f8f8a)', { sat: 1.08, contrast: 0.10, bright: 0.0, gamma: 1.0, lift: [0.001, 0.003, 0.006], gain: [1.03, 1.0, 0.95], fade: 0.22, grain: 0.55, vig: 0.18 },
      { toneMul: 0.95, blushMul: 0.45, smoothMul: 0.95, sharpMul: 1.0 }),
    P('cool', '시원한 쿨톤', 'linear-gradient(135deg,#7fb6ff,#cfe6ff)', { sat: 0.98, contrast: 0.04, bright: 0.008, gamma: 1.0, lift: [0.0, 0.001, 0.004], gain: [0.965, 1.0, 1.05] },
      { toneMul: 1.10, blushMul: 0.25, smoothMul: 1.0, sharpMul: 1.0 }),
    P('golden', '따뜻한 골든', 'linear-gradient(135deg,#ffb347,#ffd98a)', { sat: 1.05, contrast: 0.04, bright: 0.008, gamma: 1.0, lift: [0.002, 0.0008, 0.0], gain: [1.06, 1.02, 0.92] },
      { toneMul: 1.08, blushMul: 0.65, smoothMul: 1.0, sharpMul: 1.0 }),
    P('idphoto', '증명사진 클린', 'linear-gradient(135deg,#e8eef7,#b9c8de)', { sat: 1.04, contrast: 0.06, bright: 0.014, gamma: 1.0, lift: [0.0, 0.0004, 0.001], gain: [1.01, 1.012, 1.02] },
      { toneMul: 1.22, blushMul: 0.30, smoothMul: 1.10, sharpMul: 1.05 }),
    P('mono', '흑백 무드', 'linear-gradient(135deg,#5b5b66,#cfcfd6)', { sat: 1.0, contrast: 0.14, bright: 0.01, gamma: 1.02, mono: 1.0, fade: 0.18, grain: 0.4, vig: 0.25 },
      { toneMul: 0.80, blushMul: 0.0, smoothMul: 1.0, sharpMul: 1.0 }),
    P('night', '야경 클리어', 'linear-gradient(135deg,#39406b,#8fa4ff)', { sat: 1.06, contrast: 0.10, bright: 0.042, gamma: 0.94, lift: [0.0, 0.001, 0.003], gain: [0.98, 1.0, 1.05], grain: 0.12 },
      { toneMul: 1.10, blushMul: 0.45, smoothMul: 0.92, sharpMul: 1.05 }),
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
  /* v3.5 기본값: '까만 데는 또렷하고, 피부·생기·화사함은 한눈에 확!'
     v3.4의 약한 기본값(맑은 내추럴 30 · 피부 16 · 톤업 10 · 선명도 12 · 글로우 0)은 무보정 카메라와 차이가 안 느껴졌다.
     → 맑은 생기 70 · 피부 46 · 톤업 38 · 선명도 20 · 글로우 16 (블랙 잠금은 셰이더에서 유지) */
  const DEFAULT_ADJ = { smooth: 46, tone: 38, bright: 0, warm: 0, contrast: 0, sharp: 20, glow: 16 };
  const DEFAULT_PRESET = 'natural';
  const DEFAULT_STRENGTH = 70;
  const STORE_KEY = 'beautycam_v1';
  const STORE_VER = 350;   // v3.5: v3.4 이하에 저장된 약한 보정값(맑은 내추럴 30·피부 16·톤업 10…)은 버리고 새 기본값으로 시작
  const TIMER_STEPS = [0, 3, 5, 10];
  const RATIOS = { 'full': null, '3:4': [3, 4], '9:16': [9, 16], '1:1': [1, 1] };
  const FLASH_MODES = ['off', 'screen', 'auto'];
  const ZOOM_STEPS = [1, 1.5, 2];

  const state = {
    mode: 'camera', // 'camera' | 'photo'
    facing: 'user',
    mirror: true,
    grid: false,
    timer: 0,
    ratio: 'full',      // 'full'(꽉 차게) | '3:4' | '9:16' | '1:1'
    zoom: 1,            // 1 | 1.5 | 2 (핀치 중에는 연속값)
    exposure: 0,        // -2 ~ +2
    flashMode: 'off',   // 'off' | 'screen'(화면 플래시) | 'auto'(후면 torch 지원 시 토치, 아니면 화면 플래시)
    shutterSound: true,
    level: false,       // 수평 레벨 표시
    lastFlashUsed: null,
    focusPoint: null,
    presetId: DEFAULT_PRESET,
    presetStrength: DEFAULT_STRENGTH,
    adj: Object.assign({}, DEFAULT_ADJ),
    compare: false,
    compareLatch: false,   // v3.5: 원본 비교 토글(짧게 톡하면 원본 고정, 다시 톡하면 보정 복귀)
    tab: 'filter',
    sheetOpen: false,   // 하단 필터/보정 패널: 평상시 접힘(슬림 탭 바)
    fit: 'cover',       // 앨범 사진 화면 맞춤: 'cover'(꽉 채우기, 기본) | 'contain'(전체 맞춤)
    cameraReady: false,
    resultOpen: false,
    continuous: true,   // v3.2 연속 촬영 모드(기본 ON): 셔터 후에도 카메라 유지 + 최근 사진 스택 / OFF: 촬영 직후 완성 사진 바로 열림
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s.facing === 'user' || s.facing === 'environment') state.facing = s.facing;
      if (typeof s.mirror === 'boolean') state.mirror = s.mirror;
      if (typeof s.grid === 'boolean') state.grid = s.grid;
      if (typeof s.ratio === 'string' && Object.prototype.hasOwnProperty.call(RATIOS, s.ratio)) state.ratio = s.ratio;
      if (typeof s.flashMode === 'string' && FLASH_MODES.includes(s.flashMode)) state.flashMode = s.flashMode;
      if (typeof s.shutterSound === 'boolean') state.shutterSound = s.shutterSound;
      if (typeof s.continuous === 'boolean') state.continuous = s.continuous;
      if (typeof s.level === 'boolean') state.level = s.level;
      // v3.4: 보정값(필터·강도·미세 보정)은 v3.4에서 저장한 경우에만 불러온다.
      //       v3.3 이하에 저장된 '뽀샤시 65 + 피부 40 + 톤업 25 + 글로우 20'(뿌연 원인)을 그대로 쓰지 않고 새 기본값으로 시작.
      if (s.v === STORE_VER) {
        if (typeof s.presetId === 'string' && PRESETS.some((p) => p.id === s.presetId)) state.presetId = s.presetId;
        if (typeof s.presetStrength === 'number') state.presetStrength = clamp(Math.round(s.presetStrength), 0, 100);
        if (s.adj && typeof s.adj === 'object') {
          for (const k of Object.keys(DEFAULT_ADJ)) {
            if (typeof s.adj[k] === 'number' && isFinite(s.adj[k])) state.adj[k] = s.adj[k];
          }
        }
      } else {
        // 이전 버전 저장값 → 새 기본값으로 즉시 이관 저장(다음 실행부터 v3.4 기본값이 저장본으로 남는다)
        saveSettings();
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
          v: STORE_VER,
          facing: state.facing, mirror: state.mirror, grid: state.grid,
          ratio: state.ratio, flashMode: state.flashMode, shutterSound: state.shutterSound, level: state.level,
          continuous: state.continuous,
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
  // v3.4: 밝은 곳(하이라이트)만 번지게 한다 — 이전에는 어두운 곳도 35%를 그대로 더해
  //       화면 전체에 안개(암부 들뜸)를 앉혔다.
  float hi = smoothstep(0.55, 0.98, lum);
  vec3 h = c * hi;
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
uniform float uBlush;
uniform float uToneLo;
uniform float uToneHi;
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
  // v3.5: 0.055~0.185 — 눈·속눈썹·코선·입술·머리카락 경계는 지키고 피부 요철만 매끈하게
  float diff = length(base - sm);
  float edgeKeep = 1.0 - smoothstep(0.055, 0.185, diff);
  float amt = clamp(uSmoothAmt, 0.0, 1.0) * mix(0.10, 1.0, skin) * mix(0.06, 1.0, edgeKeep);
  vec3 col = mix(base, sm, clamp(amt, 0.0, 1.0));

  // 선명도: base - smooth 하이패스(윤곽·결)를 되살려 또렷하게
  //       피부(skin)에서는 세게 되살리지 않아(0.72 보호) 모공·노이즈를 다시 키우지 않고 윤곽·눈·배경만 또렷하게.
  vec3 detail = clamp(base - sm, vec3(-0.18), vec3(0.18));
  col += detail * (uSharpAmt * 1.5) * (1.0 - 0.72 * skin);

  // 은은한 글로우 (하이라이트에서만 번지는 스크린 블렌드 — 암부는 건드리지 않음)
  // v3.5: 어두운 픽셀(y < 0.42)에는 글로우가 번지지 않게 가중치를 둔다 — 밝은 화면의 눈·속눈썹·그림자도 들뜨지 않음.
  if (uGlowAmt > 0.001) {
    vec3 g = clamp(bl * uGlowAmt, 0.0, 1.0);
    float gk = smoothstep(0.20, 0.42, y);
    col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - g * 0.85 * gk);
  }

  // 밝기 (노출 정규화)
  col *= exp2(uBright * 0.85);

  // ── v3.5 투명 화사 톤업 + 생기 블러쉬/립 틴트 ──
  //   피부(중간~밝은 영역)만 화사하게 올리고, 검은 머리·그림자·블랙은 가중치 0으로 잠근다(블랙포인트 락).
  //   v3.4(계수 0.115 · 톤업 10)는 눈에 띄지 않았다 → 계수·기본값을 올려 '한눈에 확' 체감되게.
  if (uToneUp > 0.001 || uBlush > 0.001) {
    vec3 c = clamp(col, 0.0, 1.0);
    // v3.5: 가중치 기준 밝기는 '매끈해진(sm)' 휘도 — 머리카락의 노이즈·하이라이트 반짝임(일시적으로 밝은 픽셀)이
    //       밴드에 걸려 들뜨지 않게 한다. 기본값(0.55 이하)은 그대로, 100 쪽으로 갈수록 완만하게 눌러 과한 날림 방지.
    float ly = dot(sm, vec3(0.299, 0.587, 0.114));
    float tAmt = uToneUp <= 0.55 ? uToneUp : 0.55 + (uToneUp - 0.55) * 0.45;
    float bAmt = uBlush <= 0.55 ? uBlush : 0.55 + (uBlush - 0.55) * 0.45;
    // v3.5: 톤업 밴드(uToneLo~uToneHi)는 장면 밝기(p95)에 맞춰 이동한다 — 야간(어두운 장면)은 낮은 톤도 화사하게,
    //       과노출 장면의 갑색 머리·그림자는 들뜨지 않게. 밴드 아래(검은 머리·그림자·블랙)는 가중치 0 = 블랙포인트 락.
    float wt = smoothstep(uToneLo, uToneHi, ly) * mix(0.08, 1.0, skin) * (1.0 - 0.50 * smoothstep(0.84, 1.0, ly));
    // 1) 밝고 맑게: 피부 중간~밝은 톤을 화사한 화이트로 (노란기 덜어낸 톤)
    col += tAmt * 0.34 * wt * (1.0 - c) * vec3(1.0, 0.955, 0.90);
    // 2) 탁한 노란기·회색기 정리: 피부의 푸른 채널을 살짝 채워 맑은 핑크화이트로
    col.b += tAmt * 0.042 * wt * (1.0 - c.b) * skin;
    // 3) 생기 블러쉬·립 틴트: 볼·입술(피부 마스크)에 핑크빛 생기 — 붉은기↑ 노란기↓
    float bt = bAmt * wt * (0.30 + 0.70 * skin);
    col.r += bt * 0.090 * (1.0 - c.r * 0.50);
    col.g -= bt * 0.034 * c.g;
    col.b += bt * 0.004 * (1.0 - c.b);
  }

  // 따뜻함 (색온도)
  col *= vec3(1.0 + 0.14 * uWarmth, 1.0 + 0.035 * uWarmth, 1.0 - 0.14 * uWarmth);

  // 대비
  col = (col - 0.5) * (1.0 + 0.75 * uContrast) + 0.5;

  // 또렷하게: 미세 대비 S-커브(선명도 슬라이더 연동) — 블랙은 더 누르고 중간톤·하이라이트는 살짝 올려
  //       과노출 직전 픽셀은 비율 상한(1.12)으로 막아 하이라이트가 날아가지 않게 한다.
  if (uSharpAmt > 0.001) {
    vec3 cc = clamp(col, 0.0, 1.0);
    float l = dot(cc, vec3(0.299, 0.587, 0.114));
    float sc = l * l * (3.0 - 2.0 * l);
    float ratio = clamp(sc / max(l, 0.0005), 0.60, 1.12);
    col = cc * mix(1.0, ratio, clamp(0.55 * uSharpAmt, 0.0, 1.0));
  }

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

  /* v3.5: 톤업 밴드 — 장면의 밝은 기준(p95)에 맞춰 이동한다.
     야간(어둡게 찍힌 장면)은 낮은 톤도 화사하게, 과노출 장면의 갈색 머리·그림자는 들뜨지 않게. */
  function toneBandFor(st) {
    const ref = st ? clamp(st.p95, 0.30, 1.0) : 0.85;
    return [clamp(ref * 0.40, 0.12, 0.60), clamp(ref * 0.70, 0.24, 0.86)];
  }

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
        'uSrc', 'uSmooth', 'uBlur', 'uMirror', 'uCompare', 'uSmoothAmt', 'uToneUp', 'uBlush', 'uToneLo', 'uToneHi', 'uBright', 'uWarmth',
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
      this._statsCv = null; this._statsCtx = null; this._stats = null; this._statsT = 0; this._statsSrc = null;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 1);
    }

    /* v3.5: 장면 밝기(p95)·평균 측정 — 32×32 축소 캔버스에서 가볍게 샘플(비디오는 0.4초에 한 번, 사진은 원본이 바뀔 때만) */
    _sceneStats(source) {
      try {
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const isVideo = !!source && source.tagName === 'VIDEO';
        if (this._stats) {
          if (isVideo && now - this._statsT < 400) return this._stats;
          if (!isVideo && this._statsSrc === source) return this._stats;
        }
        if (!this._statsCv) {
          this._statsCv = document.createElement('canvas');
          this._statsCv.width = 32; this._statsCv.height = 32;
          this._statsCtx = this._statsCv.getContext('2d', { willReadFrequently: true });
        }
        this._statsCtx.drawImage(source, 0, 0, 32, 32);
        const d = this._statsCtx.getImageData(0, 0, 32, 32).data;
        const ls = [];
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) {
          const y = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
          ls.push(y); sum += y;
        }
        ls.sort((a, b) => a - b);
        const p95 = ls[Math.min(ls.length - 1, Math.floor(ls.length * 0.95))];
        this._stats = { mean: sum / ls.length, p95 };
        this._statsT = now; this._statsSrc = source;
        return this._stats;
      } catch (e) { return this._stats || null; }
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
      const band = toneBandFor(this._sceneStats(source));
      const needSmooth = !look.compare && (look.smooth > 0.0005 || look.sharp > 0.0005 || look.tone > 0.0005 || (look.blush || 0) > 0.0005);
      const needGlow = !look.compare && look.glow > 0.0005;

      // 1) 쌍방향(에지 보존) 스무딩 — 분리형 H/V
      if (needSmooth) {
        gl.useProgram(this.pBi);
        const ub = this.uBi;
        gl.uniform1i(ub.uTex, 0);
        // v3.5: 체감되는 피부결 매끈 — 반지름·범위 가중치를 올려(σs 2.4→3.2, σr 0.060→0.120) 모공·잡티·요철을 확실히 정리.
        //       범위 가중치(σr)는 색 차이가 큰 눈썹·눈동자·속눈썹·입술·머리카락 경계를 거의 섞지 않아 윤곽은 그대로 지킨다.
        //       stepScale을 해상도에 비례시켜(960 기준) 미리보기·저장본 선명도 일치.
        gl.uniform1f(ub.uSigmaS, 3.2);
        gl.uniform1f(ub.uSigmaR, 0.120);
        gl.uniform1f(ub.uTaps, 7.0);
        gl.uniform1f(ub.uStepScale, clamp(Math.max(w, h) / 960, 1.0, 3.6));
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
      gl.uniform1f(u.uBlush, look.blush || 0);
      gl.uniform1f(u.uToneLo, band[0]);
      gl.uniform1f(u.uToneHi, band[1]);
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
      // v3.4: 톤업은 아래 soft-light 흰색 레이어로만(밝기 배수로 넣으면 암부까지 떠서 뿌옇게 된다)
      const brightFactor = Math.pow(2, look.bright * 0.85) * (1 + f.bright) * (1 + f.fade * 0.04);
      // v3.4: 선명도 슬라이더에 미세 대비 S-커브 몫을 반영(WebGL 셰이더와 같은 방향)
      const contrastPct = Math.max(0.05, (1 + look.contrast * 0.75) * (1 + f.contrast) * (1 + look.sharp * 0.30));
      const satPct = Math.max(0, f.sat * (1 - f.mono));
      const gray = clamp(f.mono, 0, 1);
      let filt = 'brightness(' + brightFactor.toFixed(3) + ') contrast(' + contrastPct.toFixed(3) + ') saturate(' + satPct.toFixed(3) + ')';
      if (gray > 0.001) filt += ' grayscale(' + gray.toFixed(3) + ')';
      if (Math.abs(look.warm) > 0.001) filt += ' sepia(' + Math.min(1, Math.abs(look.warm) * 0.28).toFixed(3) + ') hue-rotate(' + (-look.warm * 14).toFixed(1) + 'deg)';

      // 기본(디테일 유지) 드로우
      drawSource(filt);

      // 스무딩: 블러본을 반투명 합성
      const blurPx = Math.max(0.1, look.smooth * 2.4 * (w / 720));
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
        drawSource('blur(' + Math.max(6, w * 0.016).toFixed(1) + 'px) brightness(1.12)');
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      // 톤업 (soft-light 흰색 — 어두운 픽셀은 거의 변하지 않아 블랙이 들뜨지 않는다)
      // 흑백 필터(mono)에서는 아래 색조 레이어가 무채색을 깨지 않도록 건너뛴다(WebGL은 필터 등급 뒤 최종 흑백).
      if (look.tone > 0.001 && f.mono < 0.5) {
        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        ctx.globalAlpha = Math.min(0.85, look.tone * 0.62);
        ctx.fillStyle = '#fff4ee';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      // v3.5: 생기 블러쉬 · 립 틴트 (soft-light 핑크 — 어두운 픽셀은 거의 변하지 않는다)
      if (look.blush > 0.001 && f.mono < 0.5) {
        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        ctx.globalAlpha = Math.min(0.8, look.blush * 0.55);
        ctx.fillStyle = '#ff8c9a';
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
  const viewBox = $('#viewBox');
  const resultCanvas = $('#resultCanvas');
  const resultCtx = resultCanvas.getContext('2d');
  const videoEl = $('#camVideo');
  const gridOverlay = $('#gridOverlay');
  const flashEl = $('#flash');
  const screenFlashEl = $('#screenFlash');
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
  const shareBtn = $('#shareBtn');
  const saveHintEl = $('#saveHint');
  const iosSaveOverlay = $('#iosSaveOverlay');
  const iosSaveImg = $('#iosSaveImg');
  const iosSaveClose = $('#iosSaveClose');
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
  const btnTimer = $('#btnTimer');
  const timerBadge = $('#timerBadge');
  const filterChipsEl = $('#filterChips');
  const presetStrengthEl = $('#presetStrength');
  const resetBtn = $('#resetBtn');
  const timerSeg = $('#timerSeg');
  const ratioSeg = $('#ratioSeg');
  const flashSeg = $('#flashSeg');
  const sldExposure = $('#sldExposure');
  const outExposure = $('#outExposure');
  const timerRow = $('#timerRow');
  const ratioRow = $('#ratioRow');
  const flashRow = $('#flashRow');
  const exposureRow = $('#exposureRow');
  const tgGrid = $('#tgGrid');
  const tgMirror = $('#tgMirror');
  const tgFlip = $('#tgFlip');
  const tgAlbum = $('#tgAlbum');
  const tgLevel = $('#tgLevel');
  const tgSound = $('#tgSound');
  const dockEl = $('#dock');
  const panelBodyEl = $('#panelBody');
  const btnSheet = $('#btnSheet');
  const fitSeg = $('#fitSeg');
  const zoomBar = $('#zoomBar');
  const lookInfoEl = $('#lookInfo');
  const levelEl = $('#levelIndicator');
  const levelLine = levelEl.querySelector('.lv-line');
  const focusRing = $('#focusRing');
  const exposureStrip = $('#exposureStrip');
  const expTrack = $('#expTrack');
  const expThumb = $('#expThumb');
  const btnRecent = $('#btnRecent');
  const recentThumb = $('#recentThumb');
  const recentBadge = $('#recentBadge');
  const shotToast = $('#shotToast');
  const tgContinuous = $('#tgContinuous');
  const galCount = $('#galCount');
  const galPrev = $('#galPrev');
  const galNext = $('#galNext');
  const resultStage = $('#resultStage');
  const savedBadge = $('#savedBadge');
  const deleteShotBtn = $('#deleteShotBtn');
  const clearAllBtn = $('#clearAllBtn');
  const confirmModalEl = $('#confirmModal');
  const restoreToastEl = $('#restoreToast');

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
  let previewLong = PV_OVERRIDE || (IS_SOFTWARE ? 480 : ((window.devicePixelRatio || 1) >= 2 ? 1080 : 720));
  const PHOTO_PREVIEW_LONG = 1080;

  /* ───────────────────────── 보정값 → 셰이더 파라미터 ───────────────────────── */
  let resultMirror = false;
  let zoomHW = false;     // 하드웨어 zoom 적용 중이면 디지털 크롭·CSS 확대를 쓰지 않음
  let expHW = false;      // 하드웨어 exposureCompensation 적용 중이면 룩 밝기에 겹쳐 넣지 않음

  /* src = { presetId, presetStrength, adj, exposure, expHW } — 연속 촬영 사진은 촬영 시점의 파라미터로 따로 렌더한다 */
  function buildLookFrom(src, mirrorOverride) {
    const a = src.adj;
    const preset = PRESETS.find((p) => p.id === src.presetId) || PRESETS[0];
    const k = clamp(src.presetStrength / 100, 0, 1);
    const f = blendFilter(preset.p, k);
    // v3.5: 프리셋의 '피부 보정 성향'(b)을 필터 강도 k만큼 블렌드 (1 = 변화 없음)
    const pb = preset.b || NEUTRAL_B;
    const bmul = (v) => 1 + (v - 1) * k;
    const toneBase = clamp(a.tone / 100, 0, 1);
    const mirror = mirrorOverride !== undefined ? !!mirrorOverride : (state.mode === 'camera' && state.mirror);
    const expBias = src.expHW ? 0 : clamp(src.exposure, -2, 2) * 0.5;
    return {
      compare: false,
      mirror,
      smooth: clamp((a.smooth / 100) * bmul(pb.smoothMul), 0, 1.2),
      tone: clamp(toneBase * bmul(pb.toneMul), 0, 1.5),
      blush: clamp(toneBase * bmul(pb.blushMul), 0, 1.5),
      bright: clamp(clamp(a.bright / 50, -1, 1) + expBias, -1.5, 1.5),
      warm: clamp(a.warm / 50, -1, 1),
      contrast: clamp(a.contrast / 50, -1, 1),
      sharp: clamp((a.sharp / 50) * bmul(pb.sharpMul), 0, 1.35),
      glow: clamp(a.glow / 100, 0, 1),
      f,
    };
  }

  function buildLook(mirrorOverride) {
    const look = buildLookFrom({
      presetId: state.presetId, presetStrength: state.presetStrength, adj: state.adj,
      exposure: state.exposure, expHW,
    }, mirrorOverride);
    look.compare = !!state.compare;
    return look;
  }

  function snapshotLookParams() {
    return {
      presetId: state.presetId, presetStrength: state.presetStrength,
      adj: Object.assign({}, state.adj), exposure: state.exposure, expHW: !!expHW,
    };
  }

  /* ───────────────────────── 미리보기 렌더 ───────────────────────── */
  let photoRaw = null;       // 앨범 사진(정규화 캔버스)
  let resultRaw = null;      // 촬영 원본(보정 전, 고해상도)
  let resultItem = null;     // v3.2 연속 촬영 스택에서 연 사진 항목(null이면 기존 경로: 현재 전역 보정값 사용)
  let resultShot = null;     // v3.3 저장됨 배지·저장 표시 대상(연속 스택 항목 또는 일반 촬영 자동 보관 항목)
  let resultRawSeq = 0;      // 결과가 바뀔 때마다 증가(저장 준비 캐시 키)
  let preparedBlob = null;   // { blob, sig } — 저장/공유용 고해상도 JPEG 미리 만들기
  let prepareTimer = 0, prepareToken = 0;
  let photoRaf = 0, resultRaf = 0;

  function buildResultLook() {
    if (resultItem) return buildLookFrom(resultItem.params, resultItem.mirror);
    return buildLook(resultMirror);
  }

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
    const look = buildResultLook();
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
    resultRaf = requestAnimationFrame(() => {
      resultRaf = 0;
      if (!state.resultOpen) return;
      renderResultPreview();
      schedulePrepareSave(150);
    });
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
    // 상단 타이머 원터치 버튼
    const badgeTxt = state.timer ? state.timer + 's' : 'OFF';
    timerBadge.textContent = badgeTxt;
    btnTimer.dataset.sec = String(state.timer);
    btnTimer.classList.toggle('active', state.timer > 0);
    btnTimer.setAttribute('aria-pressed', state.timer > 0 ? 'true' : 'false');
    btnTimer.setAttribute('aria-label', '타이머 ' + badgeTxt);
    // 화면 비율
    $$('#ratioSeg button').forEach((b) => {
      const on = b.dataset.ratio === state.ratio;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    // 플래시
    $$('#flashSeg button').forEach((b) => {
      const on = b.dataset.flash === state.flashMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    // 노출
    const expTxt = state.exposure > 0 ? '+' + state.exposure : String(state.exposure);
    if (sldExposure) {
      sldExposure.value = String(state.exposure);
      const epct = ((state.exposure + 2) / 4) * 100;
      sldExposure.style.setProperty('--fill', epct.toFixed(1) + '%');
    }
    if (outExposure) outExposure.textContent = expTxt;
    if (expThumb) expThumb.style.bottom = (((state.exposure + 2) / 4) * 100).toFixed(1) + '%';
    // 수평 레벨 · 셔터음
    tgLevel.classList.toggle('active', state.level);
    tgLevel.setAttribute('aria-pressed', state.level ? 'true' : 'false');
    levelEl.hidden = !state.level || state.mode !== 'camera';
    tgSound.classList.toggle('active', state.shutterSound);
    tgSound.setAttribute('aria-pressed', state.shutterSound ? 'true' : 'false');
    tgSound.textContent = state.shutterSound ? '셔터음 ON' : '셔터음 OFF';
    // 연속 촬영 모드 토글(기본 ON)
    if (tgContinuous) {
      tgContinuous.classList.toggle('active', state.continuous);
      tgContinuous.setAttribute('aria-pressed', state.continuous ? 'true' : 'false');
      tgContinuous.textContent = state.continuous ? 'ON' : 'OFF';
    }
    // 줌 필
    $$('#zoomBar .zoom-btn').forEach((b) => {
      const on = Math.abs(Number(b.dataset.zoom) - state.zoom) < 0.06;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    const photoMode = state.mode === 'photo';
    zoomBar.hidden = photoMode;
    btnTimer.hidden = photoMode;
    if (timerRow) timerRow.hidden = photoMode;
    if (ratioRow) ratioRow.hidden = photoMode;
    if (flashRow) flashRow.hidden = photoMode;
    if (exposureRow) exposureRow.hidden = photoMode;
    // 모드 표시
    photoChip.hidden = !photoMode;
    dockEl.dataset.mode = state.mode;
    applyModeToBox();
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
    // 하단 왼쪽: 최근 사진 썸네일(사진이 있으면) ↔ 앨범 버튼(사진이 없거나 앨범 사진 모드)
    updateRecentUI();
    // v3.5: 카메라 하단 현재 적용 보정 표시 (프리셋 이름·강도·피부·톤업)
    updateLookInfo();
  }

  /* v3.5: 현재 적용 중인 보정 강도·프리셋 이름을 카메라 하단에 작고 깔끔하게 표시 */
  function updateLookInfo() {
    if (!lookInfoEl) return;
    const preset = PRESETS.find((p) => p.id === state.presetId) || PRESETS[0];
    const a = state.adj;
    const k = Math.round(state.presetStrength);
    const parts = [];
    if (a.smooth > 0) parts.push('피부 ' + a.smooth);
    if (a.tone > 0) parts.push('톤업 ' + a.tone);
    if (a.sharp > 0) parts.push('선명 ' + a.sharp);
    if (a.glow > 0) parts.push('글로우 ' + a.glow);
    const hasFilter = preset.id !== 'orig' && k > 0;
    let headText;
    if (!hasFilter && parts.length === 0) headText = '원본';
    else if (!hasFilter) headText = '원본 필터';
    else headText = preset.name + ' ' + k + '%';
    lookInfoEl.innerHTML = '';
    const dot = document.createElement('span'); dot.className = 'li-dot'; dot.style.background = preset.dot;
    const head = document.createElement('span'); head.className = 'li-name'; head.textContent = headText;
    lookInfoEl.appendChild(dot);
    lookInfoEl.appendChild(head);
    if (parts.length) {
      const sub = document.createElement('span'); sub.className = 'li-sub'; sub.textContent = ' · ' + parts.join(' · ');
      lookInfoEl.appendChild(sub);
    }
    lookInfoEl.dataset.preset = preset.id;
    lookInfoEl.dataset.strength = String(k);
    lookInfoEl.dataset.smooth = String(a.smooth);
    lookInfoEl.dataset.tone = String(a.tone);
    lookInfoEl.setAttribute('aria-label', '현재 보정 ' + headText + (parts.length ? ' ' + parts.join(' ') : ''));
  }

  /* ───────────────────────── 조정 액션 ───────────────────────── */
  function selectPreset(id) {
    if (!PRESETS.some((p) => p.id === id)) return;
    clearCompareLatch();
    state.presetId = id;
    syncUI();
    onLookChanged();
  }

  function setAdj(key, value) {
    if (!(key in state.adj)) return;
    clearCompareLatch();
    state.adj[key] = Math.round(clamp(value, -50, 100));
    syncUI();
    onLookChanged();
  }

  function setStrength(v) {
    clearCompareLatch();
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
    sec = Number(sec);
    if (!TIMER_STEPS.includes(sec)) return;
    state.timer = sec;
    if (countdownTimer && sec === 0) cancelCountdown();
    syncUI();
  }

  function cycleTimer() {
    const i = TIMER_STEPS.indexOf(state.timer);
    const next = TIMER_STEPS[(i + 1) % TIMER_STEPS.length];
    setTimer(next);
    globalToast(next ? '타이머 ' + next + '초' : '타이머 끄기', 1000);
  }

  /* ───────────────────────── 화면 비율 · 줌 · 노출 · 플래시 보조 ───────────────────────── */
  function applyModeToBox() {
    viewBox.classList.remove('ratio-box', 'r-3-4', 'r-9-16', 'r-1-1');
    if (state.mode === 'camera' && state.ratio !== 'full') {
      viewBox.classList.add('ratio-box', 'r-' + state.ratio.replace(':', '-'));
    }
    if (state.mode === 'camera') applyZoomPreviewOnly();
    else viewCanvas.style.transform = '';
  }

  function setRatio(r) {
    if (!Object.prototype.hasOwnProperty.call(RATIOS, r)) return;
    state.ratio = r;
    syncUI();
    saveSettings();
  }

  function setFlashMode(m) {
    if (!FLASH_MODES.includes(m)) return;
    state.flashMode = m;
    syncUI();
    saveSettings();
  }

  function setZoom(z) {
    state.zoom = clamp(Math.round(Number(z) * 10) / 10, 1, 2);
    applyZoom();
    syncUI();
  }

  function applyZoomPreviewOnly() {
    viewCanvas.style.transform = (zoomHW || state.zoom <= 1.001) ? '' : 'scale(' + state.zoom + ')';
  }

  async function applyZoom() {
    const t = getVideoTrack();
    const caps = trackCaps || {};
    if (t && caps.zoom && typeof caps.zoom === 'object' && typeof caps.zoom.max === 'number') {
      const zmin = typeof caps.zoom.min === 'number' ? caps.zoom.min : 1;
      const zmax = caps.zoom.max;
      try {
        await t.applyConstraints({ advanced: [{ zoom: clamp(state.zoom, zmin, zmax) }] });
        zoomHW = true;
      } catch (e) { zoomHW = false; }
    } else {
      zoomHW = false;
    }
    applyZoomPreviewOnly();
  }

  function setExposure(v, opts) {
    state.exposure = clamp(Math.round(Number(v) * 2) / 2, -2, 2);
    applyHardwareExposure();
    syncUI();
    onLookChanged();
    if (opts && opts.fromStrip) scheduleStripHide();
  }

  async function applyHardwareExposure() {
    const t = getVideoTrack();
    const caps = trackCaps || {};
    if (t && caps.exposureCompensation && typeof caps.exposureCompensation === 'object' && typeof caps.exposureCompensation.max === 'number') {
      const emin = typeof caps.exposureCompensation.min === 'number' ? caps.exposureCompensation.min : -2;
      const emax = caps.exposureCompensation.max;
      try {
        await t.applyConstraints({ advanced: [{ exposureCompensation: clamp(state.exposure, emin, emax) }] });
        expHW = true;
        return;
      } catch (e) { /* fallthrough */ }
    }
    expHW = false;
  }

  /* ───────────────────────── Web Audio 셔터음 · 카운트다운 삐 ───────────────────────── */
  let audioCtx = null;
  const soundLog = [];
  function ensureAudio() {
    if (audioCtx) return audioCtx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { audioCtx = new AC(); } catch (e) { audioCtx = null; }
    return audioCtx;
  }
  function makeClick(ctx, t, freq, gain, dur) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.35), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function playSound(kind) {
    if (!state.shutterSound) return;
    soundLog.push(kind);
    if (soundLog.length > 30) soundLog.shift();
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(() => {});
      const t = ctx.currentTime;
      if (kind === 'shutter') {
        // 찰-칵 두 번의 짧은 클릭
        makeClick(ctx, t, 2300, 0.12, 0.05);
        makeClick(ctx, t + 0.075, 1350, 0.09, 0.05);
      } else if (kind === 'beep') {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.085, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
        o.connect(g); g.connect(ctx.destination);
        o.start(t); o.stop(t + 0.13);
      }
    } catch (e) { /* audio not available */ }
  }

  /* ───────────────────────── 수평 레벨 (기울기) ───────────────────────── */
  let levelHandler = null;
  let levelTilt = 0;
  function applyLevelAngle(deg) {
    levelTilt = Math.round(deg * 10) / 10;
    levelLine.style.transform = 'rotate(' + levelTilt.toFixed(1) + 'deg)';
    levelEl.classList.toggle('aligned', Math.abs(levelTilt) <= 1.2);
  }
  function onOrientation(ev) {
    if (typeof ev.gamma !== 'number' || !isFinite(ev.gamma)) return;
    applyLevelAngle(clamp(ev.gamma, -45, 45));
  }
  async function enableOrientation() {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        await DeviceOrientationEvent.requestPermission();
      }
    } catch (e) { /* 권한 거부·미지원 → 그래도 리스너는 붙여 둠(미지원 기기에선 이벤트가 오지 않음) */ }
    if (!levelHandler) {
      levelHandler = onOrientation;
      window.addEventListener('deviceorientation', levelHandler);
    }
  }
  function disableOrientation() {
    if (levelHandler) { window.removeEventListener('deviceorientation', levelHandler); levelHandler = null; }
  }
  function setLevel(on) {
    state.level = !!on;
    if (state.level) { applyLevelAngle(levelTilt); enableOrientation(); }
    else disableOrientation();
    syncUI();
    saveSettings();
  }
  function setShutterSound(on) {
    state.shutterSound = !!on;
    if (state.shutterSound) playSound('beep');
    syncUI();
    saveSettings();
  }

  function switchTab(name, opts) {
    state.tab = name;
    $$('#tabs .tab').forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#panelBody .pane').forEach((p) => p.classList.toggle('active', p.id === 'pane-' + name));
    dockEl.dataset.tab = name;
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
  let trackCaps = {};      // 현재 비디오 트랙의 getCapabilities() (zoom·torch·exposureCompensation·focusMode…)
  const constraintLog = []; // 하드웨어 제약 호출 기록 (검증용)

  function getVideoTrack() {
    try {
      if (!stream) return null;
      const ts = stream.getVideoTracks ? stream.getVideoTracks() : [];
      return ts && ts[0] ? ts[0] : null;
    } catch (e) { return null; }
  }

  function refreshTrackCaps() {
    const t = getVideoTrack();
    try {
      trackCaps = (t && typeof t.getCapabilities === 'function') ? (t.getCapabilities() || {}) : {};
    } catch (e) { trackCaps = {}; }
  }

  function describeCaps() {
    const c = trackCaps || {};
    return {
      zoom: !!(c.zoom && typeof c.zoom === 'object'),
      torch: c.torch === true,
      exposureCompensation: !!(c.exposureCompensation && typeof c.exposureCompensation === 'object'),
      focusMode: Array.isArray(c.focusMode) ? c.focusMode.slice() : null,
      pointsOfInterest: c.pointsOfInterest === true,
    };
  }

  async function applyTrackAdvanced(constraint) {
    const t = getVideoTrack();
    if (!t || typeof t.applyConstraints !== 'function') return false;
    try {
      await t.applyConstraints({ advanced: [constraint] });
      constraintLog.push(constraint);
      if (constraintLog.length > 30) constraintLog.shift();
      return true;
    } catch (e) { return false; }
  }

  function stopCamera() {
    streamGen++;
    if (stream) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
    }
    stream = null;
    trackCaps = {};
    zoomHW = false;
    expHW = false;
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
    refreshTrackCaps();
    await applyZoom();
    await applyHardwareExposure();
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
    setSheet(false);   // 카운트다운 중에는 패널을 접어 뷰파인더를 가린 것 없이 보여 줌(화면 아무 곳이나 탭하면 취소)
    countdownLeft = sec;
    countdownEl.hidden = false;
    const paint = () => {
      countdownNum.textContent = String(countdownLeft);
      countdownEl.classList.remove('pop');
      void countdownEl.offsetWidth;
      countdownEl.classList.add('pop');
      playSound('beep');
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

  /* 촬영 프레임 크롭: 디지털 줌(중앙 크롭) → 선택한 화면 비율(중앙 크롭) 순서 */
  function computeCaptureRect(vw, vh) {
    let w = vw, h = vh;
    const zoom = zoomHW ? 1 : clamp(state.zoom, 1, 2);
    if (zoom > 1.001) { w = vw / zoom; h = vh / zoom; }
    const ar = RATIOS[state.ratio];
    if (ar) {
      const target = ar[0] / ar[1];
      if (w / h > target) w = h * target; else h = w / target;
    }
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    const x = Math.max(0, Math.round((vw - w) / 2));
    const y = Math.max(0, Math.round((vh - h) / 2));
    return { x, y, w: Math.min(w, vw), h: Math.min(h, vh) };
  }

  function cropRawFrame(vw, vh) {
    const c = computeCaptureRect(vw, vh);
    const raw = document.createElement('canvas');
    raw.width = c.w; raw.height = c.h;
    raw.getContext('2d').drawImage(videoEl, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
    return raw;
  }

  function torchSupported() {
    return !!(trackCaps && trackCaps.torch === true);
  }

  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  async function doCapture() {
    if (captureBusy || state.resultOpen) return;
    if (state.mode === 'camera') {
      if (!state.cameraReady || !stream || !videoEl.videoWidth) return;
      captureBusy = true;
      let used = 'none';
      let torchOn = false;
      try {
        // 플래시: 자동이면 후면 + torch 지원 기기에서 토치, 아니면 화면 플래시
        if (state.flashMode === 'auto' && state.facing === 'environment' && torchSupported()) {
          torchOn = await applyTrackAdvanced({ torch: true });
          if (torchOn) { used = 'torch'; await sleep(240); }
        }
        if (!torchOn && (state.flashMode === 'screen' || state.flashMode === 'auto')) {
          used = 'screen';
          screenFlashEl.classList.add('on');
          await sleep(340);
        }
        const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
        const raw = cropRawFrame(vw, vh);
        state.lastFlashUsed = used;
        if (torchOn) await applyTrackAdvanced({ torch: false });
        screenFlashEl.classList.remove('on');
        triggerFlash();
        playSound('shutter');
        const mirrorAtCapture = state.mirror;
        if (state.continuous) {
          // v3.2 연속 촬영: 카메라·스트림은 절대 멈추지 않고, 촬영 시점 보정 파라미터와 함께 최근 사진 스택에 추가
          addRecentShot(raw, mirrorAtCapture, snapshotLookParams());
          showShotToast();
          captureBusy = false;
        } else {
          // v3.3: 일반 촬영(연속 OFF)도 셔터 직후 IndexedDB 임시 보관함에 자동 저장(앱을 닫아도 안 지워짐)
          const ambient = persistAmbientShot(raw, mirrorAtCapture, snapshotLookParams());
          setTimeout(() => {
            captureBusy = false;
            openResult(raw, mirrorAtCapture, null, ambient);
          }, 150);
        }
      } catch (e) {
        captureBusy = false;
        screenFlashEl.classList.remove('on');
        if (torchOn) applyTrackAdvanced({ torch: false });
      }
    } else if (state.mode === 'photo' && photoRaw) {
      openResult(photoRaw, false);
    }
  }

  function onShutter() {
    if (countdownTimer) { cancelCountdown(); return; }
    if (state.resultOpen) return;
    clearCompareLatch();   // v3.5: 원본 고정 중이어도 촬영은 항상 보정된 사진으로
    if (state.mode === 'photo') { doCapture(); return; }
    if (!state.cameraReady || !stream) { return; }
    if (state.timer > 0) startCountdown(state.timer);
    else doCapture();
  }

  /* ───────────────────────── 결과 모달 ───────────────────────── */
  function paintTweakSliders() {
    for (const t of TWEAKS) {
      let v;
      if (resultItem) v = t.kind === 'adj' ? resultItem.params.adj[t.key] : resultItem.params.presetStrength;
      else v = t.kind === 'adj' ? state.adj[t.key] : state.presetStrength;
      paintRange($('#' + t.id), $('#' + t.out), v, t.min, t.max);
    }
  }

  function openResult(raw, mirror, item, ambientShot) {
    resultRaw = raw;
    resultRawSeq += 1;
    resultMirror = !!mirror;
    resultItem = item || null;
    resultShot = item || ambientShot || null;
    state.resultOpen = true;
    comparePressed = false;
    state.compareLatch = false;
    setCompare(false);
    hideFocusUI(true);
    retakeBtn.textContent = (state.mode === 'camera' && !resultItem) ? '다시 찍기' : '돌아가기';
    syncUI();
    // 미세 보정 UI 동기화(열린 사진의 파라미터 → 없으면 현재 전역 보정값)
    paintTweakSliders();
    resultModal.hidden = false;
    updateGalleryUI();
    renderResultPreview();
    schedulePrepareSave(80);
  }

  function closeResult() {
    closeIOSSaveOverlay();
    clearTimeout(prepareTimer); prepareTimer = 0;
    prepareToken += 1;
    preparedBlob = null;
    const wasItem = resultItem;
    galleryToken += 1;
    resultModal.hidden = true;
    state.resultOpen = false;
    resultRaw = null;
    resultItem = null;
    resultShot = null;
    if (wasItem) releaseShotCanvas(wasItem);
    toastEl.hidden = true;
    updateGalleryUI();
    if (state.mode === 'photo' && photoRaw) {
      renderPhotoPreview();
    } else if (state.mode === 'camera') {
      lastFrameT = 0;
    }
    syncUI();
  }

  /* ───────────────────────── v3.2 연속 촬영 · 최근 사진 갤러리 ───────────────────────── */
  /* v3.3: 찍은 사진은 IndexedDB(beautycam-db · shots)에 즉시 자동 임시 보관 — 앱을 닫아도 폰 기기 안에 남는다.
     외부 서버 전송 0건(100% 기기 로컬). 상한 30장, 넘치면 가장 오래된 것부터 정리. */
  const MAX_RECENT = 30;
  const DB_NAME = 'beautycam-db';
  const DB_STORE = 'shots';
  const DB_VERSION = 1;
  const recentShots = [];     // 오래된 순(배열 끝이 가장 최근)
  let recentSeq = 0;
  let galleryToken = 0;
  let shotToastTimer = 0, restoreToastTimer = 0;
  let idbPromise = null;
  let dbChain = Promise.resolve();
  let dbEpoch = 0;            // 전체 비우기 세대 — 비우기 이전에 시작된 지연 저장이 되살아나지 않게
  let pendingPersists = 0;
  let confirmHandler = null;

  function openShotDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined' || !indexedDB) { resolve(null); return; }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(DB_STORE)) {
            const st = db.createObjectStore(DB_STORE, { keyPath: 'id', autoIncrement: true });
            st.createIndex('createdAt', 'createdAt', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return idbPromise;
  }

  function queueDb(fn) {
    const p = dbChain.then(fn, fn);
    dbChain = p.then(() => {}, () => {});
    return p;
  }

  function dbOp(mode, fn) {
    return queueDb(async () => {
      const db = await openShotDB();
      if (!db) return null;
      return await new Promise((resolve) => {
        try {
          const tx = db.transaction(DB_STORE, mode);
          const store = tx.objectStore(DB_STORE);
          let result;
          const req = fn(store);
          if (req && typeof req.addEventListener === 'function') req.addEventListener('success', () => { result = req.result; });
          tx.oncomplete = () => resolve(result === undefined ? true : result);
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    });
  }

  function dbUpdateShot(item, patch) {
    if (!item || item.dbKey == null) return Promise.resolve(null);
    return dbOp('readwrite', (store) => {
      const g = store.get(item.dbKey);
      g.onsuccess = () => {
        const rec = g.result;
        if (!rec) return;
        Object.assign(rec, patch);
        store.put(rec);
      };
      return g;
    });
  }

  function dbDeleteShot(item) {
    if (!item) return Promise.resolve(null);
    if (item.dbKey == null) { item._deleted = true; return Promise.resolve(null); }
    return dbOp('readwrite', (store) => store.delete(item.dbKey));
  }

  function normalizeShotParams(p) {
    const src = (p && typeof p === 'object') ? p : {};
    const adj = Object.assign({}, DEFAULT_ADJ);
    if (src.adj && typeof src.adj === 'object') {
      for (const k of Object.keys(DEFAULT_ADJ)) {
        if (typeof src.adj[k] === 'number' && isFinite(src.adj[k])) adj[k] = src.adj[k];
      }
    }
    return {
      presetId: (typeof src.presetId === 'string' && PRESETS.some((x) => x.id === src.presetId)) ? src.presetId : DEFAULT_PRESET,
      presetStrength: typeof src.presetStrength === 'number' ? clamp(Math.round(src.presetStrength), 0, 100) : DEFAULT_STRENGTH,
      adj,
      exposure: typeof src.exposure === 'number' ? src.exposure : 0,
      expHW: !!src.expHW,
    };
  }

  function showShotToast() {
    if (!shotToast) return;
    shotToast.hidden = false;
    shotToast.classList.remove('pop');
    void shotToast.offsetWidth;
    shotToast.classList.add('pop');
    clearTimeout(shotToastTimer);
    shotToastTimer = setTimeout(() => { shotToast.hidden = true; }, 1500);
  }

  function canvasToBlobAsync(canvas, type, quality) {
    return new Promise((resolve) => {
      try {
        if (typeof canvas.toBlob !== 'function') { resolve(null); return; }
        canvas.toBlob((b) => resolve(b || null), type, quality);
      } catch (e) { resolve(null); }
    });
  }

  function makeThumbDataURL(raw) {
    try {
      const s = 96;
      const c = document.createElement('canvas');
      c.width = s; c.height = s;
      const ctx = c.getContext('2d');
      const sw = raw.width, sh = raw.height;
      const side = Math.min(sw, sh);
      ctx.drawImage(raw, (sw - side) / 2, (sh - side) / 2, side, side, 0, 0, s, s);
      return c.toDataURL('image/jpeg', 0.78);
    } catch (e) { return ''; }
  }

  /* v3.3 사진 항목 생성 + IndexedDB 자동 임시 보관(Blob · 썸네일 · 촬영 시각 · 보정 파라미터 · saved)
     JPEG Blob은 압축해 메모리·DB에 보관하고, 썸네일은 작은 dataURL로 즉시 반영한다. */
  function persistShot(raw, mirrorAtCapture, params) {
    const epoch = dbEpoch;
    const item = {
      id: ++recentSeq,
      dbKey: null,
      w: raw.width, h: raw.height,
      mirror: !!mirrorAtCapture,
      params,
      thumb: makeThumbDataURL(raw),
      blob: null, blobPromise: null, dataUrl: null, rawCanvas: null,
      createdAt: Date.now(),
      saved: false,
      _dbReady: null, _deleted: false, _dropped: false, _pTimer: 0,
    };
    pendingPersists += 1;
    item.blobPromise = canvasToBlobAsync(raw, 'image/jpeg', 0.95).then((blob) => {
      if (item._dropped || epoch !== dbEpoch) return null;
      if (blob) item.blob = blob;
      else { try { item.dataUrl = raw.toDataURL('image/jpeg', 0.94); } catch (e) { /* ignore */ } }
      return item.blob || item.dataUrl;
    });
    item._dbReady = item.blobPromise.then(async (data) => {
      try {
        if (!data || epoch !== dbEpoch) return null;
        const rec = {
          localId: item.id, w: item.w, h: item.h, mirror: !!item.mirror,
          params: JSON.parse(JSON.stringify(item.params)),
          thumb: item.thumb, createdAt: item.createdAt, saved: !!item.saved,
          blob: item.blob || null, dataUrl: item.blob ? null : (item.dataUrl || null),
        };
        const key = await dbOp('readwrite', (store) => store.add(rec));
        if (typeof key !== 'number') return null;
        item.dbKey = key;
        if (item._deleted) await dbDeleteShot(item);
        await trimShotDB();        // DB 전체(일반 촬영 자동 보관 포함) 상한 30장 유지
        return key;
      } catch (e) { return null; }
      finally { pendingPersists = Math.max(0, pendingPersists - 1); }
    });
    return item;
  }

  /* v3.3: IndexedDB 전체 기록이 30장을 넘으면 가장 오래된 것부터 정리(메모리 스택에도 반영) */
  async function trimShotDB() {
    const keys = await dbOp('readonly', (store) => store.getAllKeys());
    if (!Array.isArray(keys) || keys.length <= MAX_RECENT) return;
    const drop = keys.slice(0, keys.length - MAX_RECENT);
    await dbOp('readwrite', (store) => { for (const k of drop) store.delete(k); return null; });
    let changed = false;
    for (const k of drop) {
      const idx = recentShots.findIndex((x) => x.dbKey === k);
      if (idx >= 0) {
        const it = recentShots[idx];
        it._dropped = true;
        releaseShotCanvas(it);
        recentShots.splice(idx, 1);
        changed = true;
      }
    }
    if (changed) updateRecentUI();
  }

  /* 촬영 원본 프레임은 JPEG Blob으로 압축해 보관(메모리 절약). 썬네일은 작은 dataURL로 즉시 반영 */
  function addRecentShot(raw, mirrorAtCapture, params) {
    const item = persistShot(raw, mirrorAtCapture, params);
    recentShots.push(item);
    while (recentShots.length > MAX_RECENT) {
      const old = recentShots.shift();
      old._dropped = true;
      releaseShotCanvas(old);
      dbDeleteShot(old);
      old.blob = null; old.dataUrl = null; old.blobPromise = null; old.thumb = '';
    }
    updateRecentUI();
    return item;
  }

  /* v3.3: 연속 촬영 OFF(일반 촬영)에서도 셔터 직후 자동 임시 보관 — 최근 사진 스택에는 넣지 않고 DB에만 보관 */
  function persistAmbientShot(raw, mirrorAtCapture, params) {
    return persistShot(raw, mirrorAtCapture, params);
  }

  /* v3.3: 앱 재실행 시 IndexedDB에서 미삭제 사진 자동 복구 */
  async function restoreShotsFromDB() {
    let recs = null;
    try { recs = await dbOp('readonly', (store) => store.getAll()); } catch (e) { recs = null; }
    if (!Array.isArray(recs) || !recs.length) return 0;
    const restored = [];
    for (const rec of recs) {
      if (!rec || !rec.thumb || !(rec.w > 0) || !(rec.h > 0)) continue;
      if (!rec.blob && !rec.dataUrl) continue;
      restored.push({
        id: Number(rec.localId) || 0,
        dbKey: rec.id,
        w: rec.w, h: rec.h,
        mirror: !!rec.mirror,
        params: normalizeShotParams(rec.params),
        thumb: rec.thumb,
        blob: rec.blob || null, dataUrl: rec.dataUrl || null,
        blobPromise: null, rawCanvas: null,
        createdAt: Number(rec.createdAt) || 0,
        saved: !!rec.saved,
        restored: true, _dbReady: null, _deleted: false, _dropped: false, _pTimer: 0,
      });
    }
    if (!restored.length) return 0;
    restored.sort((a, b) => (a.createdAt - b.createdAt) || (a.dbKey - b.dbKey));
    const overflow = Math.max(0, restored.length - MAX_RECENT);
    for (const old of restored.slice(0, overflow)) dbDeleteShot(old);
    const keep = restored.slice(overflow);
    for (const it of keep) {
      if (!(it.id > 0)) it.id = ++recentSeq;
      else if (it.id > recentSeq) recentSeq = it.id;
      if (!recentShots.some((x) => x.dbKey === it.dbKey)) recentShots.push(it);
    }
    recentShots.sort((a, b) => (a.createdAt - b.createdAt) || ((a.dbKey || 0) - (b.dbKey || 0)));
    recentSeq = Math.max(recentSeq, recentShots.reduce((m, it) => Math.max(m, it.id), 0));
    updateRecentUI();
    const unsaved = recentShots.filter((it) => !it.saved).length;
    if (recentShots.length && unsaved > 0) showRestoreToast(recentShots.length);
    return recentShots.length;
  }

  function showRestoreToast(n) {
    const el = document.getElementById('restoreToast');
    if (!el) return;
    el.textContent = '이전에 찍은 사진 ' + n + '장 보관 중';
    el.hidden = false;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
    clearTimeout(restoreToastTimer);
    restoreToastTimer = setTimeout(() => { el.hidden = true; }, 2400);
  }

  function releaseShotCanvas(item) {
    if (item && item.rawCanvas) item.rawCanvas = null;
  }

  function paintShotCanvas(item, img) {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    item.rawCanvas = c;
    return c;
  }

  /* Blob → ObjectURL → 디코딩 캔버스(URL은 즉시 해지해 누적 메모리 방지) */
  async function ensureShotCanvas(item) {
    if (item.rawCanvas) return item.rawCanvas;
    if (item.blobPromise && !item.blob && !item.dataUrl) {
      try { await item.blobPromise; } catch (e) { /* ignore */ }
    }
    let url = '';
    try {
      if (item.blob) {
        url = URL.createObjectURL(item.blob);
        const img = new Image();
        img.decoding = 'async';
        await new Promise((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error('shot decode failed'));
          img.src = url;
        });
        return paintShotCanvas(item, img);
      }
      if (item.dataUrl) {
        const img = new Image();
        img.decoding = 'async';
        await new Promise((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error('shot decode failed'));
          img.src = item.dataUrl;
        });
        return paintShotCanvas(item, img);
      }
    } finally {
      if (url) { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }
    }
    throw new Error('shot data missing');
  }

  function updateRecentUI() {
    const hasRecent = recentShots.length > 0;
    const showRecent = hasRecent && state.mode === 'camera' && !state.resultOpen;
    if (btnRecent) {
      btnRecent.hidden = !showRecent;
      if (showRecent) {
        const latest = recentShots[recentShots.length - 1];
        if (latest.thumb && recentThumb.getAttribute('src') !== latest.thumb) recentThumb.src = latest.thumb;
        recentBadge.textContent = String(recentShots.length);
        btnRecent.setAttribute('aria-label', '최근 사진 ' + recentShots.length + '장 보기');
      }
    }
    if (btnAlbum) {
      // 사진이 있으면 왼쪽 자리는 최근 사진 썬네일(앨범은 촬영 탭 '앨범에서 불러오기'와 빈 슬롯에 유지)
      btnAlbum.hidden = showRecent;
    }
  }

  function galleryOrder() { return recentShots.slice().reverse(); }   // 0번 = 가장 최근(1/2)

  function updateGalleryUI() {
    const open = !!(state.resultOpen && resultItem && !resultModal.hidden);
    if (galCount) {
      galCount.hidden = !open;
      if (open) {
        const order = galleryOrder();
        const i = order.indexOf(resultItem);
        galCount.textContent = ((i < 0 ? 0 : i) + 1) + ' / ' + order.length;
      }
    }
    const multi = open && recentShots.length > 1;
    if (galPrev) galPrev.hidden = !multi;
    if (galNext) galNext.hidden = !multi;
    if (multi) {
      const order = galleryOrder();
      const i = order.indexOf(resultItem);
      galPrev.disabled = i <= 0;
      galNext.disabled = i >= order.length - 1;
    }
    // v3.3: '저장됨' 작은 배지 · 개별 삭제 · 전체 비우기(갤러리 사진을 열었을 때만)
    if (savedBadge) savedBadge.hidden = !(state.resultOpen && !resultModal.hidden && resultShot && resultShot.saved);
    if (deleteShotBtn) deleteShotBtn.hidden = !open;
    if (clearAllBtn) clearAllBtn.hidden = !open;
  }

  /* v3.3: 완성 사진 한 장만 삭제(메모리 + IndexedDB) — 남은 사진이 있으면 이어서 보여 주고, 없으면 닫는다 */
  function deleteCurrentShot() {
    if (!resultItem) return false;
    const item = resultItem;
    const idx = galleryOrder().indexOf(item);
    const i = recentShots.indexOf(item);
    if (i >= 0) recentShots.splice(i, 1);
    item._dropped = true;
    releaseShotCanvas(item);
    dbDeleteShot(item);
    clearTimeout(item._pTimer); item._pTimer = 0;
    item.blob = null; item.dataUrl = null; item.blobPromise = null; item.thumb = '';
    clearTimeout(prepareTimer); prepareTimer = 0; prepareToken += 1; preparedBlob = null;
    galleryToken += 1;
    resultItem = null; resultShot = null; resultRaw = null;
    if (recentShots.length) {
      const order = galleryOrder();
      const ni = clamp(idx, 0, order.length - 1);
      openGalleryAt(ni);          // 가까운 사진을 이어서 보여 줌(모달 유지)
      updateRecentUI();
      globalToast('사진을 삭제했어요', 1300);
      return true;
    }
    closeResult();
    updateRecentUI();
    globalToast('사진을 삭제했어요', 1300);
    return true;
  }

  /* v3.3: 앱 안 확인 모달(confirm() 절대 금지) */
  function openConfirm(title, message, okText, handler) {
    const modal = document.getElementById('confirmModal');
    if (!modal) return;
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMsg').textContent = message;
    document.getElementById('confirmOk').textContent = okText || '확인';
    confirmHandler = handler || null;
    modal.hidden = false;
  }

  function closeConfirm() {
    const modal = document.getElementById('confirmModal');
    if (modal) modal.hidden = true;
    confirmHandler = null;
  }

  function runConfirm() {
    const h = confirmHandler;
    closeConfirm();
    if (typeof h === 'function') h();
  }

  function requestClearAll() {
    const total = recentShots.length;
    const unsaved = recentShots.filter((it) => !it.saved).length;
    const msg = unsaved > 0
      ? '아직 저장 안 한 사진이 ' + unsaved + '장 있어요. 그래도 모두 비울까요?'
      : (total > 0 ? '보관 중인 사진 ' + total + '장을 모두 비울까요?' : '보관 중인 사진이 없어요.');
    openConfirm('전체 비우기', msg, '전체 비우기', clearAllShots);
  }

  async function clearAllShots() {
    dbEpoch += 1;
    for (const it of recentShots) {
      it._dropped = true;
      releaseShotCanvas(it);
      clearTimeout(it._pTimer); it._pTimer = 0;
      it.blob = null; it.dataUrl = null; it.blobPromise = null; it.thumb = '';
    }
    recentShots.length = 0;
    clearTimeout(prepareTimer); prepareTimer = 0; prepareToken += 1; preparedBlob = null;
    galleryToken += 1;
    await dbOp('readwrite', (store) => store.clear());
    if (state.resultOpen) {
      resultItem = null; resultShot = null;
      closeResult();
    }
    updateRecentUI();
    globalToast('보관 중인 사진을 모두 비웠어요', 1600);
  }

  /* v3.3: '저장하기'를 누르면 해당 사진 saved: true (배지 표시 + DB 반영) */
  function markShotSaved(item) {
    if (!item || item.saved) return;
    item.saved = true;
    dbUpdateShot(item, { saved: true });   // 자체 큐(dbOp)로 직렬화 — queueDb로 감싸면 안쪽 dbOp과 서로 기다려 멈춤
    updateGalleryUI();
  }
  function markCurrentShotSaved() { if (resultShot) markShotSaved(resultShot); }

  /* 미세 보정 슬라이더 변경 → 그 사진의 파라미터를 DB에도 반영(디바운스) */
  function schedulePersistItem(item) {
    if (!item) return;
    clearTimeout(item._pTimer);
    item._pTimer = setTimeout(() => {
      item._pTimer = 0;
      const params = JSON.parse(JSON.stringify(item.params));
      dbUpdateShot(item, { params });
    }, 200);
  }

  async function openGalleryAt(idx) {
    const order = galleryOrder();
    if (!order.length) return;
    idx = clamp(idx, 0, order.length - 1);
    const item = order[idx];
    const token = ++galleryToken;
    try {
      const raw = await ensureShotCanvas(item);
      if (token !== galleryToken) return;
      const prev = resultItem;
      if (state.resultOpen && prev && prev !== item) releaseShotCanvas(prev);
      openResult(raw, item.mirror, item);
    } catch (e) {
      if (token !== galleryToken) return;
      globalToast('사진을 열지 못했어요. 다시 한 번 눌러 주세요.', 1800);
    }
  }

  function stepGallery(delta) {
    if (!resultItem) return;
    const order = galleryOrder();
    const i = order.indexOf(resultItem);
    const ni = i + delta;
    if (i < 0 || ni < 0 || ni >= order.length) return;
    openGalleryAt(ni);
  }

  function setContinuous(on) {
    state.continuous = !!on;
    syncUI();
    saveSettings();
    globalToast(state.continuous
      ? '연속 촬영 모드 ON — 계속 찍어도 카메라가 켜져 있어요'
      : '연속 촬영 모드 OFF — 촬영하면 완성 사진이 바로 열려요', 1600);
  }

  function makeFilename() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return 'beautycam_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.jpg';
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
    setTimeout(() => { try { a.remove(); } catch (e) { /* ignore */ } URL.revokeObjectURL(url); }, 4000);
  }

  async function renderResultBlob() {
    if (!resultRaw) throw new Error('no result');
    const sw = resultRaw.width, sh = resultRaw.height;
    const cap = Math.min(4096, rendererB.maxTextureSize || 4096);
    const s = Math.min(1, cap / Math.max(sw, sh));
    const w = Math.max(2, Math.round(sw * s)), h = Math.max(2, Math.round(sh * s));
    const look = buildResultLook();
    look.compare = false;
    // v3.4: 미리보기와 같은 1회 패스(stepScale이 해상도에 비례하므로 고해상도에서도 같은 선명도) —
    //       이전에는 2회 반복해 저장본이 미리보기보다 더 뭉개졌다.
    rendererB.render(resultRaw, w, h, look, { iterations: 1 });
    return await new Promise((resolve, reject) => {
      try {
        rendererB.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.95);
      } catch (e) { reject(e); }
    });
  }

  /* 저장용 고해상도 JPEG 미리 준비 — 사용자가 '저장하기'를 누른 그 순간(사용자 제스처 안)에 공유 시트를
     바로 열 수 있도록, 결과 화면이 뜨거나 보정이 바뀌면 미리 렌더해 둔다. */
  function resultSignature() {
    if (!resultRaw) return '';
    if (resultItem) {
      const p = resultItem.params, a = p.adj;
      return JSON.stringify(['gal', resultItem.id, p.presetId, p.presetStrength, a.smooth, a.tone, a.bright, a.warm, a.contrast, a.sharp, a.glow, resultItem.mirror ? 1 : 0, p.exposure]);
    }
    const a = state.adj;
    return JSON.stringify([resultRawSeq, state.presetId, state.presetStrength, a.smooth, a.tone, a.bright, a.warm, a.contrast, a.sharp, a.glow, resultMirror ? 1 : 0, state.exposure]);
  }

  function schedulePrepareSave(delay) {
    if (!resultRaw) return;
    clearTimeout(prepareTimer);
    prepareTimer = setTimeout(() => { prepareTimer = 0; prepareResultBlob(); }, delay === undefined ? 150 : delay);
  }

  async function prepareResultBlob() {
    if (!resultRaw || !state.resultOpen) return null;
    const sig = resultSignature();
    if (preparedBlob && preparedBlob.sig === sig) return preparedBlob.blob;
    const token = ++prepareToken;
    try {
      const blob = await renderResultBlob();
      if (token !== prepareToken) return null;
      if (!resultRaw || !state.resultOpen || resultSignature() !== sig) return null;
      preparedBlob = { blob, sig };
      return blob;
    } catch (e) { return null; }
  }

  let saving = false;
  function setSaving(on) {
    saving = on;
    saveBtn.disabled = on;
    if (shareBtn) shareBtn.disabled = on;
    saveBtn.textContent = on ? '저장 준비 중…' : '저장하기';
  }

  /* ── 아이폰/아이패드: 앱 안 롱프레스 저장 오버레이 (절대 '미리보기' 페이지로 넘기지 않음) ── */
  let iosSaveUrl = '';
  function openIOSSaveOverlay(blob) {
    closeIOSSaveOverlay(true);
    try {
      iosSaveUrl = URL.createObjectURL(blob);
      iosSaveImg.src = iosSaveUrl;
    } catch (e) { /* ignore */ }
    iosSaveOverlay.hidden = false;
  }
  function closeIOSSaveOverlay(keepUrl) {
    if (!iosSaveOverlay) return;
    if (!iosSaveOverlay.hidden) iosSaveOverlay.hidden = true;
    if (!keepUrl && iosSaveUrl) {
      try { URL.revokeObjectURL(iosSaveUrl); } catch (e) { /* ignore */ }
      iosSaveUrl = '';
      try { iosSaveImg.removeAttribute('src'); } catch (e) { /* ignore */ }
    }
  }

  /* 아이폰/아이패드 저장: (1) 공유 시트(이미지 저장 1탭) → (2) 공유 시트 미지원 웹뷰면 앱 안 롱프레스 저장 안내.
     iOS에서는 a[download] blob: 링크를 절대 호출하지 않는다(iOS '미리보기' 파일 페이지가 뜨기 때문). */
  let iosSharing = false;
  function shareOrOverlayIOS(blob) {
    if (iosSharing) return;
    markCurrentShotSaved();
    const filename = makeFilename();
    let file = null;
    try { file = (typeof File === 'function') ? new File([blob], filename, { type: 'image/jpeg' }) : null; } catch (e) { file = null; }
    let canShare = false;
    try {
      canShare = !!file
        && typeof navigator.share === 'function'
        && typeof navigator.canShare === 'function'
        && !!navigator.canShare({ files: [file] });
    } catch (e) { canShare = false; }
    if (!canShare) {
      openIOSSaveOverlay(blob);
      return;
    }
    iosSharing = true;
    toast('공유 시트에서 "이미지 저장"을 누르면 사진 앱에 저장돼요.', 4200);
    let p = null;
    try { p = navigator.share({ files: [file], title: '뷰티캠 사진' }); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(() => {
      iosSharing = false;   // 사용자가 시트를 닫음(저장 또는 취소) → 결과 화면 그대로 유지
    }).catch((err) => {
      iosSharing = false;
      if (err && err.name === 'AbortError') return;   // 사용자가 시트를 닫음
      openIOSSaveOverlay(blob);                      // 그 밖의 오류 → 앱 안 롱프레스 저장 안내
    });
  }

  function onSaveIOS() {
    if (saving || iosSharing || !resultRaw) return;
    const sig = resultSignature();
    if (preparedBlob && preparedBlob.sig === sig) {
      // 이미 만들어 둔 blob → 사용자 탭과 같은 실행 안에서 즉시 공유 시트 호출(iOS 제스처 유지)
      shareOrOverlayIOS(preparedBlob.blob);
      return;
    }
    setSaving(true);
    renderResultBlob().then((blob) => {
      setSaving(false);
      if (!resultRaw) return;
      preparedBlob = { blob, sig: resultSignature() };
      shareOrOverlayIOS(blob);
    }).catch((err) => {
      setSaving(false);
      console.warn('[beautycam] save failed', err);
      toast('저장에 실패했어요. 다시 한 번 눌러 주세요.');
    });
  }

  /* 저장: PC·안드로이드는 공유 시트 없이 a[download]로 바로 이미지 저장('사진 앱 공유'는 보조 링크).
     아이폰·아이패드는 공유 시트(이미지 저장) 또는 앱 안 롱프레스 저장 오버레이만 사용한다. */
  async function onSave(mode) {
    if (saving || !resultRaw) return;
    if (IS_IOS) { onSaveIOS(); return; }
    setSaving(true);
    try {
      const blob = await renderResultBlob();
      markCurrentShotSaved();
      const filename = makeFilename();
      if (mode === 'share') {
        let canShare = false;
        try {
          if (typeof File === 'function' && typeof navigator.share === 'function') {
            if (typeof navigator.canShare === 'function') {
              const f = new File([blob], filename, { type: 'image/jpeg' });
              canShare = !!navigator.canShare({ files: [f] });
            } else {
              canShare = true;
            }
          }
        } catch (e) { canShare = false; }
        if (canShare) {
          try {
            const f = new File([blob], filename, { type: 'image/jpeg' });
            await navigator.share({ files: [f], title: '뷰티캠 사진' });
            toast('공유 시트에서 "이미지 저장"을 고르면 사진 앱에 저장돼요.', 3600);
          } catch (err) {
            if (err && err.name === 'AbortError') { /* 사용자가 닫음 */ }
            else { downloadBlob(blob, filename); toast('이미지 저장됨'); }
          }
        } else {
          downloadBlob(blob, filename);
          toast('이 브라우저는 공유를 지원하지 않아 이미지 저장됨');
        }
        return;
      }
      // 원터치 바로 저장: Blob → a[download] 즉시 다운로드
      downloadBlob(blob, filename);
      toast('이미지 저장됨');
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
      hideFocusUI(true);
      hideStageMsg();
      photoRaw = raw;
      state.mode = 'photo';
      state.exposure = 0;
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

  /* ───────────────────────── 터치 초점 · 노출 막대 · 핀치 줌 ───────────────────────── */
  let focusTimer = 0, stripTimer = 0;
  let focusHW = false;

  function hideExposureStrip() {
    exposureStrip.hidden = true;
    clearTimeout(stripTimer); stripTimer = 0;
  }
  function hideFocusUI(immediate) {
    focusRing.classList.remove('show');
    clearTimeout(focusTimer); focusTimer = 0;
    if (immediate) hideExposureStrip();
  }
  function scheduleStripHide(ms) {
    clearTimeout(stripTimer);
    stripTimer = setTimeout(() => {
      exposureStrip.hidden = true;
      focusRing.classList.remove('show');
    }, ms || 3000);
  }
  function positionExposureStrip(px, py, bw, bh) {
    const sw = 34, sh = 136;
    let left = px + 52;
    if (left + sw > bw - 6) left = px - 52 - sw;
    left = clamp(left, 6, Math.max(6, bw - sw - 6));
    const top = clamp(py - sh / 2, 6, Math.max(6, bh - sh - 6));
    exposureStrip.style.left = left + 'px';
    exposureStrip.style.top = top + 'px';
  }

  async function applyHardwareFocus(nx, ny) {
    const caps = trackCaps || {};
    const modes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
    focusHW = false;
    if (!modes.length) return;
    const c = {};
    if (modes.includes('single-shot') && caps.pointsOfInterest === true) {
      c.focusMode = 'single-shot';
      c.pointsOfInterest = [{ x: nx, y: ny }];
    } else if (modes.includes('continuous') && caps.pointsOfInterest === true) {
      c.focusMode = 'continuous';
      c.pointsOfInterest = [{ x: nx, y: ny }];
    } else if (modes.includes('single-shot')) {
      c.focusMode = 'single-shot';
    } else {
      return;
    }
    focusHW = await applyTrackAdvanced(c);
  }

  function handleFocusTap(cx, cy) {
    if (state.mode !== 'camera' || state.resultOpen) return;
    const r = viewBox.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = clamp((cx - r.left) / r.width, 0, 1);
    const ny = clamp((cy - r.top) / r.height, 0, 1);
    state.focusPoint = { x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 };
    const size = 78;
    const px = clamp(cx - r.left, size / 2 + 4, Math.max(size / 2 + 4, r.width - size / 2 - 4));
    const py = clamp(cy - r.top, size / 2 + 4, Math.max(size / 2 + 4, r.height - size / 2 - 4));
    focusRing.style.left = px + 'px';
    focusRing.style.top = py + 'px';
    focusRing.classList.remove('show');
    void focusRing.offsetWidth;
    focusRing.classList.add('show');
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => { focusRing.classList.remove('show'); }, 1450);
    positionExposureStrip(px, py, r.width, r.height);
    exposureStrip.hidden = false;
    scheduleStripHide(3200);
    applyHardwareFocus(nx, ny);
  }

  // 노출 막대 드래그
  let expDragging = false;
  function expFromClientY(cy) {
    const tr = expTrack.getBoundingClientRect();
    if (!tr.height) return state.exposure;
    const v = (1 - (cy - tr.top) / tr.height) * 4 - 2;
    return clamp(Math.round(v * 2) / 2, -2, 2);
  }
  exposureStrip.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    expDragging = true;
    try { exposureStrip.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    setExposure(expFromClientY(e.clientY), { fromStrip: true });
  });
  exposureStrip.addEventListener('pointermove', (e) => {
    if (!expDragging) return;
    setExposure(expFromClientY(e.clientY), { fromStrip: true });
  });
  const endExpDrag = () => {
    if (!expDragging) return;
    expDragging = false;
    scheduleStripHide(1600);
  };
  exposureStrip.addEventListener('pointerup', endExpDrag);
  exposureStrip.addEventListener('pointercancel', endExpDrag);
  window.addEventListener('pointerup', endExpDrag);

  // 뷰파인더 터치: 한 손가락 탭 = 초점 / 두 손가락 = 핀치 줌
  const pointers = new Map();
  let tapStart = null;
  let pinch = null;
  viewBox.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'camera' || state.resultOpen) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      tapStart = { id: e.pointerId, x: e.clientX, y: e.clientY };
      pinch = null;
    } else if (pointers.size === 2) {
      const p = Array.from(pointers.values());
      pinch = { d0: Math.max(24, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)), z0: state.zoom };
      tapStart = null;
      hideFocusUI(true);
    }
  });
  window.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const p = Array.from(pointers.values());
      const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      const z = clamp(Math.round(pinch.z0 * (d / pinch.d0) * 10) / 10, 1, 2);
      if (z !== state.zoom) {
        state.zoom = z;
        syncUI();
      }
    }
  });
  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pinch) {
      if (pointers.size < 2) {
        pinch = null;
        const target = ZOOM_STEPS.reduce((best, s) => (Math.abs(s - state.zoom) < Math.abs(best - state.zoom) ? s : best), ZOOM_STEPS[0]);
        setZoom(target);
      }
      return;
    }
    if (tapStart && tapStart.id === e.pointerId) {
      const dx = e.clientX - tapStart.x, dy = e.clientY - tapStart.y;
      tapStart = null;
      if (Math.hypot(dx, dy) < 12) handleFocusTap(e.clientX, e.clientY);
    }
  }
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);

  /* ───────────────────────── 비교(꾹 누르기 · 톡 토글) ───────────────────────── */
  /* v3.5: 길게 꾹 누르면 누르는 동안만 원본, 짧게 톡하면 원본 고정(토글) — 다시 톡하면 보정 화면 복귀 */
  const COMPARE_TAP_MS = 320;
  let comparePressed = false, compareDownAt = 0, compareWasLatched = false;

  function paintCompareButton() {
    compareBadge.hidden = !state.compare;
    btnCompare.classList.toggle('active', state.compare);
    btnCompare.setAttribute('aria-pressed', state.compare ? 'true' : 'false');
    const lab = btnCompare.querySelector('span');
    if (lab) lab.textContent = state.compareLatch ? '보정' : '원본';
    btnCompare.setAttribute('aria-label', state.compareLatch ? '누르면 보정 화면으로 돌아가기' : '짧게 누르면 원본 고정 · 길게 누르면 원본 보기');
  }

  function setCompare(on) {
    if (state.compare === !!on) { paintCompareButton(); return; }
    state.compare = !!on;
    paintCompareButton();
    if (state.mode === 'photo' && !state.resultOpen) schedulePhotoPreview();
  }

  function clearCompareLatch() {
    if (!state.compareLatch && !state.compare) return;
    comparePressed = false;
    state.compareLatch = false;
    setCompare(false);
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
        if (state.resultOpen && resultItem) {
          // v3.2 연속 촬영 갤러리: 그 사진에만 미세 보정 적용(촬영 시점 파라미터에 반영, 카메라 전역 보정은 유지)
          if (t.kind === 'adj') resultItem.params.adj[t.key] = Math.round(clamp(v, -50, 100));
          else resultItem.params.presetStrength = Math.round(clamp(v, 0, 100));
          paintRange(el, $('#' + t.out), v, t.min, t.max);
          scheduleResultPreview();
          schedulePersistItem(resultItem);
          return;
        }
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
    btnTimer.addEventListener('click', cycleTimer);

    // 화면 비율 · 플래시 · 노출
    ratioSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-ratio]');
      if (b) setRatio(b.dataset.ratio);
    });
    flashSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-flash]');
      if (b) setFlashMode(b.dataset.flash);
    });
    sldExposure.addEventListener('input', () => setExposure(Number(sldExposure.value)));

    // 줌 필
    zoomBar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-zoom]');
      if (b) setZoom(Number(b.dataset.zoom));
    });

    tgLevel.addEventListener('click', () => setLevel(!state.level));
    tgSound.addEventListener('click', () => setShutterSound(!state.shutterSound));
    if (tgContinuous) tgContinuous.addEventListener('click', () => setContinuous(!state.continuous));
    if (btnRecent) btnRecent.addEventListener('click', () => openGalleryAt(0));
    if (galPrev) galPrev.addEventListener('click', () => stepGallery(-1));
    if (galNext) galNext.addEventListener('click', () => stepGallery(1));
    if (deleteShotBtn) deleteShotBtn.addEventListener('click', deleteCurrentShot);
    if (clearAllBtn) clearAllBtn.addEventListener('click', requestClearAll);
    const confirmCancelBtn = $('#confirmCancel');
    const confirmOkBtn = $('#confirmOk');
    if (confirmCancelBtn) confirmCancelBtn.addEventListener('click', closeConfirm);
    if (confirmOkBtn) confirmOkBtn.addEventListener('click', runConfirm);
    if (confirmModalEl) confirmModalEl.addEventListener('click', (e) => { if (e.target === confirmModalEl) closeConfirm(); });

    // v3.2 최근 사진 갤러리 좌우 스와이프(사진 영역에서 손가락을 좌우로)
    let swipeX = 0, swipeY = 0, swipeOn = false;
    if (resultStage) {
      resultStage.addEventListener('pointerdown', (e) => { swipeOn = true; swipeX = e.clientX; swipeY = e.clientY; });
      resultStage.addEventListener('pointerup', (e) => {
        if (!swipeOn) return;
        swipeOn = false;
        const dx = e.clientX - swipeX, dy = e.clientY - swipeY;
        if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) stepGallery(dx < 0 ? 1 : -1);
      });
      resultStage.addEventListener('pointercancel', () => { swipeOn = false; });
    }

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

    // 비교 버튼 v3.5: 짧게 톡 = 원본 고정(토글) / 길게 꾹 = 누르는 동안만 원본 / 고정 중 다시 톡 = 보정 복귀
    btnCompare.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (comparePressed) return;
      comparePressed = true;
      compareDownAt = performance.now();
      compareWasLatched = !!state.compareLatch;
      if (!compareWasLatched) { state.compareLatch = false; setCompare(true); }
      try { btnCompare.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    const endCompare = (force) => {
      if (!comparePressed) return;
      comparePressed = false;
      const held = performance.now() - compareDownAt;
      if (force) { state.compareLatch = false; setCompare(false); return; }
      if (compareWasLatched) {
        state.compareLatch = false;
        setCompare(false);
      } else if (held < COMPARE_TAP_MS) {
        state.compareLatch = true;    // 짧은 탭 = 원본 고정
        setCompare(true);
      } else {
        state.compareLatch = false;   // 꾹 누름 = 떼면 복귀
        setCompare(false);
      }
    };
    btnCompare.addEventListener('pointerup', () => endCompare(false));
    btnCompare.addEventListener('pointercancel', () => endCompare(true));
    btnCompare.addEventListener('lostpointercapture', () => endCompare(true));
    btnCompare.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => { if (comparePressed) endCompare(false); else if (state.compare && !state.compareLatch) setCompare(false); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearCompareLatch(); });

    // 결과 모달
    closeResultBtn.addEventListener('click', closeResult);
    retakeBtn.addEventListener('click', closeResult);
    saveBtn.addEventListener('click', () => onSave('file'));
    shareBtn.addEventListener('click', () => onSave('share'));
    if (iosSaveClose) iosSaveClose.addEventListener('click', () => closeIOSSaveOverlay());
    if (iosSaveOverlay) iosSaveOverlay.addEventListener('click', (e) => { if (e.target === iosSaveOverlay) closeIOSSaveOverlay(); });

    // 도움말
    btnHelp.addEventListener('click', () => { helpModal.hidden = false; });
    closeHelpBtn.addEventListener('click', () => { helpModal.hidden = true; });

    // 키보드: Esc로 모달 닫기
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (confirmModalEl && !confirmModalEl.hidden) closeConfirm();
        else if (iosSaveOverlay && !iosSaveOverlay.hidden) closeIOSSaveOverlay();
        else if (!resultModal.hidden) closeResult();
        else if (!helpModal.hidden) helpModal.hidden = true;
      }
    });
  }

  /* v3.1: 아이폰·아이패드는 큰 '저장하기' 하나로 통일 — 보조 '사진 앱 공유' 링크 숨김 · 안내 문구 교체 */
  function applyIOSSaveUI() {
    if (!IS_IOS) return;
    document.body.classList.add('is-ios');
    if (shareBtn) shareBtn.hidden = true;
    if (saveHintEl) saveHintEl.innerHTML = "💡 <b>저장하기</b> → <b>'이미지 저장'</b>으로 사진 앱에 바로 저장돼요 (미리보기 화면 X)";
  }

  /* ───────────────────────── 서비스워커 ───────────────────────── */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      // v3.2.1: 새 배포가 첫 실행에 바로 반영되도록 등록 직후 SW 업데이트를 즉시 확인(HTTP 캐시 우회)
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => { /* ignored */ });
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
      ratio: state.ratio, zoom: state.zoom, zoomHardware: zoomHW, exposure: state.exposure, expHardware: expHW,
      flashMode: state.flashMode, shutterSound: state.shutterSound, level: state.level, levelTilt,
      lastFlashUsed: state.lastFlashUsed, focusPoint: state.focusPoint, focusHardware: focusHW,
      caps: describeCaps(), soundEvents: soundLog.slice(), constraints: constraintLog.slice(),
      captureRect: (state.cameraReady && videoEl.videoWidth) ? computeCaptureRect(videoEl.videoWidth, videoEl.videoHeight) : null,
      presetId: state.presetId, presetStrength: state.presetStrength, adj: state.adj,
      compare: state.compare, compareLatch: state.compareLatch, lookInfo: lookInfoEl ? lookInfoEl.textContent : '', tab: state.tab, sheetOpen: state.sheetOpen, fit: state.fit,
      cameraReady: state.cameraReady, resultOpen: state.resultOpen,
      continuous: state.continuous, recentCount: recentShots.length, resultItemId: resultItem ? resultItem.id : null,
      galleryIndex: resultItem ? galleryOrder().indexOf(resultItem) : -1,
      resultSaved: !!(resultShot && resultShot.saved), recentUnsaved: recentShots.filter((it) => !it.saved).length,
    })); },
    get recent() { return recentShots.map((it) => ({ id: it.id, w: it.w, h: it.h, thumb: !!it.thumb, hasBlob: !!it.blob, mirror: it.mirror,
      saved: !!it.saved, dbKey: it.dbKey, rawCached: !!it.rawCanvas, params: JSON.parse(JSON.stringify(it.params)) })); },
    get isWebGL() { return !!rendererA.isWebGL; },
    get isIOS() { return IS_IOS; },
    get savePrepared() { return !!(resultRaw && preparedBlob && preparedBlob.sig === resultSignature()); },
    get overlayOpen() { return !!(iosSaveOverlay && !iosSaveOverlay.hidden); },
    get gpu() { return rendererA.gpu; },
    get previewLong() { return previewLong; },
    get previewSize() { return { w: viewCanvas.width, h: viewCanvas.height }; },
    get resultSize() { return { w: resultCanvas.width, h: resultCanvas.height }; },
    get videoInfo() { return { w: videoEl.videoWidth, h: videoEl.videoHeight, ready: videoEl.readyState, paused: videoEl.paused }; },
    snapshotDataURL,
    resultDataURL,
    renderNow,
    selectPreset, setAdj, setStrength, resetAll, setMirror, setGrid, setTimer, switchTab, setCompare,
    setSheet, setFit, cycleTimer, setRatio, setFlashMode, setZoom, setExposure, setLevel, setShutterSound,
    setContinuous, openGalleryAt, stepGallery, deleteCurrentShot, requestClearAll, clearAllShots, markCurrentShotSaved,
    async whenDbIdle() {
      for (let i = 0; i < 600; i++) {
        if (pendingPersists === 0) {
          const c = dbChain;
          await c;
          await new Promise((r) => setTimeout(r, 0));
          if (pendingPersists === 0 && c === dbChain) return true;
        }
        await new Promise((r) => setTimeout(r, 20));
      }
      return false;
    },
    async dbList() {
      const recs = await dbOp('readonly', (store) => store.getAll());
      return (Array.isArray(recs) ? recs : []).map((r) => ({ id: r.id, localId: r.localId, saved: !!r.saved, w: r.w, h: r.h,
        mirror: !!r.mirror, thumb: !!r.thumb, blob: r.blob ? r.blob.size : 0, hasDataUrl: !!r.dataUrl,
        createdAt: r.createdAt, params: r.params }));
    },
    openHelp() { helpModal.hidden = false; },
  };

  /* ───────────────────────── 시작 ───────────────────────── */
  async function init() {
    buildChips();
    applyIOSSaveUI();
    syncUI();
    switchTab(state.tab, { open: false });
    setSheet(false);
    bindEvents();
    registerSW();
    if (state.level) enableOrientation();
    rafId = requestAnimationFrame(loop);
    restoreShotsFromDB().catch(() => {});
    await startCamera(state.facing);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

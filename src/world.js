import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mulberry32, rngRange, canvasTexture, noiseFill, makeCanvas, softCircleTexture, clamp,
} from './utils.js';
import { addCityDetails } from './details.js';

export const WORLD = {
  grid: 160,
  roadW: 22,
  minRoad: -4,
  maxRoad: 4,
  half: 720,
  blockSize: 138,
  bound: 700,
};

const TILE = 8; // metres per facade texture tile

/* ============================================================
   TIME OF DAY PRESETS
   ============================================================ */
const PRESETS = {
  day: {
    label: 'DAY',
    top: 0x2a78cf, mid: 0x78c2f2, horizon: 0xe4f3ff, ground: 0x9fb3c4,
    sunColor: 0xfff4de, sunDir: new THREE.Vector3(0.46, 0.74, 0.32).normalize(),
    sunIntensity: 3.2, hemiSky: 0xbfe4ff, hemiGround: 0x5b5a4a, hemiIntensity: 1.05,
    fog: 0xcfe6f7, fogDensity: 0.00105, window: 0.12, bulb: 0.25, neon: 0.45,
    stars: 0.0, cloud: 0.62, cloudColor: 0xffffff, bloom: 0.32, exposure: 1.1, headlights: false,
  },
  sunset: {
    label: 'SUNSET',
    top: 0x141c3f, mid: 0x8c3f63, horizon: 0xffa25e, ground: 0x4a2f35,
    sunColor: 0xffc27a, sunDir: new THREE.Vector3(-0.66, 0.15, -0.52).normalize(),
    sunIntensity: 2.6, hemiSky: 0xff9d76, hemiGround: 0x2a1c28, hemiIntensity: 0.62,
    fog: 0xd98a6a, fogDensity: 0.00135, window: 0.95, bulb: 1.7, neon: 1.25,
    stars: 0.08, cloud: 0.5, cloudColor: 0xffd2b8, bloom: 0.55, exposure: 1.1, headlights: true,
  },
  night: {
    label: 'NIGHT',
    top: 0x01030b, mid: 0x061027, horizon: 0x142244, ground: 0x05070d,
    sunColor: 0xcfe0ff, sunDir: new THREE.Vector3(-0.3, 0.62, 0.4).normalize(),
    sunIntensity: 0.55, hemiSky: 0x1b2b4d, hemiGround: 0x04060a, hemiIntensity: 0.4,
    fog: 0x070d1a, fogDensity: 0.0018, window: 2.3, bulb: 3.2, neon: 1.9,
    stars: 1.0, cloud: 0.0, cloudColor: 0x22304a, bloom: 0.8, exposure: 1.1, headlights: true,
  },
};

const hex = (c) => '#' + c.toString(16).padStart(6, '0');

/* ============================================================
   PROCEDURAL TEXTURES
   ============================================================ */
function makeAsphalt() {
  const rng = mulberry32(1337);
  const S = 1024;
  return canvasTexture(S, S, (ctx, w, h) => {
    // Base dark charcoal asphalt
    const base = '#1a1c1e';
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1f2123');
    g.addColorStop(0.5, '#1a1c1e');
    g.addColorStop(1, '#1f2123');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Fine mineral aggregate grain - high frequency noise
    const img = ctx.createImageData(w, h);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const n = (rng() - 0.5) * 18;
      const baseVal = 28;
      data[i] = baseVal + n;      // R
      data[i + 1] = baseVal + n;  // G
      data[i + 2] = baseVal + n;  // B
      data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);

    // Subtle tonal variation - large scale patches
    for (let i = 0; i < 12; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const r = 60 + rng() * 120;
      const g2 = ctx.createRadialGradient(x, y, 0, x, y, r);
      const val = 255 + (rng() - 0.5) * 20;
      g2.addColorStop(0, `rgba(${val},${val},${val},${0.02 + rng() * 0.03})`);
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.6, rng() * Math.PI * 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Faint tire wear paths in driving lanes (subtle dark streaks)
    const lanePositions = [w * 0.25, w * 0.75];
    for (const lx of lanePositions) {
      for (let i = 0; i < 8; i++) {
        const y = rng() * h * 0.8 + h * 0.1;
        const len = 80 + rng() * 160;
        const g3 = ctx.createLinearGradient(lx - 20, y, lx + 20, y + len);
        g3.addColorStop(0, 'rgba(10,10,10,0)');
        g3.addColorStop(0.5, 'rgba(8,8,8,0.15)');
        g3.addColorStop(1, 'rgba(10,10,10,0)');
        ctx.fillStyle = g3;
        ctx.fillRect(lx - 18, y, 36, len);
      }
    }

    // Subtle surface cracks (very faint)
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = 'rgba(15,15,15,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const x = rng() * w;
      const y = rng() * h;
      ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) {
        ctx.lineTo(x + rngRange(rng, -40, 40), y + rngRange(rng, 20, 80));
      }
      ctx.stroke();
    }
  }, { anisotropy: 16 });
}

function makeAsphaltBump() {
  const rng = mulberry32(9917);
  const S = 1024;
  return canvasTexture(S, S, (ctx, w, h) => {
    // Base mid-gray
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);

    // High-frequency aggregate texture
    const img = ctx.createImageData(w, h);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const n = (rng() - 0.5) * 24;
      const base = 128;
      data[i] = base + n;
      data[i + 1] = base + n;
      data[i + 2] = base + n;
      data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);

    // Larger aggregate stones
    for (let i = 0; i < 200; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const r = 2 + rng() * 4;
      const val = 100 + rng() * 60;
      ctx.fillStyle = `rgb(${val},${val},${val})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine surface scratches
    ctx.strokeStyle = 'rgba(100,100,100,0.3)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 300; i++) {
      ctx.beginPath();
      const x = rng() * w;
      const y = rng() * h;
      ctx.moveTo(x, y);
      ctx.lineTo(x + rngRange(rng, -15, 15), y + rngRange(rng, 5, 25));
      ctx.stroke();
    }
  }, { anisotropy: 8 });
}

function makeSidewalk() {
  const rng = mulberry32(77);
  return canvasTexture(256, 256, (ctx, w, h) => {
    noiseFill(ctx, w, h, '#6c6f72', 22, 0.5, rng);
    ctx.strokeStyle = 'rgba(20,22,25,0.45)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(0, (i * h) / 2); ctx.lineTo(w, (i * h) / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo((i * w) / 2, 0); ctx.lineTo((i * w) / 2, h); ctx.stroke();
    }
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = `rgba(255,255,255,${rng() * 0.05})`;
      ctx.fillRect(rng() * w, rng() * h, 2, 2);
    }
  });
}

function makeGrass() {
  const rng = mulberry32(2024);
  return canvasTexture(256, 256, (ctx, w, h) => {
    noiseFill(ctx, w, h, '#3d5a32', 34, 0.5, rng);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(${40 + rng() * 40},${80 + rng() * 60},${35 + rng() * 30},${0.25 + rng() * 0.4})`;
      ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1 + rng() * 3);
    }
  });
}

function makeConcrete() {
  const rng = mulberry32(909);
  return canvasTexture(256, 256, (ctx, w, h) => {
    noiseFill(ctx, w, h, '#4a4d52', 20, 0.5, rng);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(0, (i * h) / 2); ctx.lineTo(w, (i * h) / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo((i * w) / 2, 0); ctx.lineTo((i * w) / 2, h); ctx.stroke();
    }
  });
}

function makeCrosswalk() {
  const S = 512;
  return canvasTexture(S, S, (ctx, w, h) => {
    // Base transparent
    ctx.clearRect(0, 0, w, h);
    
    // Zebra stripes - wider, more realistic
    const stripeWidth = 48;
    const gapWidth = 48;
    const numStripes = Math.ceil(h / (stripeWidth + gapWidth));
    
    for (let i = 0; i < numStripes; i++) {
      const y = i * (stripeWidth + gapWidth);
      // Slight variation in stripe color for realism
      const brightness = 235 + Math.floor(Math.random() * 15);
      ctx.fillStyle = `rgb(${brightness},${brightness},${brightness})`;
      ctx.fillRect(w * 0.08, y, w * 0.84, stripeWidth);
      
      // Subtle edge wear
      const g = ctx.createLinearGradient(0, y, 0, y + stripeWidth);
      g.addColorStop(0, 'rgba(0,0,0,0.02)');
      g.addColorStop(0.5, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.02)');
      ctx.fillStyle = g;
      ctx.fillRect(w * 0.08, y, w * 0.84, stripeWidth);
    }
    
    // Edge highlight
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, h - 2, w, 2);
  }, { srgb: true, anisotropy: 8 });
}

const BUILDING_VARIANTS = [
  { base: '#2c3037', win: '#0a0e14', lit: '#ffd79c', cols: 4, rows: 3, glass: false, pattern: 'punched' },
  { base: '#1a2634', win: '#0a1622', lit: '#a9e2ff', cols: 5, rows: 4, glass: true, pattern: 'vertical' },
  { base: '#4b3730', win: '#150f0d', lit: '#ffcf8a', cols: 3, rows: 3, glass: false, pattern: 'arched' },
  { base: '#555a63', win: '#0d1015', lit: '#ffe6bb', cols: 4, rows: 3, glass: false, pattern: 'ribbon' },
  { base: '#242a33', win: '#0b1017', lit: '#c8f4ff', cols: 6, rows: 5, glass: true, pattern: 'vertical' },
];

function makeFacade(variant, seed) {
  const rng = mulberry32(seed);
  const W = 256, H = 256;
  const albedo = makeCanvas(W, H);
  const emissive = makeCanvas(W, H);
  const a = albedo.getContext('2d');
  const e = emissive.getContext('2d');
  a.fillStyle = variant.base;
  a.fillRect(0, 0, W, H);
  e.fillStyle = '#000000';
  e.fillRect(0, 0, W, H);

  // facade noise
  const img = a.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rng() - 0.5) * 16;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  a.putImageData(img, 0, 0);

  const cw = W / variant.cols;
  const ch = H / variant.rows;
  for (let r = 0; r < variant.rows; r++) {
    /* ribbon windows: continuous horizontal bands with thin mullions */
    if (variant.pattern === 'ribbon') {
      const ry = r * ch + ch * 0.28;
      const rh = ch * 0.42;
      a.fillStyle = 'rgba(0,0,0,0.35)';
      a.fillRect(0, ry - 3, W, rh + 6);
      a.fillStyle = variant.win;
      a.fillRect(0, ry, W, rh);
      a.fillStyle = variant.base;
      for (let x = 0; x <= W; x += cw) a.fillRect(x, ry, 3, rh);
      if (rng() < 0.4) {
        e.fillStyle = variant.lit;
        e.globalAlpha = 0.6;
        e.fillRect(0, ry, W, rh);
        e.globalAlpha = 1;
      }
      continue;
    }
    for (let c = 0; c < variant.cols; c++) {
      let x = c * cw + cw * 0.16;
      let y = r * ch + ch * 0.18;
      let ww = cw * 0.68;
      let wh = ch * 0.58;
      if (variant.pattern === 'vertical') {
        ww = cw * 0.5;
        x = c * cw + cw * 0.25;
        wh = ch * 0.82;
      } else if (variant.pattern === 'punched') {
        ww = cw * 0.52;
        wh = ch * 0.5;
        x = c * cw + cw * 0.24;
        y = r * ch + ch * 0.24;
      }
      a.fillStyle = variant.win;
      if (variant.pattern === 'arched') {
        a.beginPath();
        a.moveTo(x, y + wh);
        a.lineTo(x, y + wh * 0.42);
        a.quadraticCurveTo(x + ww / 2, y - wh * 0.18, x + ww, y + wh * 0.42);
        a.lineTo(x + ww, y + wh);
        a.closePath();
        a.fill();
      } else {
        a.fillRect(x, y, ww, wh);
      }
      if (variant.glass) {
        const g = a.createLinearGradient(x, y, x + ww, y + wh);
        g.addColorStop(0, 'rgba(120,190,255,0.22)');
        g.addColorStop(0.5, 'rgba(20,40,60,0.04)');
        g.addColorStop(1, 'rgba(200,230,255,0.18)');
        a.fillStyle = g;
        a.fillRect(x, y, ww, wh);
      }
      // sill + lintel
      a.fillStyle = 'rgba(255,255,255,0.08)';
      a.fillRect(x - 2, y + wh, ww + 4, 2);
      a.fillStyle = 'rgba(0,0,0,0.3)';
      a.fillRect(x, y, ww, 3);
      if (rng() < (variant.glass ? 0.42 : 0.3)) {
        e.fillStyle = variant.lit;
        e.globalAlpha = 0.55 + rng() * 0.45;
        e.fillRect(x + 1, y + 2, ww - 2, wh - 4);
        e.globalAlpha = 1;
        a.fillStyle = variant.lit;
        a.globalAlpha = 0.32;
        a.fillRect(x + 1, y + 2, ww - 2, wh - 4);
        a.globalAlpha = 1;
      }
    }
  }

  const mk = (canvas) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: mk(albedo), emissive: mk(emissive) };
}

function makeFacadeBump() {
  const rng = mulberry32(8811);
  return canvasTexture(128, 128, (c, w, h) => {
    noiseFill(c, w, h, '#808080', 42, 0.7, rng);
    for (let y = 0; y < h; y += 42) {
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.fillRect(0, y, w, 2);
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(0, y + 2, w, 2);
    }
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = 'rgba(0,0,0,0.2)';
      c.fillRect(x, 0, 2, h);
    }
  }, { anisotropy: 4 });
}

function makeEnvMap(renderer, preset) {
  const c = makeCanvas(512, 256);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, hex(preset.top));
  g.addColorStop(0.42, hex(preset.mid));
  g.addColorStop(0.5, hex(preset.horizon));
  g.addColorStop(0.56, hex(preset.ground));
  g.addColorStop(1, hex(preset.ground));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);

  // sun / moon glow
  const sx = 512 * 0.68;
  const sy = 256 * 0.36;
  const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 70);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.15, hex(preset.sunColor));
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 512, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const env = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose();
  tex.dispose();
  return env;
}

/* ============================================================
   SKY
   ============================================================ */
function createSky() {
  const uniforms = {
    uTop: { value: new THREE.Color(0x2a78cf) },
    uMid: { value: new THREE.Color(0x78c2f2) },
    uHorizon: { value: new THREE.Color(0xe4f3ff) },
    uGround: { value: new THREE.Color(0x9fb3c4) },
    uSunColor: { value: new THREE.Color(0xfff4de) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
    uCloudColor: { value: new THREE.Color(0xffffff) },
    uCloud: { value: 0.6 },
    uStars: { value: 0 },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 uTop, uMid, uHorizon, uGround, uSunColor, uSunDir, uCloudColor;
      uniform float uCloud, uStars, uTime;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }
      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;

        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.32, h));
        col = mix(col, uTop, smoothstep(0.22, 0.95, h));
        col = mix(uGround, col, smoothstep(-0.35, 0.005, h));

        float sd = max(dot(dir, uSunDir), 0.0);
        float disc = smoothstep(0.99955, 0.99988, sd);
        col += uSunColor * disc * 9.0;
        col += uSunColor * pow(sd, 22.0) * 0.5;
        col += uSunColor * pow(sd, 4.0) * 0.12;

        if (h > 0.015) {
          vec2 cuv = dir.xz / (h + 0.16) * 0.55;
          float n = fbm(cuv * 1.9 + vec2(uTime * 0.006, uTime * 0.002));
          float mask = smoothstep(0.52, 0.8, n) * smoothstep(0.015, 0.2, h) * uCloud;
          col = mix(col, uCloudColor, mask * 0.9);
        }

        if (uStars > 0.01 && h > 0.0) {
          vec2 sp = dir.xz / (h + 0.3) * 90.0;
          vec2 id = floor(sp);
          vec2 f = fract(sp) - 0.5;
          float r = hash(id);
          float star = smoothstep(0.32, 0.0, length(f)) * step(0.9915, r);
          float tw = 0.65 + 0.35 * sin(uTime * 2.2 + r * 60.0);
          col += vec3(0.75, 0.86, 1.0) * star * uStars * tw;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1600, 48, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

/* ============================================================
   HELPERS
   ============================================================ */
function scaleBoxUV(geo, w, h, d, tile = TILE) {
  const uv = geo.attributes.uv;
  if (!uv) return;
  const arr = uv.array;
  const faces = [
    [d / tile, h / tile], [d / tile, h / tile],
    [w / tile, d / tile], [w / tile, d / tile],
    [w / tile, h / tile], [w / tile, h / tile],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = faces[f];
    for (let i = 0; i < 4; i++) {
      const idx = (f * 4 + i) * 2;
      arr[idx] *= su;
      arr[idx + 1] *= sv;
    }
  }
  uv.needsUpdate = true;
}

function addCollider(list, x, z, w, d) {
  list.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
}

/* ============================================================
   WORLD
   ============================================================ */
export function createWorld(scene, renderer, quality = 'high') {
  const rng = mulberry32(20260214);
  const colliders = [];
  const mapBlocks = [];
  const buildings = [];
  const houses = [];
  const traffic = [];
  const beaconMats = [];
  const animLights = [];
  let disposed = false;

  const isHigh = quality === 'high';
  const isLow = quality === 'low';
  const shadowSize = isHigh ? 2048 : isLow ? 512 : 1024;
  const trafficCount = isHigh ? 34 : isLow ? 10 : 22;
  const _t0 = performance.now();
  const _log = (label) => console.log('[world]', label, Math.round(performance.now() - _t0) + 'ms');

  /* ---------- sky ---------- */
  const sky = createSky();
  scene.add(sky.mesh);
  _log('sky');

  /* ---------- fog ---------- */
  scene.fog = new THREE.FogExp2(PRESETS.sunset.fog, PRESETS.sunset.fogDensity);

  /* ---------- lights ---------- */
  const hemi = new THREE.HemisphereLight(0xff9d76, 0x2a1c28, 0.62);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffc27a, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -105;
  sun.shadow.camera.right = 105;
  sun.shadow.camera.top = 105;
  sun.shadow.camera.bottom = -105;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 480;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);

  /* ---------- textures ---------- */
  const asphaltTex = makeAsphalt();
  asphaltTex.repeat.set(22 / 4, 1460 / 4);  // ~4m per repeat
  const asphaltBump = makeAsphaltBump();
  asphaltBump.repeat.set(22 / 4, 1460 / 4);
  const sidewalkTex = makeSidewalk();
  sidewalkTex.repeat.set(4, 4);
  const grassTex = makeGrass();
  grassTex.repeat.set(6, 6);
  const concreteTex = makeConcrete();
  concreteTex.repeat.set(3, 3);
  const crosswalkTex = makeCrosswalk();
  const facadeBump = makeFacadeBump();

  const facadeVariants = BUILDING_VARIANTS.map((v, i) => {
    const { map, emissive } = makeFacade(v, 100 + i * 31);
    const mat = new THREE.MeshStandardMaterial({
      map, bumpMap: facadeBump, bumpScale: 0.05,
      emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0.95,
      roughness: v.glass ? 0.28 : 0.78, metalness: v.glass ? 0.55 : 0.12,
      envMapIntensity: v.glass ? 1.1 : 0.45,
    });
    return mat;
  });

  const windowMats = facadeVariants;

  const roofMat = new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.92, metalness: 0.1 });
  const sidewalkMat = new THREE.MeshStandardMaterial({ map: sidewalkTex, roughness: 0.9, metalness: 0.05 });
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, metalness: 0 });
  const concreteMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.85, metalness: 0.08 });
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTex, bumpMap: asphaltBump, bumpScale: 0.025,
    color: 0xffffff, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.5,
  });

  const neonCyan = new THREE.MeshStandardMaterial({ color: 0x0e3d44, emissive: 0x25f4d0, emissiveIntensity: 1.2, roughness: 0.4 });
  const neonMagenta = new THREE.MeshStandardMaterial({ color: 0x3d0e24, emissive: 0xff2d6f, emissiveIntensity: 1.2, roughness: 0.4 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff0d0, emissive: 0xffd9a0, emissiveIntensity: 1.7, roughness: 0.4 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0x330008, emissive: 0xff1030, emissiveIntensity: 2.2, roughness: 0.4 });
  const neonMats = [neonCyan, neonMagenta];
  _log('textures');

  /* ---------- ground ---------- */
  const groundTex = makeGrass();
  groundTex.repeat.set(140, 140);
  const groundMat = new THREE.MeshStandardMaterial({ map: groundTex, color: 0x8b9a86, roughness: 1, metalness: 0 });
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(3200, 3200),
    groundMat
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  /* ---------- roads ---------- */
  const roadLen = 1460;
  
  // UV scaling: ~4m per repeat along length, ~4m across width
  asphaltTex.repeat.set(WORLD.roadW / 4, roadLen / 4);
  asphaltBump.repeat.set(WORLD.roadW / 4, roadLen / 4);
  
  // Road surface (single mesh per road, proper UV scaling)
  const roadGeo = new THREE.PlaneGeometry(WORLD.roadW, roadLen);
  const roadGeoV = roadGeo.clone();
  roadGeoV.rotateZ(Math.PI / 2);
  for (let k = WORLD.minRoad; k <= WORLD.maxRoad; k++) {
    const h = new THREE.Mesh(roadGeo, roadMat);
    h.rotation.x = -Math.PI / 2;
    h.position.set(0, 0.01, k * WORLD.grid);
    h.receiveShadow = true;
    scene.add(h);

    const v = new THREE.Mesh(roadGeoV, roadMat);
    v.rotation.x = -Math.PI / 2;
    v.position.set(k * WORLD.grid, 0.012, 0);
    v.receiveShadow = true;
    scene.add(v);
  }

  // Lane markings as InstancedMesh (no stretching, proper UV, high performance)
  const centerDashGeo = new THREE.PlaneGeometry(0.15, 3);
  const centerLineMat = new THREE.MeshBasicMaterial({
    color: 0xe0b23c, transparent: true, opacity: 0.95, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide,
  });
  
  const edgeLineGeo = new THREE.PlaneGeometry(0.12, roadLen);
  const edgeLineMat = new THREE.MeshBasicMaterial({
    color: 0xd8d9d2, transparent: true, opacity: 0.95, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide,
  });
  
  const laneDashGeo = new THREE.PlaneGeometry(0.1, 3);
  const laneDashMat = new THREE.MeshBasicMaterial({
    color: 0xcfd2cc, transparent: true, opacity: 0.9, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide,
  });

  const dashCount = Math.floor(roadLen / 12) + 1; // 12m = 3m dash + 9m gap
  
  const centerDashMatrices = [];
  const edgeLineMatrices = [];
  const laneDashMatrices = [];
  
  const dummy = new THREE.Object3D();
  
  for (let k = WORLD.minRoad; k <= WORLD.maxRoad; k++) {
    const roadPos = k * WORLD.grid;
    
    // Horizontal road (X direction) - center double yellow
    for (let i = 0; i < dashCount; i++) {
      const y = -roadLen / 2 + i * 12 + 1.5;
      dummy.position.set(-0.05, 0.02, roadPos + y);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      centerDashMatrices.push(dummy.matrix.clone());
      
      dummy.position.set(0.05, 0.02, roadPos + y);
      dummy.updateMatrix();
      centerDashMatrices.push(dummy.matrix.clone());
    }
    
    // Horizontal road - edge lines
    dummy.position.set(-WORLD.roadW / 2 - 0.06, 0.02, roadPos);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    edgeLineMatrices.push(dummy.matrix.clone());
    
    dummy.position.set(WORLD.roadW / 2 + 0.06, 0.02, roadPos);
    dummy.updateMatrix();
    edgeLineMatrices.push(dummy.matrix.clone());
    
    // Horizontal road - dashed lane separators (at 1/4 and 3/4 width)
    for (let i = 0; i < dashCount; i++) {
      const y = -roadLen / 2 + i * 12 + 1.5;
      dummy.position.set(-WORLD.roadW / 4, 0.02, roadPos + y);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      laneDashMatrices.push(dummy.matrix.clone());
      
      dummy.position.set(WORLD.roadW / 4, 0.02, roadPos + y);
      dummy.updateMatrix();
      laneDashMatrices.push(dummy.matrix.clone());
    }
    
    // Vertical road (Z direction) - center double yellow
    for (let i = 0; i < dashCount; i++) {
      const z = -roadLen / 2 + i * 12 + 1.5;
      dummy.position.set(roadPos - 0.05, 0.02, z);
      dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      centerDashMatrices.push(dummy.matrix.clone());
      
      dummy.position.set(roadPos + 0.05, 0.02, z);
      dummy.updateMatrix();
      centerDashMatrices.push(dummy.matrix.clone());
    }
    
    // Vertical road - edge lines
    dummy.position.set(roadPos, 0.02, -WORLD.roadW / 2 - 0.06);
    dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    edgeLineMatrices.push(dummy.matrix.clone());
    
    dummy.position.set(roadPos, 0.02, WORLD.roadW / 2 + 0.06);
    dummy.updateMatrix();
    edgeLineMatrices.push(dummy.matrix.clone());
    
    // Vertical road - dashed lane separators
    for (let i = 0; i < dashCount; i++) {
      const z = -roadLen / 2 + i * 12 + 1.5;
      dummy.position.set(roadPos, 0.02, -WORLD.roadW / 4 + z);
      dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      laneDashMatrices.push(dummy.matrix.clone());
      
      dummy.position.set(roadPos, 0.02, WORLD.roadW / 4 + z);
      dummy.updateMatrix();
      laneDashMatrices.push(dummy.matrix.clone());
    }
  }

  // Create InstancedMeshes for markings
  if (centerDashMatrices.length > 0) {
    const centerDashMesh = new THREE.InstancedMesh(centerDashGeo, centerLineMat, centerDashMatrices.length);
    centerDashMesh.frustumCulled = false;
    centerDashMesh.renderOrder = 1;
    centerDashMatrices.forEach((m, i) => centerDashMesh.setMatrixAt(i, m));
    centerDashMesh.instanceMatrix.needsUpdate = true;
    scene.add(centerDashMesh);
  }
  
  if (edgeLineMatrices.length > 0) {
    const edgeLineMesh = new THREE.InstancedMesh(edgeLineGeo, edgeLineMat, edgeLineMatrices.length);
    edgeLineMesh.frustumCulled = false;
    edgeLineMesh.renderOrder = 1;
    edgeLineMatrices.forEach((m, i) => edgeLineMesh.setMatrixAt(i, m));
    edgeLineMesh.instanceMatrix.needsUpdate = true;
    scene.add(edgeLineMesh);
  }
  
  if (laneDashMatrices.length > 0) {
    const laneDashMesh = new THREE.InstancedMesh(laneDashGeo, laneDashMat, laneDashMatrices.length);
    laneDashMesh.frustumCulled = false;
    laneDashMesh.renderOrder = 1;
    laneDashMatrices.forEach((m, i) => laneDashMesh.setMatrixAt(i, m));
    laneDashMesh.instanceMatrix.needsUpdate = true;
    scene.add(laneDashMesh);
  }

  // Intersection patches (clean asphalt at junctions)
  const interGeo = new THREE.PlaneGeometry(WORLD.roadW + 2, WORLD.roadW + 2);
  interGeo.rotateX(-Math.PI / 2);
  const interMat = new THREE.MeshStandardMaterial({ 
    map: asphaltTex, bumpMap: asphaltBump, bumpScale: 0.025,
    color: 0xffffff, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.5,
  });
  const intersections = [];
  for (let i = WORLD.minRoad; i <= WORLD.maxRoad; i++) {
    for (let j = WORLD.minRoad; j <= WORLD.maxRoad; j++) {
      intersections.push([i * WORLD.grid, j * WORLD.grid]);
    }
  }
  const interMesh = new THREE.InstancedMesh(interGeo, interMat, intersections.length);
  interMesh.receiveShadow = true;
  interMesh.frustumCulled = false;
  const dummy2 = new THREE.Object3D();
  intersections.forEach(([x, z], idx) => {
    dummy2.position.set(x, 0.02, z);
    dummy2.rotation.set(0, 0, 0);
    dummy2.scale.set(1, 1, 1);
    dummy2.updateMatrix();
    interMesh.setMatrixAt(idx, dummy2.matrix);
  });
  scene.add(interMesh);

  // Crosswalks - proper zebra stripes at intersections
  const cwGeo = new THREE.PlaneGeometry(4.0, WORLD.roadW - 0.5);
  cwGeo.rotateX(-Math.PI / 2);
  const cwMat = new THREE.MeshStandardMaterial({
    map: crosswalkTex, transparent: true, opacity: 0.95, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, color: 0xffffff,
    roughness: 0.9, metalness: 0,
  });
  const cwMesh = new THREE.InstancedMesh(cwGeo, cwMat, intersections.length * 4);
  cwMesh.frustumCulled = false;
  let cwIdx = 0;
  const off = WORLD.roadW / 2 + 3.0;
  for (const [x, z] of intersections) {
    const places = [
      { x: x + off, z, r: 0 }, { x: x - off, z, r: 0 },
      { x, z: z + off, r: Math.PI / 2 }, { x, z: z - off, r: Math.PI / 2 },
    ];
    for (const p of places) {
      dummy.position.set(p.x, 0.035, p.z);
      dummy.rotation.set(0, p.r, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cwMesh.setMatrixAt(cwIdx++, dummy.matrix);
    }
  }
  scene.add(cwMesh);

  /* ---------- raised concrete curbs (InstancedMesh) ---------- */
  const curbHeight = 0.18;
  const curbWidth = 0.38;
  const curbGeo = new THREE.BoxGeometry(WORLD.blockSize - 5, curbHeight, curbWidth);
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0xb8b9b2, roughness: 0.9, metalness: 0.05,
  });
  
  const curbMatrices = [];
  for (let k = WORLD.minRoad; k <= WORLD.maxRoad; k++) {
    const roadPos = k * WORLD.grid;
    for (let i = WORLD.minRoad; i < WORLD.maxRoad; i++) {
      const along = (i + 0.5) * WORLD.grid;
      const len = WORLD.blockSize - 5;
      for (const side of [-1, 1]) {
        // Horizontal road curbs
        dummy.position.set(along, curbHeight / 2 + 0.01, roadPos + side * (WORLD.roadW / 2 + curbWidth / 2));
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        curbMatrices.push(dummy.matrix.clone());
        
        // Vertical road curbs
        dummy.position.set(roadPos + side * (WORLD.roadW / 2 + curbWidth / 2), curbHeight / 2 + 0.01, along);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        curbMatrices.push(dummy.matrix.clone());
      }
    }
  }
  if (curbMatrices.length > 0) {
    const curbMesh = new THREE.InstancedMesh(curbGeo, curbMat, curbMatrices.length);
    curbMesh.receiveShadow = true;
    curbMesh.castShadow = true;
    curbMesh.frustumCulled = false;
    curbMatrices.forEach((m, i) => curbMesh.setMatrixAt(i, m));
    curbMesh.instanceMatrix.needsUpdate = true;
    scene.add(curbMesh);
  }

  /* ---------- sidewalk pavement at curbs (InstancedMesh) ---------- */
  const sidewalkWidth = 2.0;
  const sidewalkGeo = new THREE.PlaneGeometry(WORLD.blockSize - 5, sidewalkWidth);
  sidewalkGeo.rotateX(-Math.PI / 2);
  const sidewalkMat2 = new THREE.MeshStandardMaterial({
    map: sidewalkTex, roughness: 0.9, metalness: 0.05, side: THREE.DoubleSide,
  });
  
  const sidewalkMatrices = [];
  for (let k = WORLD.minRoad; k <= WORLD.maxRoad; k++) {
    const roadPos = k * WORLD.grid;
    for (let i = WORLD.minRoad; i < WORLD.maxRoad; i++) {
      const along = (i + 0.5) * WORLD.grid;
      const len = WORLD.blockSize - 5;
      for (const side of [-1, 1]) {
        // Horizontal road sidewalks
        dummy.position.set(along, 0.005, roadPos + side * (WORLD.roadW / 2 + 0.38 + sidewalkWidth / 2));
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sidewalkMatrices.push(dummy.matrix.clone());
        
        // Vertical road sidewalks
        dummy.position.set(roadPos + side * (WORLD.roadW / 2 + 0.38 + sidewalkWidth / 2), 0.005, along);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sidewalkMatrices.push(dummy.matrix.clone());
      }
    }
  }
  if (sidewalkMatrices.length > 0) {
    const sidewalkMesh = new THREE.InstancedMesh(sidewalkGeo, sidewalkMat2, sidewalkMatrices.length);
    sidewalkMesh.receiveShadow = true;
    sidewalkMesh.frustumCulled = false;
    sidewalkMatrices.forEach((m, i) => sidewalkMesh.setMatrixAt(i, m));
    sidewalkMesh.instanceMatrix.needsUpdate = true;
    scene.add(sidewalkMesh);
  }

  _log('roads');

  /* ---------- blocks ---------- */
  const blockCenters = [];
  for (let i = WORLD.minRoad; i < WORLD.maxRoad; i++) {
    for (let j = WORLD.minRoad; j < WORLD.maxRoad; j++) {
      blockCenters.push([(i + 0.5) * WORLD.grid, (j + 0.5) * WORLD.grid]);
    }
  }

  const treePositions = [];
  const plazaCenter = new THREE.Vector2(-80, -80);

  const buildingGeos = [];

  function addBuilding(x, z, w, d, h, variantIdx, neon, style = 'standard') {
    const parts = [];
    let topW = w;
    let topD = d;
    if (style === 'setback') {
      const h1 = h * 0.68;
      parts.push({ w, d, h: h1, y: 0 });
      topW = w * 0.62;
      topD = d * 0.62;
      parts.push({ w: topW, d: topD, h: h - h1, y: h1 });
    } else if (style === 'twin') {
      const gap = 2.8;
      const bw = (w - gap) / 2;
      parts.push({ w: bw, d, h, x: -(bw + gap) / 2 });
      parts.push({ w: bw, d, h, x: (bw + gap) / 2 });
    } else if (style === 'podium') {
      const h1 = h * 0.24;
      parts.push({ w, d, h: h1, y: 0 });
      topW = w * 0.52;
      topD = d * 0.52;
      parts.push({ w: topW, d: topD, h: h - h1, y: h1 });
    } else {
      parts.push({ w, d, h, y: 0 });
    }

    const mat = facadeVariants[variantIdx % facadeVariants.length];
    for (const p of parts) {
      const geo = new THREE.BoxGeometry(p.w, p.h, p.d);
      scaleBoxUV(geo, p.w, p.h, p.d, TILE);
      geo.translate(0, p.h / 2, 0);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x + (p.x || 0), 0.3 + (p.y || 0), z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      buildingGeos.push(geo);
    }
    addCollider(colliders, x, z, w + 0.6, d + 0.6);
    buildings.push({ x, z, w, d, h, variantIdx, neon, style });

    if (style === 'twin') {
      const gap = 2.8;
      const bw = (w - gap) / 2;
      for (const sx of [-1, 1]) {
        const roof = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.01, 0.5, d * 1.01), roofMat);
        roof.position.set(x + sx * (bw + gap) / 2, 0.3 + h + 0.2, z);
        roof.castShadow = true;
        scene.add(roof);
      }
    } else {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(topW * 1.005, 0.5, topD * 1.005), roofMat);
      roof.position.set(x, 0.3 + h + 0.2, z);
      roof.castShadow = true;
      roof.receiveShadow = true;
      scene.add(roof);
    }

    // rooftop detail
    if (h > 26 && rng() < 0.55) {
      const uw = rngRange(rng, 4, Math.max(5, w * 0.3));
      const ud = rngRange(rng, 4, Math.max(5, d * 0.3));
      const uh = rngRange(rng, 1.2, 3.2);
      const unit = new THREE.Mesh(new THREE.BoxGeometry(uw, uh, ud), roofMat);
      unit.position.set(x + rngRange(rng, -w * 0.2, w * 0.2), 0.3 + h + uh / 2, z + rngRange(rng, -d * 0.2, d * 0.2));
      unit.castShadow = true;
      scene.add(unit);
    }

    if (h > 105 && rng() < 0.7) {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 12, 6), roofMat);
      ant.position.set(x, 0.3 + h + 6, z);
      scene.add(ant);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), beaconMat);
      beacon.position.set(x, 0.3 + h + 12, z);
      scene.add(beacon);
      animLights.push({ mesh: beacon, base: 1.6, speed: 1.4 + rng() * 1.6, phase: rng() * 6 });
    }

    if (neon) {
      const mat = neonMats[Math.floor(rng() * neonMats.length)];
      const nw = 0.22;
      const stripH = h * 0.9;
      for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) {
        if (rng() < 0.35) continue;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(nw, stripH, nw), mat);
        strip.position.set(x + sx * (w / 2 - 0.05), 0.3 + stripH / 2 + 1, z + sz * (d / 2 - 0.05));
        scene.add(strip);
      }
    }
  }

  for (const [cx, cz] of blockCenters) {
    const isPlaza = Math.abs(cx - plazaCenter.x) < 1 && Math.abs(cz - plazaCenter.y) < 1;
    const dist = Math.hypot(cx, cz);
    const isPark = !isPlaza && rng() < 0.17;

    // base slab
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(WORLD.blockSize, 0.3, WORLD.blockSize),
      isPark ? grassMat : concreteMat
    );
    slab.position.set(cx, 0.15, cz);
    slab.receiveShadow = true;
    slab.castShadow = false;
    scene.add(slab);

    if (isPlaza) {
      mapBlocks.push({ x: cx, z: cz, size: WORLD.blockSize, type: 'plaza' });
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(7.4, 7.6, 0.18, 40),
        new THREE.MeshStandardMaterial({ color: 0x2c313a, roughness: 0.45, metalness: 0.5 })
      );
      pad.position.set(cx, 0.38, cz);
      pad.receiveShadow = true;
      scene.add(pad);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(6.5, 0.1, 8, 64),
        new THREE.MeshStandardMaterial({ color: 0x0b3b44, emissive: 0x25f4d0, emissiveIntensity: 2.0, roughness: 0.4 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(cx, 0.5, cz);
      scene.add(ring);
      // corner planters
      for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) {
        const planter = new THREE.Mesh(new THREE.BoxGeometry(6, 1.1, 6), concreteMat);
        planter.position.set(cx + sx * 44, 0.85, cz + sz * 44);
        planter.castShadow = true;
        planter.receiveShadow = true;
        scene.add(planter);
        treePositions.push({ x: cx + sx * 44, z: cz + sz * 44, s: 1.35 });
        addCollider(colliders, cx + sx * 44, cz + sz * 44, 6, 6);
      }
      continue;
    }

    if (isPark) {
      mapBlocks.push({ x: cx, z: cz, size: WORLD.blockSize, type: 'park' });
      const count = Math.floor(rngRange(rng, 10, 17));
      for (let t = 0; t < count; t++) {
        const tx = cx + rngRange(rng, -60, 60);
        const tz = cz + rngRange(rng, -60, 60);
        treePositions.push({ x: tx, z: tz, s: rngRange(rng, 0.9, 1.6) });
      }
      // small path
      const path = new THREE.Mesh(new THREE.PlaneGeometry(4, WORLD.blockSize - 8), concreteMat);
      path.rotation.x = -Math.PI / 2;
      path.position.set(cx, 0.305, cz);
      path.receiveShadow = true;
      scene.add(path);
      continue;
    }

    // quiet residential neighbourhoods on the outer ring
    if (dist > 430 && rng() < 0.22) {
      mapBlocks.push({ x: cx, z: cz, size: WORLD.blockSize, type: 'houses' });
      for (const [ox, oz] of [[-36, -28], [0, -28], [36, -28], [-36, 28], [0, 28], [36, 28]]) {
        if (rng() < 0.12) continue;
        const faceX = false;
        houses.push({
          x: cx + ox,
          z: cz + oz,
          w: rngRange(rng, 12, 16),
          d: rngRange(rng, 10, 13),
          h: rngRange(rng, 5.2, 7.4),
          variant: Math.floor(rng() * 5),
          roof: Math.floor(rng() * 3),
          garage: rng() < 0.45,
          faceX,
          side: Math.sign(oz),
        });
      }
      continue;
    }

    mapBlocks.push({ x: cx, z: cz, size: WORLD.blockSize, type: 'building' });
    const tallFactor = clamp(1.25 - dist / 1100, 0.35, 1.25);

    // landmark tower at the block just north-east of centre
    if (Math.abs(cx - 80) < 1 && Math.abs(cz - 80) < 1) {
      addBuilding(cx, cz, 74, 74, 205, 1, true);
      addBuilding(cx, cz, 40, 40, 248, 4, false);
      mapBlocks[mapBlocks.length - 1].type = 'landmark';
      // surrounding low blocks
      for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) {
        addBuilding(cx + sx * 38, cz + sz * 38, 22, 22, 18, 0, false);
      }
      continue;
    }

    const roll = rng();
    if (roll < 0.24) {
      const w = rngRange(rng, 46, 84);
      const d = rngRange(rng, 46, 84);
      const h = rngRange(rng, 46, 165) * tallFactor;
      const tall = h > 70;
      const variant = tall && rng() < 0.65 ? (rng() < 0.5 ? 1 : 4) : Math.floor(rng() * facadeVariants.length);
      const sr = rng();
      const style = sr < 0.22 ? 'setback' : sr < 0.34 ? 'podium' : sr < 0.42 ? 'twin' : 'standard';
      addBuilding(
        cx + rngRange(rng, -9, 9),
        cz + rngRange(rng, -9, 9),
        w, d, h,
        variant,
        h > 65 && rng() < 0.3,
        style
      );
    } else {
      for (let ci = 0; ci < 2; ci++) {
        for (let cj = 0; cj < 2; cj++) {
          if (rng() < 0.26) continue;
          const bx = cx + (ci ? 29.5 : -29.5) + rngRange(rng, -3, 3);
          const bz = cz + (cj ? 29.5 : -29.5) + rngRange(rng, -3, 3);
          const w = rngRange(rng, 27, 49);
          const d = rngRange(rng, 27, 49);
          const h = rngRange(rng, 16, 96) * tallFactor;
          const sr = rng();
          const style = sr < 0.18 ? 'twin' : sr < 0.3 ? 'setback' : sr < 0.38 ? 'podium' : 'standard';
          addBuilding(bx, bz, w, d, h, Math.floor(rng() * facadeVariants.length), h > 62 && rng() < 0.22, style);
        }
      }
    }

    // sidewalk trees
    if (rng() < 0.55) {
      for (let side = 0; side < 4; side++) {
        if (rng() < 0.45) continue;
        const t = rngRange(rng, -58, 58);
        let tx = cx, tz = cz;
        if (side === 0) { tx = cx + t; tz = cz - 63; }
        if (side === 1) { tx = cx + t; tz = cz + 63; }
        if (side === 2) { tx = cx - 63; tz = cz + t; }
        if (side === 3) { tx = cx + 63; tz = cz + t; }
        treePositions.push({ x: tx, z: tz, s: rngRange(rng, 0.7, 1.15) });
      }
    }
  }

  /* ---------- trees (instanced, natural leafy canopy) ---------- */
  const barkTex = canvasTexture(64, 256, (c, w, h) => {
    noiseFill(c, w, h, '#4b3a28', 28, 0.55, rng);
    for (let i = 0; i < 110; i++) {
      const light = rng() < 0.45;
      c.fillStyle = light
        ? `rgba(140,110,80,${0.12 + rng() * 0.3})`
        : `rgba(24,16,10,${0.15 + rng() * 0.35})`;
      c.fillRect(rng() * w, 0, 1 + rng() * 3, h);
    }
  }, { anisotropy: 4 });
  barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping;

  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 3.4, 8);
  trunkGeo.translate(0, 1.7, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.96, metalness: 0 });

  const branchParts = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.CylinderGeometry(0.035, 0.1, 2.2, 5);
    g.translate(0, 1.1, 0);
    const a = (i / 6) * Math.PI * 2 + rng() * 0.5;
    const tilt = 0.5 + rng() * 0.35;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(0, 2.5, 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.cos(a) * tilt, a, Math.sin(a) * tilt)),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);
    branchParts.push(g);
  }
  const branchGeo = mergeGeometries(branchParts, false);
  branchParts.forEach((g) => g.dispose());

  const leafTex = canvasTexture(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    const lr = mulberry32(7781);
    for (let i = 0; i < 110; i++) {
      c.save();
      c.translate(lr() * w, lr() * h);
      c.rotate(lr() * Math.PI * 2);
      c.fillStyle = `rgba(${190 + lr() * 65},${220 + lr() * 35},${180 + lr() * 60},${0.7 + lr() * 0.3})`;
      c.beginPath();
      c.ellipse(0, 0, 3 + lr() * 8, 1.5 + lr() * 4, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }, { anisotropy: 8 });
  leafTex.wrapS = leafTex.wrapT = THREE.ClampToEdgeWrapping;
  const lp1 = new THREE.PlaneGeometry(1, 1);
  const lp2 = lp1.clone();
  lp2.rotateY(Math.PI / 2);
  const leafGeo = mergeGeometries([lp1, lp2], false);
  lp1.dispose();
  lp2.dispose();
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex, color: 0xffffff, alphaTest: 0.32, side: THREE.DoubleSide,
    roughness: 0.92, metalness: 0, depthWrite: true,
  });
  const grateGeo = new THREE.CircleGeometry(1.15, 12);
  grateGeo.rotateX(-Math.PI / 2);
  const grateMat = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.8, metalness: 0.25 });

  const maxTrees = isLow ? Math.floor(treePositions.length * 0.45) : isHigh ? treePositions.length : Math.floor(treePositions.length * 0.7);
  const clusters = isLow ? 7 : isHigh ? 24 : 14;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, maxTrees);
  const branches = new THREE.InstancedMesh(branchGeo, trunkMat, maxTrees);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, maxTrees * clusters);
  const grates = new THREE.InstancedMesh(grateGeo, grateMat, maxTrees);
  [trunks, branches, leaves].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
  });
  grates.frustumCulled = false;

  const treeColor = new THREE.Color();
  for (let i = 0; i < maxTrees; i++) {
    const t = treePositions[i];
    dummy.position.set(t.x, 0.3, t.z);
    dummy.rotation.set(0, rng() * 6.28, 0);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    branches.setMatrixAt(i, dummy.matrix);

    const autumn = rng() < 0.1;
    const hue = autumn ? 0.055 + rng() * 0.055 : 0.25 + rng() * 0.06;
    for (let j = 0; j < clusters; j++) {
      const idx = i * clusters + j;
      const a = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * 3.1 * t.s;
      dummy.position.set(
        t.x + Math.cos(a) * rad,
        0.3 + (4.2 + rng() * 2.8) * t.s,
        t.z + Math.sin(a) * rad,
      );
      dummy.rotation.set(rng() * 0.7, rng() * 6.28, rng() * 0.7);
      const sc = t.s * (1.1 + rng() * 1.1);
      dummy.scale.set(sc * (0.85 + rng() * 0.3), sc * (0.85 + rng() * 0.3), sc);
      dummy.updateMatrix();
      leaves.setMatrixAt(idx, dummy.matrix);
      treeColor.setHSL(
        hue + (rng() - 0.5) * 0.035,
        autumn ? 0.48 + rng() * 0.22 : 0.3 + rng() * 0.2,
        0.14 + rng() * 0.15,
      );
      leaves.setColorAt(idx, treeColor);
    }

    dummy.position.set(t.x, 0.315, t.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    grates.setMatrixAt(i, dummy.matrix);
  }
  if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
  scene.add(trunks, branches, leaves, grates);

  for (let i = 0; i < maxTrees; i++) {
    const t = treePositions[i];
    addCollider(colliders, t.x, t.z, 1.0, 1.0);
  }
  _log('blocks+trees');

  /* ---------- street lights (instanced) ---------- */
  const lightSpots = [];
  const corner = WORLD.roadW / 2 + 3.2;
  for (const [ix, iz] of intersections) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const px = ix + sx * corner;
      const pz = iz + sz * corner;
      const dx = ix - px;
      const dz = iz - pz;
      const len = Math.hypot(dx, dz) || 1;
      lightSpots.push({ x: px, z: pz, dx: dx / len, dz: dz / len });
    }
  }
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 7, 6);
  poleGeo.translate(0, 3.5, 0);
  const armGeo = new THREE.BoxGeometry(2.1, 0.1, 0.1);
  const bulbGeo = new THREE.SphereGeometry(0.24, 8, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.6, metalness: 0.6 });
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lightSpots.length);
  const arms = new THREE.InstancedMesh(armGeo, poleMat, lightSpots.length);
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lightSpots.length);
  poles.frustumCulled = arms.frustumCulled = bulbs.frustumCulled = false;
  lightSpots.forEach((p, i) => {
    dummy.position.set(p.x, 0.3, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x + p.dx * 1.0, 0.3 + 6.9, p.z + p.dz * 1.0);
    dummy.rotation.set(0, Math.atan2(-p.dz, p.dx), 0);
    dummy.updateMatrix();
    arms.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x + p.dx * 1.95, 0.3 + 6.78, p.z + p.dz * 1.95);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    bulbs.setMatrixAt(i, dummy.matrix);
  });
  scene.add(poles, arms, bulbs);
  _log('streetlights');

  /* ---------- city details (storefronts, signs, props, nature) ---------- */
  const details = addCityDetails(scene, {
    rng,
    /* build the full detail set once; runtime quality scales instance counts */
    isHigh: true,
    isLow: false,
    WORLD,
    intersections,
    blocks: mapBlocks,
    buildings,
    houses,
    treePositions,
    plazaCenter,
    lightSpots,
    addCollider: (x, z, w, d) => addCollider(colliders, x, z, w, d),
  });
  _log('details');

  /* ---------- boundary barriers ---------- */
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.75, metalness: 0.2 });
  const barrierTopMat = new THREE.MeshStandardMaterial({ color: 0x2a1206, emissive: 0xff7a1a, emissiveIntensity: 1.0, roughness: 0.5 });
  const B = WORLD.bound + 12;
  for (const [x, z, w, d] of [
    [0, B, B * 2, 1.4], [0, -B, B * 2, 1.4],
    [B, 0, 1.4, B * 2], [-B, 0, 1.4, B * 2],
  ]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), barrierMat);
    wall.position.set(x, 0.55, z);
    wall.receiveShadow = true;
    scene.add(wall);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w === 1.4 ? 1.5 : w, 0.06, d === 1.4 ? 1.5 : d), barrierTopMat);
    strip.position.set(x, 1.12, z);
    scene.add(strip);
    addCollider(colliders, x, z, w, d);
  }

  /* ---------- distant skyline ---------- */
  const skylineMat = new THREE.MeshStandardMaterial({ color: 0x252c3a, roughness: 0.9, metalness: 0.15 });
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rng() * 0.06;
    const r = rngRange(rng, 840, 1150);
    const w = rngRange(rng, 28, 90);
    const d = rngRange(rng, 28, 90);
    const h = rngRange(rng, 30, 190);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), skylineMat);
    b.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
    scene.add(b);
  }

  /* ---------- traffic ---------- */
  const bodyGeo = new RoundedBoxGeometry(1.9, 0.55, 4.3, 2, 0.13);
  const cabGeo = new RoundedBoxGeometry(1.55, 0.5, 2.2, 2, 0.13);
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.26, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const hlGeo = new THREE.BoxGeometry(0.34, 0.1, 0.06);
  const tlGeo = new THREE.BoxGeometry(0.4, 0.09, 0.06);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.6, envMapIntensity: 1.1 });
  const cabMat = new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.15, metalness: 0.8 });
  const tWheelMat = new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.9 });
  const tHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff4d8, emissive: 0xfff0cc, emissiveIntensity: 2.0 });
  const tTailMat = new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0a18, emissiveIntensity: 1.4 });
  const tTrimMat = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.6, metalness: 0.45 });
  const tChromeMat = new THREE.MeshStandardMaterial({ color: 0xbfc6cf, metalness: 0.9, roughness: 0.2 });
  const tPlateMat = new THREE.MeshStandardMaterial({ color: 0xe8e6da, roughness: 0.6, side: THREE.DoubleSide });
  const tTaxiMat = new THREE.MeshStandardMaterial({ color: 0xffc83c, emissive: 0xffb300, emissiveIntensity: 1.6, roughness: 0.4 });

  const tBumpGeo = new THREE.BoxGeometry(1.94, 0.18, 0.2);
  const tMirrorGeo = new THREE.BoxGeometry(0.1, 0.08, 0.14);
  const tHubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.035, 10);
  tHubGeo.rotateZ(Math.PI / 2);
  const tPlateGeo = new THREE.PlaneGeometry(0.44, 0.14);
  const tGrilleGeo = new THREE.BoxGeometry(0.8, 0.16, 0.05);
  const tWindowGeo = new THREE.BoxGeometry(0.03, 0.05, 1.8);
  const tTaxiGeo = new THREE.BoxGeometry(0.36, 0.16, 0.2);
  const tBarGeo = new THREE.BoxGeometry(1.3, 0.04, 0.04);

  const tBumper = new THREE.InstancedMesh(tBumpGeo, tTrimMat, trafficCount * 2);
  const tMirror = new THREE.InstancedMesh(tMirrorGeo, tTrimMat, trafficCount * 2);
  const tHub = new THREE.InstancedMesh(tHubGeo, tChromeMat, trafficCount * 4);
  const tPlate = new THREE.InstancedMesh(tPlateGeo, tPlateMat, trafficCount * 2);
  const tGrille = new THREE.InstancedMesh(tGrilleGeo, tTrimMat, trafficCount);
  const tWindow = new THREE.InstancedMesh(tWindowGeo, tChromeMat, trafficCount * 2);
  const tBar = new THREE.InstancedMesh(tBarGeo, tTailMat, trafficCount);
  const tTaxi = new THREE.InstancedMesh(tTaxiGeo, tTaxiMat, Math.min(4, trafficCount));
  [tBumper, tMirror, tHub, tPlate, tGrille, tWindow, tBar, tTaxi].forEach((m) => {
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = true;
  });

  const tBody = new THREE.InstancedMesh(bodyGeo, bodyMat, trafficCount);
  const tCab = new THREE.InstancedMesh(cabGeo, cabMat, trafficCount);
  const tWheel = new THREE.InstancedMesh(wheelGeo, tWheelMat, trafficCount * 4);
  const tHead = new THREE.InstancedMesh(hlGeo, tHeadMat, trafficCount * 2);
  const tTail = new THREE.InstancedMesh(tlGeo, tTailMat, trafficCount * 2);
  [tBody, tCab, tWheel, tHead, tTail].forEach((m) => {
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
  });
  scene.add(tBody, tCab, tWheel, tHead, tTail, tBumper, tMirror, tHub, tPlate, tGrille, tWindow, tBar, tTaxi);

  const trafficColors = [0xe23c3c, 0x3c7ee2, 0xe2c23c, 0x3ce29b, 0xd8dde5, 0x8b3ce2, 0xe27a3c, 0x2b2e36, 0x6bd3e2];
  const laneOffsets = [3.4, 8.1];
  for (let i = 0; i < trafficCount; i++) {
    const axis = rng() < 0.5 ? 'x' : 'z';
    const dir = rng() < 0.5 ? 1 : -1;
    const roadIdx = Math.floor(rngRange(rng, WORLD.minRoad, WORLD.maxRoad + 0.999));
    const roadCoord = roadIdx * WORLD.grid;
    const lane = laneOffsets[Math.floor(rng() * laneOffsets.length)];
    const pos = rngRange(rng, -690, 690);
    let x, z;
    if (axis === 'x') {
      x = pos;
      z = roadCoord + (dir > 0 ? -lane : lane);
    } else {
      z = pos;
      x = roadCoord + (dir > 0 ? -lane : lane);
    }
    // keep the spawn area clear
    if (Math.hypot(x + 80, z) < 55) {
      if (axis === 'x') x = x > 0 ? x - 140 : x + 140;
      else z = z > 0 ? z - 140 : z + 140;
    }
    traffic.push({
      x, z, axis, dir,
      speed: rngRange(rng, 9, 17),
      heading: axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI),
      color: new THREE.Color(trafficColors[i % trafficColors.length]),
    });
    tBody.setColorAt(i, traffic[i].color);
  }
  if (tBody.instanceColor) tBody.instanceColor.needsUpdate = true;

  const trafficDummy = new THREE.Object3D();
  const localPos = new THREE.Vector3();
  const setInst = (c, mesh, idx, lx, ly, lz, extraRy = 0) => {
    localPos.set(lx, ly, lz).applyAxisAngle(THREE.Object3D.DEFAULT_UP, c.heading);
    trafficDummy.position.set(c.x + localPos.x, localPos.y, c.z + localPos.z);
    trafficDummy.rotation.set(0, c.heading + extraRy, 0);
    trafficDummy.updateMatrix();
    mesh.setMatrixAt(idx, trafficDummy.matrix);
  };
  function updateTraffic(dt) {
    for (let i = 0; i < traffic.length; i++) {
      const c = traffic[i];
      if (c.axis === 'x') {
        c.x += c.dir * c.speed * dt;
        if (c.x > 700) c.x = -700;
        if (c.x < -700) c.x = 700;
      } else {
        c.z += c.dir * c.speed * dt;
        if (c.z > 700) c.z = -700;
        if (c.z < -700) c.z = 700;
      }
      trafficDummy.position.set(c.x, 0.56, c.z);
      trafficDummy.rotation.set(0, c.heading, 0);
      trafficDummy.scale.set(1, 1, 1);
      trafficDummy.updateMatrix();
      tBody.setMatrixAt(i, trafficDummy.matrix);

      localPos.set(0, 1.02, -0.25).applyAxisAngle(THREE.Object3D.DEFAULT_UP, c.heading);
      trafficDummy.position.set(c.x + localPos.x, localPos.y, c.z + localPos.z);
      trafficDummy.updateMatrix();
      tCab.setMatrixAt(i, trafficDummy.matrix);

      const wheelOffsets = [[-0.92, 0.33, 1.35], [0.92, 0.33, 1.35], [-0.92, 0.33, -1.35], [0.92, 0.33, -1.35]];
      for (let w = 0; w < 4; w++) {
        localPos.set(wheelOffsets[w][0], wheelOffsets[w][1], wheelOffsets[w][2]).applyAxisAngle(THREE.Object3D.DEFAULT_UP, c.heading);
        trafficDummy.position.set(c.x + localPos.x, localPos.y, c.z + localPos.z);
        trafficDummy.rotation.set(0, c.heading, 0);
        trafficDummy.updateMatrix();
        tWheel.setMatrixAt(i * 4 + w, trafficDummy.matrix);
      }
      for (let h = 0; h < 2; h++) {
        localPos.set(h === 0 ? -0.58 : 0.58, 0.64, 2.16).applyAxisAngle(THREE.Object3D.DEFAULT_UP, c.heading);
        trafficDummy.position.set(c.x + localPos.x, localPos.y, c.z + localPos.z);
        trafficDummy.rotation.set(0, c.heading, 0);
        trafficDummy.updateMatrix();
        tHead.setMatrixAt(i * 2 + h, trafficDummy.matrix);

        localPos.set(h === 0 ? -0.62 : 0.62, 0.68, -2.16).applyAxisAngle(THREE.Object3D.DEFAULT_UP, c.heading);
        trafficDummy.position.set(c.x + localPos.x, localPos.y, c.z + localPos.z);
        trafficDummy.updateMatrix();
        tTail.setMatrixAt(i * 2 + h, trafficDummy.matrix);
      }

      /* extra body detail: bumpers, mirrors, hubs, plates, grille, trim, taxi sign */
      setInst(c, tBumper, i * 2, 0, 0.4, 2.16);
      setInst(c, tBumper, i * 2 + 1, 0, 0.4, -2.16);
      setInst(c, tMirror, i * 2, -0.82, 1.05, 0.62);
      setInst(c, tMirror, i * 2 + 1, 0.82, 1.05, 0.62);
      setInst(c, tHub, i * 4, -1.02, 0.33, 1.35);
      setInst(c, tHub, i * 4 + 1, 1.02, 0.33, 1.35);
      setInst(c, tHub, i * 4 + 2, -1.02, 0.33, -1.35);
      setInst(c, tHub, i * 4 + 3, 1.02, 0.33, -1.35);
      setInst(c, tPlate, i * 2, 0, 0.5, 2.27);
      setInst(c, tPlate, i * 2 + 1, 0, 0.5, -2.27, Math.PI);
      setInst(c, tGrille, i, 0, 0.55, 2.26);
      setInst(c, tWindow, i * 2, -0.79, 1.28, -0.25);
      setInst(c, tWindow, i * 2 + 1, 0.79, 1.28, -0.25);
      setInst(c, tBar, i, 0, 0.7, -2.24);
      if (i < tTaxi.count) setInst(c, tTaxi, i, 0, 1.36, -0.25);
    }
    tBody.instanceMatrix.needsUpdate = true;
    tCab.instanceMatrix.needsUpdate = true;
    tWheel.instanceMatrix.needsUpdate = true;
    tHead.instanceMatrix.needsUpdate = true;
    tTail.instanceMatrix.needsUpdate = true;
    tBumper.instanceMatrix.needsUpdate = true;
    tMirror.instanceMatrix.needsUpdate = true;
    tHub.instanceMatrix.needsUpdate = true;
    tPlate.instanceMatrix.needsUpdate = true;
    tGrille.instanceMatrix.needsUpdate = true;
    tWindow.instanceMatrix.needsUpdate = true;
    tBar.instanceMatrix.needsUpdate = true;
    tTaxi.instanceMatrix.needsUpdate = true;
  }
  updateTraffic(0);
  _log('traffic');

  /* ---------- helpers ---------- */
  function getGroundHeight(x, z) {
    const kx = Math.round(x / WORLD.grid);
    const kz = Math.round(z / WORLD.grid);
    const onRoadX = Math.abs(kx) <= WORLD.maxRoad && Math.abs(x - kx * WORLD.grid) < WORLD.roadW / 2;
    const onRoadZ = Math.abs(kz) <= WORLD.maxRoad && Math.abs(z - kz * WORLD.grid) < WORLD.roadW / 2;
    if (onRoadX || onRoadZ) return 0.02;
    if (Math.abs(x) < 645 && Math.abs(z) < 645) return 0.3;
    return 0.05;
  }

  function isOnRoad(x, z) {
    return getGroundHeight(x, z) < 0.1;
  }

  /* ---------- time of day ---------- */
  let mode = 'sunset';
  let currentPreset = PRESETS.sunset;
  const envCache = new Map();

  function getEnv(name, p) {
    if (!envCache.has(name)) {
      envCache.set(name, makeEnvMap(renderer, p));
      _log('env:' + name);
    }
    return envCache.get(name);
  }

  function applyPreset(name) {
    const p = PRESETS[name];
    if (!p) return currentPreset;
    mode = name;
    currentPreset = p;

    sky.uniforms.uTop.value.setHex(p.top);
    sky.uniforms.uMid.value.setHex(p.mid);
    sky.uniforms.uHorizon.value.setHex(p.horizon);
    sky.uniforms.uGround.value.setHex(p.ground);
    sky.uniforms.uSunColor.value.setHex(p.sunColor);
    sky.uniforms.uSunDir.value.copy(p.sunDir);
    sky.uniforms.uCloud.value = p.cloud;
    sky.uniforms.uStars.value = p.stars;
    sky.uniforms.uCloudColor.value.setHex(p.cloudColor);

    sun.color.setHex(p.sunColor);
    sun.intensity = p.sunIntensity;
    hemi.color.setHex(p.hemiSky);
    hemi.groundColor.setHex(p.hemiGround);
    hemi.intensity = p.hemiIntensity;

    scene.fog.color.setHex(p.fog);
    scene.fog.density = p.fogDensity;

    for (const m of windowMats) m.emissiveIntensity = p.window;
    bulbMat.emissiveIntensity = p.bulb;
    neonCyan.emissiveIntensity = p.neon * 1.1;
    neonMagenta.emissiveIntensity = p.neon * 1.1;
    tHeadMat.emissiveIntensity = p.headlights ? 3.4 : 1.8;
    tTailMat.emissiveIntensity = p.headlights ? 3.0 : 1.3;
    tTaxiMat.emissiveIntensity = p.headlights ? 2.4 : 1.0;
    beaconMat.emissiveIntensity = p.headlights ? 3.4 : 1.8;
    barrierTopMat.emissiveIntensity = p.headlights ? 1.6 : 0.8;

    details.setPreset(p);

    sun.position.copy(p.sunDir).multiplyScalar(190);
    sun.position.y += 30;
    sun.target.position.set(0, 0, 0);
    sun.target.updateMatrixWorld();

    scene.environment = getEnv(name, p);

    return p;
  }

  /* ---------- update ---------- */
  const sunOffset = new THREE.Vector3();
  let time = 0;

  function update(dt, playerPos, camera) {
    if (disposed) return;
    time += dt;
    updateTraffic(dt);
    details.update(dt, playerPos);

    sky.mesh.position.copy(camera.position);
    sky.uniforms.uTime.value = time;

    if (playerPos) {
      const p = currentPreset;
      sunOffset.copy(p.sunDir).multiplyScalar(190);
      sun.position.set(playerPos.x + sunOffset.x, sunOffset.y + 30, playerPos.z + sunOffset.z);
      sun.target.position.set(playerPos.x, 0, playerPos.z);
      sun.target.updateMatrixWorld();
    }

    for (const a of animLights) {
      a.mesh.material = beaconMat;
      beaconMat.emissiveIntensity = (currentPreset.headlights ? 2.0 : 1.0) + Math.sin(time * a.speed + a.phase) * 1.4;
    }
  }

  function setQuality(q) {
    const size = q === 'high' ? 2048 : q === 'low' ? 512 : 1024;
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    const scale = q === 'low' ? 0.35 : q === 'medium' ? 0.7 : 1;
    const trafficMeshes = [tBody, tCab, tWheel, tHead, tTail, tBumper, tMirror, tHub, tPlate, tGrille, tWindow, tBar, tTaxi];
    for (const m of trafficMeshes) {
      m.count = Math.max(1, Math.floor(m.instanceMatrix.count * scale));
      m.instanceMatrix.needsUpdate = true;
    }
    details.setQuality(q);
  }

  const api = {
    colliders,
    traffic,
    mapBlocks,
    buildings,
    houses,
    treePositions,
    lightSpots,
    materials: { roadMat, sidewalkMat, groundMat, facadeVariants, crosswalkMat: cwMat },
    intersections,
    plazaCenter,
    spawn: { x: -80, z: 0, heading: Math.PI / 2 },
    getGroundHeight,
    isOnRoad,
    update,
    setQuality,
    applyPreset,
    get preset() { return currentPreset; },
    get mode() { return mode; },
    get trafficCount() { return traffic.length; },
    sky,
    sun,
    details,
    dispose() {
      disposed = true;
      scene.remove(sky.mesh);
      sky.mesh.geometry.dispose();
      sky.mesh.material.dispose();
      envMap?.dispose();
    },
  };

  api.applyPreset('sunset');
  return api;
}

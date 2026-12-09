import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import {
  mulberry32, rngRange, makeCanvas, canvasTexture, softCircleTexture,
} from './utils.js';

const PI = Math.PI;
const TAU = Math.PI * 2;

/* shared unit geometries (cloned + transformed by the batching system) */
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitPlane = new THREE.PlaneGeometry(1, 1);
const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 8);
const unitSphere = new THREE.SphereGeometry(1, 8, 6);
const unitCircle = new THREE.CircleGeometry(1, 12);

/* ============================================================
   STATIC GEOMETRY BATCHER
   Merges hundreds of small props into one draw call per material.
   ============================================================ */
class Batch {
  constructor(material, { cast = true, receive = true, renderOrder = 0 } = {}) {
    this.material = material;
    this.cast = cast;
    this.receive = receive;
    this.renderOrder = renderOrder;
    this.items = [];
  }

  add(geo, matrix) {
    const g = geo.clone();
    g.applyMatrix4(matrix);
    this.items.push(g);
  }

  build(parent) {
    if (!this.items.length) return null;
    const merged = mergeGeometries(this.items, false);
    for (const g of this.items) g.dispose();
    this.items.length = 0;
    if (!merged) return null;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, this.material);
    mesh.castShadow = this.cast;
    mesh.receiveShadow = this.receive;
    mesh.renderOrder = this.renderOrder;
    mesh.matrixAutoUpdate = false;
    parent.add(mesh);
    return mesh;
  }
}

function getBatch(ctx, key, material, opts) {
  let b = ctx.batches.get(key);
  if (!b) {
    b = new Batch(material, opts);
    ctx.batches.set(key, b);
  }
  return b;
}

function addGeo(ctx, key, geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const b = ctx.batches.get(key);
  if (!b) return;
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(sx, sy, sz),
  );
  b.add(geo, m);
}

function addBox(ctx, key, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  addGeo(ctx, key, unitBox, x, y, z, rx, ry, rz, w, h, d);
}

function addPlane(ctx, key, w, h, x, y, z, rx = 0, ry = 0, rz = 0) {
  addGeo(ctx, key, unitPlane, x, y, z, rx, ry, rz, w, h, 1);
}

function addCyl(ctx, key, r, h, x, y, z, rx = 0, ry = 0, rz = 0) {
  addGeo(ctx, key, unitCyl, x, y, z, rx, ry, rz, r, h, r);
}

/* ============================================================
   MAIN
   ============================================================ */
export function addCityDetails(scene, opts) {
  const group = new THREE.Group();
  group.name = 'city-details';
  scene.add(group);

  const ctx = {
    scene,
    group,
    rng: opts.rng,
    isHigh: !!opts.isHigh,
    isLow: !!opts.isLow,
    WORLD: opts.WORLD,
    intersections: opts.intersections || [],
    blocks: opts.blocks || [],
    buildings: opts.buildings || [],
    houses: opts.houses || [],
    treePositions: opts.treePositions || [],
    plazaCenter: opts.plazaCenter || new THREE.Vector2(-80, -80),
    lightSpots: opts.lightSpots || [],
    addCollider: opts.addCollider || (() => {}),
    batches: new Map(),
    mats: {},
    tex: {},
    time: 0,
    signal: {
      lists: { EW: { r: [], y: [], g: [] }, NS: { r: [], y: [], g: [] } },
      mats: {},
    },
    lampGlow: null,
    lampPools: null,
    dynamic: [],
    scalable: [],
  };

  buildMaterials(ctx);
  buildRoadDetails(ctx);
  buildTrafficLights(ctx);
  buildStreetDetails(ctx);
  buildStreetSigns(ctx);
  buildStorefronts(ctx);
  buildRooftops(ctx);
  buildHouses(ctx);
  buildProps(ctx);
  buildNPCs(ctx);
  buildNature(ctx);
  buildParkedCars(ctx);
  finalize(ctx);

  return {
    group,
    update(dt, playerPos) {
      ctx.time += dt;
      updateDetails(ctx, dt, playerPos);
    },
    setPreset(p) {
      applyDetailPreset(ctx, p);
    },
    setQuality(q) {
      const f = q === 'low' ? 0.3 : q === 'medium' ? 0.65 : 1;
      for (const it of ctx.scalable) {
        it.mesh.count = Math.max(1, Math.floor(it.full * f));
        it.mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

function houseWallTex(kind, c1, c2, seed) {
  const rng = mulberry32(seed);
  return clampTex(canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = c1;
    c.fillRect(0, 0, w, h);
    if (kind === 'brick') {
      for (let y = 0; y < h; y += 16) {
        const shift = (y / 16) % 2 ? 16 : 0;
        for (let x = shift - 32; x < w; x += 32) {
          c.fillStyle = c2;
          c.fillRect(x + 1, y + 1, 30, 14);
          c.fillStyle = 'rgba(255,255,255,0.07)';
          c.fillRect(x + 1, y + 1, 30, 2);
        }
      }
    } else if (kind === 'siding') {
      for (let y = 0; y < h; y += 10) {
        c.fillStyle = c2;
        c.fillRect(0, y, w, 2);
        c.fillStyle = 'rgba(255,255,255,0.07)';
        c.fillRect(0, y + 2, w, 2);
      }
    } else {
      for (let i = 0; i < 160; i++) {
        c.globalAlpha = 0.18 + rng() * 0.3;
        c.fillStyle = c2;
        const x = rng() * w, y = rng() * h;
        c.beginPath();
        c.ellipse(x, y, 4 + rng() * 9, 3 + rng() * 6, rng() * 3, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    for (let i = 0; i < 240; i++) {
      c.fillStyle = `rgba(0,0,0,${rng() * 0.05})`;
      c.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1 + rng() * 2);
    }
  }, { anisotropy: 4 }));
}

function houseRoofTex(base, line, seed) {
  const rng = mulberry32(seed);
  return clampTex(canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = base;
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 14) {
      c.fillStyle = line;
      c.fillRect(0, y, w, 2);
      const shift = (y / 14) % 2 ? 8 : 0;
      for (let x = shift; x < w; x += 16) {
        c.fillRect(x, y, 2, 14);
      }
      c.fillStyle = 'rgba(255,255,255,0.06)';
      c.fillRect(0, y + 3, w, 2);
    }
    for (let i = 0; i < 180; i++) {
      c.fillStyle = `rgba(0,0,0,${rng() * 0.08})`;
      c.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 1 + rng() * 3);
    }
  }, { anisotropy: 4 }));
}

/* ============================================================
   MATERIALS
   ============================================================ */
function buildMaterials(ctx) {
  const T = ctx.tex;
  const M = ctx.mats;
  const std = (o) => new THREE.MeshStandardMaterial(o);

  /* ---- textures ---- */
  T.glow = softCircleTexture(128);
  T.shop = [
    shopWindowTex(11, '#2a1708', '#8a4d18'),
    shopWindowTex(23, '#101c26', '#1e5d78'),
    shopWindowTex(37, '#251024', '#6e1f5e'),
    shopWindowTex(49, '#1d1a0c', '#7a6418'),
  ];
  T.signs = [
    signTex('APEX COFFEE', '#120d0a', '#ffe8c8', '#ffb347', 'ROASTED DAILY'),
    signTex('NEON MART', '#0a0f14', '#d8f6ff', '#25f4d0', 'OPEN 24 HOURS'),
    signTex('NOODLE BAR', '#140a0a', '#ffe3d0', '#ff5c39', 'RAMEN · DUMPLINGS'),
    signTex('GARAGE 88', '#0c0e12', '#e8ecf2', '#4da3ff', 'PERFORMANCE'),
    signTex('CLUB 88', '#140812', '#ffd9f0', '#ff2d6f', 'LATE NIGHTS'),
    signTex('PIZZA', '#150d08', '#fff0d0', '#ffa42d', 'BY THE SLICE'),
    signTex('APEX HOTEL', '#0a1018', '#e8f4ff', '#7fd6ff', 'ROOMS AVAILABLE'),
    signTex('SUSHI', '#0a1210', '#e0fff4', '#39ffb0', 'FRESH DAILY'),
    signTex('ARCADE', '#0e0a18', '#e6d9ff', '#a06bff', 'PLAY ALL NIGHT'),
    signTex('TATTOO', '#140a0e', '#ffd9e2', '#ff3d6e', 'WALK INS'),
  ];
  T.awnings = [
    awningTex(7, '#a3232b', '#f0e6d2'),
    awningTex(17, '#12615e', '#f0e6d2'),
    awningTex(27, '#b06a17', '#1c1a18'),
    awningTex(37, '#1e3f7a', '#e8eef8'),
  ];
  T.ads = [
    adTex(5, 'APEX DRIVE', 'FEEL THE CITY', '#06121f', '#1d6fa8', '#25f4d0'),
    adTex(15, 'NITRO', 'PURE ADRENALINE', '#160812', '#7a1b52', '#ff2d6f'),
    adTex(25, 'NEON NIGHTS', 'DOWNTOWN', '#0b0a18', '#2a1f6b', '#a06bff'),
    adTex(35, 'GRID CITY', 'OPEN WORLD', '#0c140a', '#2f5a1c', '#b6ff4d'),
  ];
  T.streets = [
    streetSignTex('APEX BLVD'),
    streetSignTex('NEON ST'),
    streetSignTex('GRID AVE'),
    streetSignTex('SECTOR 7'),
    streetSignTex('VELOCITY WAY'),
    streetSignTex('MIDNIGHT LN'),
  ];
  T.stop = stopTex();
  T.speed = speedTex(50);
  T.bus = busTex();
  T.banner = bannerTex();
  T.arrows = [arrowTex('straight'), arrowTex('left'), arrowTex('right')];
  T.manhole = manholeTex();
  T.patch = patchTex();
  T.grate = grateTex();
  T.grass = grassBladeTex();
  T.plate = plateTex();
  T.roofs = [
    houseRoofTex('#4a4f57', '#262a30', 71),
    houseRoofTex('#8a4a3a', '#5a2c22', 72),
    houseRoofTex('#5b5145', '#352f28', 73),
  ];
  T.walls = [
    houseWallTex('brick', '#8d4e3e', '#663427', 81),
    houseWallTex('siding', '#d9c9a8', '#b4a281', 82),
    houseWallTex('siding', '#e8e6df', '#c6c3ba', 83),
    houseWallTex('stone', '#9aa1a7', '#697177', 84),
    houseWallTex('siding', '#9fae92', '#7b8a6f', 85),
  ];

  /* ---- surface materials ---- */
  M.curb = std({ color: 0xb7b8b3, roughness: 0.88, metalness: 0.04 });
  M.concrete = std({ color: 0x9a9c9e, roughness: 0.9, metalness: 0.04 });
  M.gutter = std({ color: 0x2a2c30, roughness: 0.8, metalness: 0.12 });
  M.darkMetal = std({ color: 0x1a1d22, roughness: 0.5, metalness: 0.75 });
  M.metal = std({ color: 0x6a707a, roughness: 0.45, metalness: 0.85 });
  M.wood = std({ color: 0x6b4a2f, roughness: 0.85, metalness: 0.05 });
  M.red = std({ color: 0xb51f24, roughness: 0.55, metalness: 0.15 });
  M.blue = std({ color: 0x1d4f9a, roughness: 0.55, metalness: 0.2 });
  M.white = new THREE.MeshBasicMaterial({
    color: 0xe6eae2, transparent: true, opacity: 0.88, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  M.yellow = new THREE.MeshBasicMaterial({
    color: 0xe0b23c, transparent: true, opacity: 0.82, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  M.glass = std({
    color: 0x101c24, roughness: 0.12, metalness: 0.9, transparent: true,
    opacity: 0.45, depthWrite: false, side: THREE.DoubleSide,
  });
  M.neonCyan = std({ color: 0x0e3d44, emissive: 0x25f4d0, emissiveIntensity: 1.4, roughness: 0.35 });
  M.neonMagenta = std({ color: 0x3d0e24, emissive: 0xff2d6f, emissiveIntensity: 1.4, roughness: 0.35 });
  M.signalHousing = std({ color: 0x14171b, roughness: 0.55, metalness: 0.6 });
  M.signalBack = std({ color: 0x5a4a10, roughness: 0.7, metalness: 0.2 });
  M.signalVisor = std({ color: 0x0b0d10, roughness: 0.6, metalness: 0.5 });
  M.lampHousing = std({ color: 0x1a1d22, roughness: 0.5, metalness: 0.7 });
  M.lampLens = std({ color: 0xfff0d0, emissive: 0xffd9a0, emissiveIntensity: 1.7, roughness: 0.4 });
  M.manhole = std({ map: T.manhole, color: 0x9aa0a8, roughness: 0.5, metalness: 0.65 });
  M.patch = std({
    map: T.patch, transparent: true, opacity: 0.72, roughness: 0.85, metalness: 0.1,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  M.drain = std({ map: T.grate, color: 0x7a8088, roughness: 0.55, metalness: 0.7 });
  M.leaf = std({ color: 0x2f5a2a, roughness: 0.95, flatShading: true });
  M.leaf2 = std({ color: 0x3e6b30, roughness: 0.95, flatShading: true });
  M.trunk = std({ color: 0x4a3524, roughness: 0.95 });
  M.grassBlade = std({
    map: T.grass, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1,
    metalness: 0, color: 0xffffff,
  });
  M.banner = std({
    map: T.banner, side: THREE.DoubleSide, roughness: 0.8,
    emissive: 0xffffff, emissiveMap: T.banner, emissiveIntensity: 0.35,
  });
  M.stop = std({ map: T.stop, side: THREE.DoubleSide, roughness: 0.7 });
  M.speed = std({ map: T.speed, side: THREE.DoubleSide, roughness: 0.7 });
  M.bus = std({ map: T.bus, side: THREE.DoubleSide, roughness: 0.7 });
  M.plate = std({ map: T.plate, roughness: 0.6, metalness: 0.1 });
  M.houseWalls = T.walls.map((t) => std({ map: t, roughness: 0.88, metalness: 0.02 }));
  M.roofs = T.roofs.map((t) => std({ map: t, roughness: 0.85, metalness: 0.05 }));
  M.houseDoor = std({ color: 0x3b2b20, roughness: 0.7, metalness: 0.1 });
  M.houseFrame = std({ color: 0xe8e6df, roughness: 0.65, metalness: 0.05 });
  M.garageDoor = std({ color: 0x9299a1, roughness: 0.6, metalness: 0.25 });
  M.fence = std({ color: 0xe4e2da, roughness: 0.8, metalness: 0.02 });
  M.driveway = std({ color: 0x8d9195, roughness: 0.92, metalness: 0.02 });
  M.chimney = std({ color: 0x8c4b3e, roughness: 0.9, metalness: 0.02 });
  M.streetSigns = T.streets.map((t) => std({
    map: t, side: THREE.DoubleSide, roughness: 0.7,
    emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.3,
  }));
  M.shopWindows = T.shop.map((t) => std({
    map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.65,
    roughness: 0.35, metalness: 0.15,
  }));
  M.signs = T.signs.map((t) => std({
    map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.9,
    roughness: 0.5, metalness: 0.1,
  }));
  M.awnings = T.awnings.map((t) => std({ map: t, roughness: 0.8, side: THREE.DoubleSide }));
  M.ads = T.ads.map((t) => std({
    map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.5,
  }));
  M.arrows = T.arrows.map((t) => new THREE.MeshBasicMaterial({
    map: t, transparent: true, opacity: 0.88, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));

  /* ---- batches ---- */
  getBatch(ctx, 'curb', M.curb, { cast: false });
  getBatch(ctx, 'concrete', M.concrete);
  getBatch(ctx, 'gutter', M.gutter, { cast: false });
  getBatch(ctx, 'darkMetal', M.darkMetal);
  getBatch(ctx, 'metal', M.metal);
  getBatch(ctx, 'wood', M.wood);
  getBatch(ctx, 'red', M.red);
  getBatch(ctx, 'blue', M.blue);
  getBatch(ctx, 'white', M.white, { cast: false, receive: false });
  getBatch(ctx, 'yellow', M.yellow, { cast: false, receive: false });
  getBatch(ctx, 'glass', M.glass, { cast: false });
  getBatch(ctx, 'neonCyan', M.neonCyan, { cast: false });
  getBatch(ctx, 'neonMagenta', M.neonMagenta, { cast: false });
  getBatch(ctx, 'signalHousing', M.signalHousing);
  getBatch(ctx, 'signalBack', M.signalBack);
  getBatch(ctx, 'signalVisor', M.signalVisor);
  getBatch(ctx, 'lampHousing', M.lampHousing);
  getBatch(ctx, 'lampLens', M.lampLens, { cast: false });
  getBatch(ctx, 'manhole', M.manhole, { cast: false });
  getBatch(ctx, 'patch', M.patch, { cast: false, receive: false });
  getBatch(ctx, 'drain', M.drain, { cast: false });
  getBatch(ctx, 'stop', M.stop, { cast: false });
  getBatch(ctx, 'speed', M.speed, { cast: false });
  getBatch(ctx, 'bus', M.bus, { cast: false });
  getBatch(ctx, 'banner', M.banner, { cast: false });
  getBatch(ctx, 'plate', M.plate, { cast: false });
  M.houseWalls.forEach((m, i) => getBatch(ctx, 'houseW' + i, m));
  M.roofs.forEach((m, i) => getBatch(ctx, 'roof' + i, m));
  getBatch(ctx, 'houseDoor', M.houseDoor);
  getBatch(ctx, 'houseFrame', M.houseFrame);
  getBatch(ctx, 'garage', M.garageDoor);
  getBatch(ctx, 'fence', M.fence);
  getBatch(ctx, 'driveway', M.driveway, { cast: false });
  getBatch(ctx, 'chimney', M.chimney);
  M.streetSigns.forEach((m, i) => getBatch(ctx, 'street' + i, m, { cast: false }));
  M.shopWindows.forEach((m, i) => getBatch(ctx, 'shop' + i, m, { cast: false }));
  M.signs.forEach((m, i) => getBatch(ctx, 'sign' + i, m, { cast: false }));
  M.awnings.forEach((m, i) => getBatch(ctx, 'awning' + i, m));
  M.ads.forEach((m, i) => getBatch(ctx, 'ad' + i, m, { cast: false }));
  M.arrows.forEach((m, i) => getBatch(ctx, 'arrow' + i, m, { cast: false, receive: false }));
}

/* ============================================================
   PROCEDURAL TEXTURES
   ============================================================ */
function clampTex(tex) {
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function signTex(text, bg, fg, accent, sub = '') {
  const tex = canvasTexture(512, 128, (c, w, h) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.10)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    g.addColorStop(1, 'rgba(0,0,0,0.38)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = accent;
    c.lineWidth = 5;
    c.strokeRect(5, 5, w - 10, h - 10);
    c.globalAlpha = 0.9;
    c.fillStyle = accent;
    c.fillRect(22, h - 18, w - 44, 4);
    c.globalAlpha = 1;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 52px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillStyle = fg;
    c.shadowColor = accent;
    c.shadowBlur = 18;
    c.fillText(text, w / 2, h / 2 - (sub ? 9 : 0));
    c.shadowBlur = 0;
    if (sub) {
      c.font = '700 17px Bahnschrift, "Segoe UI", Arial, sans-serif';
      c.fillStyle = accent;
      c.fillText(sub, w / 2, h - 31);
    }
  }, { anisotropy: 8 });
  return clampTex(tex);
}

function shopWindowTex(seed, base, glow) {
  const rng = mulberry32(seed);
  const tex = canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#080b10';
    c.fillRect(0, 0, w, h);
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, base);
    g.addColorStop(0.55, glow);
    g.addColorStop(1, '#120b06');
    c.fillStyle = g;
    c.fillRect(10, 10, w - 20, h - 20);
    /* ceiling lights */
    for (let i = 0; i < 3; i++) {
      const x = 40 + i * 80;
      const lg = c.createRadialGradient(x, 34, 0, x, 34, 42);
      lg.addColorStop(0, 'rgba(255,236,190,0.75)');
      lg.addColorStop(1, 'rgba(255,236,190,0)');
      c.fillStyle = lg;
      c.fillRect(x - 42, 0, 84, 90);
    }
    /* shelves */
    c.fillStyle = 'rgba(0,0,0,0.38)';
    for (let y = 78; y < h - 26; y += 48) c.fillRect(18, y, w - 36, 6);
    /* products */
    for (let i = 0; i < 70; i++) {
      const x = 22 + rng() * (w - 44);
      const y = 22 + rng() * (h - 62);
      c.fillStyle = `rgba(${190 + rng() * 65},${140 + rng() * 70},${60 + rng() * 90},${0.35 + rng() * 0.5})`;
      c.fillRect(x, y, 3 + rng() * 11, 6 + rng() * 14);
    }
    /* people silhouettes */
    c.fillStyle = 'rgba(8,7,10,0.8)';
    for (let i = 0; i < 3; i++) {
      const x = 34 + rng() * (w - 68);
      c.beginPath();
      c.arc(x, 150 + rng() * 16, 12, 0, TAU);
      c.fill();
      c.fillRect(x - 13, 162, 26, 84);
    }
    /* glass reflection */
    c.fillStyle = 'rgba(170,215,255,0.09)';
    c.beginPath();
    c.moveTo(18, 18);
    c.lineTo(96, 18);
    c.lineTo(18, 150);
    c.closePath();
    c.fill();
    /* mullions + frame */
    c.fillStyle = '#090c11';
    c.fillRect(w / 2 - 4, 0, 8, h);
    c.fillRect(0, h / 2 - 4, w, 8);
    c.strokeStyle = '#090c11';
    c.lineWidth = 12;
    c.strokeRect(6, 6, w - 12, h - 12);
  }, { anisotropy: 8 });
  return clampTex(tex);
}

function awningTex(seed, c1, c2) {
  const rng = mulberry32(seed);
  const tex = canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = c2;
    c.fillRect(0, 0, w, h);
    c.fillStyle = c1;
    for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 18, h);
    for (let i = 0; i < 260; i++) {
      c.fillStyle = `rgba(0,0,0,${rng() * 0.06})`;
      c.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 1 + rng() * 3);
    }
    c.fillStyle = 'rgba(0,0,0,0.28)';
    c.fillRect(0, h - 8, w, 8);
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.fillRect(0, 0, w, 4);
  }, { anisotropy: 4 });
  return clampTex(tex);
}

function adTex(seed, title, sub, c1, c2, accent) {
  const rng = mulberry32(seed);
  return clampTex(canvasTexture(512, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 7; i++) {
      c.strokeStyle = accent;
      c.globalAlpha = 0.08 + rng() * 0.1;
      c.lineWidth = 1 + rng() * 3;
      c.beginPath();
      c.arc(w * 0.78, h * 0.4, 30 + i * 22, 0, TAU);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.fillStyle = accent;
    c.fillRect(34, 54, 7, 104);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = '900 68px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillStyle = '#f2f6ff';
    c.shadowColor = accent;
    c.shadowBlur = 24;
    c.fillText(title, 58, 94);
    c.shadowBlur = 0;
    c.font = '700 22px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillStyle = accent;
    c.fillText(sub, 60, 150);
    c.font = '600 14px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillStyle = 'rgba(240,246,255,0.65)';
    c.fillText('APEX CITY · DOWNTOWN DISTRICT', 60, 206);
    c.strokeStyle = 'rgba(255,255,255,0.22)';
    c.lineWidth = 4;
    c.strokeRect(8, 8, w - 16, h - 16);
  }, { anisotropy: 8 }));
}

function streetSignTex(text) {
  return clampTex(canvasTexture(512, 96, (c, w, h) => {
    c.fillStyle = '#0d5a3a';
    c.fillRect(0, 0, w, h);
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.13)');
    g.addColorStop(1, 'rgba(0,0,0,0.28)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e8f2ea';
    c.lineWidth = 4;
    c.strokeRect(5, 5, w - 10, h - 10);
    c.fillStyle = '#eaf5ec';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 46px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillText(text, w / 2, h / 2 + 2);
  }, { anisotropy: 8 }));
}

function stopTex() {
  return clampTex(canvasTexture(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, r = 56;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = PI / 8 + i * PI / 4;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
    c.fillStyle = '#b3121c';
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#f2f2ee';
    c.stroke();
    c.fillStyle = '#ffffff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 34px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillText('STOP', cx, cy + 2);
  }, { anisotropy: 8 }));
}

function speedTex(n) {
  return clampTex(canvasTexture(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.beginPath();
    c.arc(64, 64, 58, 0, TAU);
    c.fillStyle = '#f2f3ee';
    c.fill();
    c.lineWidth = 7;
    c.strokeStyle = '#1a1c20';
    c.stroke();
    c.fillStyle = '#14161a';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 14px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillText('SPEED', 64, 34);
    c.fillText('LIMIT', 64, 50);
    c.font = '900 44px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillText(String(n), 64, 84);
  }, { anisotropy: 8 }));
}

function busTex() {
  return clampTex(canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#0e3f7a';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e8f2ff';
    c.lineWidth = 5;
    c.strokeRect(6, 6, w - 12, h - 12);
    c.fillStyle = '#eaf2ff';
    c.fillRect(30, 40, 68, 40);
    c.fillStyle = '#0e3f7a';
    c.fillRect(36, 46, 24, 16);
    c.fillRect(66, 46, 26, 16);
    c.fillStyle = '#eaf2ff';
    c.beginPath(); c.arc(44, 84, 8, 0, TAU); c.fill();
    c.beginPath(); c.arc(84, 84, 8, 0, TAU); c.fill();
    c.fillStyle = '#eaf2ff';
    c.textAlign = 'center';
    c.font = '800 20px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillText('BUS', 64, 112);
  }, { anisotropy: 8 }));
}

function bannerTex() {
  return clampTex(canvasTexture(128, 384, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0b2430');
    g.addColorStop(1, '#071018');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#25f4d0';
    c.fillRect(10, 10, w - 20, 7);
    c.fillRect(10, h - 17, w - 20, 7);
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate(-PI / 2);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 54px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillStyle = '#eafcff';
    c.shadowColor = '#25f4d0';
    c.shadowBlur = 20;
    c.fillText('APEX', 0, -18);
    c.font = '700 26px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillStyle = '#25f4d0';
    c.fillText('CITY', 0, 34);
    c.restore();
  }, { anisotropy: 4 }));
}

function arrowTex(kind) {
  return clampTex(canvasTexture(128, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(232,236,228,0.92)';
    if (kind === 'straight') {
      c.fillRect(52, 82, 24, 146);
      c.beginPath();
      c.moveTo(64, 18);
      c.lineTo(20, 88);
      c.lineTo(108, 88);
      c.closePath();
      c.fill();
    } else if (kind === 'left') {
      c.fillRect(60, 96, 22, 132);
      c.fillRect(34, 96, 48, 22);
      c.beginPath();
      c.moveTo(10, 107);
      c.lineTo(44, 76);
      c.lineTo(44, 138);
      c.closePath();
      c.fill();
    } else {
      c.fillRect(46, 96, 22, 132);
      c.fillRect(46, 96, 48, 22);
      c.beginPath();
      c.moveTo(118, 107);
      c.lineTo(84, 76);
      c.lineTo(84, 138);
      c.closePath();
      c.fill();
    }
  }, { anisotropy: 4 }));
}

function manholeTex() {
  return clampTex(canvasTexture(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.beginPath();
    c.arc(64, 64, 62, 0, TAU);
    c.fillStyle = '#3b4048';
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#22262c';
    c.stroke();
    c.strokeStyle = 'rgba(160,170,180,0.35)';
    c.lineWidth = 2;
    for (let r = 14; r < 60; r += 11) {
      c.beginPath();
      c.arc(64, 64, r, 0, TAU);
      c.stroke();
    }
    c.strokeStyle = 'rgba(10,12,15,0.6)';
    c.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      c.beginPath();
      c.moveTo(64 + Math.cos(a) * 12, 64 + Math.sin(a) * 12);
      c.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58);
      c.stroke();
    }
    c.fillStyle = '#1c2025';
    c.beginPath();
    c.arc(64, 64, 9, 0, TAU);
    c.fill();
    c.fillStyle = 'rgba(200,215,230,0.25)';
    c.beginPath();
    c.arc(48, 44, 18, 0, TAU);
    c.fill();
  }, { anisotropy: 8 }));
}

function patchTex() {
  const rng = mulberry32(4242);
  return clampTex(canvasTexture(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(12,14,17,0.82)';
    c.beginPath();
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const r = 34 + rng() * 22;
      const x = 64 + Math.cos(a) * r;
      const y = 64 + Math.sin(a) * r * 0.8;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.55)';
    c.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.moveTo(20 + rng() * 88, 20 + rng() * 88);
      c.lineTo(20 + rng() * 88, 20 + rng() * 88);
      c.stroke();
    }
  }, { anisotropy: 4 }));
}

function grateTex() {
  return clampTex(canvasTexture(128, 64, (c, w, h) => {
    c.fillStyle = '#16191e';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#4a5058';
    c.fillRect(4, 4, w - 8, h - 8);
    c.fillStyle = '#0b0d10';
    for (let x = 12; x < w - 8; x += 13) c.fillRect(x, 9, 6, h - 18);
    c.strokeStyle = '#0b0d10';
    c.lineWidth = 4;
    c.strokeRect(3, 3, w - 6, h - 6);
  }, { anisotropy: 4 }));
}

function grassBladeTex() {
  const rng = mulberry32(6161);
  return clampTex(canvasTexture(64, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) {
      const x = 6 + rng() * (w - 12);
      const bend = (rng() - 0.5) * 16;
      const top = 4 + rng() * 22;
      const g = c.createLinearGradient(0, h, 0, top);
      g.addColorStop(0, `rgba(${35 + rng() * 25},${70 + rng() * 40},${28 + rng() * 20},1)`);
      g.addColorStop(1, `rgba(${80 + rng() * 50},${130 + rng() * 60},${45 + rng() * 30},1)`);
      c.strokeStyle = g;
      c.lineWidth = 1.5 + rng() * 1.6;
      c.beginPath();
      c.moveTo(x, h);
      c.quadraticCurveTo(x + bend * 0.4, (h + top) / 2, x + bend, top);
      c.stroke();
    }
  }, { anisotropy: 4, srgb: true }));
}

function plateTex() {
  return clampTex(canvasTexture(128, 64, (c, w, h) => {
    c.fillStyle = '#e8e6da';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#1a1c20';
    c.lineWidth = 5;
    c.strokeRect(3, 3, w - 6, h - 6);
    c.fillStyle = '#15171b';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 34px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillText('APEX', 64, 28);
    c.font = '700 20px Bahnschrift, "Segoe UI", Arial, sans-serif';
    c.fillText('88', 64, 50);
  }, { anisotropy: 4 }));
}

/* ============================================================
   ROADS — curbs, gutters, drains, markings, manholes, patches
   ============================================================ */
function buildRoadDetails(ctx) {
  const { WORLD, blocks, intersections, rng } = ctx;
  const half = WORLD.blockSize / 2;
  const roadHalf = WORLD.roadW / 2;

  for (const b of blocks) {
    const { x: cx, z: cz } = b;
    /* raised curb lips on the slab edges */
    addBox(ctx, 'curb', 0.42, 0.17, WORLD.blockSize, cx - half + 0.21, 0.385, cz);
    addBox(ctx, 'curb', 0.42, 0.17, WORLD.blockSize, cx + half - 0.21, 0.385, cz);
    addBox(ctx, 'curb', WORLD.blockSize, 0.17, 0.42, cx, 0.385, cz - half + 0.21);
    addBox(ctx, 'curb', WORLD.blockSize, 0.17, 0.42, cx, 0.385, cz + half - 0.21);

    /* dark gutter strip on the asphalt beside the curb */
    addPlane(ctx, 'gutter', 0.62, WORLD.blockSize, cx - half - 0.31, 0.026, cz, -PI / 2);
    addPlane(ctx, 'gutter', 0.62, WORLD.blockSize, cx + half + 0.31, 0.026, cz, -PI / 2);
    addPlane(ctx, 'gutter', WORLD.blockSize, 0.62, cx, 0.026, cz - half - 0.31, -PI / 2);
    addPlane(ctx, 'gutter', WORLD.blockSize, 0.62, cx, 0.026, cz + half + 0.31, -PI / 2);

    /* storm drains at intervals along the curbs */
    for (let side = 0; side < 4; side++) {
      const count = ctx.isLow ? 1 : 2;
      for (let d = 0; d < count; d++) {
        const along = rngRange(rng, -half + 10, half - 10);
        const y = 0.031;
        if (side === 0 || side === 1) {
          const sx = side === 0 ? -1 : 1;
          addPlane(ctx, 'drain', 0.52, 1.05, cx + sx * (half + 0.34), y, cz + along, -PI / 2);
        } else {
          const sz = side === 2 ? -1 : 1;
          addPlane(ctx, 'drain', 1.05, 0.52, cx + along, y, cz + sz * (half + 0.34), -PI / 2);
        }
      }
    }
  }

  /* stop lines before each crosswalk */
  const stopOff = roadHalf + 3.2 + 2.2 + 0.55;
  for (const [ix, iz] of intersections) {
    addPlane(ctx, 'white', 0.7, 10.4, ix - stopOff, 0.045, iz - 5.45, -PI / 2);
    addPlane(ctx, 'white', 0.7, 10.4, ix + stopOff, 0.045, iz + 5.45, -PI / 2);
    addPlane(ctx, 'white', 10.4, 0.7, ix - 5.45, 0.045, iz - stopOff, -PI / 2);
    addPlane(ctx, 'white', 10.4, 0.7, ix + 5.45, 0.045, iz + stopOff, -PI / 2);
  }

  /* lane arrows on approach lanes */
  const laneOffsets = [3.4, 8.1];
  const arrowDist = 31;
  const laneRy = { east: -PI / 2, west: PI / 2, south: PI, north: 0 };
  for (const [ix, iz] of intersections) {
    if (rng() < 0.35) continue;
    for (let l = 0; l < 2; l++) {
      const lane = laneOffsets[l];
      /* eastbound: z = iz - lane, arrow points +x */
      if (rng() < 0.8) {
        const kind = l === 0 && rng() < 0.3 ? 1 : 0;
        addPlane(ctx, 'arrow' + kind, 1.5, 3.4, ix - arrowDist, 0.046, iz - lane, -PI / 2, laneRy.east);
      }
      /* westbound: z = iz + lane, arrow points -x */
      if (rng() < 0.8) {
        const kind = l === 0 && rng() < 0.3 ? 2 : 0;
        addPlane(ctx, 'arrow' + kind, 1.5, 3.4, ix + arrowDist, 0.046, iz + lane, -PI / 2, laneRy.west);
      }
      /* southbound: x = ix - lane, arrow points +z */
      if (rng() < 0.8) {
        const kind = l === 0 && rng() < 0.3 ? 1 : 0;
        addPlane(ctx, 'arrow' + kind, 1.5, 3.4, ix - lane, 0.046, iz - arrowDist, -PI / 2, laneRy.south);
      }
      /* northbound: x = ix + lane, arrow points -z */
      if (rng() < 0.8) {
        const kind = l === 0 && rng() < 0.3 ? 2 : 0;
        addPlane(ctx, 'arrow' + kind, 1.5, 3.4, ix + lane, 0.046, iz + arrowDist, -PI / 2, laneRy.north);
      }
    }
  }

  /* manhole covers */
  const manholes = ctx.isLow ? 20 : 70;
  for (let i = 0; i < manholes; i++) {
    let x, z;
    if (rng() < 0.55) {
      const [ix, iz] = intersections[Math.floor(rng() * intersections.length)];
      x = ix + rngRange(rng, -roadHalf + 1.5, roadHalf - 1.5);
      z = iz + rngRange(rng, -roadHalf + 1.5, roadHalf - 1.5);
    } else {
      const k = Math.floor(rngRange(rng, WORLD.minRoad, WORLD.maxRoad + 0.999));
      const road = k * WORLD.grid;
      const along = rngRange(rng, -660, 660);
      if (rng() < 0.5) { x = along; z = road + rngRange(rng, -roadHalf + 1.5, roadHalf - 1.5); }
      else { x = road + rngRange(rng, -roadHalf + 1.5, roadHalf - 1.5); z = along; }
    }
    const r = rngRange(rng, 0.55, 0.8);
    addGeo(ctx, 'manhole', unitCircle, x, 0.047, z, -PI / 2, 0, 0, r, r, 1);
  }

  /* asphalt repair patches */
  const patches = ctx.isLow ? 18 : 64;
  for (let i = 0; i < patches; i++) {
    const k = Math.floor(rngRange(rng, WORLD.minRoad, WORLD.maxRoad + 0.999));
    const road = k * WORLD.grid;
    const along = rngRange(rng, -660, 660);
    const w = rngRange(rng, 2.5, 6.5);
    const h = rngRange(rng, 3, 8);
    if (rng() < 0.5) {
      addPlane(ctx, 'patch', w, h, along, 0.034, road + rngRange(rng, -8, 8), -PI / 2, rng() * TAU);
    } else {
      addPlane(ctx, 'patch', w, h, road + rngRange(rng, -8, 8), 0.034, along, -PI / 2, rng() * TAU);
    }
  }
}

/* ============================================================
   TRAFFIC LIGHTS — mounted on the existing street-light poles
   ============================================================ */
function signalMat(color, emissive) {
  return new THREE.MeshStandardMaterial({
    color, emissive, emissiveIntensity: 0.05, roughness: 0.35, metalness: 0.1,
  });
}

function pushSignal(ctx, phase, color, x, y, z, ry) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
    new THREE.Vector3(0.115, 0.115, 1),
  );
  ctx.signal.lists[phase][color].push(m);
}

function buildTrafficLights(ctx) {
  const S = ctx.signal;
  S.mats = {
    EW: {
      r: signalMat(0x2a0508, 0xff1020),
      y: signalMat(0x2a2005, 0xffb020),
      g: signalMat(0x052a10, 0x20ff70),
    },
    NS: {
      r: signalMat(0x2a0508, 0xff1020),
      y: signalMat(0x2a2005, 0xffb020),
      g: signalMat(0x052a10, 0x20ff70),
    },
  };

  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  ctx.intersections.forEach(([ix, iz], idx) => {
    for (let c = 0; c < 4; c++) {
      const p = ctx.lightSpots[idx * 4 + c];
      if (!p) continue;
      const [sx, sz] = corners[c];

      /* two heads per corner: one for each road */
      const heads = [
        { phase: 'EW', dx: sx, dz: 0, ry: sx > 0 ? PI / 2 : -PI / 2 },
        { phase: 'NS', dx: 0, dz: sz, ry: sz > 0 ? 0 : PI },
      ];
      for (const h of heads) {
        const cx = p.x + h.dx * 0.34;
        const cz = p.z + h.dz * 0.34;
        const cy = 4.55;

        /* mounting bracket */
        addBox(ctx, 'darkMetal', 0.1, 0.1, 0.46, p.x + h.dx * 0.17, cy, p.z + h.dz * 0.17, 0, h.ry);
        /* yellow backplate */
        addBox(ctx, 'signalBack', 0.74, 1.52, 0.05, cx - h.dx * 0.16, cy, cz - h.dz * 0.16, 0, h.ry);
        /* housing */
        addBox(ctx, 'signalHousing', 0.52, 1.26, 0.3, cx, cy, cz, 0, h.ry);

        /* three bulbs + visors */
        const bulbY = [0.4, 0, -0.4];
        const bulbKeys = ['r', 'y', 'g'];
        const sin = Math.sin(h.ry);
        const cos = Math.cos(h.ry);
        for (let i = 0; i < 3; i++) {
          const ly = bulbY[i];
          const lz = 0.18;
          const bx = cx + lz * sin;
          const bz = cz + lz * cos;
          pushSignal(ctx, h.phase, bulbKeys[i], bx, cy + ly, bz, h.ry);
          /* visor hood above each lens */
          addBox(ctx, 'signalVisor', 0.3, 0.06, 0.24,
            bx + 0.04 * sin, cy + ly + 0.16, bz + 0.04 * cos, 0, h.ry);
        }
      }

      /* small pole collider so the car cannot phase through */
      ctx.addCollider(p.x, p.z, 0.6, 0.6);
    }
  });
}

/* ============================================================
   STREET LIGHTING — housings, lenses, glow, ground pools, banners
   ============================================================ */
function buildStreetDetails(ctx) {
  const pts = ctx.lightSpots;
  if (!pts.length) return;
  const glowPos = [];
  const poolMatrices = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const bx = p.x + p.dx * 1.95;
    const bz = p.z + p.dz * 1.95;
    const ry = Math.atan2(-p.dz, p.dx);

    /* lamp head + glowing lens */
    addBox(ctx, 'lampHousing', 0.58, 0.2, 0.34, bx, 6.94, bz, 0, ry);
    addPlane(ctx, 'lampLens', 0.44, 0.26, bx, 6.82, bz, PI / 2, ry);
    glowPos.push(bx, 6.78, bz);

    dummy.position.set(bx, 0.065, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poolMatrices.push(dummy.matrix.clone());

    /* city banners on alternating poles */
    if (i % 2 === 0) {
      const br = Math.atan2(p.dx, p.dz);
      addBox(ctx, 'metal', 0.04, 0.04, 0.44, p.x + p.dx * 0.21, 6.7, p.z + p.dz * 0.21, 0, br);
      addPlane(ctx, 'banner', 0.55, 1.45, p.x + p.dx * 0.39, 5.95, p.z + p.dz * 0.39, 0, br);
    }
  }

  /* additive glow sprites around the lamp bulbs */
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
  const gm = new THREE.PointsMaterial({
    map: ctx.tex.glow, color: 0xffd9a0, size: 3.8, sizeAttenuation: true,
    transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, alphaTest: 0.01, fog: false,
  });
  ctx.lampGlow = new THREE.Points(gg, gm);
  ctx.lampGlow.frustumCulled = false;
  ctx.lampGlow.renderOrder = 3;
  ctx.group.add(ctx.lampGlow);

  /* warm pools of light on the tarmac */
  const poolGeo = new THREE.PlaneGeometry(12, 12);
  poolGeo.rotateX(-PI / 2);
  const pm = new THREE.MeshBasicMaterial({
    map: ctx.tex.glow, color: 0xffc98a, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, fog: false,
  });
  ctx.lampPools = new THREE.InstancedMesh(poolGeo, pm, pts.length);
  ctx.lampPools.frustumCulled = false;
  ctx.lampPools.renderOrder = 2;
  for (let i = 0; i < pts.length; i++) ctx.lampPools.setMatrixAt(i, poolMatrices[i]);
  ctx.lampPools.instanceMatrix.needsUpdate = true;
  ctx.group.add(ctx.lampPools);
}

/* ============================================================
   STOREFRONTS — shop windows, awnings, signs, doors, plants
   ============================================================ */
function buildStorefronts(ctx) {
  const { WORLD, buildings, rng } = ctx;
  getBatch(ctx, 'leaf', ctx.mats.leaf);
  getBatch(ctx, 'leaf2', ctx.mats.leaf2);
  const bs = WORLD.blockSize;

  for (const b of buildings) {
    if (b.h < 11) continue;
    if (b.h > 150 && b.w < 50) continue;
    const bx = Math.round((b.x - 80) / 160) * 160 + 80;
    const bz = Math.round((b.z - 80) / 160) * 160 + 80;
    const edgeX = bs / 2 - Math.abs(b.x - bx);
    const edgeZ = bs / 2 - Math.abs(b.z - bz);
    if (edgeX < 3 && edgeZ < 3) continue;

    const xFacing = edgeX <= edgeZ;
    const side = xFacing ? (b.x >= bx ? 1 : -1) : (b.z >= bz ? 1 : -1);
    const facadeW = xFacing ? b.d : b.w;
    if (facadeW < 8) continue;

    const facadeX = b.x + side * (b.w / 2 + 0.07);
    const facadeZ = b.z + side * (b.d / 2 + 0.07);
    const ry = xFacing ? (side > 0 ? PI / 2 : -PI / 2) : (side > 0 ? 0 : PI);
    const count = facadeW > 32 && rng() < 0.5 ? 2 : 1;
    const slot = facadeW / count;

    for (let s = 0; s < count; s++) {
      const sw = Math.min(slot - 2.5, rngRange(rng, 6, 13));
      if (sw < 4.5) continue;
      const along = (s - (count - 1) / 2) * slot;

      const wx = (alongOff, outOff) => (xFacing ? facadeX + side * outOff : b.x + along + alongOff);
      const wz = (alongOff, outOff) => (xFacing ? b.z + along + alongOff : facadeZ + side * outOff);
      const putBox = (key, alongW, h, outD, alongOff, y, outOff) => {
        if (xFacing) addBox(ctx, key, outD, h, alongW, wx(alongOff, outOff), y, wz(alongOff, outOff));
        else addBox(ctx, key, alongW, h, outD, wx(alongOff, outOff), y, wz(alongOff, outOff));
      };
      const putPlane = (key, alongW, h, alongOff, y, outOff) => {
        addPlane(ctx, key, alongW, h, wx(alongOff, outOff), y, wz(alongOff, outOff), 0, ry);
      };
      const putCyl = (key, r, h, alongOff, y, outOff) => {
        addCyl(ctx, key, r, h, wx(alongOff, outOff), y, wz(alongOff, outOff));
      };
      const putSphere = (key, r, alongOff, y, outOff, sy = 1) => {
        addGeo(ctx, key, unitSphere, wx(alongOff, outOff), y, wz(alongOff, outOff), 0, 0, 0, r, r * sy, r);
      };

      const si = Math.floor(rng() * ctx.mats.shopWindows.length);
      const gi = Math.floor(rng() * ctx.mats.signs.length);
      const ai = Math.floor(rng() * ctx.mats.awnings.length);

      /* main glazed shop window */
      putPlane('shop' + si, sw, 3.0, 0, 1.9, 0.02);
      /* frame + mullions */
      putBox('darkMetal', 0.14, 3.3, 0.16, -sw / 2 - 0.07, 1.9, 0.08);
      putBox('darkMetal', 0.14, 3.3, 0.16, sw / 2 + 0.07, 1.9, 0.08);
      putBox('darkMetal', sw + 0.28, 0.16, 0.16, 0, 3.48, 0.08);
      putBox('darkMetal', sw + 0.28, 0.16, 0.16, 0, 0.36, 0.08);
      putBox('darkMetal', 0.08, 3.0, 0.1, -sw / 6, 1.9, 0.08);
      putBox('darkMetal', 0.08, 3.0, 0.1, sw / 6, 1.9, 0.08);

      /* entrance door */
      const doorOff = sw / 2 - 0.8;
      putBox('darkMetal', 1.1, 2.55, 0.12, doorOff, 1.575, 0.04);
      putPlane('glass', 0.86, 2.15, doorOff, 1.6, 0.11);
      putBox('metal', 0.06, 0.3, 0.06, doorOff + 0.35, 1.45, 0.15);
      putBox('concrete', 1.6, 0.12, 0.6, doorOff, 0.36, 0.3);

      /* striped awning + valance + support rods */
      putBox('awning' + ai, sw, 0.08, 1.0, 0, 3.55, 0.5);
      putBox('awning' + ai, sw, 0.28, 0.08, 0, 3.38, 0.96);
      for (const p of [-1, 1]) {
        const ro = p * sw * 0.34;
        if (xFacing) {
          addBox(ctx, 'metal', 0.05, 0.9, 0.05, wx(ro, 0.45), 3.6, wz(ro, 0.45), 0, 0, -side * 0.55);
        } else {
          addBox(ctx, 'metal', 0.05, 0.9, 0.05, wx(ro, 0.45), 3.6, wz(ro, 0.45), side * 0.55, 0, 0);
        }
      }

      /* illuminated shop sign */
      const signW = Math.min(sw * 0.8, 8);
      putBox('darkMetal', signW + 0.2, 0.7, 0.12, 0, 4.4, -0.02);
      putPlane('sign' + gi, signW, 0.58, 0, 4.4, 0.05);
      if (rng() < 0.5) {
        putBox(rng() < 0.5 ? 'neonCyan' : 'neonMagenta', signW, 0.045, 0.045, 0, 3.98, 0.11);
      }

      /* potted plants flanking the window */
      for (const p of [-1, 1]) {
        const po = p * (sw / 2 - 0.22);
        putCyl('concrete', 0.28, 0.6, po, 0.6, 0.5);
        putSphere(p < 0 ? 'leaf' : 'leaf2', 0.48, po, 1.05, 0.5, 1.15);
      }

      /* occasional vertical neon accent */
      if (rng() < 0.35) {
        putBox(rng() < 0.5 ? 'neonCyan' : 'neonMagenta', 0.06, 2.9, 0.06, -sw / 2 + 0.04, 1.9, 0.12);
      }
    }
  }
}

/* ============================================================
   ROOFTOPS — parapets, AC, tanks, billboards, balconies, neon
   ============================================================ */
function buildRooftops(ctx) {
  const { WORLD, buildings, rng } = ctx;
  const bs = WORLD.blockSize;
  const half = bs / 2;

  for (const b of buildings) {
    if (b.h < 11) continue;
    const bx = Math.round((b.x - 80) / 160) * 160 + 80;
    const bz = Math.round((b.z - 80) / 160) * 160 + 80;
    const edgeX = half - Math.abs(b.x - bx);
    const edgeZ = half - Math.abs(b.z - bz);
    const xFacing = edgeX <= edgeZ;
    const side = xFacing ? (b.x >= bx ? 1 : -1) : (b.z >= bz ? 1 : -1);
    const facadeW = xFacing ? b.d : b.w;
    const top = 0.3 + b.h + 0.45;

    /* cornice + podium band */
    addBox(ctx, 'concrete', b.w + 0.7, 0.55, b.d + 0.7, b.x, 0.3 + b.h - 0.15, b.z);
    addBox(ctx, 'concrete', b.w + 0.55, 0.35, b.d + 0.55, b.x, 5.05, b.z);

    /* roof parapet */
    addBox(ctx, 'concrete', 0.36, 0.55, b.d, b.x - b.w / 2 + 0.18, top + 0.27, b.z);
    addBox(ctx, 'concrete', 0.36, 0.55, b.d, b.x + b.w / 2 - 0.18, top + 0.27, b.z);
    addBox(ctx, 'concrete', b.w, 0.55, 0.36, b.x, top + 0.27, b.z - b.d / 2 + 0.18);
    addBox(ctx, 'concrete', b.w, 0.55, 0.36, b.x, top + 0.27, b.z + b.d / 2 - 0.18);

    /* AC / plant units */
    const acCount = ctx.isLow ? 1 : Math.floor(rngRange(rng, 1, 3));
    for (let i = 0; i < acCount; i++) {
      const ax = b.x + rngRange(rng, -b.w * 0.26, b.w * 0.26);
      const az = b.z + rngRange(rng, -b.d * 0.26, b.d * 0.26);
      const aw = rngRange(rng, 1.0, 1.8);
      const ad = rngRange(rng, 0.9, 1.6);
      addBox(ctx, 'metal', aw, 0.85, ad, ax, top + 0.43, az);
      addBox(ctx, 'darkMetal', aw * 0.7, 0.06, ad * 0.7, ax, top + 0.88, az);
      addCyl(ctx, 'darkMetal', 0.3, 0.06, ax, top + 0.9, az);
    }

    /* water tank on legs */
    if (b.h > 18 && rng() < 0.28) {
      const wx = b.x + rngRange(rng, -b.w * 0.2, b.w * 0.2);
      const wz = b.z + rngRange(rng, -b.d * 0.2, b.d * 0.2);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        addBox(ctx, 'darkMetal', 0.14, 0.85, 0.14, wx + sx * 0.75, top + 0.42, wz + sz * 0.75);
      }
      addCyl(ctx, 'metal', 1.15, 2.1, wx, top + 1.85, wz);
      addGeo(ctx, 'metal', new THREE.ConeGeometry(1.28, 0.55, 10), wx, top + 3.18, wz);
      addBox(ctx, 'darkMetal', 0.08, 2.4, 0.08, wx + 1.16, top + 1.9, wz);
    }

    /* satellite dish */
    if (rng() < 0.2) {
      const dx = b.x + rngRange(rng, -b.w * 0.3, b.w * 0.3);
      const dz = b.z + rngRange(rng, -b.d * 0.3, b.d * 0.3);
      addCyl(ctx, 'darkMetal', 0.05, 1.2, dx, top + 0.6, dz);
      addGeo(ctx, 'metal', unitCircle, dx, top + 1.25, dz, -PI / 2 + 0.6, rng() * TAU, 0, 0.62, 0.62, 1);
    }

    /* rooftop billboard facing the nearest road */
    if (b.h > 28 && Math.min(edgeX, edgeZ) < 34 && rng() < 0.24) {
      const bw = Math.min(facadeW * 0.62, 11.5);
      const bh = Math.min(bw * 0.46, 5.2);
      const adi = Math.floor(rng() * ctx.mats.ads.length);
      const by = top + 1.4 + bh / 2;
      if (xFacing) {
        const px = b.x + side * (b.w / 2 + 0.35);
        addBox(ctx, 'darkMetal', 0.16, bh + 0.4, bw + 0.4, b.x + side * (b.w / 2 + 0.2), by, b.z);
        for (const o of [-1, 1]) {
          addBox(ctx, 'darkMetal', 0.22, bh + 1.6, 0.22, b.x + side * (b.w / 2 + 0.1), top + (bh + 1.6) / 2, b.z + o * bw * 0.34);
        }
        addPlane(ctx, 'ad' + adi, bw, bh, px, by, b.z, 0, side > 0 ? PI / 2 : -PI / 2);
        addBox(ctx, 'lampLens', 0.1, 0.1, bw, px + side * 0.12, by + bh / 2 + 0.22, b.z);
      } else {
        const pz = b.z + side * (b.d / 2 + 0.35);
        addBox(ctx, 'darkMetal', bw + 0.4, bh + 0.4, 0.16, b.x, by, b.z + side * (b.d / 2 + 0.2));
        for (const o of [-1, 1]) {
          addBox(ctx, 'darkMetal', 0.22, bh + 1.6, 0.22, b.x + o * bw * 0.34, top + (bh + 1.6) / 2, b.z + side * (b.d / 2 + 0.1));
        }
        addPlane(ctx, 'ad' + adi, bw, bh, b.x, by, pz, 0, side > 0 ? 0 : PI);
        addBox(ctx, 'lampLens', bw, 0.1, 0.1, b.x, by + bh / 2 + 0.22, pz + side * 0.12);
      }
    }

    /* balconies on the street facade */
    if (b.h > 22 && b.h < 130 && rng() < 0.4) {
      const floors = Math.min(5, Math.floor((b.h - 8) / 4.2));
      const cols = facadeW > 28 ? 3 : 2;
      for (let f = 0; f < floors; f++) {
        const y = 5.0 + f * 4.2;
        if (y > 0.3 + b.h - 2) break;
        for (let c = 0; c < cols; c++) {
          const o = (c - (cols - 1) / 2) * (facadeW / (cols + 0.5));
          if (xFacing) {
            addBox(ctx, 'concrete', 0.95, 0.12, 2.2, b.x + side * (b.w / 2 + 0.47), y, b.z + o);
            addBox(ctx, 'metal', 0.05, 0.06, 2.2, b.x + side * (b.w / 2 + 0.92), y + 0.98, b.z + o);
            for (const q of [-1, 0, 1]) {
              addBox(ctx, 'metal', 0.05, 0.98, 0.05, b.x + side * (b.w / 2 + 0.92), y + 0.49, b.z + o + q * 0.98);
            }
          } else {
            addBox(ctx, 'concrete', 2.2, 0.12, 0.95, b.x + o, y, b.z + side * (b.d / 2 + 0.47));
            addBox(ctx, 'metal', 2.2, 0.06, 0.05, b.x + o, y + 0.98, b.z + side * (b.d / 2 + 0.92));
            for (const q of [-1, 0, 1]) {
              addBox(ctx, 'metal', 0.05, 0.98, 0.05, b.x + o + q * 0.98, y + 0.49, b.z + side * (b.d / 2 + 0.92));
            }
          }
        }
      }
    }

    /* drain pipe + window AC units on the street facade */
    if (b.h > 12) {
      const px = xFacing ? b.x + side * (b.w / 2 + 0.12) : b.x + b.w * 0.46;
      const pz = xFacing ? b.z + b.d * 0.46 : b.z + side * (b.d / 2 + 0.12);
      addCyl(ctx, 'darkMetal', 0.08, b.h - 0.5, px, 0.3 + (b.h - 0.5) / 2, pz);
      if (!b.neon && rng() < 0.65) {
        const floors = Math.min(6, Math.floor((b.h - 6) / 4));
        for (let f = 0; f < floors; f++) {
          if (rng() < 0.4) continue;
          const y = 6 + f * 4;
          const along = rngRange(rng, -facadeW * 0.35, facadeW * 0.35);
          if (xFacing) {
            addBox(ctx, 'metal', 0.55, 0.42, 0.5, b.x + side * (b.w / 2 + 0.28), y, b.z + along);
            addBox(ctx, 'darkMetal', 0.07, 0.3, 0.34, b.x + side * (b.w / 2 + 0.57), y, b.z + along);
          } else {
            addBox(ctx, 'metal', 0.5, 0.42, 0.55, b.x + along, y, b.z + side * (b.d / 2 + 0.28));
            addBox(ctx, 'darkMetal', 0.34, 0.3, 0.07, b.x + along, y, b.z + side * (b.d / 2 + 0.57));
          }
        }
      }
    }

    /* fire escape on mid-rise buildings */
    if (b.h > 20 && b.h < 90 && rng() < 0.18) {
      const landings = Math.min(6, Math.floor((b.h - 8) / 4));
      if (xFacing) {
        const ex = b.x + side * (b.w / 2 + 0.75);
        for (let f = 0; f < landings; f++) {
          const y = 5 + f * 4;
          addBox(ctx, 'darkMetal', 0.95, 0.08, 2.2, ex, y, b.z - 0.2);
          for (const o of [0.85, -1.25]) addBox(ctx, 'darkMetal', 0.06, 0.82, 0.06, ex + side * 0.44, y + 0.41, b.z + o);
        }
        for (const o of [0.85, -1.25]) {
          addBox(ctx, 'darkMetal', 0.06, landings * 4 + 2, 0.06, ex + side * 0.44, 4 + landings * 2, b.z + o);
        }
      } else {
        const ez = b.z + side * (b.d / 2 + 0.75);
        for (let f = 0; f < landings; f++) {
          const y = 5 + f * 4;
          addBox(ctx, 'darkMetal', 2.2, 0.08, 0.95, b.x - 0.2, y, ez);
          for (const o of [0.85, -1.25]) addBox(ctx, 'darkMetal', 0.06, 0.82, 0.06, b.x + o, y + 0.41, ez + side * 0.44);
        }
        for (const o of [0.85, -1.25]) {
          addBox(ctx, 'darkMetal', 0.06, landings * 4 + 2, 0.06, b.x + o, 4 + landings * 2, ez + side * 0.44);
        }
      }
    }

    /* vertical facade fins on glass towers */
    if ((b.variantIdx === 1 || b.variantIdx === 4) && b.h > 32) {
      const n = Math.min(7, Math.floor(facadeW / 5));
      for (let i = 0; i < n; i++) {
        const o = (i - (n - 1) / 2) * 5;
        if (xFacing) addBox(ctx, 'darkMetal', 0.28, b.h * 0.9, 0.14, b.x + side * (b.w / 2 + 0.14), 0.3 + b.h * 0.46, b.z + o);
        else addBox(ctx, 'darkMetal', 0.14, b.h * 0.9, 0.28, b.x + o, 0.3 + b.h * 0.46, b.z + side * (b.d / 2 + 0.14));
      }
    }

    /* neon crown line */
    if (b.neon || (b.h > 55 && rng() < 0.3)) {
      const nm = rng() < 0.5 ? 'neonCyan' : 'neonMagenta';
      if (xFacing) addBox(ctx, nm, 0.07, 0.07, facadeW, b.x + side * (b.w / 2 + 0.38), 0.3 + b.h - 0.7, b.z);
      else addBox(ctx, nm, facadeW, 0.07, 0.07, b.x, 0.3 + b.h - 0.7, b.z + side * (b.d / 2 + 0.38));
    }

    /* landmark light bands + helipad */
    if (b.h > 180) {
      for (let y = 30; y < b.h - 12; y += 28) {
        addBox(ctx, 'neonCyan', b.w + 0.35, 0.1, b.d + 0.35, b.x, 0.3 + y, b.z);
      }
      if (b.h > 220) {
        addGeo(ctx, 'darkMetal', unitCyl, b.x, top + 0.04, b.z, 0, 0, 0, 7.2, 0.08, 7.2);
        addBox(ctx, 'white', 0.7, 0.06, 5.0, b.x - 1.6, top + 0.1, b.z);
        addBox(ctx, 'white', 0.7, 0.06, 5.0, b.x + 1.6, top + 0.1, b.z);
        addBox(ctx, 'white', 3.8, 0.06, 0.7, b.x, top + 0.1, b.z);
      }
    }
  }
}

/* ============================================================
   HOUSES — residential homes with gable roofs, porches and yards
   ============================================================ */
function buildHouses(ctx) {
  const { houses, rng } = ctx;
  if (!houses.length) return;
  getBatch(ctx, 'leaf', ctx.mats.leaf);
  getBatch(ctx, 'leaf2', ctx.mats.leaf2);
  const baseY = 0.3;

  for (const h of houses) {
    const wallKey = 'houseW' + h.variant;
    const roofKey = 'roof' + h.roof;
    const ridgeH = h.w * 0.32;
    const pitch = Math.atan2(ridgeH, h.w / 2);
    const slopeLen = Math.hypot(h.w / 2, ridgeH) + 0.4;

    /* foundation + body */
    addBox(ctx, 'concrete', h.w + 0.5, 0.34, h.d + 0.5, h.x, baseY + 0.17, h.z);
    addBox(ctx, wallKey, h.w, h.h, h.d, h.x, baseY + h.h / 2, h.z);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBox(ctx, 'houseFrame', 0.22, h.h, 0.22, h.x + sx * h.w / 2, baseY + h.h / 2, h.z + sz * h.d / 2);
      }
    }
    addBox(ctx, 'houseFrame', h.w + 0.3, 0.15, h.d + 0.3, h.x, baseY + h.h * 0.53, h.z);

    /* gable roof */
    for (const sx of [-1, 1]) {
      addBox(ctx, roofKey, slopeLen, 0.2, h.d + 0.9,
        h.x + sx * h.w / 4, baseY + h.h + ridgeH / 2, h.z, 0, 0, -sx * pitch);
    }
    /* triangular gable ends */
    for (const sz of [-1, 1]) {
      const zz = h.z + sz * (h.d / 2 + 0.02);
      const tri = new THREE.BufferGeometry();
      tri.setAttribute('position', new THREE.Float32BufferAttribute([
        h.x - h.w / 2, baseY + h.h, zz,
        h.x + h.w / 2, baseY + h.h, zz,
        h.x, baseY + h.h + ridgeH, zz,
      ], 3));
      tri.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, sz, 0, 0, sz, 0, 0, sz], 3));
      tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
      tri.setIndex([0, 1, 2]);
      ctx.batches.get(wallKey).add(tri, new THREE.Matrix4());
      tri.dispose();
    }
    /* fascia, gutters, downspouts and ridge cap */
    addBox(ctx, 'houseFrame', h.w + 1.0, 0.18, 0.14, h.x, baseY + h.h, h.z + h.d / 2 + 0.42);
    addBox(ctx, 'houseFrame', h.w + 1.0, 0.18, 0.14, h.x, baseY + h.h, h.z - h.d / 2 - 0.42);
    addBox(ctx, 'houseFrame', 0.14, 0.18, h.d + 1.0, h.x + h.w / 2 + 0.42, baseY + h.h, h.z);
    addBox(ctx, 'houseFrame', 0.14, 0.18, h.d + 1.0, h.x - h.w / 2 - 0.42, baseY + h.h, h.z);
    addGeo(ctx, 'metal', unitCyl, h.x, baseY + h.h - 0.08, h.z + h.d / 2 + 0.46, 0, 0, PI / 2, 0.09, h.w + 1.1, 0.09);
    addGeo(ctx, 'metal', unitCyl, h.x, baseY + h.h - 0.08, h.z - h.d / 2 - 0.46, 0, 0, PI / 2, 0.09, h.w + 1.1, 0.09);
    addGeo(ctx, 'metal', unitCyl, h.x + h.w / 2 + 0.46, baseY + h.h - 0.08, h.z, PI / 2, 0, 0, 0.09, h.d + 1.1, 0.09);
    addGeo(ctx, 'metal', unitCyl, h.x - h.w / 2 - 0.46, baseY + h.h - 0.08, h.z, PI / 2, 0, 0, 0.09, h.d + 1.1, 0.09);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addCyl(ctx, 'metal', 0.07, h.h, h.x + sx * (h.w / 2 + 0.46), baseY + h.h / 2, h.z + sz * (h.d / 2 + 0.46));
      }
    }
    addBox(ctx, roofKey, 0.34, 0.14, h.d + 1.0, h.x, baseY + h.h + ridgeH, h.z);

    /* chimney */
    addBox(ctx, 'chimney', 0.9, 2.2, 0.9, h.x + h.w * 0.22, baseY + h.h + ridgeH + 0.5, h.z - h.d * 0.16);
    addBox(ctx, 'concrete', 1.1, 0.12, 1.1, h.x + h.w * 0.22, baseY + h.h + ridgeH + 1.65, h.z - h.d * 0.16);

    /* front-facing helpers */
    const fx = h.faceX ? h.side : 0;
    const fz = h.faceX ? 0 : h.side;
    const ry = h.faceX ? (h.side > 0 ? PI / 2 : -PI / 2) : (h.side > 0 ? 0 : PI);
    const frontW = h.faceX ? h.d : h.w;
    const frontDist = h.faceX ? h.w / 2 : h.d / 2;
    const wx = (along, out) => h.x + fx * (frontDist + out) + (h.faceX ? 0 : along);
    const wz = (along, out) => h.z + fz * (frontDist + out) + (h.faceX ? along : 0);
    const fb = (key, wAlong, hh, outD, along, y, out) => {
      if (h.faceX) addBox(ctx, key, outD, hh, wAlong, wx(along, out), y, wz(along, out));
      else addBox(ctx, key, wAlong, hh, outD, wx(along, out), y, wz(along, out));
    };
    const fp = (key, wAlong, hh, along, y, out) => {
      addPlane(ctx, key, wAlong, hh, wx(along, out), y, wz(along, out), 0, ry);
    };

    /* door + porch */
    fb('houseDoor', 1.25, 2.15, 0.12, 0, baseY + 1.075, 0.03);
    fb('houseFrame', 1.5, 2.35, 0.14, 0, baseY + 1.075, -0.02);
    fb('metal', 0.05, 0.05, 0.07, 0.43, baseY + 1.0, 0.12);
    fb('concrete', 3.2, 0.16, 1.5, 0, baseY + 0.42, 0.75);
    for (const s of [-1, 1]) fb('houseFrame', 0.14, 2.2, 0.14, s * 1.36, baseY + 1.5, 1.2);
    fb('houseFrame', 3.0, 0.12, 0.14, 0, baseY + 2.62, 1.2);
    fb('lampLens', 0.12, 0.12, 0.12, 0, baseY + 2.45, 0.42);

    /* window in the front gable */
    fb('houseFrame', 1.0, 1.0, 0.1, 0, baseY + h.h + ridgeH * 0.42, 0.02);
    fp('glass', 0.8, 0.8, 0, baseY + h.h + ridgeH * 0.42, 0.08);

    /* door steps, sidelights, transom and porch railing */
    fb('concrete', 2.2, 0.18, 0.55, 0, baseY + 0.09, 1.55);
    fb('concrete', 2.2, 0.18, 0.55, 0, baseY + 0.27, 1.05);
    for (const s of [-1, 1]) {
      fb('houseFrame', 0.35, 1.9, 0.09, s * 0.78, baseY + 1.05, 0.05);
      fp('glass', 0.24, 1.7, s * 0.78, baseY + 1.05, 0.11);
    }
    fb('houseFrame', 1.3, 0.42, 0.09, 0, baseY + 2.45, 0.05);
    fp('glass', 1.1, 0.26, 0, baseY + 2.45, 0.11);
    fb('houseFrame', 3.0, 0.07, 0.07, 0, baseY + 1.35, 1.2);
    fb('houseFrame', 3.0, 0.07, 0.07, 0, baseY + 0.8, 1.2);

    /* windows with mullions, sills and shutters */
    const winYs = h.h > 6.8 ? [baseY + 1.65, baseY + 4.25] : [baseY + 1.95];
    for (const y of winYs) {
      for (const s of [-1, 1]) {
        const along = s * frontW * 0.3;
        if (h.garage && s === -1 && y === winYs[0]) continue;
        fb('houseFrame', 1.5, 1.3, 0.1, along, y, 0.04);
        fp('glass', 1.28, 1.08, along, y, 0.11);
        fb('houseFrame', 0.06, 1.08, 0.06, along, y, 0.13);
        fb('houseFrame', 1.28, 0.06, 0.06, along, y, 0.13);
        fb('concrete', 1.7, 0.1, 0.3, along, y - 0.7, 0.12);
        fb('houseDoor', 0.22, 1.15, 0.05, along - 0.92, y, 0.06);
        fb('houseDoor', 0.22, 1.15, 0.05, along + 0.92, y, 0.06);
      }
    }

    /* bay window on some homes */
    if (h.h > 6 && rng() < 0.55) {
      const ba = frontW * 0.26;
      fb('houseFrame', 2.0, 1.3, 0.75, ba, baseY + 1.7, 0.38);
      fp('glass', 1.7, 1.0, ba, baseY + 1.7, 0.78);
      fb('houseFrame', 2.2, 0.12, 0.95, ba, baseY + 2.42, 0.45);
    }

    /* garage */
    if (h.garage) {
      const ga = -frontW * 0.31;
      fb('garage', 3.2, 2.5, 0.12, ga, baseY + 1.25, 0.05);
      for (let i = -2; i <= 2; i++) fb('houseFrame', 0.06, 2.4, 0.06, ga + i * 0.62, baseY + 1.25, 0.12);
      fb('houseFrame', 3.3, 0.12, 0.13, ga, baseY + 2.56, 0.07);
      for (let i = -1; i <= 2; i++) {
        fp('glass', 0.44, 0.26, ga + i * 0.6, baseY + 2.12, 0.12);
      }
    }

    /* driveway */
    const dLen = 12;
    const da = h.garage ? -frontW * 0.31 : 0;
    if (h.faceX) {
      addBox(ctx, 'driveway', dLen, 0.04, 3.2, h.x + fx * (frontDist + dLen / 2), baseY + 0.025, h.z + da);
    } else {
      addBox(ctx, 'driveway', 3.2, 0.04, dLen, h.x + da, baseY + 0.025, h.z + fz * (frontDist + dLen / 2));
    }

    /* front walk to the fence */
    if (h.faceX) {
      addBox(ctx, 'driveway', 9, 0.04, 1.5, h.x + fx * (frontDist + 4.5), baseY + 0.025, h.z);
    } else {
      addBox(ctx, 'driveway', 1.5, 0.04, 9, h.x, baseY + 0.025, h.z + fz * (frontDist + 4.5));
    }

    /* foundation vents + shrubbery at the corners */
    for (const s of [-1, 1]) {
      fb('darkMetal', 0.5, 0.28, 0.06, s * frontW * 0.34, baseY + 0.3, 0.04);
      const sx = wx(s * frontW * 0.44, 1.1);
      const sz = wz(s * frontW * 0.44, 1.1);
      addGeo(ctx, 'leaf', unitSphere, sx, baseY + 0.65, sz, 0, 0, 0, 0.7, 0.8, 0.7);
    }

    /* low picket fence at the property line */
    const fenceOut = 10;
    const span = frontW + 10;
    const posts = Math.max(4, Math.floor(span / 1.7));
    for (let i = 0; i <= posts; i++) {
      const along = (i / posts - 0.5) * span;
      if (h.faceX) addBox(ctx, 'fence', 1.25, 1.0, 0.1, wx(along, fenceOut), baseY + 0.5, wz(along, fenceOut));
      else addBox(ctx, 'fence', 0.1, 1.0, 1.25, wx(along, fenceOut), baseY + 0.5, wz(along, fenceOut));
    }
    if (h.faceX) {
      addBox(ctx, 'fence', 0.08, 0.08, span, h.x + fx * (frontDist + fenceOut), baseY + 0.76, h.z);
      addBox(ctx, 'fence', 0.08, 0.08, span, h.x + fx * (frontDist + fenceOut), baseY + 0.36, h.z);
    } else {
      addBox(ctx, 'fence', span, 0.08, 0.08, h.x, baseY + 0.76, h.z + fz * (frontDist + fenceOut));
      addBox(ctx, 'fence', span, 0.08, 0.08, h.x, baseY + 0.36, h.z + fz * (frontDist + fenceOut));
    }

    /* mailbox + a small yard tree */
    const mx = wx(frontW * 0.42, 7.5);
    const mz = wz(frontW * 0.42, 7.5);
    addCyl(ctx, 'metal', 0.05, 1.2, mx, baseY + 0.6, mz);
    addBox(ctx, 'blue', 0.32, 0.24, 0.22, mx, baseY + 1.25, mz);
    const tx = wx(-frontW * 0.42, 5.5);
    const tz = wz(-frontW * 0.42, 5.5);
    addCyl(ctx, 'trunk', 0.14, 2.0, tx, baseY + 1.0, tz);
    addGeo(ctx, rng() < 0.5 ? 'leaf' : 'leaf2', unitSphere, tx, baseY + 2.5, tz, 0, 0, 0, 1.3, 1.5, 1.3);

    ctx.addCollider(h.x, h.z, h.w, h.d);
  }
}

/* ============================================================
   NPC PEDESTRIANS — articulated, human-shaped sidewalk walkers.
   Data, paths, speeds and collisions are IDENTICAL to before;
   only the instanced body parts are richer.
   ============================================================ */
function buildNPCs(ctx) {
  const { blocks, rng, isLow } = ctx;
  const data = [];
  const shirts = [0x3a6ea5, 0xb5473d, 0x2f7d5b, 0x8a5aa8, 0xd0a03a, 0x2a2f3a, 0xe0e2e6, 0x6f4a35];
  const skins = [0xe8c2a0, 0xc58d63, 0x8d5a3c, 0xf0d3b8];
  const pantsCols = [0x1e222b, 0x33383f, 0x4a3a2c, 0x243a3a, 0x2b2f3a];
  const hairs = [0x1a1410, 0x3b2a1a, 0x6b4a2a, 0x9a8870, 0x141414];
  const shoes = [0x141519, 0x2a2018, 0x3a3f48];
  for (const b of blocks) {
    if (b.type === 'plaza') continue;
    const count = b.type === 'park' ? 3 : (isLow ? 1 : 2);
    for (let i = 0; i < count; i++) {
      if (rng() < 0.22) continue;
      data.push({
        cx: b.x,
        cz: b.z,
        side: Math.floor(rng() * 4),
        along: rngRange(rng, -56, 56),
        speed: rngRange(rng, 0.7, 1.7),
        dir: rng() < 0.5 ? 1 : -1,
        shirt: shirts[Math.floor(rng() * shirts.length)],
        skin: skins[Math.floor(rng() * skins.length)],
        pants: pantsCols[Math.floor(rng() * pantsCols.length)],
        hair: hairs[Math.floor(rng() * hairs.length)],
        shoe: shoes[Math.floor(rng() * shoes.length)],
        cap: rng() < 0.32,
        capColor: shirts[Math.floor(rng() * shirts.length)],
        glasses: rng() < 0.18,
        phase: rng() * TAU,
      });
    }
  }
  if (!data.length) return;
  const n = data.length;

  /* shared part geometries */
  const g = {
    torso: new THREE.CylinderGeometry(0.19, 0.16, 0.64, 10),
    hips: new THREE.BoxGeometry(0.34, 0.2, 0.24),
    neck: new THREE.CylinderGeometry(0.055, 0.07, 0.1, 8),
    head: new THREE.SphereGeometry(0.15, 10, 8),
    hair: new THREE.SphereGeometry(0.155, 10, 8, 0, PI * 2, 0, PI * 0.55),
    upperArm: new THREE.BoxGeometry(0.105, 0.33, 0.11),
    foreArm: new THREE.BoxGeometry(0.088, 0.3, 0.095),
    hand: new THREE.SphereGeometry(0.055, 8, 6),
    thigh: new THREE.BoxGeometry(0.135, 0.34, 0.145),
    shin: new THREE.BoxGeometry(0.11, 0.33, 0.12),
    shoe: new THREE.BoxGeometry(0.14, 0.09, 0.25),
    cap: new THREE.CylinderGeometry(0.155, 0.165, 0.09, 10),
    brim: new THREE.BoxGeometry(0.27, 0.02, 0.15),
    glass: new THREE.BoxGeometry(0.25, 0.045, 0.02),
  };
  const mat = (rough, metal = 0.02) => new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: rough, metalness: metal,
  });
  const shirtMat = mat(0.86), skinMat = mat(0.8), hairMat = mat(0.95);
  const pantsMat = mat(0.92), shoeMat = mat(0.82, 0.08), capMat = mat(0.88);
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1018, roughness: 0.12, metalness: 0.6, envMapIntensity: 1.1,
  });

  const mk = (geo, material, count) => {
    const m = new THREE.InstancedMesh(geo, material, count);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  };
  const parts = {
    torso: mk(g.torso, shirtMat, n),
    hips: mk(g.hips, pantsMat, n),
    neck: mk(g.neck, skinMat, n),
    head: mk(g.head, skinMat, n),
    hair: mk(g.hair, hairMat, n),
    upperArm: mk(g.upperArm, shirtMat, n * 2),
    foreArm: mk(g.foreArm, skinMat, n * 2),
    hand: mk(g.hand, skinMat, n * 2),
    thigh: mk(g.thigh, pantsMat, n * 2),
    shin: mk(g.shin, pantsMat, n * 2),
    shoe: mk(g.shoe, shoeMat, n * 2),
    cap: mk(g.cap, capMat, n),
    brim: mk(g.brim, capMat, n),
    glass: mk(g.glass, glassMat, n),
  };

  const tint = (mesh, arr) => {
    data.forEach((p, i) => mesh.setColorAt(i, new THREE.Color(p[arr])));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  tint(parts.torso, 'shirt');
  tint(parts.hips, 'pants');
  tint(parts.neck, 'skin');
  tint(parts.head, 'skin');
  tint(parts.hair, 'hair');
  tint(parts.shoe, 'shoe');
  tint(parts.cap, 'capColor');
  tint(parts.brim, 'capColor');
  for (const m of [parts.upperArm, parts.foreArm, parts.hand, parts.thigh, parts.shin]) {
    data.forEach((p, i) => {
      const c = new THREE.Color(m === parts.upperArm ? p.shirt : m === parts.foreArm || m === parts.hand ? p.skin : p.pants);
      m.setColorAt(i * 2, c);
      m.setColorAt(i * 2 + 1, c);
    });
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  ctx.group.add(...Object.values(parts));
  for (const m of Object.values(parts)) ctx.scalable.push({ mesh: m, full: m.count });
  ctx.npcs = { data, parts, dummy: new THREE.Object3D(), humans: null };
  ctx.npcs.dummy.rotation.order = 'YXZ';

  /* CC0 "Casual Walker" human (grey hoodie / jeans / trainers) with a real
     walk clip. Until it loads, the articulated instanced humans above are used.
     Same NPC data, paths and speed values — nothing else changes. */
  const modelUrl = './assets/npc/camper.glb';
  const loader = new GLTFLoader();
  loader.load(modelUrl, (gltf) => {
    const walk = gltf.animations.find((c) => /walk/i.test(c.name)) || gltf.animations[0];
    const humans = [];
    for (const p of data) {
      const root = cloneSkeleton(gltf.scene);
      root.scale.setScalar(0.96 + rng() * 0.1);
      root.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = true; }
      });
      ctx.group.add(root);
      const mixer = new THREE.AnimationMixer(root);
      if (walk) mixer.clipAction(walk).play();
      humans.push({ root, mixer });
    }
    ctx.npcs.humans = humans;
    for (const m of Object.values(parts)) m.visible = false;
  }, undefined, () => { /* keep the articulated fallback */ });
}

function updateNPCs(ctx, dt, playerPos) {
  const N = ctx.npcs;
  if (!N) return;
  const d = N.dummy;
  const P = N.parts;
  const half = ctx.WORLD.blockSize / 2;

  /* place an instanced part using lateral/forward offsets relative to facing */
  const put = (mesh, idx, x, z, ry, lx, ly, lz, rx = 0, sx = 1, sy = 1, sz = 1) => {
    d.position.set(
      x + Math.cos(ry) * lx + Math.sin(ry) * lz,
      ly,
      z - Math.sin(ry) * lx + Math.cos(ry) * lz,
    );
    d.rotation.set(rx, ry, 0);
    d.scale.set(sx, sy, sz);
    d.updateMatrix();
    mesh.setMatrixAt(idx, d.matrix);
  };
  /* a limb segment hanging from a joint, swung about local X */
  const seg = (mesh, idx, x, z, ry, lx, jointY, len, ang, w, h, dep) => {
    put(mesh, idx, x, z, ry, lx, jointY - Math.cos(ang) * len * 0.5,
      Math.sin(ang) * len * 0.5, ang, w, h, dep);
  };

  /* EXACT original sidewalk path — shared by fallback and real humans */
  const step = (p) => {
    p.along += p.dir * p.speed * dt;
    if (p.along > 60) { p.along = 60; p.dir = -1; }
    if (p.along < -60) { p.along = -60; p.dir = 1; }
    if (p.side === 0) return { x: p.cx + p.along, z: p.cz - half + 2.6, ry: p.dir > 0 ? PI / 2 : -PI / 2 };
    if (p.side === 1) return { x: p.cx + p.along, z: p.cz + half - 2.6, ry: p.dir > 0 ? PI / 2 : -PI / 2 };
    if (p.side === 2) return { x: p.cx - half + 2.6, z: p.cz + p.along, ry: p.dir > 0 ? 0 : PI };
    return { x: p.cx + half - 2.6, z: p.cz + p.along, ry: p.dir > 0 ? 0 : PI };
  };

  /* real skinned humans: same data, real walk animation via AnimationMixer.
     Only nearby ones render/update — far NPCs cost nothing (smooth FPS). */
  if (N.humans) {
    const focus = playerPos || { x: -80, z: -80 };
    for (let i = 0; i < N.data.length; i++) {
      const p = N.data[i], h = N.humans[i], pos = step(p);
      const dist = Math.hypot(pos.x - focus.x, pos.z - focus.z);
      h.root.position.set(pos.x, 0.3, pos.z);
      h.root.rotation.y = pos.ry;
      h.root.visible = dist < 210;
      if (!h.root.visible) continue;
      h.mixer.update(dist < 90 ? dt : dt * 0.5);
    }
    return;
  }

  for (let i = 0; i < N.data.length; i++) {
    const p = N.data[i];
    const { x, z, ry } = step(p);

    const wobble = Math.sin(ctx.time * 7 + p.phase);
    const bob = wobble * 0.018;
    const swing = wobble * 0.5;
    const i2 = i * 2;

    /* body core */
    put(P.torso, i, x, z, ry, 0, 1.38 + bob, 0, wobble * 0.03);
    put(P.hips, i, x, z, ry, 0, 1.04 + bob, 0);
    put(P.neck, i, x, z, ry, 0, 1.71 + bob, 0);
    put(P.head, i, x, z, ry, 0, 1.86 + bob, 0);
    put(P.hair, i, x, z, ry, 0, 1.93 + bob, 0, 0, 1, p.cap ? 0.001 : 1, p.cap ? 0.001 : 1);
    put(P.cap, i, x, z, ry, 0, 1.96 + bob, 0, 0, p.cap ? 1 : 0.001, p.cap ? 1 : 0.001, p.cap ? 1 : 0.001);
    put(P.brim, i, x, z, ry, 0, 1.92 + bob, 0.14, 0, p.cap ? 1 : 0.001, p.cap ? 1 : 0.001, p.cap ? 1 : 0.001);
    put(P.glass, i, x, z, ry, 0, 1.87 + bob, 0.14, 0,
      p.glasses ? 1 : 0.001, p.glasses ? 1 : 0.001, p.glasses ? 1 : 0.001);

    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? -1 : 1;
      const legAng = side * swing;
      const armAng = -side * swing * 0.85;
      const hipX = side * 0.11;
      const shoulderX = side * 0.26;
      seg(P.thigh, i2 + k, x, z, ry, hipX, 1.03 + bob, 0.34, legAng, 1, 1, 1);
      seg(P.shin, i2 + k, x, z, ry, hipX, 0.71 + bob, 0.33, legAng * 0.65, 1, 1, 1);
      put(P.shoe, i2 + k, x, z, ry, hipX, 0.34 + bob, 0.06, legAng * 0.35);
      seg(P.upperArm, i2 + k, x, z, ry, shoulderX, 1.61 + bob, 0.33, armAng, 1, 1, 1);
      seg(P.foreArm, i2 + k, x, z, ry, shoulderX, 1.29 + bob, 0.3, armAng * 0.7, 1, 1, 1);
      put(P.hand, i2 + k, x, z, ry, shoulderX, 0.99 + bob, Math.sin(armAng * 0.7) * 0.22);
    }
  }
  for (const m of Object.values(P)) m.instanceMatrix.needsUpdate = true;
}

/* ============================================================
   STREET FURNITURE
   ============================================================ */
function buildProps(ctx) {
  const { WORLD, blocks, rng } = ctx;
  const half = WORLD.blockSize / 2;

  if (!ctx.mats.water) {
    ctx.mats.water = new THREE.MeshStandardMaterial({
      color: 0x1b5a6a, emissive: 0x0a2a33, emissiveIntensity: 0.5,
      roughness: 0.12, metalness: 0.6,
    });
  }
  if (!ctx.mats.orange) {
    ctx.mats.orange = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6, metalness: 0.1 });
  }
  getBatch(ctx, 'water', ctx.mats.water, { cast: false });
  getBatch(ctx, 'orange', ctx.mats.orange);
  getBatch(ctx, 'leaf', ctx.mats.leaf);
  getBatch(ctx, 'leaf2', ctx.mats.leaf2);

  const placeBench = (x, z, side) => {
    const alongX = side < 2;
    const w = alongX ? 2.0 : 0.55;
    const d = alongX ? 0.55 : 2.0;
    addBox(ctx, 'wood', w, 0.12, d, x, 0.78, z);
    if (alongX) {
      const bz = z + (side === 0 ? 0.24 : -0.24);
      addBox(ctx, 'wood', 2.0, 0.5, 0.09, x, 1.13, bz);
      for (const o of [-0.8, 0.8]) addBox(ctx, 'metal', 0.08, 0.72, 0.5, x + o, 0.42, z);
    } else {
      const bx = x + (side === 2 ? 0.24 : -0.24);
      addBox(ctx, 'wood', 0.09, 0.5, 2.0, bx, 1.13, z);
      for (const o of [-0.8, 0.8]) addBox(ctx, 'metal', 0.5, 0.72, 0.08, x, 0.42, z + o);
    }
    ctx.addCollider(x, z, alongX ? 2.2 : 0.8, alongX ? 0.8 : 2.2);
  };

  const placeBin = (x, z) => {
    addCyl(ctx, 'darkMetal', 0.34, 0.95, x, 0.775, z);
    addCyl(ctx, 'metal', 0.37, 0.08, x, 1.27, z);
    addCyl(ctx, 'darkMetal', 0.1, 0.1, x, 1.34, z);
    addBox(ctx, 'darkMetal', 0.5, 0.06, 0.5, x, 0.33, z);
  };

  const placeHydrant = (x, z) => {
    addCyl(ctx, 'red', 0.16, 0.62, x, 0.61, z);
    addCyl(ctx, 'red', 0.2, 0.1, x, 0.95, z);
    addCyl(ctx, 'metal', 0.09, 0.3, x, 1.03, z);
    for (const s of [-1, 1]) {
      addGeo(ctx, 'red', unitCyl, x + s * 0.19, 0.74, z, 0, 0, PI / 2, 0.08, 0.26, 0.08);
    }
    addCyl(ctx, 'red', 0.19, 0.06, x, 0.36, z);
  };

  const placeBollard = (x, z) => {
    addCyl(ctx, 'darkMetal', 0.12, 0.9, x, 0.75, z);
    addCyl(ctx, 'concrete', 0.125, 0.12, x, 1.08, z);
    addGeo(ctx, 'darkMetal', unitSphere, x, 1.2, z, 0, 0, 0, 0.12, 0.1, 0.12);
  };

  const placeMeter = (x, z, side) => {
    const fx = side === 2 ? -1 : side === 3 ? 1 : 0;
    const fz = side === 0 ? -1 : side === 1 ? 1 : 0;
    const ry = side === 0 ? PI : side === 1 ? 0 : side === 2 ? -PI / 2 : PI / 2;
    addCyl(ctx, 'metal', 0.05, 1.3, x, 0.95, z);
    addBox(ctx, 'darkMetal', 0.24, 0.4, 0.16, x, 1.55, z, 0, ry);
    addPlane(ctx, 'neonCyan', 0.14, 0.2, x + fx * 0.09, 1.57, z + fz * 0.09, 0, ry);
    addBox(ctx, 'metal', 0.14, 0.03, 0.1, x, 1.76, z);
  };

  const placeMailbox = (x, z, side) => {
    const fx = side === 2 ? -1 : side === 3 ? 1 : 0;
    const fz = side === 0 ? -1 : side === 1 ? 1 : 0;
    addCyl(ctx, 'metal', 0.06, 0.95, x, 0.78, z);
    addBox(ctx, 'blue', 0.55, 0.6, 0.42, x, 1.12, z);
    addBox(ctx, 'darkMetal', 0.4, 0.06, 0.02, x + fx * 0.22, 1.28, z + fz * 0.22);
    addBox(ctx, 'metal', 0.3, 0.04, 0.03, x + fx * 0.22, 1.05, z + fz * 0.22);
  };

  const placePlanter = (x, z, side) => {
    const alongX = side < 2;
    const w = alongX ? 2.2 : 0.9;
    const d = alongX ? 0.9 : 2.2;
    addBox(ctx, 'concrete', w, 0.6, d, x, 0.6, z);
    addBox(ctx, 'darkMetal', w - 0.25, 0.07, d - 0.25, x, 0.92, z);
    for (let i = 0; i < 3; i++) {
      const o = (i - 1) * (alongX ? 0.6 : 0.0);
      const o2 = (i - 1) * (alongX ? 0.0 : 0.6);
      addGeo(ctx, i % 2 ? 'leaf' : 'leaf2', unitSphere, x + o, 1.2, z + o2, 0, 0, 0, 0.42, 0.5, 0.42);
    }
    ctx.addCollider(x, z, w, d);
  };

  const placeFountain = (x, z) => {
    addCyl(ctx, 'concrete', 4.0, 0.62, x, 0.61, z);
    addCyl(ctx, 'water', 3.55, 0.08, x, 0.94, z);
    addCyl(ctx, 'concrete', 0.55, 2.1, x, 1.65, z);
    addCyl(ctx, 'concrete', 1.35, 0.2, x, 2.8, z);
    addCyl(ctx, 'water', 1.2, 0.06, x, 2.92, z);
    addGeo(ctx, 'metal', unitSphere, x, 3.15, z, 0, 0, 0, 0.2, 0.35, 0.2);
    ctx.addCollider(x, z, 8, 8);
  };

  const placeCone = (x, z) => {
    addBox(ctx, 'orange', 0.44, 0.05, 0.44, x, 0.04, z);
    addGeo(ctx, 'orange', new THREE.ConeGeometry(0.21, 0.58, 8), x, 0.33, z);
    addCyl(ctx, 'concrete', 0.14, 0.07, x, 0.42, z);
  };

  const placeShelter = (cx, cz, side, along) => {
    const ry = side === 0 ? PI : side === 1 ? 0 : side === 2 ? -PI / 2 : PI / 2;
    let sx, sz;
    if (side === 0) { sx = cx + along; sz = cz - half + 2.9; }
    else if (side === 1) { sx = cx + along; sz = cz + half - 2.9; }
    else if (side === 2) { sx = cx - half + 2.9; sz = cz + along; }
    else { sx = cx + half - 2.9; sz = cz + along; }
    const cos = Math.cos(ry), sin = Math.sin(ry);
    const put = (key, w, h, d, lx, ly, lz) => {
      addBox(ctx, key, w, h, d, sx + lx * cos + lz * sin, ly, sz - lx * sin + lz * cos, 0, ry);
    };
    const putP = (key, w, h, lx, ly, lz, extraRy = 0) => {
      addPlane(ctx, key, w, h, sx + lx * cos + lz * sin, ly, sz - lx * sin + lz * cos, 0, ry + extraRy);
    };
    for (const lx of [-2.0, 2.0]) {
      for (const lz of [-0.65, 0.65]) put('metal', 0.09, 2.7, 0.09, lx, 1.65, lz);
    }
    put('darkMetal', 4.5, 0.12, 1.8, 0, 2.82, 0);
    put('glass', 4.2, 0.05, 1.55, 0, 2.73, 0);
    putP('glass', 4.15, 1.9, 0, 1.6, -0.63);
    put('wood', 3.5, 0.12, 0.46, 0, 0.88, -0.28);
    for (const lx of [-1.4, 1.4]) put('metal', 0.07, 0.55, 0.4, lx, 0.58, -0.28);
    const ai = Math.floor(rng() * ctx.mats.ads.length);
    put('darkMetal', 0.12, 2.1, 1.45, 2.08, 1.55, -0.55);
    putP('ad' + ai, 1.3, 1.8, 2.15, 1.6, -0.55, PI / 2);
    put('metal', 0.06, 2.7, 0.06, -2.35, 1.65, 0.2);
    putP('bus', 0.55, 0.55, -2.35, 2.42, 0.2);
    if (side < 2) ctx.addCollider(sx, sz, 4.8, 2.0);
    else ctx.addCollider(sx, sz, 2.0, 4.8);
  };

  /* distribute furniture around every block */
  for (const b of blocks) {
    if (b.type === 'plaza' || b.type === 'houses') continue;
    const { x: cx, z: cz } = b;
    for (let side = 0; side < 4; side++) {
      const along = rngRange(rng, -half + 11, half - 11);
      const x = side < 2 ? cx + along : (side === 2 ? cx - half + 2.8 : cx + half - 2.8);
      const z = side < 2 ? (side === 0 ? cz - half + 2.8 : cz + half - 2.8) : cz + along;
      const r = rng();
      if (r < 0.2) placeBench(x, z, side);
      else if (r < 0.4) placeBin(x, z);
      else if (r < 0.54) placeHydrant(x, z);
      else if (r < 0.7) placeMeter(x, z, side);
      else if (r < 0.84) placePlanter(x, z, side);
      else if (r < 0.9) placeMailbox(x, z, side);
      else placeBollard(x, z);

      if (rng() < 0.3) {
        const a2 = rngRange(rng, -half + 11, half - 11);
        const x2 = side < 2 ? cx + a2 : x;
        const z2 = side < 2 ? z : cz + a2;
        if (rng() < 0.5) placeBin(x2, z2); else placeBollard(x2, z2);
      }
    }

    /* corner bollards */
    if (rng() < 0.2) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        if (rng() < 0.55) placeBollard(cx + sx * (half - 3.2), cz + sz * (half - 3.2));
      }
    }

    if (b.type === 'park') {
      for (let i = 0; i < 3; i++) {
        const pz = cz + rngRange(rng, -half + 14, half - 14);
        const left = rng() < 0.5;
        placeBench(cx + (left ? 4.2 : -4.2), pz, left ? 2 : 3);
      }
      if (!ctx._fountain && rng() < 0.55) {
        placeFountain(cx, cz);
        ctx._fountain = true;
      }
    }
  }

  /* plaza benches facing the showroom */
  const pc = ctx.plazaCenter;
  placeBench(pc.x, pc.y - 28, 1);
  placeBench(pc.x, pc.y + 28, 0);
  placeBench(pc.x - 28, pc.y, 3);
  placeBench(pc.x + 28, pc.y, 2);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    placeBin(pc.x + sx * 33, pc.y + sz * 33);
  }

  /* bus shelters on a few blocks */
  const shelterBlocks = blocks.filter((b) => b.type === 'building' && Math.abs(b.x) <= 420 && Math.abs(b.z) <= 420);
  for (let i = 0; i < Math.min(4, shelterBlocks.length); i++) {
    const b = shelterBlocks[(i * 7 + 3) % shelterBlocks.length];
    placeShelter(b.x, b.z, i % 4, rngRange(rng, -30, 30));
  }

  /* roadworks cones */
  for (let site = 0; site < 2; site++) {
    const k = Math.floor(rngRange(rng, -3, 3));
    const road = k * WORLD.grid;
    const along = rngRange(rng, -400, 400);
    const axisX = rng() < 0.5;
    for (let i = 0; i < 6; i++) {
      if (axisX) placeCone(along + i * 3, road + 8.8);
      else placeCone(road + 8.8, along + i * 3);
    }
  }
}

/* ============================================================
   NATURE — palms, bushes, grass tufts, flowers
   ============================================================ */
function makePalmGeometries() {
  const trunkParts = [];
  let tx = 0;
  let ty = 0;
  for (let i = 0; i < 6; i++) {
    const h = 1.1;
    const r = 0.3 - i * 0.022;
    const g = new THREE.CylinderGeometry(r * 0.85, r, h, 6);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(tx, ty + h / 2, 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -0.055)),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);
    trunkParts.push(g);
    ty += h * 0.97;
    tx += 0.12;
  }
  const trunk = mergeGeometries(trunkParts, false);
  for (const g of trunkParts) g.dispose();

  const frondParts = [];
  const crown = new THREE.Vector3(tx, ty, 0);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU;
    const dir = new THREE.Vector3(Math.cos(a), -0.26, Math.sin(a)).normalize();
    const len = i % 2 ? 2.6 : 3.2;
    const g = new THREE.ConeGeometry(0.42, len, 5);
    g.scale(1, 1, 0.16);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const m = new THREE.Matrix4().compose(
      crown.clone().add(dir.clone().multiplyScalar(len * 0.42)),
      q,
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);
    frondParts.push(g);
  }
  const fronds = mergeGeometries(frondParts, false);
  for (const g of frondParts) g.dispose();
  return { trunk, fronds, height: ty };
}

function buildNature(ctx) {
  const { WORLD, blocks, treePositions, plazaCenter, rng } = ctx;
  const half = WORLD.blockSize / 2;
  const pc = plazaCenter;

  /* ---- palms ---- */
  const palms = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.25;
    const r = 20 + rng() * 9;
    palms.push({ x: pc.x + Math.cos(a) * r, z: pc.y + Math.sin(a) * r, s: 0.95 + rng() * 0.4 });
  }
  for (const b of blocks) {
    if (b.type !== 'park') continue;
    for (let i = 0; i < 2; i++) {
      let px = b.x + rngRange(rng, -50, 50);
      if (Math.abs(px - b.x) < 4) px += 8;
      palms.push({ x: px, z: b.z + rngRange(rng, -50, 50), s: 0.85 + rng() * 0.35 });
    }
  }
  if (palms.length) {
    const pg = makePalmGeometries();
    const trunkMesh = new THREE.InstancedMesh(pg.trunk, ctx.mats.trunk, palms.length);
    const frondMesh = new THREE.InstancedMesh(pg.fronds, ctx.mats.leaf2, palms.length);
    trunkMesh.castShadow = frondMesh.castShadow = true;
    trunkMesh.receiveShadow = frondMesh.receiveShadow = true;
    trunkMesh.frustumCulled = frondMesh.frustumCulled = false;
    const d = new THREE.Object3D();
    palms.forEach((p, i) => {
      d.position.set(p.x, 0.3, p.z);
      d.rotation.set(0, rng() * TAU, 0);
      d.scale.setScalar(p.s);
      d.updateMatrix();
      trunkMesh.setMatrixAt(i, d.matrix);
      frondMesh.setMatrixAt(i, d.matrix);
      ctx.addCollider(p.x, p.z, 0.8, 0.8);
    });
    ctx.group.add(trunkMesh, frondMesh);
  }

  /* ---- bushes ---- */
  const bushData = [];
  const addBush = (x, z, s) => bushData.push({ x, z, s });
  for (const b of blocks) {
    if (b.type === 'plaza') {
      for (let i = 0; i < 14; i++) {
        const a = rng() * TAU;
        const r = rngRange(rng, 40, 62);
        addBush(pc.x + Math.cos(a) * r, pc.y + Math.sin(a) * r, rngRange(rng, 0.45, 0.85));
      }
      continue;
    }
    if (b.type === 'park') {
      for (let i = 0; i < 16; i++) addBush(b.x + rngRange(rng, -56, 56), b.z + rngRange(rng, -56, 56), rngRange(rng, 0.5, 1.15));
      continue;
    }
    for (let i = 0; i < 4; i++) {
      const side = Math.floor(rng() * 4);
      const along = rngRange(rng, -half + 8, half - 8);
      if (side === 0) addBush(b.x + along, b.z - half + rngRange(rng, 1.0, 2.4), rngRange(rng, 0.4, 0.8));
      else if (side === 1) addBush(b.x + along, b.z + half - rngRange(rng, 1.0, 2.4), rngRange(rng, 0.4, 0.8));
      else if (side === 2) addBush(b.x - half + rngRange(rng, 1.0, 2.4), b.z + along, rngRange(rng, 0.4, 0.8));
      else addBush(b.x + half - rngRange(rng, 1.0, 2.4), b.z + along, rngRange(rng, 0.4, 0.8));
    }
  }
  for (const t of treePositions) {
    if (rng() < 0.22) addBush(t.x + rngRange(rng, -1.6, 1.6), t.z + rngRange(rng, -1.6, 1.6), rngRange(rng, 0.35, 0.7));
  }
  if (ctx.isLow) bushData.length = Math.floor(bushData.length * 0.45);
  else if (!ctx.isHigh) bushData.length = Math.floor(bushData.length * 0.7);

  if (bushData.length) {
    const bushGeo = new THREE.IcosahedronGeometry(1, 1);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushData.length * 3);
    bushes.castShadow = true;
    bushes.receiveShadow = true;
    bushes.frustumCulled = false;
    const d = new THREE.Object3D();
    const col = new THREE.Color();
    bushData.forEach((b, i) => {
      for (let k = 0; k < 3; k++) {
        const idx = i * 3 + k;
        const a = rng() * TAU;
        const r = k === 0 ? 0 : b.s * 0.42;
        d.position.set(b.x + Math.cos(a) * r, 0.3 + b.s * (0.45 + rng() * 0.35), b.z + Math.sin(a) * r);
        d.rotation.set(rng() * 0.35, rng() * TAU, rng() * 0.35);
        const sc = b.s * (k === 0 ? 0.78 : 0.48 + rng() * 0.22);
        d.scale.set(sc, sc * 0.85, sc);
        d.updateMatrix();
        bushes.setMatrixAt(idx, d.matrix);
        col.setHSL(0.25 + rng() * 0.08, 0.3 + rng() * 0.2, 0.12 + rng() * 0.14);
        bushes.setColorAt(idx, col);
      }
    });
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    bushes.name = 'bush-spheres';
    ctx.group.add(bushes);
    ctx.scalable.push({ mesh: bushes, full: bushes.count });
  }

  /* ---- grass tufts ---- */
  const grassTarget = ctx.isHigh ? 2800 : ctx.isLow ? 0 : 1400;
  if (grassTarget > 0) {
    const grassData = [];
    const tryGrass = (x, z, s) => {
      if (Math.hypot(x - pc.x, z - pc.y) < 9) return;
      grassData.push({ x, z, s });
    };
    for (const b of blocks) {
      if (b.type === 'park') {
        for (let i = 0; i < 42; i++) {
          const gx = b.x + rngRange(rng, -62, 62);
          if (Math.abs(gx - b.x) < 2.8) continue;
          tryGrass(gx, b.z + rngRange(rng, -62, 62), rngRange(rng, 0.55, 1.15));
        }
      } else if (b.type !== 'plaza') {
        for (let i = 0; i < 26; i++) {
          const side = Math.floor(rng() * 4);
          const along = rngRange(rng, -half + 4, half - 4);
          if (side === 0) tryGrass(b.x + along, b.z - half + rngRange(rng, 0.8, 4.0), rngRange(rng, 0.4, 0.95));
          else if (side === 1) tryGrass(b.x + along, b.z + half - rngRange(rng, 0.8, 4.0), rngRange(rng, 0.4, 0.95));
          else if (side === 2) tryGrass(b.x - half + rngRange(rng, 0.8, 4.0), b.z + along, rngRange(rng, 0.4, 0.95));
          else tryGrass(b.x + half - rngRange(rng, 0.8, 4.0), b.z + along, rngRange(rng, 0.4, 0.95));
        }
      }
      if (grassData.length >= grassTarget) break;
    }
    for (const t of treePositions) {
      if (grassData.length >= grassTarget) break;
      for (let i = 0; i < 2; i++) {
        const a = rng() * TAU;
        const r = 0.8 + rng() * 1.8;
        tryGrass(t.x + Math.cos(a) * r, t.z + Math.sin(a) * r, rngRange(rng, 0.4, 0.9));
      }
    }
    if (grassData.length) {
      const p1 = new THREE.PlaneGeometry(1, 1);
      p1.translate(0, 0.5, 0);
      const p2 = p1.clone();
      p2.rotateY(PI / 2);
      const cross = mergeGeometries([p1, p2], false);
      p1.dispose();
      p2.dispose();
      const grass = new THREE.InstancedMesh(cross, ctx.mats.grassBlade, grassData.length);
      grass.castShadow = false;
      grass.receiveShadow = true;
      grass.frustumCulled = false;
      const d = new THREE.Object3D();
      grassData.forEach((g, i) => {
        d.position.set(g.x, 0.3, g.z);
        d.rotation.set(0, rng() * TAU, 0);
        d.scale.setScalar(g.s);
        d.updateMatrix();
        grass.setMatrixAt(i, d.matrix);
      });
      grass.name = 'original-grass';
      ctx.group.add(grass);
      ctx.scalable.push({ mesh: grass, full: grass.count });
    }
  }

  /* ---- flowers ---- */
  const flowerData = [];
  for (const b of blocks) {
    if (b.type !== 'park') continue;
    for (let i = 0; i < 26; i++) {
      flowerData.push({
        x: b.x + rngRange(rng, -60, 60),
        z: b.z + rngRange(rng, -60, 60),
        s: rngRange(rng, 0.07, 0.15),
      });
    }
  }
  for (let i = 0; i < 50; i++) {
    const a = rng() * TAU;
    const r = rngRange(rng, 18, 58);
    flowerData.push({ x: pc.x + Math.cos(a) * r, z: pc.y + Math.sin(a) * r, s: rngRange(rng, 0.07, 0.13) });
  }
  if (ctx.isLow) flowerData.length = 0;
  if (flowerData.length) {
    const fGeo = new THREE.IcosahedronGeometry(1, 0);
    const fMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0 });
    const flowers = new THREE.InstancedMesh(fGeo, fMat, flowerData.length);
    flowers.frustumCulled = false;
    const d = new THREE.Object3D();
    const c = new THREE.Color();
    const palette = [0xff5d8f, 0xffd24a, 0xf2f2ee, 0xff7a3c, 0xb56bff, 0xff3d6e];
    flowerData.forEach((f, i) => {
      d.position.set(f.x, 0.5 + f.s, f.z);
      d.rotation.set(rng() * 0.4, rng() * TAU, 0);
      d.scale.setScalar(f.s);
      d.updateMatrix();
      flowers.setMatrixAt(i, d.matrix);
      c.setHex(palette[Math.floor(rng() * palette.length)]);
      flowers.setColorAt(i, c);
    });
    ctx.group.add(flowers);
    ctx.scalable.push({ mesh: flowers, full: flowers.count });
  }
}

/* ============================================================
   PARKED CARS
   ============================================================ */
function buildParkedCars(ctx) {
  const { WORLD, blocks, rng } = ctx;
  const half = WORLD.blockSize / 2;
  const palette = [0xd8dde5, 0x2b2e36, 0xb51f24, 0x1d4f9a, 0xe0b23c, 0x3e6b30, 0x6a2c8a, 0xe2e8ef];
  const cars = [];

  for (const b of blocks) {
    if (b.type === 'plaza') continue;
    for (let side = 0; side < 4; side++) {
      if (rng() > 0.085) continue;
      const along = rngRange(rng, -half + 10, half - 10);
      let x, z, heading;
      if (side === 0) {
        x = b.x + along; z = b.z - half - 0.9;
        heading = rng() < 0.5 ? PI / 2 : -PI / 2;
      } else if (side === 1) {
        x = b.x + along; z = b.z + half + 0.9;
        heading = rng() < 0.5 ? PI / 2 : -PI / 2;
      } else if (side === 2) {
        x = b.x - half - 0.9; z = b.z + along;
        heading = rng() < 0.5 ? 0 : PI;
      } else {
        x = b.x + half + 0.9; z = b.z + along;
        heading = rng() < 0.5 ? 0 : PI;
      }
      if (Math.hypot(x + 80, z) < 40) continue;
      cars.push({ x, z, heading, color: palette[Math.floor(rng() * palette.length)] });
    }
  }
  if (ctx.isLow) cars.length = Math.min(cars.length, 8);
  if (!cars.length) return;

  const bodyGeo = new THREE.BoxGeometry(1.9, 0.55, 4.3);
  const cabGeo = new THREE.BoxGeometry(1.55, 0.5, 2.2);
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.26, 10);
  wheelGeo.rotateZ(PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.04, 10);
  hubGeo.rotateZ(PI / 2);
  const headGeo = new THREE.BoxGeometry(0.34, 0.1, 0.06);
  const tailGeo = new THREE.BoxGeometry(0.4, 0.09, 0.06);
  const plateGeo = new THREE.PlaneGeometry(0.5, 0.16);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.6, envMapIntensity: 1.1 });
  const cabMat = new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.15, metalness: 0.8 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.9 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.2, metalness: 0.7 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x6a0d12, roughness: 0.4, metalness: 0.3 });

  const body = new THREE.InstancedMesh(bodyGeo, bodyMat, cars.length);
  const cab = new THREE.InstancedMesh(cabGeo, cabMat, cars.length);
  const wheels = new THREE.InstancedMesh(wheelGeo, wheelMat, cars.length * 4);
  const hubs = new THREE.InstancedMesh(hubGeo, ctx.mats.metal, cars.length * 4);
  const heads = new THREE.InstancedMesh(headGeo, headMat, cars.length * 2);
  const tails = new THREE.InstancedMesh(tailGeo, tailMat, cars.length * 2);
  const plates = new THREE.InstancedMesh(plateGeo, ctx.mats.plate, cars.length * 2);
  [body, cab, wheels, hubs, heads, tails, plates].forEach((m) => {
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
  });

  const d = new THREE.Object3D();
  const local = new THREE.Vector3();
  const c = new THREE.Color();
  cars.forEach((car, i) => {
    d.position.set(car.x, 0.56, car.z);
    d.rotation.set(0, car.heading, 0);
    d.scale.set(1, 1, 1);
    d.updateMatrix();
    body.setMatrixAt(i, d.matrix);
    body.setColorAt(i, c.setHex(car.color));

    local.set(0, 1.02, -0.25).applyAxisAngle(THREE.Object3D.DEFAULT_UP, car.heading);
    d.position.set(car.x + local.x, local.y, car.z + local.z);
    d.updateMatrix();
    cab.setMatrixAt(i, d.matrix);

    const wheelOffsets = [[-0.92, 0.33, 1.35], [0.92, 0.33, 1.35], [-0.92, 0.33, -1.35], [0.92, 0.33, -1.35]];
    for (let w = 0; w < 4; w++) {
      local.set(wheelOffsets[w][0], wheelOffsets[w][1], wheelOffsets[w][2]).applyAxisAngle(THREE.Object3D.DEFAULT_UP, car.heading);
      d.position.set(car.x + local.x, local.y, car.z + local.z);
      d.rotation.set(0, car.heading, 0);
      d.updateMatrix();
      wheels.setMatrixAt(i * 4 + w, d.matrix);
      d.position.set(car.x + local.x * 1.08, local.y, car.z + local.z * 1.08);
      d.updateMatrix();
      hubs.setMatrixAt(i * 4 + w, d.matrix);
    }
    for (let h = 0; h < 2; h++) {
      local.set(h === 0 ? -0.58 : 0.58, 0.64, 2.16).applyAxisAngle(THREE.Object3D.DEFAULT_UP, car.heading);
      d.position.set(car.x + local.x, local.y, car.z + local.z);
      d.rotation.set(0, car.heading, 0);
      d.updateMatrix();
      heads.setMatrixAt(i * 2 + h, d.matrix);

      local.set(h === 0 ? -0.62 : 0.62, 0.68, -2.16).applyAxisAngle(THREE.Object3D.DEFAULT_UP, car.heading);
      d.position.set(car.x + local.x, local.y, car.z + local.z);
      d.updateMatrix();
      tails.setMatrixAt(i * 2 + h, d.matrix);
    }
    local.set(0, 0.52, 2.19).applyAxisAngle(THREE.Object3D.DEFAULT_UP, car.heading);
    d.position.set(car.x + local.x, local.y, car.z + local.z);
    d.rotation.set(0, car.heading, 0);
    d.updateMatrix();
    plates.setMatrixAt(i * 2, d.matrix);
    local.set(0, 0.52, -2.19).applyAxisAngle(THREE.Object3D.DEFAULT_UP, car.heading);
    d.position.set(car.x + local.x, local.y, car.z + local.z);
    d.rotation.set(0, car.heading + PI, 0);
    d.updateMatrix();
    plates.setMatrixAt(i * 2 + 1, d.matrix);

    const alongX = Math.abs(Math.sin(car.heading)) > 0.5;
    ctx.addCollider(car.x, car.z, alongX ? 4.3 : 1.9, alongX ? 1.9 : 4.3);
  });
  if (body.instanceColor) body.instanceColor.needsUpdate = true;
  ctx.group.add(body, cab, wheels, hubs, heads, tails, plates);
}

/* ============================================================
   STREET SIGNS — names, stop, speed limit
   ============================================================ */
function buildStreetSigns(ctx) {
  const { intersections, lightSpots, rng, WORLD } = ctx;

  ctx.intersections.forEach(([ix, iz], idx) => {
    const p = lightSpots[idx * 4 + 3];
    if (!p) return;
    const s1 = Math.floor(rng() * ctx.mats.streetSigns.length);
    const s2 = (s1 + 1 + Math.floor(rng() * (ctx.mats.streetSigns.length - 1))) % ctx.mats.streetSigns.length;
    addBox(ctx, 'metal', 0.5, 0.05, 0.05, p.x + 0.22, 5.6, p.z);
    addBox(ctx, 'metal', 0.05, 0.05, 0.5, p.x, 5.6, p.z + 0.22);
    addPlane(ctx, 'street' + s1, 3.0, 0.45, p.x + 0.45, 5.6, p.z, 0, PI / 2);
    addPlane(ctx, 'street' + s2, 3.0, 0.45, p.x, 5.6, p.z + 0.45, 0, 0);

    /* stop sign on every fifth intersection */
    if (idx % 5 === 0) {
      const sp = lightSpots[idx * 4];
      if (sp) {
        addBox(ctx, 'metal', 0.45, 0.05, 0.05, sp.x - 0.2, 3.55, sp.z);
        addPlane(ctx, 'stop', 0.78, 0.78, sp.x - 0.42, 3.55, sp.z, 0, -PI / 2);
      }
    }
  });

  /* speed limit signs along the roads */
  const count = ctx.isLow ? 8 : 24;
  for (let i = 0; i < count; i++) {
    const k = Math.floor(rngRange(rng, WORLD.minRoad, WORLD.maxRoad + 0.999));
    const road = k * WORLD.grid;
    const along = rngRange(rng, -640, 640);
    const side = rng() < 0.5 ? -1 : 1;
    if (rng() < 0.5) {
      const z = road + side * 12.2;
      addCyl(ctx, 'metal', 0.05, 2.5, along, 1.55, z);
      addPlane(ctx, 'speed', 0.7, 0.7, along, 2.6, z, 0, side > 0 ? PI : 0);
      ctx.addCollider(along, z, 0.3, 0.3);
    } else {
      const x = road + side * 12.2;
      addCyl(ctx, 'metal', 0.05, 2.5, x, 1.55, along);
      addPlane(ctx, 'speed', 0.7, 0.7, x, 2.6, along, 0, side > 0 ? -PI / 2 : PI / 2);
      ctx.addCollider(x, along, 0.3, 0.3);
    }
  }
}

/* ============================================================
   FINALIZE + ANIMATION + PRESETS
   ============================================================ */
function finalize(ctx) {
  for (const [key, b] of ctx.batches) {
    const m = b.build(ctx.group);
    if (m) m.name = key;
  }
  ctx.batches.clear();

  const S = ctx.signal;
  for (const phase of ['EW', 'NS']) {
    for (const key of ['r', 'y', 'g']) {
      const list = S.lists[phase][key];
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(unitCircle, S.mats[phase][key], list.length);
      for (let i = 0; i < list.length; i++) mesh.setMatrixAt(i, list[i]);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      ctx.group.add(mesh);
    }
  }

  updateDetails(ctx, 0, null);
}

function setSignalState(ctx, phase, state) {
  const m = ctx.signal.mats[phase];
  if (!m) return;
  m.r.emissiveIntensity = state === 'r' ? 3.2 : 0.04;
  m.y.emissiveIntensity = state === 'y' ? 2.8 : 0.04;
  m.g.emissiveIntensity = state === 'g' ? 3.0 : 0.04;
}

function updateDetails(ctx, dt, playerPos) {
  const t = ctx.time % 24;
  const ew = t < 9 ? 'g' : t < 11.5 ? 'y' : 'r';
  const tn = (t + 12) % 24;
  const ns = tn < 9 ? 'g' : tn < 11.5 ? 'y' : 'r';
  setSignalState(ctx, 'EW', ew);
  setSignalState(ctx, 'NS', ns);
  updateNPCs(ctx, dt, playerPos);
}

function applyDetailPreset(ctx, p) {
  if (!p) return;
  const M = ctx.mats;
  const night = p.stars > 0.5;
  const lights = p.headlights;

  M.shopWindows.forEach((m) => { m.emissiveIntensity = 0.18 + p.window * 0.52; });
  M.signs.forEach((m) => { m.emissiveIntensity = 0.2 + p.neon * 0.6; });
  M.ads.forEach((m) => { m.emissiveIntensity = 0.25 + p.neon * 0.55; });
  M.streetSigns.forEach((m) => { m.emissiveIntensity = 0.08 + p.neon * 0.12; });
  M.banner.emissiveIntensity = 0.1 + p.neon * 0.3;
  M.neonCyan.emissiveIntensity = p.neon * 1.3;
  M.neonMagenta.emissiveIntensity = p.neon * 1.3;
  M.lampLens.emissiveIntensity = p.bulb * 0.85;
  if (M.water) M.water.emissiveIntensity = 0.2 + p.neon * 0.25;

  if (ctx.lampGlow) ctx.lampGlow.material.opacity = lights ? (night ? 0.55 : 0.22) : 0;
  if (ctx.lampPools) ctx.lampPools.material.opacity = lights ? (night ? 0.32 : 0.12) : 0;

  /* keep the signal bulbs readable in daylight */
  for (const phase of ['EW', 'NS']) {
    const m = ctx.signal.mats[phase];
    if (!m) continue;
    m.r.emissiveIntensity = Math.max(m.r.emissiveIntensity, 0.04);
  }
}

/* === APPEND === */

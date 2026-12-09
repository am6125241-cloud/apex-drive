import * as THREE from 'three';
import { WORLD } from './world.js';
import { loadPhotorealPBR } from './utils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addProceduralTreesAndGrass } from './proceduralNature.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CSM } from 'three/addons/csm/CSM.js';

/* ============================================================
   VISUAL UPGRADE — meshes / materials / lighting ONLY.
   Never touches colliders, physics, input, HUD or the game loop.
   ============================================================ */

const S = 512;
const PI = Math.PI;

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function makeCanvas(w = S, h = S) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function tex(canvas, srgb = false) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** 1024×1024 procedural PBR set: albedo + bump + roughness. */
function pbrSet(seed, base, style) {
  const r = rng(seed);
  const albedo = makeCanvas();
  const ac = albedo.getContext('2d');
  const bump = makeCanvas();
  const bc = bump.getContext('2d');
  const rough = makeCanvas();
  const rc = rough.getContext('2d');

  ac.fillStyle = base;
  ac.fillRect(0, 0, S, S);
  bc.fillStyle = '#888888';
  bc.fillRect(0, 0, S, S);
  rc.fillStyle = style === 'glass' ? '#4a4a4a' : style === 'asphalt' ? '#d0d0d0' : '#dddddd';
  rc.fillRect(0, 0, S, S);

  if (style === 'asphalt') {
    /* granular aggregate */
    for (let i = 0; i < 10000; i++) {
      const x = r() * S, y = r() * S;
      ac.fillStyle = `rgba(${r() < 0.5 ? 0 : 255},${r() < 0.5 ? 0 : 255},${r() < 0.5 ? 0 : 255},${r() * 0.09})`;
      ac.fillRect(x, y, 1 + r() * 2, 1 + r() * 2);
      bc.fillStyle = `rgba(${r() < 0.5 ? 0 : 255},${r() < 0.5 ? 0 : 255},${r() < 0.5 ? 0 : 255},${r() * 0.12})`;
      bc.fillRect(x, y, 1 + r() * 2, 1 + r() * 2);
    }
    /* cracks + patches */
    for (let i = 0; i < 18; i++) {
      ac.strokeStyle = `rgba(0,0,0,${0.1 + r() * 0.16})`;
      ac.lineWidth = 1 + r() * 2;
      ac.beginPath();
      let x = r() * S, y = r() * S;
      ac.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 90; y += r() * 70; ac.lineTo(x, y); }
      ac.stroke();
    }
    /* lane markings: x across road, y along road */
    ac.fillStyle = 'rgba(226,178,60,0.85)';
    ac.fillRect(34, 0, 7, S);
    ac.fillRect(S - 41, 0, 7, S);
    ac.fillStyle = 'rgba(236,238,232,0.85)';
    for (let y = 0; y < S; y += 150) ac.fillRect(S / 2 - 3, y, 6, 82);
    rc.fillStyle = '#7a7a7a';
    rc.fillRect(34, 0, 7, S);
    rc.fillRect(S - 41, 0, 7, S);
  } else if (style === 'glass') {
    const cw = S / 6, ch = S / 9;
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 6; x++) {
        const px = x * cw + 8, py = y * ch + 8;
        const pw = cw - 16, ph = ch - 16;
        ac.fillStyle = r() < 0.28 ? `rgba(${140 + r() * 70},${190 + r() * 50},${220 + r() * 35},0.5)` : 'rgba(10,22,32,0.55)';
        ac.fillRect(px, py, pw, ph);
        ac.strokeStyle = 'rgba(200,215,230,0.4)';
        ac.lineWidth = 3;
        ac.strokeRect(px, py, pw, ph);
        bc.fillStyle = '#4a4a4a';
        bc.fillRect(px, py, pw, ph);
        bc.strokeStyle = '#e0e0e0';
        bc.lineWidth = 4;
        bc.strokeRect(px, py, pw, ph);
        rc.fillStyle = '#2c2c2c';
        rc.fillRect(px, py, pw, ph);
      }
    }
  } else {
    /* plaster / concrete: floor seams, joints, weathering */
    for (let y = 0; y < S; y += 128) {
      ac.fillStyle = 'rgba(0,0,0,0.14)';
      ac.fillRect(0, y, S, 4);
      bc.fillStyle = '#c8c8c8';
      bc.fillRect(0, y, S, 4);
      rc.fillStyle = '#a0a0a0';
      rc.fillRect(0, y, S, 4);
    }
    for (let x = 0; x < S; x += 256) {
      ac.fillStyle = 'rgba(0,0,0,0.1)';
      ac.fillRect(x, 0, 3, S);
      bc.fillStyle = '#b0b0b0';
      bc.fillRect(x, 0, 3, S);
    }
    for (let i = 0; i < 180; i++) {
      ac.fillStyle = `rgba(${r() < 0.5 ? 20 : 240},${r() < 0.5 ? 18 : 238},${r() < 0.5 ? 16 : 232},${r() * 0.06})`;
      ac.fillRect(r() * S, r() * S, 2 + r() * 8, 20 + r() * 130);
    }
    for (let i = 0; i < 6000; i++) {
      ac.fillStyle = `rgba(0,0,0,${r() * 0.05})`;
      ac.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
    }
  }
  return { map: tex(albedo, true), bumpMap: tex(bump), roughnessMap: tex(rough) };
}

function instanced(geo, mat, matrices, opts = {}) {
  if (!matrices.length) return new THREE.Object3D();
  const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.castShadow = !!opts.cast;
  mesh.receiveShadow = !!opts.receive;
  return mesh;
}

function matrix(x, y, z, rx, ry, rz, sx, sy, sz) {
  const d = new THREE.Object3D();
  d.position.set(x, y, z);
  d.rotation.set(rx, ry, rz);
  d.scale.set(sx, sy, sz);
  d.updateMatrix();
  return d.matrix.clone();
}

/* ---------- roads - handled in world.js with proper markings, crosswalks, curbs ---------- */
/* ---------- CC0 building props (additive, inside existing footprints) ----------
   Real CC0 models (Poly Haven, CC0) loaded locally; visual-only. Never edits
   world.buildings / colliders / coords / footprints / physics / HUD. */
const CC0_PROP_URLS = {
  fireEscape: './assets/buildings/modular_fire_escape/modular_fire_escape_1k.gltf',
  aircon: './assets/buildings/exterior_aircon_unit/exterior_aircon_unit_1k.gltf',
  gutter: './assets/buildings/modular_metal_gutter/modular_metal_gutter_1k.gltf',
};

function addCC0BuildingProps(world, group) {
  if (!world.buildings?.length) return;
  const loader = new GLTFLoader();
  const holder = new THREE.Group();
  holder.name = 'cc0-building-props';
  group.add(holder);

  Promise.all(Object.entries(CC0_PROP_URLS).map(([key, url]) =>
    loader.loadAsync(url).then((g) => [key, g.scene]).catch(() => [key, null])
  )).then((loaded) => {
    const src = {};
    for (const [key, scene] of loaded) if (scene) src[key] = scene;
    if (!Object.keys(src).length) return;

    /* normalise each CC0 model to metres, base at origin; collect mesh parts */
    const parts = (scene, target) => {
      const s = scene.clone(true);
      s.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(s);
      const size = box.getSize(new THREE.Vector3());
      const k = target / (Math.max(size.x, size.y, size.z) || 1);
      const wrap = new THREE.Group();
      wrap.add(s);
      wrap.scale.setScalar(k);
      wrap.position.set(-box.min.x * k, -box.min.y * k, -box.min.z * k);
      wrap.updateMatrixWorld(true);
      const out = [];
      s.traverse((o) => {
        if (!o.isMesh) return;
        out.push({ geo: o.geometry, mat: o.material, m: o.matrixWorld.clone() });
      });
      return out;
    };

    const fireParts = src.fireEscape ? parts(src.fireEscape, 8) : null;
    const acParts = src.aircon ? parts(src.aircon, 1.4) : null;
    const gutParts = src.gutter ? parts(src.gutter, 2) : null;

    const placeMat = (x, y, z, ry) => {
      const d = new THREE.Object3D();
      d.position.set(x, y, z); d.rotation.y = ry; d.updateMatrix();
      return d.matrix.clone();
    };
    const placements = { fireEscape: [], aircon: [], gutter: [] };
    /* keep triangle budget small for web/mobile FPS */
    const MAX_FIRE = 4, MAX_AC = 8, MAX_GUT = 4;
    for (let i = 0; i < world.buildings.length; i++) {
      const b = world.buildings[i];
      const { x, z, w, d, h } = b;
      if (w < 14 || h < 18) continue;

      if (fireParts && i % 5 === 0 && placements.fireEscape.length < MAX_FIRE && h > 26) {
        placements.fireEscape.push(placeMat(x + w / 2 + 0.15, 0.3, z + d * 0.18, i % 2 ? 0 : Math.PI));
      }
      if (acParts && i % 2 === 0 && placements.aircon.length < MAX_AC) {
        placements.aircon.push(placeMat(x + (i % 2 ? 1 : -1) * (w / 2 - 1.5),
          0.3 + Math.min(h - 3, 6 + (i % 5) * 4), z + d * 0.2, (i % 4) * Math.PI / 2));
      }
      if (gutParts && i % 3 === 0 && placements.gutter.length < MAX_GUT) {
        placements.gutter.push(placeMat(x, 0.3 + h + 0.05, z + d / 2 - 0.1, 0));
      }
      if (placements.fireEscape.length >= MAX_FIRE && placements.aircon.length >= MAX_AC &&
          placements.gutter.length >= MAX_GUT) break;
    }

    const templates = { fireEscape: fireParts, aircon: acParts, gutter: gutParts };
    const final = new THREE.Matrix4();
    for (const key in templates) {
      const ps = templates[key], mats = placements[key];
      if (!ps || !mats.length) continue;
      for (const part of ps) {
        const im = new THREE.InstancedMesh(part.geo, part.mat, mats.length);
        im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
        for (let i = 0; i < mats.length; i++) {
          final.multiplyMatrices(mats[i], part.m);
          im.setMatrixAt(i, final);
        }
        im.instanceMatrix.needsUpdate = true;
        holder.add(im);
      }
    }
    if (group.userData.csmSetup) group.userData.csmSetup(holder);
    console.debug('cc0-building-props:' + placements.fireEscape.length + '/' +
      placements.aircon.length + '/' + placements.gutter.length);
  }).catch((err) => { window.__cc0err = String((err && err.stack) || err); });
}

/* ---------- CC0 traffic lights + road signs (additive, at existing intersections) ----------
   Traffic Light: Quaternius, CC0. Stop sign: Poly by Google, CC-BY (credit here).
   Visual-only: no colliders / coords / roads / physics / HUD changes. */
const CC0_TRAFFIC_URLS = {
  light: './assets/traffic/traffic-light.glb',
  stop: './assets/traffic/stop-sign.glb',
};

function addCC0TrafficProps(world, group) {
  if (!world.intersections?.length) return;
  const loader = new GLTFLoader();
  const holder = new THREE.Group();
  holder.name = 'cc0-traffic-props';
  group.add(holder);

  Promise.all(Object.entries(CC0_TRAFFIC_URLS).map(([key, url]) =>
    loader.loadAsync(url).then((g) => [key, g.scene]).catch(() => [key, null])
  )).then((loaded) => {
    const src = {};
    for (const [key, scene] of loaded) if (scene) src[key] = scene;
    if (!Object.keys(src).length) return;

    const parts = (scene, target) => {
      const s = scene.clone(true);
      s.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(s);
      const size = box.getSize(new THREE.Vector3());
      const k = target / (Math.max(size.x, size.y, size.z) || 1);
      const wrap = new THREE.Group(); wrap.add(s);
      wrap.scale.setScalar(k);
      wrap.position.set(-box.min.x * k, -box.min.y * k, -box.min.z * k);
      wrap.updateMatrixWorld(true);
      const out = [];
      s.traverse((o) => { if (o.isMesh) out.push({ geo: o.geometry, mat: o.material, m: o.matrixWorld.clone() }); });
      return out;
    };
    const tpl = {
      light: src.light ? parts(src.light, 5.2) : null,
      stop: src.stop ? parts(src.stop, 3.0) : null,
    };
    const place = (x, y, z, ry) => {
      const d = new THREE.Object3D();
      d.position.set(x, y, z); d.rotation.y = ry; d.updateMatrix();
      return d.matrix.clone();
    };
    const at = { light: [], stop: [] };
    const corner = (world.roadW || 22) / 2 + 3.2;
    const CAP = 16;
    for (const [ix, iz] of world.intersections) {
      if (at.light.length < CAP) at.light.push(place(ix - corner, 0.3, iz - corner, Math.PI / 4));
      if (at.stop.length < CAP) at.stop.push(place(ix + corner, 0.3, iz + corner, -Math.PI / 4));
      if (at.light.length >= CAP && at.stop.length >= CAP) break;
    }
    const final = new THREE.Matrix4();
    for (const key in tpl) {
      const ps = tpl[key], mats = at[key];
      if (!ps || !mats.length) continue;
      for (const part of ps) {
        const im = new THREE.InstancedMesh(part.geo, part.mat, mats.length);
        im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
        for (let i = 0; i < mats.length; i++) {
          final.multiplyMatrices(mats[i], part.m);
          im.setMatrixAt(i, final);
        }
        im.instanceMatrix.needsUpdate = true;
        holder.add(im);
      }
    }
    if (group.userData.csmSetup) group.userData.csmSetup(holder);
    console.debug('cc0-traffic-props:' + at.light.length + '/' + at.stop.length);
  }).catch((err) => { window.__cc0TrafficErr = String((err && err.stack) || err); });
}

/* Merge static city meshes by material — cuts hundreds of draw calls.
   Visual + collider + physics data untouched (colliders are separate). */
function mergeStaticCityBoxes(scene, group) {
  const buckets = new Map();
  const candidates = [];
  const skipName = /leaf|grass|bush|trunk|branch|nature|sea|water|sky|cloud|car|vehicle|wheel|headlight|brake|glass|window|blind|sign|line|stripe|mark|pool|neon/i;
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible) return;
    if (o.isSkinnedMesh || o.isReflector) return;
    if (!o.geometry || !o.material || Array.isArray(o.material)) return;
    if (o.material.transparent || o.material.alphaTest > 0) return;
    if (skipName.test(o.name || '')) return;
    const g0 = o.geometry;
    if (!g0.attributes?.position || !g0.attributes?.normal || !g0.attributes?.uv) return;
    if (o.onBeforeRender && o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
    const key = o.material.uuid + '|' + (o.castShadow ? 1 : 0) + '|' + (o.receiveShadow ? 1 : 0);
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, receive: o.receiveShadow, geos: [], objs: [] });
    const b = buckets.get(key);
    o.updateMatrixWorld(true);
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    b.geos.push(g); b.objs.push(o);
    candidates.push(o);
  });
  const mergedKeys = new Set();
  for (const [key, b] of buckets) {
    if (b.geos.length < 2) continue;
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    for (const g of b.geos) g.dispose();
    const m = new THREE.Mesh(merged, b.mat);
    m.castShadow = b.cast; m.receiveShadow = b.receive; m.frustumCulled = false;
    m.name = 'merged-city-boxes';
    group.add(m);
    mergedKeys.add(key);
  }
  for (const [key, b] of buckets) {
    if (!mergedKeys.has(key)) continue;
    for (const o of b.objs) if (o.parent) o.parent.remove(o);
  }
  console.debug('merged-city-boxes:' + candidates.length + '->' + mergedKeys.size);
}

/* ---------- BIG MALL + parking + 4 CC0 cars (visual-only, additive) ----------
   Mall built from real CC0 PBR materials (Poly Haven); cars are Quaternius CC0 GLBs.
   No colliders / building coords / roads / physics / HUD changes. */
const MALL_CENTER = { x: -580, z: -400 };
/* 5 realistic SUV / 4x4 CC0 models (Quaternius SUV), varied color+rotation.
   No CC0 Range Rover found on searched sources; SUV-class used instead. */
const MALL_CAR_URLS = [
  './assets/mall/suv.glb', './assets/mall/suv.glb', './assets/mall/suv.glb',
  './assets/mall/suv.glb', './assets/mall/suv.glb',
];

function addCC0Mall(world, group) {
  const loader = new GLTFLoader();
  const holder = new THREE.Group();
  holder.name = 'cc0-mall';
  group.add(holder);

  Promise.all([
    loadPhotorealPBR('concrete_wall_008', 8, 8),
    loadPhotorealPBR('blue_plaster_weathered', 6, 6),
    loadPhotorealPBR('concrete_pavement_02', 16, 10),
    ...MALL_CAR_URLS.map((u) => loader.loadAsync(u).catch(() => null)),
  ]).then(([wall, accent, pave, ...cars]) => {
    const mx = MALL_CENTER.x, mz = MALL_CENTER.z;
    const wallMat = new THREE.MeshStandardMaterial({
      map: wall?.map || null, normalMap: wall?.normalMap || null,
      roughnessMap: wall?.roughnessMap || null, color: 0xd6d2c8, roughness: 0.9,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      map: accent?.map || null, normalMap: accent?.normalMap || null,
      roughnessMap: accent?.roughnessMap || null, color: 0x9fb2c2, roughness: 0.8,
    });
    const paveMat = new THREE.MeshStandardMaterial({
      map: pave?.map || null, normalMap: pave?.normalMap || null,
      roughnessMap: pave?.roughnessMap || null, color: 0x9a9a96, roughness: 0.95,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x25313c, roughness: 0.12, metalness: 0.75, envMapIntensity: 1.4,
      transparent: true, opacity: 0.9, side: THREE.DoubleSide,
    });

    const box = (w, h, d, x, y, z, mat, cast = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true;
      holder.add(m); return m;
    };

    /* main mall volume ~76m wide, 22m tall, 52m deep */
    box(76, 22, 52, mx, 0.3 + 11, mz, wallMat);
    box(78, 0.8, 54, mx, 0.3 + 22.4, mz, accentMat);           /* roof slab */
    for (const sx of [-1, 1]) box(0.8, 1.4, 54, mx + sx * 39, 0.3 + 23.3, mz, wallMat);
    for (const sz of [-1, 1]) box(78, 1.4, 0.8, mx, 0.3 + 23.3, mz + sz * 27, wallMat);
    /* glass bays on front + back */
    const bayGeo = new THREE.PlaneGeometry(3.4, 9);
    const bays = new THREE.InstancedMesh(bayGeo, glassMat, 36);
    const d = new THREE.Object3D();
    let bi = 0;
    for (const sz of [-1, 1]) for (let i = 0; i < 18; i++) {
      d.position.set(mx - 34 + i * 4, 0.3 + 11, mz + sz * 26.08);
      d.rotation.set(0, sz > 0 ? 0 : Math.PI, 0); d.updateMatrix();
      bays.setMatrixAt(bi++, d.matrix);
    }
    bays.instanceMatrix.needsUpdate = true; holder.add(bays);
    box(14, 7, 0.4, mx, 0.3 + 3.5, mz + 26.2, glassMat, false); /* main entrance */
    /* sign */
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 128;
    const sx2 = sc.getContext('2d');
    sx2.fillStyle = '#14232e'; sx2.fillRect(0, 0, 512, 128);
    sx2.font = 'bold 74px sans-serif'; sx2.fillStyle = '#ffd27a';
    sx2.textAlign = 'center'; sx2.fillText('MEGA MALL', 256, 92);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(20, 5), new THREE.MeshBasicMaterial({
      map: tex(sc, true), side: THREE.DoubleSide,
    }));
    sign.position.set(mx, 0.3 + 18, mz + 26.3); holder.add(sign);
    const signBack = sign.clone();
    signBack.position.set(mx, 0.3 + 18, mz - 26.3);
    signBack.rotation.y = Math.PI; holder.add(signBack);

    /* parking apron + stall markings — toward the spawn side */
    box(64, 0.12, 36, mx, 0.36, mz - 52, paveMat, false);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf0f0e8 });
    const lines = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.04, 5.2), lineMat, 12);
    for (let i = 0; i < 12; i++) {
      d.position.set(mx - 28 + i * 5, 0.44, mz - 52); d.rotation.set(0, 0, 0); d.updateMatrix();
      lines.setMatrixAt(i, d.matrix);
    }
    lines.instanceMatrix.needsUpdate = true; holder.add(lines);

    /* 5 realistic SUV CC0 cars parked in the lot, varied color + rotation */
    const suvTints = [0x20242a, 0x6a1f1f, 0x1f3a6a, 0xe6e6e6, 0x2f4a2a];
    let placed = 0;
    const seenCarSrc = cars.filter((g) => g?.scene);
    const carSrc = seenCarSrc.length ? seenCarSrc[0].scene : null; /* all entries are suv.glb */
    for (let i = 0; i < 5 && carSrc; i++) {
      const s = carSrc.clone(true);
      s.updateMatrixWorld(true);
      const bbox = new THREE.Box3().setFromObject(s);
      const sz3 = bbox.getSize(new THREE.Vector3());
      const k = 4.9 / (Math.max(sz3.x, sz3.y, sz3.z) || 1);
      const wrap = new THREE.Group(); wrap.add(s);
      wrap.scale.setScalar(k);
      wrap.position.set(-bbox.min.x * k, -bbox.min.y * k, -bbox.min.z * k);
      wrap.updateMatrixWorld(true);
      const car = new THREE.Group(); car.add(wrap);
      car.position.set(mx - 24 + i * 12, 0.44, mz - 52 + (i % 2 ? -6 : 6));
      car.rotation.y = i % 2 ? Math.PI : 0;
      const tint = suvTints[i % suvTints.length];
      car.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
          const m = o.material;
          if (m && m.color) { const cl = m.clone(); cl.color.setHex(tint); cl.needsUpdate = true; o.material = cl; }
        }
      });
      holder.add(car); placed++;
    }
    if (group.userData.csmSetup) group.userData.csmSetup(holder);
    console.debug('cc0-mall:' + placed + '-cars@' + mx + ',' + mz);
  }).catch((err) => { window.__mallErr = String((err && err.stack) || err); });
}

/* ---------- Road realism extras: worn patches, puddles, tire marks, cracks ----------
   Cheap instanced overlays, z-offset above asphalt; visual-only. */
function addRoadRealismExtras(world, group) {
  const G = WORLD.grid, half = WORLD.roadW / 2, min = WORLD.minRoad, max = WORLD.maxRoad;
  const patch = [], puddle = [], tire = [], crack = [];
  let s = 1337; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const horiz = (k, z0) => k * G + (rnd() * 2 - 1) * (half - 2);

  for (let k = min; k <= max; k++) {
    const roadLine = k * G;
    for (let j = 0; j < 4; j++) {
      const along = (min * G) + rnd() * ((max - min) * G);
      // worn patch on road
      patch.push(matrix(roadLine + (rnd() * 2 - 1) * (half - 3), 0.022, along, 0, rnd() * Math.PI, 0, 1.4 + rnd() * 2.5, 1, 0.9 + rnd() * 1.6));
      // puddle in slight depression
      if (rnd() < 0.5) puddle.push(matrix(roadLine + (rnd() * 2 - 1) * (half - 3), 0.025, along, -Math.PI / 2, rnd() * Math.PI, 0, 1.2 + rnd() * 1.6, 1, 0.7 + rnd() * 1.2));
      // tire marks down a lane
      tire.push(matrix(roadLine + (rnd() < 0.5 ? 1 : -1) * (half / 2), 0.02, along, 0, 0, 0, 0.16, 1, 6 + rnd() * 8));
      // thin crack
      crack.push(matrix(roadLine + (rnd() * 2 - 1) * (half - 2), 0.021, along, 0, rnd() * Math.PI, 0, 0.05, 1, 1.5 + rnd() * 3));
    }
  }

  loadPhotorealPBR('asphalt_01', 2, 2).then((worn) => {
    const patchMat = new THREE.MeshStandardMaterial({
      map: worn?.map || null, normalMap: worn?.normalMap || null, roughnessMap: worn?.roughnessMap || null,
      color: 0x2a2a2c, roughness: 0.96, metalness: 0.02, transparent: true, opacity: 0.85,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false,
    });
    const puddleMat = new THREE.MeshStandardMaterial({
      color: 0x141416, roughness: 0.12, metalness: 0.1, envMapIntensity: 1.1,
      transparent: true, opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false,
    });
    const tireMat = new THREE.MeshBasicMaterial({
      color: 0x0c0c0c, transparent: true, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false,
    });
    const crackMat = new THREE.MeshBasicMaterial({
      color: 0x151515, transparent: true, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false,
    });
    const plane = new THREE.PlaneGeometry(1, 1);
    const disc = new THREE.CircleGeometry(1, 14);
    group.add(instanced(plane, patchMat, patch, { receive: true }));
    group.add(instanced(disc, puddleMat, puddle, { receive: true }));
    group.add(instanced(plane, tireMat, tire));
    group.add(instanced(plane, crackMat, crack));
    if (window.__apex?.renderer) { /* no-op */ }
  }).catch(() => {});
}

function upgradeRoads(world, group) {
  // Road system is now fully handled in world.js with:
  // - Clean asphalt PBR material (no baked markings)
  // - Separate lane marking meshes (dashed center, solid edges, lane dividers)
  // - Intersection patches with clean asphalt
  // - Realistic crosswalks at all intersections
  // - Raised concrete curbs with sidewalk pavements
  // - Roadside details (gutter, fog line, curb cap)
  
  // Road material PBR settings are already configured in world.js
  // Visual upgrade only adds visual polish without changing core material settings
  
  const road = world.materials.roadMat;
  if (road) {
    road.needsUpdate = true;
  }
  
  const sidewalk = world.materials.sidewalkMat;
  if (sidewalk) {
    sidewalk.needsUpdate = true;
  }
}

/* real roadside: gutter, fog line, curb cap + sidewalk tile groove (visual only) */
function addRoadsideRealism(group) {
  const gutterMat = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.95 });
  const fogLineMat = new THREE.MeshBasicMaterial({ color: 0xd8d5c4, side: THREE.DoubleSide });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xcac6bc, roughness: 0.85, metalness: 0.05 });
  const gutter = [], fogLine = [], cap = [];
  const curbW = WORLD.roadW / 2 + 0.55;
  for (let k = WORLD.minRoad; k <= WORLD.maxRoad; k++) {
    const roadPos = k * WORLD.grid;
    for (let i = WORLD.minRoad; i < WORLD.maxRoad; i++) {
      const along = (i + 0.5) * WORLD.grid;
      const len = WORLD.blockSize - 5;
      for (const side of [-1, 1]) {
        // dark gutter channel against the kerb
        gutter.push(matrix(along, 0.02, roadPos + side * (curbW - 0.28), 0, 0, 0, len, 0.02, 0.34));
        gutter.push(matrix(roadPos + side * (curbW - 0.28), 0.02, along, 0, 0, 0, 0.34, 0.02, len));
        // white fog line at the road edge
        fogLine.push(matrix(along, 0.028, roadPos + side * (WORLD.roadW / 2 + 0.06), 0, 0, 0, len, 0.01, 0.12));
        fogLine.push(matrix(roadPos + side * (WORLD.roadW / 2 + 0.06), 0.028, along, 0, 0, 0, 0.12, 0.01, len));
        // highlighted kerb cap on top of the curb
        cap.push(matrix(along, 0.25, roadPos + side * curbW, 0, 0, 0, len, 0.03, 0.42));
        cap.push(matrix(roadPos + side * curbW, 0.25, along, 0, 0, 0, 0.42, 0.03, len));
      }
    }
  }
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), gutterMat, gutter, { receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), fogLineMat, fogLine, {}));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), capMat, cap, { receive: true }));
  addParkingRoadside(group, curbW);
}

/* foreign-road parking: kerbside bays + P / accessible(blue) / no-parking signs + accessible paint.
   Purely visual — never touches the driveable grid, colliders or physics. */
function roadSignTexture(label, bg, fg, wheelchair = false) {
  const c = makeCanvas(128, 128), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = fg; ctx.lineWidth = 8; ctx.strokeRect(6, 6, 116, 116);
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '800 56px "Segoe UI", Arial, sans-serif';
  if (label) ctx.fillText(label, 64, wheelchair ? 84 : 66);
  if (wheelchair) {
    // simple accessible wheelchair glyph
    ctx.beginPath(); ctx.arc(64, 42, 9, 0, PI * 2); ctx.fill();          // head
    ctx.fillRect(56, 52, 6, 24);                                         // back
    ctx.strokeStyle = fg; ctx.lineWidth = 6; ctx.beginPath();
    ctx.arc(58, 78, 18, -PI * 0.1, PI * 1.15); ctx.stroke();             // wheel
    ctx.fillRect(64, 58, 16, 6);                                         // arm
  }
  return tex(c, true);
}

function addParkingRoadside(group, curbW) {
  const bayLineMat = new THREE.MeshBasicMaterial({ color: 0xe8e5dc, side: THREE.DoubleSide });
  const bayPadMat = new THREE.MeshBasicMaterial({ color: 0x1f6fb2, side: THREE.DoubleSide });   // accessible blue
  const noParkMat = new THREE.MeshBasicMaterial({ color: 0xb3271e, side: THREE.DoubleSide });
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x6a7178, metalness: 0.6, roughness: 0.45 });
  const pSign = new THREE.MeshStandardMaterial({ map: roadSignTexture('P', '#1f6fb2', '#ffffff'), roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
  const accSign = new THREE.MeshStandardMaterial({ map: roadSignTexture('P', '#1f6fb2', '#ffffff', true), roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
  const noSign = new THREE.MeshStandardMaterial({ map: roadSignTexture('✕', '#ffffff', '#b3271e'), roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });

  const bays = [], pads = [], nopark = [], signs = [], posts = [];
  for (let k = WORLD.minRoad; k <= WORLD.maxRoad; k++) {
    const roadPos = k * WORLD.grid;
    for (let i = WORLD.minRoad; i < WORLD.maxRoad; i++) {
      const along = (i + 0.5) * WORLD.grid;
      const bayLen = 5.0, bayDepth = 2.4, edge = WORLD.roadW / 2 + 0.9 + bayDepth / 2;
      const segments = Math.floor((WORLD.blockSize - 10) / (bayLen + 1));
      for (let s = 0; s < segments; s++) {
        const a = along + (s - segments / 2 + 0.5) * (bayLen + 1);
        // kerbside parking bay on the +side (keeps driving lanes untouched)
        const bx = a, bz = roadPos + edge;
        bays.push(matrix(bx, 0.03, bz, 0, 0, 0, 0.14, 0.01, bayDepth));                 // long line
        bays.push(matrix(bx + bayLen / 2, 0.03, bz, 0, 0, 0, bayDepth, 0.01, 0.14));   // end line
        // accessible blue pad + sign in every ~7th bay
        if ((i + s + k) % 7 === 0) {
          pads.push(matrix(bx, 0.035, bz, 0, 0, 0, bayLen - 0.6, 0.01, bayDepth - 0.5));
          signs.push({ m: accSign, x: bx, z: roadPos + edge + bayDepth / 2 + 0.8 });
        }
      }
    }
  }
  // parking sign posts on blocks + no-parking near junctions
  for (let k = WORLD.minRoad; k <= WORLD.maxRoad; k++) {
    for (let i = WORLD.minRoad; i <= WORLD.maxRoad; i++) {
      const roadPos = k * WORLD.grid, cross = i * WORLD.grid;
      if ((k + i) % 2 === 0) signs.push({ m: pSign, x: cross + WORLD.roadW / 2 + 2.0, z: roadPos + WORLD.roadW / 2 + 2.0 });
      if ((k + i) % 9 === 0) {
        nopark.push(matrix(cross, 0.03, roadPos + WORLD.roadW / 2 + 0.5, 0, 0, 0, WORLD.roadW, 0.01, 0.6));
        signs.push({ m: noSign, x: cross, z: roadPos + WORLD.roadW / 2 + 2.0 });
      }
    }
  }

  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), bayLineMat, bays, {}));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), bayPadMat, pads, {}));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), noParkMat, nopark, {}));
  /* signs by material + shared posts */
  addSignGroup(group, pSign, signs.filter(s => s.m === pSign), posts, signPostMat);
  addSignGroup(group, accSign, signs.filter(s => s.m === accSign), posts, signPostMat);
  addSignGroup(group, noSign, signs.filter(s => s.m === noSign), posts, signPostMat);
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), signPostMat, posts, { cast: true }));
}

function addSignGroup(group, mat, items, posts, postMat) {
  if (!items.length) return;
  const planes = [];
  for (const it of items) {
    planes.push(matrix(it.x, 2.0, it.z, 0, 0, 0, 0.7, 0.7, 1));
    posts.push(matrix(it.x, 0.95, it.z, 0, 0, 0, 0.06, 1.9, 0.06));
  }
  group.add(instanced(new THREE.PlaneGeometry(1, 1), mat, planes, { cast: true }));
}

/* ---------- cinematic neon accents + wet-light pools (additive) ---------- */
function addNeonAccents(world, group) {
  const canvas = makeCanvas(128, 128);
  const c = canvas.getContext('2d');
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const poolMat = new THREE.MeshBasicMaterial({
    map: tex(canvas, true), transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, color: 0xffffff, opacity: 0.38,
  });
  const cyanMat = new THREE.MeshStandardMaterial({
    color: 0x07191c, emissive: 0x25f4d0, emissiveIntensity: 2.8, roughness: 0.35,
  });
  const pinkMat = new THREE.MeshStandardMaterial({
    color: 0x1c0712, emissive: 0xff2d6f, emissiveIntensity: 2.8, roughness: 0.35,
  });
  const pools = [], cyan = [], pink = [];
  for (let ix = WORLD.minRoad; ix <= WORLD.maxRoad; ix++) {
    for (let iz = WORLD.minRoad; iz <= WORLD.maxRoad; iz++) {
      const x = ix * WORLD.grid, z = iz * WORLD.grid;
      const pick = Math.abs(ix * 7 + iz * 13) % 3;
      pools.push(matrix(x, 0.019, z, -PI / 2, 0, 0, 11, 11, 1));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const px = x + sx * (WORLD.roadW / 2 + 1.3);
        const pz = z + sz * (WORLD.roadW / 2 + 1.3);
        (pick === 1 ? pink : cyan).push(matrix(px, 0.075, pz, 0, 0, 0, 0.55, 0.06, 0.55));
      }
    }
  }
  const poolMesh = instanced(new THREE.PlaneGeometry(1, 1), poolMat, pools, {});
  if (poolMesh.isInstancedMesh) {
    const col = new THREE.Color();
    pools.forEach((_, i) => {
      const pick = Math.abs((Math.floor((i / 4)) % 9 + 1) * 7) % 3;
      col.setHex(pick === 0 ? 0x25f4d0 : pick === 1 ? 0xff2d6f : 0xffb347);
      poolMesh.setColorAt(i, col);
    });
    if (poolMesh.instanceColor) poolMesh.instanceColor.needsUpdate = true;
    group.add(poolMesh);
  }
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), cyanMat, cyan, {}));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), pinkMat, pink, {}));
}

/* ---------- GTA-style material helpers (1024² procedural PBR) ---------- */
function gtaFacadePBR(seed, base, wainscot, style) {
  const r = rng(seed);
  const albedo = makeCanvas();
  const ac = albedo.getContext('2d');
  const bump = makeCanvas();
  const bc = bump.getContext('2d');
  const rough = makeCanvas();
  const rc = rough.getContext('2d');

  /* plaster base with subtle vertical tone shift */
  const g = ac.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, base);
  g.addColorStop(1, new THREE.Color(base).multiplyScalar(0.88).getStyle());
  ac.fillStyle = g;
  ac.fillRect(0, 0, S, S);
  bc.fillStyle = '#888'; bc.fillRect(0, 0, S, S);
  rc.fillStyle = style === 'glass' ? '#4a4a4a' : '#dedede'; rc.fillRect(0, 0, S, S);

  /* stone / brick wainscoting on the lower quarter */
  const wy = S * 0.76;
  ac.fillStyle = wainscot;
  ac.fillRect(0, wy, S, S - wy);
  bc.fillStyle = '#b0b0b0';
  bc.fillRect(0, wy, S, S - wy);
  rc.fillStyle = '#bcbcbc';
  rc.fillRect(0, wy, S, S - wy);
  for (let y = wy; y < S; y += 34) {
    ac.fillStyle = 'rgba(0,0,0,0.22)'; ac.fillRect(0, y, S, 3);
    bc.fillStyle = '#5a5a5a'; bc.fillRect(0, y, S, 3);
    const shift = ((y - wy) / 34) % 2 ? 34 : 0;
    for (let x = shift; x < S; x += 68) {
      ac.fillStyle = 'rgba(0,0,0,0.18)'; ac.fillRect(x, y, 3, 34);
      bc.fillStyle = '#5a5a5a'; bc.fillRect(x, y, 3, 34);
    }
  }
  /* ambient-occlusion dirt gradient at the base */
  const ao = ac.createLinearGradient(0, S * 0.55, 0, S);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(1, 'rgba(18,14,10,0.3)');
  ac.fillStyle = ao; ac.fillRect(0, S * 0.55, S, S * 0.45);

  /* floor seams / cornice lines */
  const step = style === 'glass' ? 96 : 168;
  for (let y = 0; y < wy; y += step) {
    ac.fillStyle = 'rgba(0,0,0,0.14)'; ac.fillRect(0, y, S, 4);
    bc.fillStyle = '#c8c8c8'; bc.fillRect(0, y, S, 4);
    rc.fillStyle = '#a8a8a8'; rc.fillRect(0, y, S, 4);
  }
  /* plaster grain + weathering streaks */
  for (let i = 0; i < 8000; i++) {
    const v = r() < 0.5 ? 0 : 255;
    ac.fillStyle = `rgba(${v},${v},${v},${r() * 0.05})`;
    ac.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
    bc.fillStyle = `rgba(${v},${v},${v},${r() * 0.08})`;
    bc.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  for (let i = 0; i < 90; i++) {
    ac.fillStyle = `rgba(30,24,18,${r() * 0.07})`;
    ac.fillRect(r() * S, r() * S * 0.8, 2 + r() * 5, 30 + r() * 120);
  }
  return { map: tex(albedo, true), bumpMap: tex(bump), roughnessMap: tex(rough) };
}

function tilePBR(seed, color) {
  const r = rng(seed);
  const albedo = makeCanvas(), ac = albedo.getContext('2d');
  const bump = makeCanvas(), bc = bump.getContext('2d');
  ac.fillStyle = color; ac.fillRect(0, 0, S, S);
  bc.fillStyle = '#888'; bc.fillRect(0, 0, S, S);
  const cw = 48, ch = 32;
  for (let y = 0, row = 0; y < S; y += ch, row++) {
    for (let x = (row % 2) * (cw / 2) - cw; x < S; x += cw) {
      ac.fillStyle = `rgba(${r() < 0.5 ? 0 : 255},${r() < 0.5 ? 0 : 255},${r() < 0.5 ? 0 : 255},${r() * 0.1})`;
      ac.fillRect(x + 2, y + 2, cw - 4, ch - 4);
      ac.fillStyle = 'rgba(0,0,0,0.3)';
      ac.fillRect(x, y + ch - 3, cw, 3);
      bc.fillStyle = '#4a4a4a'; bc.fillRect(x, y + ch - 3, cw, 3);
    }
  }
  const rough = makeCanvas(), rc = rough.getContext('2d');
  rc.fillStyle = '#d0d0d0'; rc.fillRect(0, 0, S, S);
  return { map: tex(albedo, true), bumpMap: tex(bump), roughnessMap: tex(rough) };
}

function blindTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1b2028'; ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(190,200,210,0.22)';
  for (let y = 0; y < 256; y += 18) ctx.fillRect(8, y, 240, 9);
  return tex(c, true);
}

/* ---------- skyscrapers: columns, recessed glass, shopfronts, rooftop units ---------- */
function upgradeBuildings(world, group) {
  if (!world.buildings || !world.buildings.length) return;
  const concreteSet = gtaFacadePBR(21, '#8d8b83', '#605d57', 'glass');
  const glassSet = pbrSet(21, '#24313d', 'glass');
  const blindMap = blindTexture();
  const glassMat = new THREE.MeshPhysicalMaterial({
    map: glassSet.map, roughness: 0.12, metalness: 0.85, envMapIntensity: 1.5,
    transparent: true, opacity: 0.92, side: THREE.DoubleSide,
  });
  const warmMat = glassMat.clone();
  warmMat.emissive = new THREE.Color(0xffcf8a);
  warmMat.emissiveIntensity = 0.55;
  const columnMat = new THREE.MeshStandardMaterial({
    map: concreteSet.map, bumpMap: concreteSet.bumpMap, roughnessMap: concreteSet.roughnessMap,
    color: 0x9c9a94, roughness: 0.86,
  });
  const ledgeMat = new THREE.MeshStandardMaterial({
    map: concreteSet.map, bumpMap: concreteSet.bumpMap, color: 0xa9a69f, roughness: 0.9,
  });
  const blindMat = new THREE.MeshBasicMaterial({ map: blindMap, side: THREE.DoubleSide, color: 0x9aa4b0 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x747a82, metalness: 0.7, roughness: 0.4 });
  const shopMat = new THREE.MeshStandardMaterial({
    color: 0x12232e, emissive: 0x173b4d, emissiveIntensity: 0.55, roughness: 0.18, metalness: 0.7,
  });
  const awningMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
  const signMat = new THREE.MeshStandardMaterial({
    color: 0x1b2740, emissive: 0x38e0d0, emissiveIntensity: 1.1, roughness: 0.5, side: THREE.DoubleSide,
  });

  const columns = [], ledges = [], panels = [], warmPanels = [], blinds = [];
  const shops = [], awnings = [], signs = [], acs = [], vents = [], hatches = [], antennas = [], parapets = [];
  for (const b of world.buildings) {
    const { x, z, w, d, h } = b;
    /* structural concrete columns */
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      columns.push(matrix(x + sx * w / 2, 0.3 + h / 2, z + sz * d / 2, 0, 0, 0, 0.5, h, 0.5));
    }
    for (const sz of [-1, 1]) {
      const n = Math.min(4, Math.floor(w / 9));
      for (let i = 0; i < n; i++) {
        const along = (i / Math.max(1, n - 1) - 0.5) * (w - 6);
        columns.push(matrix(x + along, 0.3 + h / 2, z + sz * d / 2, 0, 0, 0, 0.3, h, 0.28));
      }
    }

    /* floor-by-floor curtain wall + protruding concrete ledges */
    const faces = [
      { px: x, pz: z + d / 2 + 0.06, ry: 0, span: w },
      { px: x, pz: z - d / 2 - 0.06, ry: PI, span: w },
    ];
    const floors = Math.min(14, Math.max(1, Math.floor((h - 5) / 4)));
    const cols = Math.min(4, Math.max(1, Math.floor((w - 4) / 4.5)));
    for (let f = 0; f < floors; f++) {
      const y = 6 + f * 4;
      if (y > h - 2) continue;
      for (const sx of [-1, 1]) {
        ledges.push(matrix(x + sx * w / 2, y - 1.9, z, 0, 0, 0, 0.34, 0.22, d + 0.6));
      }
      for (const face of faces) {
        ledges.push(matrix(face.px, y - 1.9, face.pz, 0, 0, 0, face.span + 0.4, 0.22, 0.34));
        for (let c = 0; c < cols; c++) {
          const along = (c / Math.max(1, cols - 1) - 0.5) * (face.span - 4);
          const px = face.px + along;
          const pz = face.pz;
          const m = matrix(px, y, pz, 0, face.ry, 0, 2.9, 3.1, 1);
          blinds.push(matrix(px, y, pz - Math.sin(face.ry) * 0.12, 0, face.ry, 0, 2.8, 2.9, 1));
          if ((Math.abs(Math.floor(x * 13 + z * 7 + c * 31 + f * 17)) % 10) < 3) warmPanels.push(m);
          else panels.push(m);
        }
      }
    }

    /* recessed shopfront, awning and glowing signboard */
    shops.push(matrix(x, 2.5, z + d / 2 + 0.09, 0, 0, 0, w * 0.8, 2.6, 0.08));
    awnings.push(matrix(x, 4.1, z + d / 2 + 0.75, 0, 0, 0, w * 0.82, 0.12, 1.4));
    signs.push(matrix(x, 4.9, z + d / 2 + 0.14, 0, 0, 0, w * 0.6, 0.6, 0.05));

    /* never leave the roof empty */
    const roofY = 0.3 + h + 0.45;
    for (const sx of [-1, 1]) parapets.push(matrix(x + sx * w / 2, roofY + 0.4, z, 0, 0, 0, 0.3, 0.9, d));
    for (const sz of [-1, 1]) parapets.push(matrix(x, roofY + 0.4, z + sz * d / 2, 0, 0, 0, w, 0.9, 0.3));
    acs.push(matrix(x + w * 0.2, roofY + 0.5, z - d * 0.18, 0, 0.4, 0, 1.8, 1.0, 1.4));
    if (w > 30) acs.push(matrix(x - w * 0.2, roofY + 0.5, z + d * 0.18, 0, -0.3, 0, 1.5, 0.9, 1.2));
    vents.push(matrix(x - w * 0.16, roofY + 0.6, z - d * 0.2, 0, 0, 0, 0.42, 1.2, 0.42));
    hatches.push(matrix(x + w * 0.16, roofY + 0.22, z + d * 0.16, 0, 0, 0, 1.5, 0.35, 1.1));
    if (h > 45) antennas.push(matrix(x, roofY + 3.6, z, 0, 0, 0, 0.09, 7, 0.09));
  }

  /* per-instance concrete tints so towers never look like one cloned colour */
  const tintInstances = (mesh, count, palette) => {
    if (!mesh?.isInstancedMesh) return;
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      c.setHex(palette[i % palette.length]);
      mesh.setColorAt(i, c);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  const concreteTints = [0xffffff, 0xe8e2d4, 0xc9d2d6, 0xd8c8b4, 0xb9c4c9, 0xefe6d8];
  const columnMesh = instanced(new THREE.BoxGeometry(1, 1, 1), columnMat, columns, { cast: true, receive: true });
  const ledgeMesh = instanced(new THREE.BoxGeometry(1, 1, 1), ledgeMat, ledges, { cast: true, receive: true });
  tintInstances(columnMesh, columns.length, concreteTints);
  tintInstances(ledgeMesh, ledges.length, concreteTints);
  group.add(columnMesh);
  group.add(ledgeMesh);
  group.add(instanced(new THREE.PlaneGeometry(1, 1), blindMat, blinds, { receive: true }));
  group.add(instanced(new THREE.PlaneGeometry(1, 1), glassMat, panels, { receive: true }));
  group.add(instanced(new THREE.PlaneGeometry(1, 1), warmMat, warmPanels, { receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), shopMat, shops, { receive: true }));
  const awningMesh = instanced(new THREE.BoxGeometry(1, 1, 1), awningMat, awnings, { cast: true });
  if (awningMesh.isInstancedMesh) {
    const c = new THREE.Color();
    awnings.forEach((_, i) => {
      c.setHSL([0.98, 0.52, 0.12, 0.6][i % 4], 0.5, 0.42);
      awningMesh.setColorAt(i, c);
    });
    if (awningMesh.instanceColor) awningMesh.instanceColor.needsUpdate = true;
    group.add(awningMesh);
  }
  group.add(instanced(new THREE.PlaneGeometry(1, 1), signMat, signs, { receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), metalMat, acs, { cast: true }));
  group.add(instanced(new THREE.CylinderGeometry(1, 1, 1, 8), metalMat, vents, { cast: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), metalMat, hatches, { cast: true }));
  group.add(instanced(new THREE.CylinderGeometry(1, 1, 1, 6), metalMat, antennas, { cast: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), ledgeMat, parapets, { cast: true, receive: true }));
}

/* ---------- houses: distinct walls, roof overhangs, boundary walls, glass ---------- */
function upgradeHouses(world, group, renderer) {
  if (!world.houses || !world.houses.length) return;
  const palettes = ['#e2d3b4', '#d8c7a8', '#c98f6e', '#b9b1a4', '#e6e1d2', '#9aa9a2', '#c2a07f', '#d5c3ad'];
  const sets = palettes.map((c, i) => gtaFacadePBR(401 + i, c, '#7b6a58', 'plaster'));
  const tiles = [tilePBR(51, '#a8512f'), tilePBR(52, '#3f4650')];
  const glassSet = pbrSet(24, '#1d2b36', 'glass');
  const glassMat = new THREE.MeshPhysicalMaterial({
    map: glassSet.map, roughness: 0.08, metalness: 0.85, envMapIntensity: 1.4,
    transparent: true, opacity: 0.94, side: THREE.DoubleSide,
  });
  const warmMat = glassMat.clone();
  warmMat.emissive = new THREE.Color(0xffc87a);
  warmMat.emissiveIntensity = 0.6;
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.75, metalness: 0.05 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.7 });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: sets[3].map, bumpMap: sets[3].bumpMap, color: 0x9a9287, roughness: 0.92,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: tiles[0].map, bumpMap: tiles[0].bumpMap, roughness: 0.85, side: THREE.DoubleSide,
  });
  group.userData.houseRoofMat = roofMat;
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0xd8d4ca, roughness: 0.88 });
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x3d6a36, roughness: 0.95, flatShading: true });
  const patioMat = new THREE.MeshStandardMaterial({ color: 0xb7b3a8, roughness: 0.92 });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 1 });
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });
  const shedMat = new THREE.MeshStandardMaterial({ color: 0x8c6a4a, roughness: 0.85 });
  const shedRoofMat = new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.8 });
  const lawnMat = new THREE.MeshStandardMaterial({ color: 0x4a7a3a, roughness: 1 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x3f6f30, roughness: 0.95, side: THREE.DoubleSide });
  const sconceMat = new THREE.MeshStandardMaterial({ color: 0xffdf9c, emissive: 0xffb347, emissiveIntensity: 1.8 });
  const garageMat = new THREE.MeshStandardMaterial({ color: 0x8f9298, roughness: 0.7, metalness: 0.25 });
  const garageDoorMat = new THREE.MeshStandardMaterial({ map: blindTexture(), color: 0xa8abb0, roughness: 0.65 });

  const wainscots = [], trims = [], eaves = [], slopes = [], frames = [], sills = [];
  const glasses = [], warmGlasses = [], doors = [], panels = [], pillars = [], canopies = [];
  const sconces = [], garages = [], garageDoors = [], fences = [], bushes = [];
  const houseShells = [];
  /* realistic yard / backyard */
  const patios = [], beds = [], soil = [], flowers = [], sheds = [], shedRoofs = [], lawns = [], grassBlades = [];
  const bladeGeo = new THREE.PlaneGeometry(0.09, 0.5);
  for (const h of world.houses) {
    const fx = h.faceX ? h.side : 0;
    const fz = h.faceX ? 0 : h.side;
    const frontW = h.faceX ? h.d : h.w;
    const frontDist = h.faceX ? h.w / 2 : h.d / 2;
    const ry = h.faceX ? (h.side > 0 ? PI / 2 : -PI / 2) : (h.side > 0 ? 0 : PI);
    const pick = Math.abs(Math.floor(h.x * 7 + h.z * 13)) % sets.length;
    const set = sets[pick];

    /* unique stucco wall shell at the EXACT existing footprint */
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(h.w, h.h, h.d),
      new THREE.MeshStandardMaterial({
        map: set.map, bumpMap: set.bumpMap, roughnessMap: set.roughnessMap,
        roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -1,
      }),
    );
    wall.position.set(h.x, 0.3 + h.h / 2, h.z);
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);
    houseShells.push(wall);
    wainscots.push(matrix(h.x, 0.3 + 0.65, h.z, 0, 0, 0, h.w + 0.04, 1.3, h.d + 0.04));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      trims.push(matrix(h.x + sx * h.w / 2, 0.3 + h.h / 2, h.z + sz * h.d / 2, 0, 0, 0, 0.24, h.h, 0.24));
    }

    /* pitched tiled roof with visible eaves / fascia */
    const ridgeH = h.w * 0.32;
    const pitch = Math.atan2(ridgeH, h.w / 2);
    const slopeLen = Math.hypot(h.w / 2, ridgeH) + 0.55;
    for (const s of [-1, 1]) {
      slopes.push(matrix(h.x + s * h.w / 4, 0.3 + h.h + ridgeH / 2, h.z, 0, 0, -s * pitch, slopeLen, 0.2, h.d + 1.5));
      eaves.push(matrix(h.x + s * (h.w / 2 + 0.45), 0.3 + h.h + 0.05, h.z, 0, 0, 0, 0.26, 0.18, h.d + 1.7));
    }

    /* recessed windows: 3D frames, sills, tinted reflective glass (warm on ~30%) */
    const ys = h.h > 6.8 ? [1.95, 4.25] : [1.95];
    for (const y of ys) for (const s of [-1, 1]) {
      const along = s * frontW * 0.3;
      const bx = h.x + fx * (frontDist + 0.1) + (h.faceX ? 0 : along);
      const bz = h.z + fz * (frontDist + 0.1) + (h.faceX ? along : 0);
      const gx = h.x + fx * (frontDist + 0.19) + (h.faceX ? 0 : along);
      const gz = h.z + fz * (frontDist + 0.19) + (h.faceX ? along : 0);
      frames.push(matrix(bx, 0.3 + y, bz, 0, ry, 0, 1.5, 1.35, 0.16));
      sills.push(matrix(bx, 0.3 + y - 0.72, bz, 0, ry, 0, 1.75, 0.12, 0.34));
      const gm = matrix(gx, 0.3 + y, gz, 0, ry, 0, 1.25, 1.05, 1);
      if ((Math.abs(Math.floor(h.x * 11 + h.z * 5 + s * 7 + y * 3)) % 10) < 3) warmGlasses.push(gm);
      else glasses.push(gm);
    }

    /* panelled wooden door + covered porch with pillars and sconces */
    const dx = h.x + fx * (frontDist + 0.1);
    const dz = h.z + fz * (frontDist + 0.1);
    doors.push(matrix(dx, 0.3 + 1.1, dz, 0, ry, 0, 1.25, 2.2, 0.16));
    for (let i = 0; i < 4; i++) {
      panels.push(matrix(dx + fx * 0.02, 0.3 + 0.5 + i * 0.42, dz + fz * 0.02, 0, ry, 0, 0.9, 0.3, 0.04));
    }
    for (const s of [-1, 1]) {
      const px = h.x + fx * (frontDist + 1.35) + (h.faceX ? 0 : s * 1.5);
      const pz = h.z + fz * (frontDist + 1.35) + (h.faceX ? s * 1.5 : 0);
      pillars.push(matrix(px, 0.3 + 1.35, pz, 0, 0, 0, 0.16, 2.7, 0.16));
      const sx = h.x + fx * (frontDist + 0.25) + (h.faceX ? 0 : s * 1.05);
      const sz = h.z + fz * (frontDist + 0.25) + (h.faceX ? s * 1.05 : 0);
      sconces.push(matrix(sx, 0.3 + 2.4, sz, 0, 0, 0, 0.16, 0.22, 0.16));
    }
    canopies.push(matrix(h.x + fx * (frontDist + 0.85), 0.3 + 2.75, h.z + fz * (frontDist + 0.85), 0, ry, 0, 3.4, 0.14, 1.9));

    /* attached garage with sectional door */
    if (h.garage) {
      const ga = -frontW * 0.31;
      const gx = h.x + fx * (frontDist + 0.16) + (h.faceX ? 0 : ga);
      const gz = h.z + fz * (frontDist + 0.16) + (h.faceX ? ga : 0);
      garages.push(matrix(gx, 0.3 + 1.4, gz, 0, ry, 0, 3.4, 2.8, 0.3));
      garageDoors.push(matrix(gx + fx * 0.17, 0.3 + 1.35, gz + fz * 0.17, 0, ry, 0, 3.05, 2.4, 1));
    }

    /* ---------- realistic yard + backyard ---------- */
    const R = rng((Math.abs(h.x * 1000 + h.z) | 0) + 17);
    const backLen = frontDist + 11;
    const bx = h.x - fx * (frontDist + 5);
    const bz = h.z - fz * (frontDist + 5);
    const yardW = frontW * 0.62;
    const yardD = Math.max(4, backLen - frontDist - 1);

    /* dense lawn around house + slightly raised lawn in backyard */
    lawns.push(matrix(bx, 0.318, bz, 0, 0, 0, yardW + 4, 0.04, yardD + 2));

    /* concrete patio behind the back door */
    const patio = matrix(bx, 0.34, bz, 0, ry, 0, yardW * 0.42, 0.07, yardD * 0.42);
    patios.push(patio);

    /* garden beds with soil + flowers */
    for (const s of [-1, 1]) {
      const gx = bx + (h.faceX ? s * (yardD * 0.32) : 0) + (h.faceX ? 0 : s * (yardW * 0.34));
      const gz = bz + (h.faceX ? 0 : s * (yardD * 0.32)) + (h.faceX ? s * (yardW * 0.34) : 0);
      beds.push(matrix(gx, 0.36, gz, 0, 0, 0, 1.8, 0.18, 1.1));
      soil.push(matrix(gx, 0.45, gz, 0, 0, 0, 1.6, 0.02, 0.9));
      for (let i = 0; i < 5; i++) {
        const off = (i / 4 - 0.5);
        const fxp = h.faceX ? gx + off * 1.5 : gx + (R() - 0.5) * 0.4;
        const fzp = h.faceX ? gz + (R() - 0.5) * 0.4 : gz + off * 1.3;
        flowers.push(matrix(fxp, 0.52, fzp, 0, R() * PI, 0, 0.16, 0.16, 0.16));
      }
    }

    /* small backyard shed */
    const shedSide = h.faceX ? 1 : -1;
    const sx2 = bx + (h.faceX ? shedSide * (yardD * 0.34) : yardW * 0.34);
    const sz2 = bz + (h.faceX ? yardW * 0.34 : shedSide * (yardD * 0.34));
    sheds.push(matrix(sx2, 0.3 + 1.05, sz2, 0, ry, 0, 1.6, 2.1, 1.6));
    shedRoofs.push(matrix(sx2, 0.3 + 2.18, sz2, 0, ry, 0, 1.9, 0.14, 1.9));

    /* dense grass scatter in yard + backyard */
    const addGrass = (cx, cz, spanX, spanZ, count) => {
      for (let i = 0; i < count; i++) {
        const px = cx + (R() - 0.5) * spanX;
        const pz = cz + (R() - 0.5) * spanZ;
        grassBlades.push(matrix(px, 0.55, pz, 0, R() * PI, (R() - 0.5) * 0.25, 1, 0.8 + R() * 0.5, 1));
        grassBlades.push(matrix(px, 0.55, pz, 0, R() * PI + PI / 2, (R() - 0.5) * 0.25, 1, 0.8 + R() * 0.5, 1));
      }
    };
    addGrass(h.x, h.z, h.w + 1, h.d + 1, 18);
    addGrass(bx, bz, yardW + 3, yardD + 2, 40);

    /* compound wall + foundation shrubs */
    const out = frontDist + 12;
    fences.push(matrix(h.x, 1.0, h.z + fz * out, 0, 0, 0, frontW + 14, 1.4, 0.28));
    fences.push(matrix(h.x, 1.0, h.z - fz * out, 0, 0, 0, frontW + 14, 1.4, 0.28));
    for (const s of [-1, 1]) {
      fences.push(matrix(h.x + s * (frontW / 2 + 7), 1.0, h.z, 0, 0, 0, 0.28, 1.4, 2 * out));
      bushes.push(matrix(h.x + s * (h.w / 2 + 0.7), 0.3 + 0.5, h.z + h.d * 0.32, 0, 0, 0, 1.0, 0.95, 1.0));
      bushes.push(matrix(h.x + s * (h.w / 2 + 0.7), 0.3 + 0.5, h.z - h.d * 0.32, 0, 0, 0, 0.9, 0.85, 0.9));
    }
  }

  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), stoneMat, wainscots, { receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), trimMat, trims, { cast: true }));
  const tileMesh = instanced(new THREE.BoxGeometry(1, 1, 1), roofMat, slopes, { cast: true, receive: true });
  if (tileMesh.isInstancedMesh) {
    const c = new THREE.Color();
    slopes.forEach((_, i) => {
      c.setHSL(i % 5 === 0 ? 0.06 : 0.02, 0.45, 0.32 + (i % 3) * 0.05);
      tileMesh.setColorAt(i, c);
    });
    if (tileMesh.instanceColor) tileMesh.instanceColor.needsUpdate = true;
    group.add(tileMesh);
  }
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), trimMat, eaves, { cast: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), trimMat, frames, { cast: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), stoneMat, sills, { receive: true }));
  group.add(instanced(new THREE.PlaneGeometry(1, 1), glassMat, glasses, { receive: true }));
  group.add(instanced(new THREE.PlaneGeometry(1, 1), warmMat, warmGlasses, { receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), woodMat, doors, { cast: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), trimMat, panels, { cast: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), trimMat, pillars, { cast: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), roofMat, canopies, { cast: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), sconceMat, sconces));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), garageMat, garages, { cast: true }));
  group.add(instanced(new THREE.PlaneGeometry(1, 1), garageDoorMat, garageDoors, { receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), fenceMat, fences, { cast: true, receive: true }));
  group.add(instanced(new THREE.IcosahedronGeometry(1, 1), bushMat, bushes, { cast: true }));
  /* realistic yard / backyard */
  /* no green lawn patch on/near roads; original sidewalk/road untouched */
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), patioMat, patios, { cast: true, receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), soilMat, beds, { receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), soilMat, soil, { receive: true }));
  const flowerMesh = instanced(new THREE.IcosahedronGeometry(1, 1), flowerMat, flowers, { cast: true });
  if (flowerMesh.isInstancedMesh) {
    const c = new THREE.Color();
    const petal = [0xe0556a, 0xffd24a, 0xd56ad8, 0xff8a3a, 0xffffff];
    flowers.forEach((_, i) => { c.setHex(petal[i % petal.length]); flowerMesh.setColorAt(i, c); });
    if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
    group.add(flowerMesh);
  }
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), shedMat, sheds, { cast: true, receive: true }));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), shedRoofMat, shedRoofs, { cast: true }));
  group.add(instanced(bladeGeo, bladeMat, grassBlades, { receive: true }));

  /* swap in real CC0 3D houses for a capped subset — same footprint/position */
  upgradeHousesWithModels(world, group, houseShells, renderer);
}

const HOUSE_MODEL_URLS = [
  './assets/houses/suburban-family-house.glb',
  './assets/houses/cottage-house.glb',
  './assets/houses/townhouse.glb',
  './assets/houses/brownstone-house.glb',
];
const MAX_MODEL_HOUSES = 48;

function upgradeHousesWithModels(world, group, houseShells, renderer) {
  if (!houseShells.length) return;
  const loader = new GLTFLoader();
  const ktx2 = new KTX2Loader().setTranscoderPath('./vendor/jsm/libs/basis/');
  if (renderer) ktx2.detectSupport(renderer);
  loader.setKTX2Loader(ktx2);
  Promise.all([
    Promise.all(HOUSE_MODEL_URLS.map((u) => loader.loadAsync(u).catch(() => null))),
    loadPhotorealPBR('clay_plaster', 3, 3),
    loadPhotorealPBR('clay_roof_tiles', 3, 3),
    loadPhotorealPBR('brick_wall_001', 3, 3),
  ]).then(([gltfs, plaster, roof, brick]) => {
      const models = gltfs.filter(Boolean).map((g) => g.scene).filter(Boolean);
      if (!models.length) return;
      let added = 0;
      const used = houseShells.filter((_, i) => i % 3 !== 2); // ~2/3 get a real model
      for (let k = 0; k < used.length && added < MAX_MODEL_HOUSES; k++) {
        const shell = used[k];
        const h = world.houses[houseShells.indexOf(shell)];
        if (!h) continue;
        const source = models[added % models.length];
        const clone = source.clone(true);
        const set = added % 4 === 2 ? brick : plaster;
        const tint = [0xd6ccba, 0xbdb4a4, 0xc9c2b4, 0xaeb8c0][added % 4];
        clone.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true; o.receiveShadow = true;
          /* discard flat/failed embedded textures; apply our real PBR */
          const s = /roof|top|tile/i.test(o.name) ? roof : set;
          o.material = new THREE.MeshStandardMaterial({
            map: s?.map || null,
            normalMap: s?.normalMap || null,
            roughnessMap: s?.roughnessMap || null,
            color: /roof|top|tile/i.test(o.name) ? 0xa8948a : tint,
            roughness: 0.86, metalness: 0.02,
          });
        });

        const box = new THREE.Box3().setFromObject(clone);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const scale = Math.min(
          h.w / Math.max(size.x, 0.01),
          h.h / Math.max(size.y, 0.01),
          h.d / Math.max(size.z, 0.01),
        );
        clone.scale.setScalar(scale);
        const fx = h.faceX ? h.side : 0;
        const fz = h.faceX ? 0 : h.side;
        const ry = h.faceX ? (h.side > 0 ? PI / 2 : -PI / 2) : (h.side > 0 ? 0 : PI);
        clone.rotation.y = ry;
        clone.position.set(
          h.x - center.x * scale,
          0.3 - box.min.y * scale,
          h.z - center.z * scale,
        );
        group.add(clone);
        shell.visible = false; // keep procedural extras (roof/fences/windows) only where no model
        added++;
      }
      if (group.userData.csmSetup) group.userData.csmSetup(group);
    })
    .catch(() => { /* procedural houses stay */ });
}

/* ---------- extra leafy tree layers + instanced sidewalk props ---------- */
function upgradeNature(world, group) {
  const leaves = [];
  const r = rng(606);
  for (const t of world.treePositions || []) {
    if (r() < 0.6) continue;
    for (let i = 0; i < 2; i++) {
      const a = r() * Math.PI * 2;
      const rad = r() * 2.4 * (t.s || 1);
      leaves.push(matrix(
        t.x + Math.cos(a) * rad,
        0.3 + (4.5 + r() * 2.5) * (t.s || 1),
        t.z + Math.sin(a) * rad,
        r() * 0.5, r() * 6.28, r() * 0.5,
        0.9 + r() * 0.7, 0.8 + r() * 0.7, 0.9 + r() * 0.7,
      ));
    }
  }
  /* realistic foliage: two-sided leaf CARDS scattered in the canopy, not one ball */
  const leafCard = new THREE.PlaneGeometry(0.18, 0.32);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, side: THREE.DoubleSide });
  const leafMesh = instanced(leafCard, leafMat, leaves, { cast: false });
  if (leafMesh.isInstancedMesh) {
    const c = new THREE.Color();
    leaves.forEach((_, i) => {
      c.setHSL(0.26 + r() * 0.08, 0.35 + r() * 0.2, 0.14 + r() * 0.14);
      leafMesh.setColorAt(i, c);
    });
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    group.add(leafMesh);
  }

  const bins = [], bollards = [];
  for (let i = 0; i < (world.lightSpots || []).length; i++) {
    const p = world.lightSpots[i];
    if (i % 3 === 0) bins.push(matrix(p.x - p.dx * 1.5, 0.3 + 0.45, p.z - p.dz * 1.5, 0, 0, 0, 0.3, 0.9, 0.3));
    if (i % 2 === 0) bollards.push(matrix(p.x - p.dx * 2.2, 0.3 + 0.45, p.z - p.dz * 2.2, 0, 0, 0, 0.14, 0.9, 0.14));
  }
  const propMat = new THREE.MeshStandardMaterial({ color: 0x1d2128, metalness: 0.5, roughness: 0.6 });
  group.add(instanced(new THREE.CylinderGeometry(1, 0.85, 1, 8), propMat, bins, { cast: true }));
  group.add(instanced(new THREE.CylinderGeometry(1, 1, 1, 8), propMat, bollards, { cast: true }));
}

/* ---------- ocean surrounding the city (visual only) ---------- */
function addSea(scene, world, group) {
  const hole = 760;
  const outer = 2600;

  const squareRing = (inner, outside) => {
    const shape = new THREE.Shape();
    shape.moveTo(-outside, -outside);
    shape.lineTo(outside, -outside);
    shape.lineTo(outside, outside);
    shape.lineTo(-outside, outside);
    shape.closePath();
    const h = new THREE.Path();
    h.moveTo(-inner, -inner);
    h.lineTo(-inner, inner);
    h.lineTo(inner, inner);
    h.lineTo(inner, -inner);
    h.closePath();
    shape.holes.push(h);
    const g = new THREE.ShapeGeometry(shape, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  };

  /* hide the original sphere balls; realistic foliage above replaces them */
  for (const o of world.details?.group?.children || []) {
    if (o.name === 'leaf' || o.name === 'leaf2' || o.name === 'bush-spheres') o.visible = false;
  }

  /* sandy shoreline between the city slab and the water */
  const sand = new THREE.Mesh(
    squareRing(hole, hole + 60),
    new THREE.MeshStandardMaterial({
      map: pbrSet(55, '#c2b495', 'plaster').map,
      color: 0xd6c6a4, roughness: 1, side: THREE.DoubleSide,
    }),
  );
  sand.position.y = 0.005;
  sand.receiveShadow = true;
  group.add(sand);

  const fog = scene.fog;
  const skyTint = new THREE.Color(world.preset.horizon).lerp(new THREE.Color(0x8fc4e8), 0.5);
  const sunDir = world.sun.position.clone().normalize();
  const uniforms = {
    uTime: { value: 0 },
    uDeep: { value: new THREE.Color(0x0a3348) },
    uSky: { value: skyTint },
    uSun: { value: sunDir },
    uShore: { value: hole },
    uFogColor: { value: fog ? fog.color.clone() : new THREE.Color(0xcfe6f7) },
    uFogDensity: { value: fog ? fog.density : 0.001 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: /* glsl */`
      uniform float uTime;
      varying vec3 vWorld;
      void main() {
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        float w = sin(wp.x * 0.02 + uTime * 0.7) * 0.55
                + sin(wp.z * 0.017 - uTime * 0.55) * 0.45
                + sin((wp.x + wp.z) * 0.035 + uTime * 1.1) * 0.22;
        wp.y += w;
        vWorld = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime, uShore, uFogDensity;
      uniform vec3 uDeep, uSky, uSun, uFogColor;
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        if (max(abs(p.x), abs(p.y)) < uShore - 1.0) discard;
        float t = uTime;
        float gx = cos(p.x * 0.045 + t * 0.9) * 0.26
                 + cos((p.x + p.y) * 0.09 + t * 1.6) * 0.13
                 + sin(p.y * 0.021 - t * 0.5) * 0.08;
        float gz = cos(p.y * 0.037 - t * 0.7) * 0.22
                 + cos((p.x + p.y) * 0.09 + t * 1.6) * 0.13
                 + sin(p.x * 0.018 + t * 0.4) * 0.08;
        vec3 n = normalize(vec3(gx, 1.0, gz));
        vec3 view = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, view), 0.0), 4.0);
        vec3 col = mix(uDeep, uSky, clamp(fres * 0.78, 0.0, 1.0));
        vec3 hv = normalize(normalize(uSun) + view);
        float spec = pow(max(dot(n, hv), 0.0), 170.0) * 2.4;
        col += vec3(1.0, 0.93, 0.78) * spec;
        float sparkle = pow(max(dot(n, hv), 0.0), 42.0)
                      * (0.5 + 0.5 * sin(p.x * 0.7 + p.y * 0.6 + t * 3.0)) * 0.4;
        col += vec3(0.82, 0.92, 1.0) * sparkle;
        /* shoreline foam */
        float edge = max(abs(p.x), abs(p.y));
        float foam = 1.0 - smoothstep(uShore, uShore + 30.0, edge);
        float pattern = 0.5 + 0.5 * sin(p.x * 0.33 + t * 1.5) * sin(p.y * 0.29 - t * 1.2);
        col = mix(col, vec3(0.88, 0.94, 0.96), foam * (0.3 + 0.4 * pattern));
        /* atmospheric depth */
        float dist = length(cameraPosition - vWorld);
        float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist * 1.5);
        col = mix(col, uFogColor, clamp(f, 0.0, 0.88));
        gl_FragColor = vec4(col, 0.97);
      }
    `,
  });
  const seaGeo = new THREE.PlaneGeometry(outer * 2, outer * 2, 160, 160);
  seaGeo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(seaGeo, mat);
  sea.position.y = -0.01;
  sea.renderOrder = 1;
  sea.frustumCulled = false;
  /* animation without touching the game loop */
  sea.onBeforeRender = () => { uniforms.uTime.value = performance.now() * 0.001; };
  group.add(sea);
}

/** Public entry point. Purely additive visuals — no gameplay data is modified. */
/* ---------- curved visual boulevard inside the plaza (no collider changes) ---------- */
function ribbonGeometry(curve, width, steps, y, uvScale = 8) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = curve.getPoint(t), tan = curve.getTangent(t);
    const nx = -tan.z, nz = tan.x;
    for (const s of [-1, 1]) {
      pos.push(p.x + nx * s * width / 2, y, p.z + nz * s * width / 2);
      uv.push((s + 1) / 2, t * uvScale);
    }
  }
  for (let i = 0; i < steps; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function addCurvedRoads(world, group) {
  if (!world.plazaCenter) return;
  const cx = world.plazaCenter.x, cz = world.plazaCenter.y;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(cx - 74, 0, cz + 52),
    new THREE.Vector3(cx - 34, 0, cz + 30),
    new THREE.Vector3(cx + 12, 0, cz + 6),
    new THREE.Vector3(cx + 52, 0, cz - 22),
    new THREE.Vector3(cx + 76, 0, cz - 50),
  ]);
  const roadMat = world.materials.roadMat.clone();
  roadMat.side = THREE.DoubleSide;
  roadMat.bumpMap = null;
  const road = new THREE.Mesh(ribbonGeometry(curve, 15, 90, 0.022, 10), roadMat);
  road.receiveShadow = true;
  group.add(road);

  /* dashed centre line following the curve */
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xd8d5c4, side: THREE.DoubleSide });
  const dashes = [];
  for (let i = 0; i < 46; i++) {
    const t = i / 46;
    const p = curve.getPoint(t), tan = curve.getTangent(t);
    const ry = Math.atan2(tan.x, tan.z);
    dashes.push(matrix(p.x, 0.032, p.z, 0, ry, 0, 0.18, 0.02, 2.4));
  }
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1), dashMat, dashes, {}));
}

/* replace ONLY the visual road surface with a real CC0 road tile model.
   The driveable grid, layout, curbs/colliders and physics are untouched. */
function applyRoadTexture(world) {
  /* road applied independently so one slow/failed facade texture can't block it */
  // Road is 22m wide, 1460m long. We want ~4m per texture repeat.
  // Across width: 22/4 = 5.5 repeats. Along length: 1460/4 = 365 repeats.
  loadPhotorealPBR('clean_asphalt', 5.5, 365).then((asphalt) => {
    const m = world.materials;
    if (!asphalt?.map || !m.roadMat) return;
    m.roadMat.map = asphalt.map;
    m.roadMat.normalMap = asphalt.normalMap;
    m.roadMat.roughnessMap = asphalt.roughnessMap;
    m.roadMat.bumpMap = null;
    /* defensive: road can never carry a green tint / green emissive / see-through */
    m.roadMat.color.setHex(0xffffff);
    if (m.roadMat.emissive) m.roadMat.emissive.setHex(0x000000);
    m.roadMat.emissiveIntensity = 0;
    m.roadMat.transparent = false;
    m.roadMat.opacity = 1;
    m.roadMat.roughness = 0.78;
    m.roadMat.metalness = 0.08;
    m.roadMat.envMapIntensity = 0.7;
    m.roadMat.normalScale = new THREE.Vector2(0.5, 0.5);
    m.roadMat.needsUpdate = true;
  }).catch(() => {});
}

function applyPhotorealSurfaces(world, group) {
  applyRoadTexture(world);
  Promise.all([
    loadPhotorealPBR('grass_ground', 140, 140),
    loadPhotorealPBR('concrete_pavement_02', 18, 18),
    loadPhotorealPBR('clay_plaster', 2, 2),
    loadPhotorealPBR('clay_roof_tiles', 3, 3),
    loadPhotorealPBR('brick_wall_001', 2, 2),
    loadPhotorealPBR('concrete_wall_008', 2, 2),
    loadPhotorealPBR('blue_plaster_weathered', 2, 2),
  ]).then(([grass, concrete, plaster, roof, brick, concreteWall, bluePlaster]) => {
    const m = world.materials;
    if (grass.map && m.groundMat) {
      m.groundMat.map = grass.map;
      m.groundMat.normalMap = grass.normalMap;
      m.groundMat.roughnessMap = grass.roughnessMap;
      m.groundMat.color.setHex(0xa8b49a);
      m.groundMat.needsUpdate = true;
    }
    if (concrete.map && m.sidewalkMat) {
      m.sidewalkMat.map = concrete.map;
      m.sidewalkMat.normalMap = concrete.normalMap;
      m.sidewalkMat.roughnessMap = concrete.roughnessMap;
      m.sidewalkMat.color.setHex(0xc8c7c1);
      m.sidewalkMat.needsUpdate = true;
    }
    /* 5 different real facade materials + tints — no more identical towers */
    const facadeSets = [plaster, brick, bluePlaster, concreteWall, plaster];
    const facadeTints = [0xd8cfc0, 0xc0a79b, 0x9fb2c2, 0xb8b9b4, 0xa8b6c4];
    if (m.facadeVariants) {
      m.facadeVariants.forEach((f, i) => {
        const set = facadeSets[i % facadeSets.length];
        if (!f || !set?.map) return;
        f.map = set.map;
        f.normalMap = set.normalMap;
        f.roughnessMap = set.roughnessMap;
        f.bumpMap = null;
        f.color.setHex(facadeTints[i % facadeTints.length]);
        f.needsUpdate = true;
      });
    }
    const houseRoof = group?.userData.houseRoofMat;
    if (roof.map && houseRoof) {
      houseRoof.map = roof.map;
      houseRoof.normalMap = roof.normalMap;
      houseRoof.roughnessMap = roof.roughnessMap;
      houseRoof.bumpMap = null;
      houseRoof.color.setHex(0xb9a49b);
      houseRoof.needsUpdate = true;
    }
  }).catch(() => { /* procedural fallback stays */ });
}

/* ---------- 3-cascade shadow maps (visual-only, synced from world sun) ----------
   Driven by scene.onBeforeRender — the game loop is never touched. */
export function setupAdvancedLighting(scene, world, camera, group, quality) {
  if (quality === 'low' || !camera || !world?.sun) return null;
  const sun = world.sun;
  const dir = new THREE.Vector3().copy(sun.target.position).sub(sun.position).normalize();
  if (dir.lengthSq() < 0.5) return null;
  let baseIntensity = sun.intensity || 2.6;

  const csm = new CSM({
    camera, parent: scene, cascades: quality === 'high' ? 2 : 1, maxFar: 320, mode: 'practical',
    shadowMapSize: 1024, shadowBias: -0.0004, lightDirection: dir,
    lightIntensity: baseIntensity, lightNear: 1, lightFar: 800, lightMargin: 60,
  });
  csm.fade = true;
  csm.lights.forEach((l) => {
    l.color.copy(sun.color);
    l.shadow.normalBias = 0.035;
  });
  sun.castShadow = false;
  sun.intensity = 0; /* CSM lights replace the single directional shadow */

  const seen = new Set();
  const setupMat = (m) => {
    if (!m || seen.has(m.uuid)) return;
    if (!m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial) return;
    seen.add(m.uuid);
    const orig = m.onBeforeCompile;
    csm.setupMaterial(m);
    const hook = m.onBeforeCompile;
    if (orig && orig !== THREE.Material.prototype.onBeforeCompile) {
      m.onBeforeCompile = function (shader, rendererRef) {
        orig.call(this, shader, rendererRef);
        hook.call(this, shader, rendererRef);
      };
    }
  };
  const casters = [];
  const tiny = /grass|leaf|blind|line|panel|sign|awning|glass|stripe|fog|mark/i;
  const register = (root) => root.traverse((o) => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    if (Array.isArray(o.material)) o.material.forEach(setupMat);
    else setupMat(o.material);
    if (!o.castShadow || tiny.test(o.name || '') || tiny.test(o.material?.name || '')) return;
    o.userData._csmCast = true;
    casters.push(o);
  });
  register(scene);
  group.userData.csmSetup = register; /* async CC0 loaders register their materials */

  const prev = scene.onBeforeRender;
  const v = new THREE.Vector3();
  let tick = 0;
  scene.onBeforeRender = function (rendererRef, sc, cam, target) {
    if (prev) prev.call(this, rendererRef, sc, cam, target);
    v.copy(sun.target.position).sub(sun.position);
    if (v.lengthSq() > 0.01) csm.lightDirection.copy(v.normalize());
    if (sun.intensity > 0) { baseIntensity = sun.intensity; sun.intensity = 0; }
    sun.castShadow = false; /* prevent duplicate single-cascade shadow pass */
    csm.lights.forEach((l) => { l.color.copy(sun.color); l.intensity = baseIntensity; });
    /* shadow budget: only casters near the camera, updated every frame */
    {
      const cx = cam.position.x, cz = cam.position.z;
      for (const o of casters) {
        const dx = o.position.x - cx, dz = o.position.z - cz;
        o.castShadow = (dx * dx + dz * dz) < 70 * 70;
      }
    }
    csm.update();
  };
  return csm;
}

export function applyVisualUpgrade(scene, world, renderer, quality) {
  const group = new THREE.Group();
  group.name = 'visual-upgrade';
  scene.add(group);
  upgradeRoads(world, group);
  /* GTA-style road realism: worn patches, puddles, tire marks, cracks */
  addRoadRealismExtras(world, group);
  /* Neon accents and roadside realism removed — they were adding green/yellow tints to roads */
  upgradeBuildings(world, group);
  /* real CC0 building props, additive only — no building data/collider edits */
  addCC0BuildingProps(world, group);
  /* real CC0 traffic light + road sign at existing intersections */
  addCC0TrafficProps(world, group);
  /* big mall + parking + CC0 cars, additive only */
  addCC0Mall(world, group);
  upgradeHouses(world, group, renderer);
  /* pure procedural trees + grass (no external models); original props stay */
  addProceduralTreesAndGrass(scene, world, group);
  addSea(scene, world, group);
  applyPhotorealSurfaces(world, group);
  /* FPS: merge static city boxes into a few draw calls (visual-only) */
  mergeStaticCityBoxes(scene, group);
  // Real road model removed — 2214 individual tiles caused severe lag.
  // Procedural road system (clean asphalt PBR + separate markings) is much faster.
  world.sun.color.setHex(0xfff0d4);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  return { group };
}

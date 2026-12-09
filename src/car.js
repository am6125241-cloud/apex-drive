import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { softCircleTexture, canvasTexture } from './utils.js';

const plateTex = canvasTexture(128, 64, (c, w, h) => {
  c.fillStyle = '#e8e6da';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#1a1c20';
  c.lineWidth = 5;
  c.strokeRect(3, 3, w - 6, h - 6);
  c.fillStyle = '#15171b';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '800 30px Bahnschrift, "Segoe UI", Arial, sans-serif';
  c.fillText('APEX', 64, 26);
  c.font = '700 18px Bahnschrift, "Segoe UI", Arial, sans-serif';
  c.fillText('88', 64, 48);
}, { anisotropy: 4 });

const tireBump = canvasTexture(128, 128, (c, w, h) => {
  c.fillStyle = '#808080';
  c.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 12) {
    c.fillStyle = '#2a2a2a';
    c.fillRect(0, y, w, 3);
    c.fillStyle = '#b4b4b4';
    c.fillRect(0, y + 6, w, 2);
  }
  for (let i = 0; i < 260; i++) {
    c.fillStyle = `rgba(0,0,0,${Math.random() * 0.18})`;
    c.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}, { anisotropy: 4 });

/* ============================================================
   CAR ROSTER
   ============================================================ */
export const CAR_CONFIGS = [
  {
    id: 'viper',
    name: 'VIPER GT',
    klass: 'HYPERCAR',
    style: 'super',
    color: 0xe01b3c,
    colorHex: '#ff2d55',
    rim: 0x141518,
    topSpeed: 302,
    maxSpeed: 83.9,
    accel: 15.5,
    brake: 36,
    grip: 8.2,
    steer: 1.72,
    stats: { speed: 97, accel: 94, grip: 86, drift: 58 },
    blurb: 'Mid-engine hypercar. Brutal acceleration, planted at high speed — perfect for highway runs and late-night city blasts.',
  },
  {
    id: 'phantom',
    name: 'PHANTOM RS',
    klass: 'ELECTRIC',
    style: 'ev',
    color: 0x2f8cff,
    colorHex: '#4da3ff',
    rim: 0x1b2028,
    topSpeed: 288,
    maxSpeed: 80,
    accel: 18.5,
    brake: 34,
    grip: 9.0,
    steer: 1.82,
    stats: { speed: 92, accel: 100, grip: 92, drift: 55 },
    blurb: 'Silent, instant torque. Dual-motor EV with razor-sharp throttle response and a light bar that owns the night.',
  },
  {
    id: 'titan',
    name: 'TITAN X',
    klass: 'OFF-ROAD SUV',
    style: 'suv',
    color: 0x16191f,
    colorHex: '#3a3f4a',
    rim: 0x6b6f78,
    topSpeed: 212,
    maxSpeed: 58.9,
    accel: 9.4,
    brake: 30,
    grip: 9.4,
    steer: 1.28,
    stats: { speed: 68, accel: 66, grip: 96, drift: 34 },
    blurb: 'Two-and-a-half tonnes of matte-black muscle. Slow to turn, impossible to upset — bulldoze through the city in comfort.',
  },
  {
    id: 'ronin',
    name: 'RONIN DK',
    klass: 'DRIFT SPEC',
    style: 'coupe',
    color: 0x7a3cff,
    colorHex: '#9b6bff',
    rim: 0xd6a94a,
    topSpeed: 252,
    maxSpeed: 70,
    accel: 12.4,
    brake: 31,
    grip: 5.3,
    steer: 2.05,
    stats: { speed: 80, accel: 82, grip: 62, drift: 100 },
    blurb: 'Purpose-built drift machine. Loose rear end, huge steering lock and gold wheels — hold the handbrake and paint the streets.',
  },
  {
    id: 'bandit',
    name: 'BANDIT V8',
    klass: 'MUSCLE',
    style: 'muscle',
    color: 0xff7a1a,
    colorHex: '#ff8a2a',
    rim: 0x2a2c31,
    topSpeed: 266,
    maxSpeed: 73.9,
    accel: 13.6,
    brake: 33,
    grip: 6.6,
    steer: 1.55,
    stats: { speed: 86, accel: 88, grip: 70, drift: 82 },
    blurb: 'Old-school V8 attitude. Long hood, fat rear tyres and a soundtrack that echoes off every building in Apex City.',
  },
];

const STYLES = {
  super: { L: 4.6, W: 2.02, bodyH: 0.5, wheelR: 0.37, cabinH: 0.4, cabinW: 0.8, cabinL: 0.4, cabinZ: -0.28, taper: [0.8, 0.66], wing: 1, splitter: 1 },
  ev: { L: 4.7, W: 2.0, bodyH: 0.5, wheelR: 0.38, cabinH: 0.44, cabinW: 0.82, cabinL: 0.5, cabinZ: -0.18, taper: [0.84, 0.72], wing: 0, splitter: 1, lightbar: 1 },
  suv: { L: 5.0, W: 2.2, bodyH: 0.78, wheelR: 0.5, cabinH: 0.64, cabinW: 0.86, cabinL: 0.56, cabinZ: -0.12, taper: [0.92, 0.86], wing: 0, splitter: 0, rack: 1 },
  coupe: { L: 4.35, W: 1.96, bodyH: 0.52, wheelR: 0.36, cabinH: 0.44, cabinW: 0.8, cabinL: 0.42, cabinZ: -0.2, taper: [0.82, 0.68], wing: 1, splitter: 1 },
  muscle: { L: 4.85, W: 2.06, bodyH: 0.55, wheelR: 0.4, cabinH: 0.42, cabinW: 0.8, cabinL: 0.4, cabinZ: -0.38, taper: [0.84, 0.72], wing: 0, splitter: 1, stripes: 1 },
};

const shadowTex = softCircleTexture(128, 'rgba(0,0,0,0.85)', 'rgba(0,0,0,0)');

/* ============================================================
   REAL 3D CAR (additive, visual only)
   The existing THREE.Group / physics / HUD are never touched.
   ============================================================ */
const LOCAL_CAR_URL = './assets/car.glb';
const PREFER_LOCAL_CAR = true; // ./assets/car.glb is bundled — no network needed
const CAR_URL = 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb';
// DRACO 1.5.6 decoders, copied locally from https://www.gstatic.com/draco/versioned/decoders/1.5.6/
const DRACO_DECODER_PATH = './assets/draco/';

let carGltfPromise = null;
let roomEnv = null;

/** Keeps the world's existing PMREM sky environment; adds a studio fallback only if none exists. */
export function setupCarEnvironment(scene, renderer) {
  if (scene.environment) return; // world.applyPreset already sets a PMREM procedural sky envMap
  if (!roomEnv) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    roomEnv = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    pmrem.dispose();
  }
  scene.environment = roomEnv;
}

async function resolveCarUrl() {
  if (PREFER_LOCAL_CAR) {
    try {
      const res = await fetch(LOCAL_CAR_URL, { method: 'HEAD' });
      if (res.ok) return LOCAL_CAR_URL;
    } catch (e) { /* local model optional */ }
  }
  return CAR_URL;
}

function loadCarGltf() {
  if (!carGltfPromise) {
    carGltfPromise = (async () => {
      const draco = new DRACOLoader();
      draco.setDecoderPath(DRACO_DECODER_PATH);
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);
      const url = await resolveCarUrl();
      return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
    })().catch((err) => {
      carGltfPromise = null; // allow a retry on the next car
      console.warn('[car] 3D model unavailable, keeping the procedural car.', err);
      throw err;
    });
  }
  return carGltfPromise;
}

function rounded(w, h, d, r, seg = 3) {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, Math.min(w, h, d) / 2 - 0.001));
}

function taperedBox(w, h, d, sx = 0.82, sz = 0.72) {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > 0) {
      pos.setX(i, pos.getX(i) * sx);
      pos.setZ(i, pos.getZ(i) * sz);
    }
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/* Sculpted lower body: a smooth side profile extruded across the width. */
function makeBodyGeo(L, W, bottom, top) {
  const s = new THREE.Shape();
  const nose = L * 0.5;
  const tail = -L * 0.5;
  s.moveTo(tail + 0.12, bottom + 0.03);
  s.lineTo(nose - 0.16, bottom + 0.03);
  s.quadraticCurveTo(nose - 0.02, bottom + 0.05, nose, bottom + 0.26);
  s.quadraticCurveTo(nose + 0.03, top - 0.18, nose - 0.32, top - 0.015);
  s.quadraticCurveTo(L * 0.33, top + 0.055, L * 0.19, top + 0.055);
  s.lineTo(-L * 0.27, top + 0.04);
  s.quadraticCurveTo(tail + 0.25, top + 0.02, tail + 0.07, top - 0.13);
  s.quadraticCurveTo(tail - 0.03, bottom + 0.32, tail + 0.14, bottom + 0.03);
  const depth = W * 0.93;
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.075,
    bevelSize: 0.075,
    bevelSegments: 3,
    curveSegments: 14,
    steps: 1,
  });
  g.rotateY(-Math.PI / 2);
  g.translate(depth / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

/* Sloped glasshouse: lofted cross-sections (windshield, roof, rear screen). */
function makeCabinGeo(L, W, top, roofY, cabinL, cabinZ) {
  const rings = [
    { z: cabinZ + cabinL * 0.55, yb: top - 0.04, yt: top + 0.14, w: W * 0.84 },
    { z: cabinZ + cabinL * 0.4, yb: top + 0.12, yt: roofY - 0.03, w: W * 0.74 },
    { z: cabinZ + cabinL * 0.16, yb: roofY - 0.16, yt: roofY, w: W * 0.7 },
    { z: cabinZ - cabinL * 0.3, yb: roofY - 0.16, yt: roofY, w: W * 0.7 },
    { z: cabinZ - cabinL * 0.52, yb: top + 0.13, yt: top + 0.2, w: W * 0.82 },
  ];
  const positions = [];
  const indices = [];
  for (const r of rings) {
    positions.push(
      -r.w / 2, r.yb, r.z,
      r.w / 2, r.yb, r.z,
      r.w / 2, r.yt, r.z,
      -r.w / 2, r.yt, r.z,
    );
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    indices.push(a, a + 1, b + 1, a, b + 1, b);
    indices.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
    indices.push(a + 2, a + 3, b + 3, a + 2, b + 3, b + 2);
    indices.push(a + 3, a, b, a + 3, b, b + 3);
  }
  const last = (rings.length - 1) * 4;
  indices.push(0, 2, 1, 0, 3, 2);
  indices.push(last, last + 1, last + 2, last, last + 2, last + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/* ============================================================
   ATTACH GLTF MODEL — additive only; physics keeps its original
   root Group, wheelR, spin axis and steering variables.
   ============================================================ */
async function attachRealCar(ctx) {
  try {
    const gltf = await loadCarGltf();
    if (ctx.root.userData.disposed) return;

    /* clone everything so disposing one car never frees another car's resources */
    const model = gltf.scene.clone(true);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry = o.geometry.clone();
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material?.clone?.();
      o.castShadow = true;
      o.receiveShadow = true;
    });

    /* GTA-style glossy paint / chrome / tinted glass */
    const body = model.getObjectByName('body');
    if (body) {
      body.material = new THREE.MeshPhysicalMaterial({
        color: cfgColor(ctx.cfg), metalness: 0.28, roughness: 0.28,
        clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.35,
      });
    }
    const detailMat = new THREE.MeshStandardMaterial({
      color: ctx.cfg.rim, metalness: 0.95, roughness: 0.22, envMapIntensity: 1.4,
    });
    for (const name of ['rim_fl', 'rim_fr', 'rim_rl', 'rim_rr', 'trim']) {
      const part = model.getObjectByName(name);
      if (part) part.material = detailMat;
    }
    const glass = model.getObjectByName('glass');
    if (glass) {
      glass.material = new THREE.MeshPhysicalMaterial({
        color: 0x101820, metalness: 0.25, roughness: 0.06,
        transmission: 0.82, transparent: true, opacity: 0.92,
        envMapIntensity: 1.3, side: THREE.DoubleSide,
      });
    }

    /* ---- collect the 4 wheel groups while the model is still DETACHED ----
       (world space == model local space here, so no parent transform can leak in) */
    const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
    const wheelNodes = [];
    model.traverse((o) => { if (wheelNames.includes(o.name)) wheelNodes.push(o); });
    const byName = {};
    for (const o of wheelNodes) byName[o.name] = o;

    /* Ferrari GLB faces +X; physics forward is +Z. Auto-detect and correct. */
    if (byName.wheel_fl && byName.wheel_fr && byName.wheel_rl && byName.wheel_rr) {
      const fl = byName.wheel_fl.getWorldPosition(new THREE.Vector3());
      const fr = byName.wheel_fr.getWorldPosition(new THREE.Vector3());
      const rl = byName.wheel_rl.getWorldPosition(new THREE.Vector3());
      const rr = byName.wheel_rr.getWorldPosition(new THREE.Vector3());
      const dir = fl.add(fr).multiplyScalar(0.5).sub(rl.add(rr).multiplyScalar(0.5));
      let correction = 0;
      if (Math.abs(dir.x) > Math.abs(dir.z)) correction = dir.x > 0 ? -Math.PI / 2 : Math.PI / 2;
      else if (dir.z < 0) correction = Math.PI;
      model.rotation.y = correction;
      model.updateMatrixWorld(true);
    }
    const localWheels = wheelNodes.map((o) => ({
      o,
      pos: o.getWorldPosition(new THREE.Vector3()),
      quat: o.getWorldQuaternion(new THREE.Quaternion()),
      scl: o.getWorldScale(new THREE.Vector3()),
    }));

    /* scale + align using LOCAL bbox (never the world/car-root transform) */
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    let scale = ctx.dimensions.L / Math.max(size.z, 0.001);
    if (size.x * scale > ctx.dimensions.W * 1.05) scale = ctx.dimensions.W / size.x;
    const style = STYLES[ctx.cfg.style] || STYLES.super;
    const heightScale = (ctx.dimensions.top + style.cabinH) / Math.max(size.y, 0.001);
    scale = Math.min(scale, heightScale * 1.06);
    model.scale.setScalar(scale);
    model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

    /* align the existing headlight SpotLights to the REAL GLTF lamp mesh.
       Computed while detached, so coordinates are car-local (no root leak). */
    let headlightAnchors = false;
    const lampMesh = model.getObjectByName('lights');
    if (lampMesh && ctx.api.spotLights?.length) {
      const lb = new THREE.Box3().setFromObject(lampMesh);
      const lc = lb.getCenter(new THREE.Vector3());
      const ls = lb.getSize(new THREE.Vector3());
      const spread = Math.max(ls.x * 0.32, 0.32);
      headlightAnchors = true;
      ctx.api.spotLights.forEach((l, i) => {
        const sx = lc.x + (i === 0 ? -spread : spread);
        l.position.set(sx, lc.y, lc.z + 0.04);
        l.target.position.set(sx, lc.y - 1.15, lc.z + 24);
        l.angle = 0.38;
        l.distance = 100;
        l.decay = 1.5;
      });
    }

    /* container lives INSIDE the original tilt group (body roll / pitch intact) */
    const container = new THREE.Group();
    container.name = 'real-car';
    container.add(model);
    ctx.tilt.add(container);

    /* wire the 4 GLTF wheel GROUPS into the SAME arrays Vehicle.syncModel drives */
    ctx.wheels.length = 0;
    ctx.frontPivots.length = 0;
    for (const w of localWheels) {
      const o = w.o;
      /* wheel centre in container space = local position * scale + model offset */
      const pivotPos = w.pos.clone().multiplyScalar(scale).add(model.position);
      o.parent.remove(o);
      o.position.set(0, 0, 0);
      o.quaternion.copy(w.quat);             // already includes the facing correction
      o.scale.copy(w.scl).multiplyScalar(scale);
      const spin = new THREE.Group();
      spin.add(o);
      const pivot = new THREE.Group();
      pivot.position.copy(pivotPos);
      pivot.add(spin);
      container.add(pivot);
      const front = o.name === 'wheel_fl' || o.name === 'wheel_fr';
      ctx.wheels.push({ pivot, spin, front });
      if (front) ctx.frontPivots.push(pivot);
    }

    /* steering wheel (real mesh if present, otherwise a small interior wheel) */
    let steeringWheel = model.getObjectByName('steering_wheel');
    if (!steeringWheel) {
      model.traverse((o) => {
        if (!steeringWheel && /steer/i.test(o.name)) steeringWheel = o;
      });
    }
    if (!steeringWheel) {
      steeringWheel = new THREE.Mesh(
        new THREE.TorusGeometry(0.15, 0.018, 8, 18),
        new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.55, metalness: 0.25 }),
      );
      steeringWheel.position.set(-0.22 * scale, 0.72 * scale, 0.48 * scale);
      steeringWheel.rotation.x = -0.38;
      steeringWheel.castShadow = true;
      container.add(steeringWheel);
    }
    /* Vehicle only writes frontPivots[i].rotation.y — this hook turns the steering wheel */
    const steerHook = {
      rotation: {
        get y() { return 0; },
        set y(v) { if (steeringWheel) steeringWheel.rotation.z = -v * 2.2; },
      },
    };
    ctx.frontPivots.push(steerHook);

    /* hide the primitive meshes only AFTER the real model is ready */
    for (const m of ctx.primitives) m.visible = false;

    /* ---- real lamp wiring (exact meshes, no interior glow) ----
       'lights'        -> front headlamps (z > 0)
       'leds'          -> front marker strip
       'lights_red'    -> rear tail lamps (z < 0)
       'brakes'        -> rear brake lamp
       'brake*', 'interior_light', 'steering_red_lights' are NEVER touched. */
    const headMeshes = [], markerMeshes = [], tailMeshes = [];
    model.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      if (o.name === 'lights') headMeshes.push(o);
      else if (o.name === 'leds') markerMeshes.push(o);
      else if (o.name === 'lights_red' || o.name === 'brakes') tailMeshes.push(o);
    });
    let lightsOn = ctx.getHeadlights();
    let brakeOn = false;
    const emissive = (mesh, hex, intensity) => {
      mesh.material.emissive = new THREE.Color(hex);
      mesh.material.emissiveIntensity = intensity;
      mesh.material.needsUpdate = true;
    };
    const applyLighting = () => {
      for (const m of headMeshes) emissive(m, lightsOn ? 0xfff1cc : 0x000000, lightsOn ? 3.2 : 0);
      for (const m of markerMeshes) emissive(m, lightsOn ? 0xff2a3a : 0x000000, lightsOn ? 0.9 : 0);
      for (const m of tailMeshes) {
        emissive(m, 0xff0a1e, brakeOn ? 6.0 : (lightsOn ? 0.85 : 0.12));
      }
    };
    const originalHead = ctx.api.setHeadlights;
    const originalBrake = ctx.api.setBrake;
    const driveSpots = (on) => {
      if (!headlightAnchors) return;
      for (const l of ctx.api.spotLights) l.intensity = on ? 420 : 0;
    };
    ctx.api.setHeadlights = (on) => {
      lightsOn = on;
      originalHead(on);   // restores base intensity; override it for the real lamps
      driveSpots(on);
      applyLighting();
    };
    ctx.api.setBrake = (on) => { brakeOn = on; originalBrake(on); applyLighting(); };
    driveSpots(lightsOn);
    applyLighting();
  } catch (e) { /* procedural car stays visible */ }
}

function cfgColor(cfg) {
  return new THREE.Color(cfg.color);
}

/* ============================================================
   BUILD CAR
   ============================================================ */
export function createCarModel(cfg) {
  const S = STYLES[cfg.style] || STYLES.super;
  const { L, W, wheelR, bodyH } = S;
  const bottom = wheelR * 0.45;
  const top = bottom + bodyH;
  const chassisY = bottom + bodyH / 2;
  const cabinY = top + S.cabinH / 2 - 0.03;
  const roofY = top + S.cabinH - 0.03;

  const root = new THREE.Group();
  const tilt = new THREE.Group();
  root.add(tilt);

  const paint = new THREE.MeshPhysicalMaterial({
    color: cfg.color,
    metalness: 0.62,
    roughness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.15,
  });
  const trim = new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.55, metalness: 0.45 });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x121419, roughness: 0.36, metalness: 0.55 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0a1018, metalness: 0.4, roughness: 0.16, envMapIntensity: 0.95,
    clearcoat: 1, clearcoatRoughness: 0.06,
    transparent: true, opacity: 0.8, depthWrite: true, side: THREE.DoubleSide,
  });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd7dce4, metalness: 1, roughness: 0.14 });
  const rimMat = new THREE.MeshStandardMaterial({ color: cfg.rim, metalness: 0.95, roughness: 0.22 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.92, metalness: 0.05, bumpMap: tireBump, bumpScale: 0.025 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 0.9, roughness: 0.34 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xd11a2a, metalness: 0.3, roughness: 0.4 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x171a20, roughness: 0.85, metalness: 0.05 });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xff9a2a, emissive: 0xff7a00, emissiveIntensity: 1.1, roughness: 0.35,
  });
  const reverseMat = new THREE.MeshStandardMaterial({
    color: 0xfff6e0, emissive: 0xfff0cc, emissiveIntensity: 1.1, roughness: 0.3,
  });
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.6, metalness: 0.1 });

  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff6df, emissive: 0xfff1cc, emissiveIntensity: 2.4, roughness: 0.2, metalness: 0.1,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff1b32, emissive: 0xff0a26, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.1,
  });
  const neonMat = new THREE.MeshStandardMaterial({
    color: 0x6ff9ff, emissive: 0x25f4d0, emissiveIntensity: 2.2, roughness: 0.3,
  });

  const meshes = [];
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    tilt.add(m);
    meshes.push(m);
    return m;
  };

  /* --- sculpted main body --- */
  add(makeBodyGeo(L, W, bottom, top), paint, 0, 0, 0);
  add(rounded(W * 0.9, 0.14, L * 0.88, 0.05), trim, 0, bottom + 0.04, 0);

  /* --- sloped glasshouse --- */
  const cabinL = L * S.cabinL;
  add(makeCabinGeo(L, W, top, roofY, cabinL, S.cabinZ), glass, 0, 0, 0);
  add(rounded(W * 0.7, 0.06, cabinL * 0.72, 0.03), paint, 0, roofY + 0.015, S.cabinZ - cabinL * 0.06);
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.05, 0.55, 0.07), paint, sx * W * 0.4, top + 0.26, S.cabinZ + cabinL * 0.36, -1.0);
    add(new THREE.BoxGeometry(0.05, 0.55, 0.07), paint, sx * W * 0.4, top + 0.24, S.cabinZ - cabinL * 0.42, 1.0);
    add(new THREE.BoxGeometry(0.05, S.cabinH * 0.92, 0.06), paint, sx * W * S.cabinW * 0.5, cabinY, S.cabinZ - cabinL * 0.02);
  }

  /* --- bumpers --- */
  add(rounded(W * 0.98, bodyH * 0.34, 0.34, 0.07), trim, 0, chassisY - bodyH * 0.18, L / 2 - 0.08);
  add(rounded(W * 0.94, bodyH * 0.32, 0.3, 0.07), trim, 0, chassisY - bodyH * 0.18, -L / 2 + 0.08);

  if (S.splitter) {
    add(new THREE.BoxGeometry(W * 1.0, 0.06, 0.5), trim, 0, bottom + 0.02, L / 2 - 0.26);
    add(new THREE.BoxGeometry(W * 0.92, 0.16, 0.34), trim, 0, bottom + 0.09, -L / 2 + 0.18);
  }

  /* --- lights --- */
  if (S.lightbar) {
    add(new THREE.BoxGeometry(W * 0.66, 0.055, 0.05), headMat, 0, chassisY + bodyH * 0.2, L / 2 - 0.01);
    add(new THREE.BoxGeometry(W * 0.7, 0.05, 0.05), tailMat, 0, chassisY + bodyH * 0.2, -L / 2 + 0.01);
  } else {
    add(new THREE.BoxGeometry(W * 0.2, 0.1, 0.05), headMat, -W * 0.31, chassisY + bodyH * 0.19, L / 2 - 0.01);
    add(new THREE.BoxGeometry(W * 0.2, 0.1, 0.05), headMat, W * 0.31, chassisY + bodyH * 0.19, L / 2 - 0.01);
    add(new THREE.BoxGeometry(W * 0.26, 0.09, 0.05), tailMat, -W * 0.3, chassisY + bodyH * 0.22, -L / 2 + 0.01);
    add(new THREE.BoxGeometry(W * 0.26, 0.09, 0.05), tailMat, W * 0.3, chassisY + bodyH * 0.22, -L / 2 + 0.01);
  }
  // third brake light
  add(new THREE.BoxGeometry(W * 0.3, 0.035, 0.04), tailMat, 0, roofY - 0.01, -L / 2 + 0.32);

  /* --- mirrors --- */
  for (const sx of [-1, 1]) {
    const my = top + S.cabinH * 0.38;
    const mz = S.cabinZ + L * S.cabinL * 0.36;
    add(new THREE.BoxGeometry(0.07, 0.035, 0.12), trim, sx * (W * 0.5 + 0.02), my, mz);
    add(rounded(0.16, 0.1, 0.22, 0.03), paint, sx * W * 0.52, my, mz);
    add(new THREE.PlaneGeometry(0.12, 0.075), chrome, sx * W * 0.52, my, mz - 0.115, 0, Math.PI, 0);
    add(new THREE.BoxGeometry(0.035, 0.035, 0.03), amberMat, sx * W * 0.52, my, mz - 0.12);
  }
  /* windshield wipers */
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(W * 0.3, 0.025, 0.025), trim, sx * W * 0.17, top + 0.08, S.cabinZ + L * S.cabinL * 0.45, 0, sx * 0.12);
    add(new THREE.BoxGeometry(0.02, 0.18, 0.02), trim, sx * W * 0.17, top + 0.16, S.cabinZ + L * S.cabinL * 0.47);
  }

  /* --- exhausts --- */
  const exGeo = new THREE.CylinderGeometry(0.065, 0.075, 0.22, 10);
  exGeo.rotateX(Math.PI / 2);
  add(exGeo, chrome, -W * 0.22, bottom + 0.12, -L / 2 - 0.02);
  add(exGeo, chrome, W * 0.22, bottom + 0.12, -L / 2 - 0.02);

  /* --- wing / rack / stripes --- */
  if (S.wing) {
    add(new THREE.BoxGeometry(0.07, 0.3, 0.26), trim, -W * 0.34, top + 0.16, -L / 2 + 0.34);
    add(new THREE.BoxGeometry(0.07, 0.3, 0.26), trim, W * 0.34, top + 0.16, -L / 2 + 0.34);
    add(rounded(W * 0.92, 0.055, 0.4, 0.02), cfg.style === 'coupe' ? trim : paint, 0, top + 0.32, -L / 2 + 0.34);
  }
  if (S.rack) {
    add(new THREE.BoxGeometry(0.07, 0.07, L * 0.56), trim, -W * 0.3, roofY + 0.04, -0.1);
    add(new THREE.BoxGeometry(0.07, 0.07, L * 0.56), trim, W * 0.3, roofY + 0.04, -0.1);
  }
  if (S.stripes) {
    add(new THREE.BoxGeometry(0.2, 0.012, L * 0.3), trim, -0.22, top + 0.055, L * 0.2);
    add(new THREE.BoxGeometry(0.2, 0.012, L * 0.3), trim, 0.22, top + 0.055, L * 0.2);
  }
  if (cfg.style === 'ev') {
    add(new THREE.BoxGeometry(W * 0.05, 0.04, L * 0.7), neonMat, -W * 0.505, bottom + 0.14, 0);
    add(new THREE.BoxGeometry(W * 0.05, 0.04, L * 0.7), neonMat, W * 0.505, bottom + 0.14, 0);
  }

  /* --- front grille, intakes, canards --- */
  const grilleW = cfg.style === 'ev' ? W * 0.4 : W * 0.5;
  const gz = L / 2 + 0.11;
  const gy = chassisY + bodyH * 0.02;
  add(new THREE.BoxGeometry(grilleW, bodyH * 0.18, 0.05), carbon, 0, gy, gz);
  if (cfg.style === 'ev') {
    add(new THREE.BoxGeometry(grilleW * 0.92, 0.022, 0.03), neonMat, 0, gy, gz + 0.035);
  } else {
    for (let i = -1; i <= 1; i++) {
      add(new THREE.BoxGeometry(grilleW * 0.92, 0.014, 0.03), chrome, 0, gy + i * 0.026, gz + 0.035);
    }
  }
  for (const sx of [-1, 1]) {
    add(rounded(W * 0.18, bodyH * 0.12, 0.05, 0.015), carbon, sx * W * 0.33, chassisY - bodyH * 0.3, gz);
  }
  if (S.splitter) {
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.2, 0.02, 0.34), carbon, sx * W * 0.47, bottom + 0.14, L / 2 - 0.3, 0, sx * 0.22);
    }
  }

  /* --- lighting detail --- */
  if (S.lightbar) {
    add(new THREE.BoxGeometry(W * 0.72, 0.1, 0.04), carbon, 0, chassisY + bodyH * 0.2, L / 2 - 0.04);
    add(new THREE.BoxGeometry(W * 0.76, 0.1, 0.04), carbon, 0, chassisY + bodyH * 0.2, -L / 2 + 0.04);
  } else {
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(W * 0.24, 0.14, 0.05), carbon, sx * W * 0.31, chassisY + bodyH * 0.19, L / 2 - 0.035);
      add(new THREE.BoxGeometry(W * 0.3, 0.13, 0.05), carbon, sx * W * 0.3, chassisY + bodyH * 0.22, -L / 2 + 0.035);
      add(new THREE.BoxGeometry(W * 0.16, 0.015, 0.03), headMat, sx * W * 0.31, chassisY + bodyH * 0.14, L / 2 + 0.012);
      const projector = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), headMat);
      projector.position.set(sx * W * 0.31, chassisY + bodyH * 0.19, L / 2 + 0.022);
      tilt.add(projector);
    }
  }
  if (cfg.style === 'ev' || cfg.style === 'super') {
    add(new THREE.BoxGeometry(W * 0.6, 0.022, 0.03), tailMat, 0, chassisY + bodyH * 0.2, -L / 2 + 0.022);
  }
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.08, 0.04, 0.03), amberMat, sx * W * 0.42, chassisY + bodyH * 0.1, L / 2 + 0.012);
    add(new THREE.BoxGeometry(0.1, 0.035, 0.03), reverseMat, sx * W * 0.16, chassisY - bodyH * 0.12, -L / 2 - 0.055);
  }

  /* --- side detailing --- */
  for (const sx of [-1, 1]) {
    add(rounded(0.12, 0.12, L * 0.52, 0.03), carbon, sx * W * 0.49, bottom + 0.12, 0);
    add(new THREE.BoxGeometry(0.02, 0.02, L * 0.4), chrome, sx * W * 0.505, bottom + 0.19, 0);
    for (const z of [-L * 0.06, L * 0.14]) {
      add(new THREE.BoxGeometry(0.012, bodyH * 0.62, 0.018), trim, sx * W * 0.503, chassisY + 0.02, z);
    }
    for (const z of [-L * 0.02, L * 0.2]) {
      add(new THREE.BoxGeometry(0.02, 0.035, 0.14), chrome, sx * W * 0.508, chassisY + bodyH * 0.16, z);
    }
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 10), trim, sx * W * 0.506, chassisY + bodyH * 0.2, -L * 0.2, 0, 0, Math.PI / 2);
  }
  if (cfg.style === 'super' || cfg.style === 'coupe') {
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.022, 0.12, 0.28), carbon, sx * W * 0.502, chassisY + bodyH * 0.05, L * 0.08);
      add(new THREE.BoxGeometry(0.024, 0.2, 0.46), carbon, sx * W * 0.502, chassisY + 0.02, -L * 0.12);
    }
  }

  /* --- license plates --- */
  const plateGeo = new THREE.PlaneGeometry(0.44, 0.15);
  const plateY = chassisY - bodyH * 0.25;
  add(new THREE.BoxGeometry(0.5, 0.2, 0.03), trim, 0, plateY, L / 2 + 0.095);
  add(plateGeo, plateMat, 0, plateY, L / 2 + 0.112);
  add(new THREE.BoxGeometry(0.5, 0.2, 0.03), trim, 0, plateY, -L / 2 - 0.095);
  add(plateGeo, plateMat, 0, plateY, -L / 2 - 0.112, 0, Math.PI, 0);
  add(new THREE.BoxGeometry(0.12, 0.03, 0.03), reverseMat, 0, plateY + 0.14, -L / 2 - 0.1);

  /* --- rear diffuser + fins --- */
  add(new THREE.BoxGeometry(W * 0.82, 0.1, 0.26), carbon, 0, bottom + 0.07, -L / 2 + 0.18);
  for (let i = -2; i <= 2; i++) {
    add(new THREE.BoxGeometry(0.03, 0.12, 0.3), trim, i * W * 0.14, bottom + 0.06, -L / 2 + 0.1);
  }

  /* --- wing plates, antenna, hood vents --- */
  if (S.wing) {
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.025, 0.2, 0.42), trim, sx * W * 0.46, top + 0.32, -L / 2 + 0.34);
    }
  }
  add(new THREE.BoxGeometry(0.06, 0.06, 0.2), trim, 0, roofY + 0.05, -L * 0.18);
  if (cfg.style === 'super' || cfg.style === 'muscle' || cfg.style === 'coupe') {
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.22, 0.015, 0.3), carbon, sx * W * 0.18, top + 0.06, L * 0.22);
      add(new THREE.BoxGeometry(0.18, 0.012, 0.26), trim, sx * W * 0.18, top + 0.07, L * 0.22);
    }
  }

  /* --- interior --- */
  const floorY = cabinY - S.cabinH * 0.45;
  add(new THREE.BoxGeometry(W * S.cabinW * 0.9, 0.05, L * S.cabinL * 0.9), seatMat, 0, floorY, S.cabinZ);
  add(new THREE.BoxGeometry(W * S.cabinW * 0.82, 0.12, 0.16), seatMat, 0, cabinY - 0.08, S.cabinZ + L * S.cabinL * 0.42);
  add(new THREE.BoxGeometry(W * 0.08, 0.06, 0.2), trim, 0, cabinY - 0.1, S.cabinZ + L * S.cabinL * 0.2);
  for (const sx of [-1, 1]) {
    const seatX = sx * W * 0.2;
    const seatZ = S.cabinZ - L * S.cabinL * 0.12;
    add(new THREE.BoxGeometry(W * 0.18, 0.18, 0.22), seatMat, seatX, cabinY - 0.1, seatZ);
    add(new THREE.BoxGeometry(W * 0.16, 0.28, 0.08), seatMat, seatX, cabinY + 0.02, seatZ - L * S.cabinL * 0.12);
    add(new THREE.BoxGeometry(W * 0.12, 0.1, 0.06), seatMat, seatX, cabinY + 0.16, seatZ - L * S.cabinL * 0.12);
  }
  const steering = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.02, 6, 14), trim);
  steering.position.set(-W * 0.18, cabinY - 0.02, S.cabinZ + L * S.cabinL * 0.28);
  steering.rotation.x = -0.35;
  tilt.add(steering);
  meshes.push(steering);
  if (S.rack) {
    add(new THREE.BoxGeometry(W * 0.5, 0.22, 0.24), seatMat, 0, cabinY - 0.06, S.cabinZ - L * S.cabinL * 0.36);
  }

  /* --- badges + tow hook --- */
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 10), chrome, 0, chassisY - bodyH * 0.04, L / 2 + 0.13, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.045, 0.045, 0.022, 10), paint, 0, chassisY - bodyH * 0.04, L / 2 + 0.145, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 10), chrome, 0, chassisY + bodyH * 0.1, -L / 2 + 0.005, Math.PI / 2);
  add(new THREE.BoxGeometry(0.06, 0.06, 0.12), caliperMat, -W * 0.42, bottom + 0.16, L / 2 + 0.08);

  /* --- style extras --- */
  if (S.rack) {
    for (const z of [-L * 0.25, 0, L * 0.25]) {
      add(new THREE.BoxGeometry(W * 0.64, 0.04, 0.05), trim, 0, roofY + 0.075, z);
    }
    add(rounded(W * 0.5, 0.18, L * 0.28, 0.06), carbon, 0, roofY + 0.19, -0.1);
  }
  if (S.stripes) {
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.2, 0.012, L * 0.26), trim, sx * 0.22, roofY + 0.045, -L * 0.18);
      add(new THREE.BoxGeometry(0.2, 0.012, L * 0.16), trim, sx * 0.22, top + 0.055, -L * 0.32);
    }
  }

  /* --- wheels --- */
  const wheels = [];
  const frontPivots = [];
  const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.34, 26, 1);
  tireGeo.rotateZ(Math.PI / 2);
  const ringGeo = new THREE.TorusGeometry(wheelR * 0.55, 0.035, 6, 18);
  ringGeo.rotateY(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.05, wheelR * 0.9, 0.06);
  spokeGeo.translate(0, wheelR * 0.45, 0);
  const discGeo = new THREE.CylinderGeometry(wheelR * 0.48, wheelR * 0.48, 0.03, 16);
  discGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(wheelR * 0.16, wheelR * 0.16, 0.04, 10);
  hubGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.06, 0.16, 0.09);
  const archGeo = new THREE.SphereGeometry(wheelR + 0.12, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);

  const wx = W / 2 + 0.025;
  const wz = L * 0.31;
  for (const [sx, sz, front] of [[-1, 1, true], [1, 1, true], [-1, -1, false], [1, -1, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * wx, wheelR, sz * wz);
    const spin = new THREE.Group();
    pivot.add(spin);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    spin.add(tire);

    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = sx * 0.08;
    spin.add(disc);

    const ring = new THREE.Mesh(ringGeo, rimMat);
    ring.position.x = sx * 0.17;
    ring.castShadow = true;
    spin.add(ring);

    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.position.x = sx * 0.165;
      spoke.rotation.x = (i / 5) * Math.PI * 2;
      spoke.castShadow = true;
      spin.add(spoke);
    }
    const hub = new THREE.Mesh(hubGeo, chrome);
    hub.position.x = sx * 0.18;
    spin.add(hub);
    for (let b = 0; b < 5; b++) {
      const a = (b / 5) * Math.PI * 2;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.024, 6), chrome);
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(sx * 0.2, Math.cos(a) * wheelR * 0.11, Math.sin(a) * wheelR * 0.11);
      spin.add(bolt);
    }

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(sx * 0.085, wheelR * 0.32, 0);
    pivot.add(caliper);

    const arch = new THREE.Mesh(archGeo, paint);
    arch.scale.set(0.18, 1, 1);
    arch.position.set(sx * wx, wheelR, sz * wz);
    arch.castShadow = true;
    tilt.add(arch);

    tilt.add(pivot);
    wheels.push({ pivot, spin, front });
    if (front) frontPivots.push(pivot);
  }

  /* --- contact shadow --- */
  const shadowMat = new THREE.MeshBasicMaterial({
    map: softCircleTexture(256, 'rgba(0,0,0,0.92)', 'rgba(0,0,0,0)'),
    color: 0x000000, transparent: true, opacity: 0.72,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.7, L * 1.3), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.014;
  shadow.renderOrder = 2;
  root.add(shadow);

  /* --- headlights --- */
  const spotLights = [];
  for (const sx of [-1, 1]) {
    const light = new THREE.SpotLight(0xfff2d0, 0, 90, 0.46, 0.55, 1.5);
    light.position.set(sx * W * 0.31, chassisY + bodyH * 0.15, L / 2 - 0.1);
    light.target.position.set(sx * W * 0.31, -0.4, L / 2 + 26);
    light.castShadow = false;
    tilt.add(light);
    tilt.add(light.target);
    spotLights.push(light);
  }

  /* --- glow plane under car for showroom --- */
  const glowMat = new THREE.MeshBasicMaterial({
    color: cfg.color, transparent: true, opacity: 0.0, depthWrite: false,
    blending: THREE.AdditiveBlending, map: softCircleTexture(128, 'rgba(255,255,255,0.9)', 'rgba(255,255,255,0)'),
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.75, L * 1.35), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.03;
  glow.renderOrder = 3;
  root.add(glow);

  let headlightsOn = false;
  const api = {
    root, tilt, wheels, frontPivots, paint, tailMat, headMat, spotLights,
    glow, glowMat, dimensions: { L, W, wheelR, top },
    setHeadlights(on) {
      headlightsOn = on;
      for (const l of spotLights) l.intensity = on ? 260 : 0;
      headMat.emissiveIntensity = on ? 3.4 : 1.8;
    },
    setBrake(on) {
      tailMat.emissiveIntensity = on ? 5.4 : 1.6;
    },
    setShowroom(on) {
      glowMat.opacity = on ? 0.55 : 0;
      if (on) {
        headMat.emissiveIntensity = 1.5;
        tailMat.emissiveIntensity = 1.8;
      }
    },
  };

  /* additive: the real GLTF car is attached later; the proven procedural
     car (and all physics references) stay fully functional until then. */
  const primitives = [];
  tilt.traverse((o) => { if (o.isMesh) primitives.push(o); });
  attachRealCar({
    root, tilt, cfg, api,
    dimensions: api.dimensions,
    wheels, frontPivots, primitives,
    getHeadlights: () => headlightsOn,
  });

  return api;
}

export function disposeObject(obj) {
  obj.userData.disposed = true;
  obj.traverse((o) => {
    if (o.isMesh) {
      o.geometry?.dispose?.();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.());
      else o.material?.dispose?.();
    }
  });
}

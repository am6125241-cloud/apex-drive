import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createCinematicPass } from './cinematicShader.js';

import { createWorld, WORLD } from './world.js';
import { applyVisualUpgrade, setupAdvancedLighting } from './visualUpgrade.js';
import { CAR_CONFIGS, createCarModel, disposeObject, setupCarEnvironment } from './car.js';
import { Vehicle } from './vehicle.js';
import { ChaseCamera } from './chaseCamera.js';
import { Effects } from './effects.js';
import { EngineAudio } from './audio.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { applyPremiumGraphics, upgradeCarPaint } from './premiumGraphics.js';

/* ============================================================
   BOOT
   ============================================================ */
const canvas = document.getElementById('scene');
const nextFrame = () => new Promise((r) => {
  let done = false;
  const finish = () => { if (!done) { done = true; r(); } };
  requestAnimationFrame(() => setTimeout(finish, 0));
  setTimeout(finish, 80);
});
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

let renderer, scene, camera, composer, bloomPass, ssaoPass;
let world, effects, audio, input, hud, chase;
let vehicle = null;
let premium = null;
let showcaseModel = null;
let showcaseLight = null;

let state = 'loading'; // loading | menu | driving | paused
let currentCarIndex = 0;
let quality = 'high';
let timeMode = 'sunset';
const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  || (navigator.maxTouchPoints > 1 && window.innerWidth < 1000);
if (isMobile || navigator.maxTouchPoints > 0) document.body.classList.add('touch');
let portraitAllowed = false;

function checkOrientation() {
  const overlay = document.getElementById('rotateOverlay');
  if (!overlay) return;
  const portrait = window.innerHeight > window.innerWidth;
  overlay.classList.toggle('hidden', !(isMobile && portrait && !portraitAllowed));
}

function tryLandscape() {
  if (!isMobile) return;
  try {
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  } catch (e) { /* ignore */ }
  try {
    if (screen.orientation?.lock) screen.orientation.lock('landscape').catch(() => {});
  } catch (e) { /* ignore */ }
}
let menuTime = 0;
let skidTimer = 0;
let driftScore = 0;
let totalDrift = 0;
let driftCombo = 1;
let driftTimer = 0;
const clock = new THREE.Clock();

/* ============================================================
   INIT
   ============================================================ */
async function boot() {
  try {
    const test = document.createElement('canvas');
    if (!test.getContext('webgl2')) {
      document.getElementById('webglError').classList.remove('hidden');
      document.getElementById('loading').classList.add('hidden');
      return;
    }

    try {
      const q = localStorage.getItem('apex-quality');
      if (q === 'low' || q === 'medium' || q === 'high') quality = q;
      else if (isMobile) quality = 'low';
      const t = localStorage.getItem('apex-time');
      if (t === 'day' || t === 'sunset' || t === 'night') timeMode = t;
    } catch (e) { /* ignore */ }

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 3500);
    camera.position.set(-72, 4, -71);

    renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, powerPreference: 'high-performance', stencil: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'high' ? 1.5 : quality === 'medium' ? 1.15 : 1));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    hud = new Hud({ mapBlocks: [], traffic: [], preset: { label: 'SUNSET' } });
    hud.setLoading(12, 'Generating city…');
    await nextFrame();

    world = createWorld(scene, renderer, quality);
    /* Visual-only pass: meshes/materials/lighting. never touches physics, input, HUD or loop. */
    applyVisualUpgrade(scene, world, renderer, quality);
    /* visual-only: 3-cascade shadows driven from the existing sun */
    window.__csm = setupAdvancedLighting(scene, world, camera, scene.getObjectByName('visual-upgrade'), quality);
    hud.world = world;
    hud.buildMapImage();

    hud.setLoading(52, 'Painting the skyline…');
    await nextFrame();

    effects = new Effects(scene, world);

    hud.setLoading(68, 'Spawning traffic…');
    await nextFrame();

    audio = new EngineAudio();
    input = new Input(canvas);
    input.onAction = onAction;

    hud.setLoading(80, 'Tuning engines…');
    await nextFrame();

    // showroom lighting
    showcaseLight = new THREE.Group();
    const spot = new THREE.SpotLight(0xfff2e2, 52, 42, 0.58, 0.8, 1.4);
    spot.position.set(-73, 12, -73);
    spot.target.position.set(-80, 0.6, -80);
    showcaseLight.add(spot, spot.target);
    const rim = new THREE.PointLight(0x25f4d0, 16, 20, 2);
    rim.position.set(-86, 2.4, -86);
    showcaseLight.add(rim);
    const rim2 = new THREE.PointLight(0xff2d6f, 13, 20, 2);
    rim2.position.set(-74, 2.0, -74);
    showcaseLight.add(rim2);
    scene.add(showcaseLight);

    createShowcase();

    initComposer();
    applyTime(timeMode, false);
    applyQuality(quality, false);
    /* visual only: PMREM studio fallback if the world has no envMap yet */
    setupCarEnvironment(scene, renderer);
         premium = applyPremiumGraphics({ scene, world, renderer, camera, composer, quality });

    hud.setLoading(94, 'Compiling shaders…');
    await nextFrame();
    renderer.compile(scene, camera);

    hud.setLoading(100, 'Ready');
    await delay(420);
    hud.hideLoading();
    hud.showMenu(true);
    state = 'menu';
    bindUI();
    checkOrientation();
    if (isMobile) document.addEventListener('pointerdown', () => tryLandscape(), { once: true });

    clock.start();
    animate();
  } catch (err) {
    console.error(err);
    const errEl = document.getElementById('webglError');
    errEl.classList.remove('hidden');
    errEl.querySelector('h2').textContent = 'Something went wrong';
    errEl.querySelector('p').textContent = String(err && err.message ? err.message : err);
    document.getElementById('loading').classList.add('hidden');
  }
}

function initComposer() {
  composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  /* SSAO: contact ambient occlusion — visual only, skipped on low quality */
  ssaoPass = new SSAOPass(scene, camera, window.innerWidth, window.innerHeight);
  ssaoPass.kernelRadius = 6;
  ssaoPass.minDistance = 0.001;
  ssaoPass.maxDistance = 0.08;
  ssaoPass.enabled = quality === 'high';
  composer.addPass(ssaoPass);
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    world.preset.bloom * 0.85, 0.45, 1.0
  );
  composer.addPass(bloomPass);
  /* cinematic grade — visual only, no effect on physics/HUD/game loop */
  composer.addPass(createCinematicPass());
  composer.addPass(new OutputPass());
}

/* ============================================================
   SHOWROOM
   ============================================================ */
function createShowcase() {
  if (showcaseModel) {
    scene.remove(showcaseModel.root);
    disposeObject(showcaseModel.root);
    showcaseModel = null;
  }
  const cfg = CAR_CONFIGS[currentCarIndex];
  showcaseModel = createCarModel(cfg);
  showcaseModel.root.position.set(-80, 0.47, -80);
  showcaseModel.root.rotation.y = 0.65;
  showcaseModel.setShowroom(true);
  showcaseModel.setHeadlights(false);
  showcaseModel.setBrake(false);
  scene.add(showcaseModel.root);
     upgradeCarPaint(showcaseModel);
  if (showcaseLight) showcaseLight.visible = true;
}

const _mDir = new THREE.Vector3();
const _mRight = new THREE.Vector3();
const _mTarget = new THREE.Vector3();

function menuCamera(dt) {
  menuTime += dt;
  const a = 0.65 + Math.sin(menuTime * 0.14) * 0.5 + input.camYaw;
  const r = 13.6;
  const px = -80 + Math.sin(a) * r;
  const pz = -80 + Math.cos(a) * r;
  const py = 2.95 + Math.sin(menuTime * 0.4) * 0.12 + input.camPitch * 2.4;
  camera.position.set(px, py, pz);

  _mDir.set(-80 - px, 1.0 - py, -80 - pz).normalize();
  _mRight.crossVectors(_mDir, THREE.Object3D.DEFAULT_UP).normalize();
  _mTarget.set(-80, -1.05, -80).addScaledVector(_mRight, -2.0);
  camera.lookAt(_mTarget);

  camera.fov = 40;
  camera.updateProjectionMatrix();
  if (showcaseModel) showcaseModel.root.rotation.y = 0.65 + Math.sin(menuTime * 0.3) * 0.15;
}

/* ============================================================
   START / STOP
   ============================================================ */
function startGame() {
  if (state !== 'menu') return;
  tryLandscape();
  checkOrientation();
  audio.init();
  audio.rev();

  if (showcaseModel) {
    scene.remove(showcaseModel.root);
    disposeObject(showcaseModel.root);
    showcaseModel = null;
  }
  if (showcaseLight) showcaseLight.visible = false;

  const cfg = CAR_CONFIGS[currentCarIndex];
  const model = createCarModel(cfg);
  model.setHeadlights(world.preset.headlights);
  scene.add(model.root);
     upgradeCarPaint(model);
  vehicle = new Vehicle(model, cfg, world);
  chase = new ChaseCamera(camera, world);
  chase.snap(vehicle);

  vehicle.onImpact = (strength, point, normal) => {
    audio.impact(strength);
    effects.emitImpact(point, normal, strength);
    chase.addShake(strength * 0.75);
    if (strength > 0.55) hud.showToast('IMPACT!', 900);
  };

  driftScore = 0;
  totalDrift = 0;
  driftCombo = 1;
  driftTimer = 0;
  skidTimer = 0;

  input.clear();
  input.resetCamera();
  hud.showMenu(false);
  hud.showPause(false);
  hud.showToast('GO!  W A S D drive  •  SHIFT nitro  •  SPACE drift', 3200);
  state = 'driving';
  if (bloomPass) bloomPass.strength = world.preset.bloom * 0.85;
  audio.setRunning(true);
}

function togglePause() {
  if (state === 'driving') {
    state = 'paused';
    vehicle.totalDrift = totalDrift + driftScore;
    hud.setPauseStats(vehicle);
    hud.showPause(true);
    audio.setRunning(false);
    input.clear();
  } else if (state === 'paused') {
    state = 'driving';
    hud.showPause(false);
    audio.setRunning(true);
    input.clear();
  }
}

function respawn() {
  if (!vehicle) return;
  vehicle.reset();
  chase.snap(vehicle);
  hud.showToast('RESPAWNED', 1200);
  if (state === 'paused') {
    state = 'driving';
    hud.showPause(false);
    audio.setRunning(true);
  }
}

function toMenu() {
  if (vehicle) {
    scene.remove(vehicle.model.root);
    disposeObject(vehicle.model.root);
    vehicle = null;
  }
  hud.showPause(false);
  hud.showMenu(true);
  hud.setPauseStats({ topSpeed: 0, distance: 0, totalDrift: 0 });
  state = 'menu';
  audio.setRunning(false);
  input.clear();
  input.resetCamera();
  driftScore = 0;
  driftTimer = 0;
  createShowcase();
  menuTime = 0;
}

/* ============================================================
   SETTINGS
   ============================================================ */
function applyTime(mode, toast = true) {
  if (!world) return;
  const p = world.applyPreset(mode);
  timeMode = mode;
  if (bloomPass) {
    bloomPass.strength = p.bloom * 0.85;
    bloomPass.enabled = quality !== 'low';
  }
  if (ssaoPass) ssaoPass.enabled = quality === 'high';
  renderer.toneMappingExposure = p.exposure;
     if (premium) premium.applyTime(mode);
  if (vehicle) vehicle.model.setHeadlights(p.headlights);
  if (showcaseModel) showcaseModel.setHeadlights(false);

  document.querySelectorAll('#timeBtns button').forEach((b) => {
    b.classList.toggle('active', b.dataset.t === mode);
  });
  const btnTime = document.getElementById('btnTime');
  if (btnTime) btnTime.textContent = mode === 'day' ? '☀' : mode === 'night' ? '☾' : '◐';

  try { localStorage.setItem('apex-time', mode); } catch (e) { /* ignore */ }
  if (toast) hud.showToast('TIME — ' + p.label, 1400);
}

function applyQuality(q, toast = true) {
  quality = q;
  const pr = q === 'high' ? Math.min(window.devicePixelRatio, 1.5)
    : q === 'medium' ? Math.min(window.devicePixelRatio, 1.15) : 1;
  renderer.setPixelRatio(pr);
  composer?.setPixelRatio(pr);
  composer?.setSize(window.innerWidth, window.innerHeight);
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (bloomPass) bloomPass.enabled = q !== 'low';
  if (ssaoPass) ssaoPass.enabled = q === 'high';
  world?.setQuality(q);
  document.querySelectorAll('#qualityBtns button').forEach((b) => {
    b.classList.toggle('active', b.dataset.q === q);
  });
  try { localStorage.setItem('apex-quality', q); } catch (e) { /* ignore */ }
  if (toast) hud.showToast('GRAPHICS — ' + q.toUpperCase(), 1400);
}

/* ============================================================
   ACTIONS
   ============================================================ */
function onAction(action) {
  if (action === 'pause') {
    if (state === 'driving' || state === 'paused') togglePause();
  } else if (action === 'camera') {
    if (state === 'driving') {
      const name = chase.next();
      hud.showToast('CAMERA — ' + name, 1000);
    }
  } else if (action === 'time') {
    const order = ['sunset', 'night', 'day'];
    const idx = order.indexOf(timeMode);
    applyTime(order[(idx + 1) % order.length]);
  } else if (action === 'reset') {
    if (state === 'driving' || state === 'paused') respawn();
  } else if (action === 'mute') {
    toggleMute();
  } else if (action === 'steermode') {
    input?.toggleSteerMode();
    hud.showToast('STEERING — ' + (input?.steerMode === 'wheel' ? 'WHEEL' : 'PAD'), 1000);
  }
}

function toggleMute() {
  if (!audio) return;
  audio.init();
  audio.setMuted(!audio.muted);
  const b = document.getElementById('btnMute');
  b.classList.toggle('off', audio.muted);
  b.textContent = audio.muted ? '🔇' : '♪';
  hud.showToast(audio.muted ? 'SOUND OFF' : 'SOUND ON', 900);
}

function bindUI() {
  document.getElementById('startBtn').addEventListener('click', startGame);
  document.getElementById('rotateContinue')?.addEventListener('click', () => {
    portraitAllowed = true;
    checkOrientation();
  });

  document.querySelectorAll('#qualityBtns button').forEach((b) => {
    b.addEventListener('click', () => applyQuality(b.dataset.q));
  });
  document.querySelectorAll('#timeBtns button').forEach((b) => {
    b.addEventListener('click', () => applyTime(b.dataset.t));
  });

  hud.onSelect = (i) => {
    currentCarIndex = i;
    hud.setCar(i);
    createShowcase();
  };

  document.getElementById('resumeBtn').addEventListener('click', togglePause);
  document.getElementById('restartBtn').addEventListener('click', respawn);
  document.getElementById('menuBtn').addEventListener('click', toMenu);
  document.getElementById('btnPause').addEventListener('click', togglePause);
  document.getElementById('btnTime').addEventListener('click', () => onAction('time'));
  document.getElementById('btnCam').addEventListener('click', () => onAction('camera'));
  document.getElementById('btnMute').addEventListener('click', toggleMute);

  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(() => { onResize(); checkOrientation(); }, 250));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'driving') togglePause();
  });

  // reflect persisted settings in the menu
  document.querySelectorAll('#qualityBtns button').forEach((b) => {
    b.classList.toggle('active', b.dataset.q === quality);
  });
  document.querySelectorAll('#timeBtns button').forEach((b) => {
    b.classList.toggle('active', b.dataset.t === timeMode);
  });
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer?.setSize(w, h);
  checkOrientation();
}

/* ============================================================
   DRIVING EFFECTS
   ============================================================ */
function emitTireEffects(dt) {
  if (!vehicle) return;
  const v = vehicle;
  const speed = Math.abs(v.forwardSpeed);
  if (v.skid > 0.06 && speed > 3) {
    skidTimer -= dt;
    if (skidTimer <= 0) {
      skidTimer = 0.026;
      const h = v.heading;
      const fx = Math.sin(h), fz = Math.cos(h);
      const rx = -Math.cos(h), rz = Math.sin(h);
      const velAngle = Math.atan2(v.velocity.x, v.velocity.y);
      for (const side of [-1, 1]) {
        const wx = v.pos.x + rx * side * 0.88 - fx * 1.3;
        const wz = v.pos.y + rz * side * 0.88 - fz * 1.3;
        effects.emitSkid(wx, wz, velAngle, v.skid);
        if (Math.random() < 0.5) {
          effects.emitSmoke(
            wx, v.y + 0.28, wz,
            v.velocity.x * 0.08, 0.7 + Math.random(), v.velocity.y * 0.08,
            0.7 + v.skid * 1.2
          );
        }
      }
    }
  } else {
    skidTimer = 0;
  }
}

function updateDrift(dt) {
  if (!vehicle) return;
  const v = vehicle;
  if (v.drifting) {
    driftTimer = 1.4;
    driftCombo = Math.min(5, 1 + Math.abs(v.lateralSpeed) * 0.14 + Math.abs(v.steer) * 0.5);
    driftScore += v.skid * Math.abs(v.forwardSpeed) * dt * 2.4 * driftCombo;
  } else {
    driftTimer -= dt;
    if (driftTimer <= 0 && driftScore > 0) {
      totalDrift += driftScore;
      hud.showToast('DRIFT +' + Math.round(driftScore).toLocaleString('en-US'), 1500);
      driftScore = 0;
      driftCombo = 1;
    }
  }
}

/* ============================================================
   LOOP
   ============================================================ */
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (state === 'menu') {
    menuCamera(dt);
    if (showcaseModel) {
      showcaseModel.glowMat.opacity = 0.26 + Math.sin(menuTime * 2) * 0.05;
    }
    if (bloomPass) bloomPass.strength = world.preset.bloom * 0.42;
    world.update(dt, null, camera);
    effects.update(dt);
  } else if (state === 'driving') {
    const driveInput = input.state();
    vehicle.update(dt, driveInput);
    chase.update(dt, vehicle, input);
    world.update(dt, { x: vehicle.pos.x, z: vehicle.pos.y }, camera);
    emitTireEffects(dt);
    effects.update(dt);
    updateDrift(dt);
    hud.update(dt, { vehicle, driftScore, driftCombo });

    audio.update({
      speed: vehicle.speedKmh,
      maxSpeed: vehicle.cfg.maxSpeed,
      throttle: driveInput.throttle,
      skid: vehicle.skid,
      nitro: vehicle.nitroActive,
      onRoad: world.isOnRoad(vehicle.pos.x, vehicle.pos.y),
      running: true,
    });
  } else if (state === 'paused') {
    // frozen world, subtle showcase-style idle
    world.update(0, null, camera);
    effects.update(0);
  }

  composer.render();
}

/* debug handle (also handy for tinkering in the console) */
window.__apex = {
  get state() { return state; },
  get vehicle() { return vehicle; },
  get world() { return world; },
  get camera() { return camera; },
  get showcase() { return showcaseModel; },
  get hud() { return hud; },
  get renderer() { return renderer; },
  get composer() { return composer; },
  get bloom() { return bloomPass; },
  get ssao() { return ssaoPass; },
  startGame,
  toMenu,
  applyTime,
  applyQuality,
};

boot();

import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { WORLD } from './world.js';

/* ============================================================
   PREMIUM GRAPHICS — additive visual layer only.
   Never touches physics, HUD, colliders, game loop or traffic.
   ============================================================ */

function sharpenAll(scene, renderer) {
  const max = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  const seen = new Set();
  const keys = ['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap','bumpMap','alphaMap'];
  scene.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) for (const k of keys) {
      const t = m[k];
      if (!t || !t.isTexture || seen.has(t.uuid)) continue;
      seen.add(t.uuid);
      if (t.anisotropy < max) { t.anisotropy = max; t.needsUpdate = true; }
    }
  });
}

export function upgradeCarPaint(model) {
  const root = model && model.root ? model.root : model;
  if (!root || !root.traverse) return;
  root.traverse((o) => {
    if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
    const m = o.material;
    if (m.userData._premium) return;
    const name = ((o.name || '') + ' ' + (m.name || '')).toLowerCase();
    if (/glass|window|tyre|tire|rubber|plate|lamp|light|interior/.test(name)) return;
    if (m.isMeshPhysicalMaterial) {
      m.clearcoat = 1.0; m.clearcoatRoughness = 0.08;
      m.envMapIntensity = Math.max(m.envMapIntensity || 1, 1.4);
      m.userData._premium = true; m.needsUpdate = true; return;
    }
    if (!m.isMeshStandardMaterial) return;
    const p = new THREE.MeshPhysicalMaterial({
      color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
      map: m.map || null,
      metalness: 0.5, roughness: 0.3,
      clearcoat: 1.0, clearcoatRoughness: 0.08,
      envMapIntensity: 1.4,
      emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0),
      emissiveMap: m.emissiveMap || null,
      emissiveIntensity: m.emissiveIntensity ?? 1,
    });
    p.userData._premium = true;
    o.material = p;
  });
}

/* ============================================================
   GTA-STYLE ASPHALT — fully procedural, no asset files needed.
   Albedo + normal (real depth) + roughness (wet/dry variation).
   ============================================================ */
function heightToNormal(srcCtx, S, strength) {
  const src = srcCtx.getImageData(0, 0, S, S).data;
  const out = document.createElement('canvas'); out.width = out.height = S;
  const o = out.getContext('2d');
  const img = o.createImageData(S, S); const d = img.data;
  const gv = (x, y) => { x = (x + S) % S; y = (y + S) % S; return src[((y * S + x) * 4)] / 255; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const l = gv(x - 1, y), r = gv(x + 1, y), u = gv(x, y - 1), dn = gv(x, y + 1);
    let nx = (l - r) * strength, ny = (u - dn) * strength, nz = 1;
    const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    const i = (y * S + x) * 4;
    d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  o.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(out);
}

function makeAsphalt() {
  const S = 1024, R = Math.random;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const ac = mk(), hc = mk(), rc = mk();
  const a = ac.getContext('2d'), h = hc.getContext('2d'), r = rc.getContext('2d');

  /* base tones: dark GTA asphalt */
  const g = a.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#2b2d31'); g.addColorStop(1, '#232529');
  a.fillStyle = g; a.fillRect(0, 0, S, S);
  h.fillStyle = '#7d7d7d'; h.fillRect(0, 0, S, S);
  r.fillStyle = '#d2d2d2'; r.fillRect(0, 0, S, S); /* ~0.82 roughness */

  /* repaired asphalt patches (slightly different tone + seams) */
  for (let i = 0; i < 8; i++) {
    const w = 120 + R() * 320, hh = 120 + R() * 320;
    const x = 80 + R() * (S - 240), y = 80 + R() * (S - 240);
    const tone = R() < 0.5 ? 20 : -16;
    a.fillStyle = `rgb(${43 + tone},${45 + tone},${49 + tone})`;
    a.fillRect(x, y, w, hh);
    r.fillStyle = R() < 0.5 ? '#c4c4c4' : '#dcdcdc';
    r.fillRect(x, y, w, hh);
    a.strokeStyle = 'rgba(10,10,12,0.7)'; a.lineWidth = 2 + R() * 2;
    a.strokeRect(x, y, w, hh);
    h.fillStyle = 'rgba(90,90,90,0.5)'; h.fillRect(x, y, w, hh);
  }

  /* aggregate grain: thousands of tiny stones */
  for (let i = 0; i < 42000; i++) {
    const x = R() * S, y = R() * S, rad = 0.5 + R() * 1.4;
    const light = R() < 0.55;
    const v = light ? 150 + R() * 70 : 20 + R() * 40;
    a.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + R() * 0.35})`;
    a.beginPath(); a.arc(x, y, rad, 0, 6.283); a.fill();
    const hv = light ? 165 + R() * 60 : 60 + R() * 30;
    h.fillStyle = `rgba(${hv},${hv},${hv},0.5)`;
    h.beginPath(); h.arc(x, y, rad, 0, 6.283); h.fill();
  }

  /* shiny black tar repair lines (GTA signature) */
  for (let i = 0; i < 5; i++) {
    let x = 60 + R() * (S - 120), y = 40 + R() * 60;
    a.strokeStyle = 'rgba(14,14,16,0.9)'; a.lineWidth = 3 + R() * 4;
    r.strokeStyle = '#5a5a5a'; r.lineWidth = 5 + R() * 5; /* wet shiny */
    a.beginPath(); a.moveTo(x, y); r.beginPath(); r.moveTo(x, y);
    const steps = 10 + (R() * 8 | 0);
    for (let s = 0; s < steps; s++) {
      x += (R() - 0.5) * 80; y += (S - 80) / steps;
      a.lineTo(x, y); r.lineTo(x, y);
    }
    a.stroke(); r.stroke();
  }

  /* cracks: thin grooves */
  for (let i = 0; i < 14; i++) {
    let x = 70 + R() * (S - 140), y = 70 + R() * (S - 140);
    a.strokeStyle = 'rgba(8,8,10,0.75)'; a.lineWidth = 1 + R();
    h.strokeStyle = 'rgba(40,40,40,0.8)'; h.lineWidth = 1 + R();
    a.beginPath(); a.moveTo(x, y); h.beginPath(); h.moveTo(x, y);
    const steps = 6 + (R() * 6 | 0);
    for (let s = 0; s < steps; s++) {
      x += (R() - 0.5) * 60; y += (R() - 0.5) * 60;
      a.lineTo(x, y); h.lineTo(x, y);
    }
    a.stroke(); h.stroke();
  }

  /* oil stains: dark wet blobs */
  for (let i = 0; i < 6; i++) {
    const x = 120 + R() * (S - 240), y = 120 + R() * (S - 240), rad = 24 + R() * 70;
    const og = a.createRadialGradient(x, y, 0, x, y, rad);
    og.addColorStop(0, 'rgba(6,6,8,0.55)'); og.addColorStop(1, 'rgba(6,6,8,0)');
    a.fillStyle = og; a.beginPath(); a.arc(x, y, rad, 0, 6.283); a.fill();
    const rg = r.createRadialGradient(x, y, 0, x, y, rad);
    rg.addColorStop(0, 'rgba(70,70,70,0.8)'); rg.addColorStop(1, 'rgba(210,210,210,0)');
    r.fillStyle = rg; r.beginPath(); r.arc(x, y, rad, 0, 6.283); r.fill();
  }

  const map = new THREE.CanvasTexture(ac);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rc);
  const normalMap = heightToNormal(h, S, 2.4);
  for (const t of [map, roughnessMap, normalMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
  }
  return { map, normalMap, roughnessMap };
}

function applyGTARoad(world, renderer) {
  const m = world && world.materials ? world.materials.roadMat : null;
  if (!m) return;
  const tex = makeAsphalt();
  /* reuse existing tiling so the road tiles correctly along its length */
  let rx = WORLD.roadW / 4, ry = 365;
  if (m.map && m.map.repeat) { rx = m.map.repeat.x || rx; ry = m.map.repeat.y || ry; }
  for (const k of ['map', 'normalMap', 'roughnessMap']) {
    tex[k].repeat.set(rx, ry);
    tex[k].anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 16);
  }
  m.map = tex.map;
  m.normalMap = tex.normalMap;
  m.normalScale = new THREE.Vector2(0.75, 0.75);
  m.roughnessMap = tex.roughnessMap;
  m.bumpMap = null;
  m.color.setHex(0xffffff);
  if (m.emissive) m.emissive.setHex(0x000000);
  m.emissiveIntensity = 0;
  m.roughness = 1.0;      /* roughnessMap does the variation */
  m.metalness = 0.0;
  m.envMapIntensity = 0.6;
  m.transparent = false; m.opacity = 1;
  m.needsUpdate = true;
}

function makeCloudTex() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  for (let i = 0; i < 18; i++) {
    const px = S * (.15 + Math.random() * .7), py = S * (.2 + Math.random() * .6), r = S * (.08 + Math.random() * .18);
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,.52)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function addClouds(scene, count) {
  const mat = new THREE.MeshBasicMaterial({ map: makeCloudTex(), transparent: true, depthWrite: false, opacity: 0.74, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, count);
  mesh.name = 'premiumClouds'; mesh.frustumCulled = false; mesh.renderOrder = -5;
  const d = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, r = 700 + Math.random() * 1000;
    d.position.set(Math.cos(a) * r, 260 + Math.random() * 220, Math.sin(a) * r);
    d.rotation.set(-Math.PI / 2 + (Math.random() - .5) * .3, 0, Math.random() * Math.PI);
    const s = 260 + Math.random() * 480; d.scale.set(s, s * (.4 + Math.random() * .32), 1);
    d.updateMatrix(); mesh.setMatrixAt(i, d.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  let t = 0;
  mesh.onBeforeRender = () => { t += 0.0000016; mesh.rotation.y = t; };
  scene.add(mesh);
  return {
    mesh,
    setPreset(p) {
      if (!p) return;
      mat.color.setHex(p.cloudColor ?? 0xffffff);
      const op = 0.74 * (p.cloud ?? 0.6);
      mat.opacity = op; mesh.visible = op > 0.02;
    }
  };
}

const GodRayShader = {
  name: 'PremiumPass',
  uniforms: {
    tDiffuse:    { value: null },
    uSun:        { value: new THREE.Vector2(.5, .8) },
    uRays:       { value: 0.0 },
    uAberration: { value: 0.0016 },
    uSharpen:    { value: 0.22 },
    uTexel:      { value: new THREE.Vector2(1/1920, 1/1080) },
  },
  vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `
    uniform sampler2D tDiffuse;uniform vec2 uSun,uTexel;
    uniform float uRays,uAberration,uSharpen;varying vec2 vUv;
    void main(){
      vec2 d=vUv-.5;float ca=uAberration*dot(d,d)*4.;
      vec3 col;
      col.r=texture2D(tDiffuse,vUv+d*ca).r;
      col.g=texture2D(tDiffuse,vUv).g;
      col.b=texture2D(tDiffuse,vUv-d*ca).b;
      vec3 blur=(texture2D(tDiffuse,vUv+vec2(uTexel.x,0)).rgb
                +texture2D(tDiffuse,vUv-vec2(uTexel.x,0)).rgb
                +texture2D(tDiffuse,vUv+vec2(0,uTexel.y)).rgb
                +texture2D(tDiffuse,vUv-vec2(0,uTexel.y)).rgb)*.25;
      col+=(col-blur)*uSharpen;
      if(uRays>.001){
        vec2 step_=(uSun-vUv)/14.;vec2 p=vUv;float acc=0.,w=1.,ws=0.;
        for(int i=0;i<14;i++){p+=step_;
          float lum=dot(texture2D(tDiffuse,clamp(p,0.,1.)).rgb,vec3(.333));
          acc+=max(lum-.72,0.)*w;ws+=w;w*=.9;}
        acc/=max(ws,.0001);
        float fall=1.-smoothstep(0.,.95,length(uSun-vUv));
        col+=vec3(1.,.86,.64)*acc*uRays*fall*2.2;
      }
      gl_FragColor=vec4(max(col,0.),1.);
    }`,
};

export function applyPremiumGraphics({ scene, world, renderer, camera, composer, quality }) {
  const api = { pass: null, clouds: null, _sun: null };

  /* ---------- PERF ---------- */
  const pr = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.1 : 1.0);
  renderer.setPixelRatio(pr);
  if (composer) { composer.setPixelRatio(pr); composer.setSize(window.innerWidth, window.innerHeight); }
  if (composer && composer.passes) {
    for (const p of composer.passes) {
      const n = (p && p.constructor && p.constructor.name) || '';
      if (/SSAO/i.test(n)) p.enabled = false;
    }
  }

  sharpenAll(scene, renderer);

  if (world && world.sun && world.sun.isDirectionalLight) api._sun = world.sun;
  if (!api._sun) scene.traverse(o => { if (!api._sun && o.isDirectionalLight) api._sun = o; });

  if (api._sun && api._sun.shadow) {
    api._sun.shadow.bias = -0.00035;
    api._sun.shadow.normalBias = 0.028;
    if (api._sun.shadow.mapSize.x > 2048) {
      api._sun.shadow.mapSize.set(2048, 2048);
      if (api._sun.shadow.map) { api._sun.shadow.map.dispose(); api._sun.shadow.map = null; }
    }
  }

  /* ---------- GTA ROAD ---------- */
  try { applyGTARoad(world, renderer); } catch (e) { console.warn('road upgrade skipped', e); }

  if (quality !== 'low') api.clouds = addClouds(scene, quality === 'high' ? 22 : 14);

  if (composer && quality === 'high') {
    const pass = new ShaderPass(GodRayShader);
    pass.name = 'premiumPass'; api.pass = pass;
    const idx = Math.max(0, composer.passes.length - 1);
    if (composer.insertPass) composer.insertPass(pass, idx);
    else composer.addPass(pass);

    const _v3 = new THREE.Vector3(), _dir = new THREE.Vector3();
    const _orig = pass.render.bind(pass);
    pass.render = function (...args) {
      const u = pass.uniforms;
      u.uTexel.value.set(1 / renderer.domElement.width, 1 / renderer.domElement.height);
      const p = world && world.preset ? world.preset : null;
      const sd = p && p.sunDir ? p.sunDir : null;
      if (sd) {
        _dir.copy(sd).multiplyScalar(1200).add(camera.position);
        _v3.copy(_dir).project(camera);
        u.uSun.value.set(_v3.x * .5 + .5, _v3.y * .5 + .5);
        const on = _v3.z < 1 && Math.abs(_v3.x) < 1.6 && Math.abs(_v3.y) < 1.6;
        const night = (p.label || '').toUpperCase() === 'NIGHT';
        u.uRays.value = (on && !night) ? 0.3 : 0.0;
      } else { u.uRays.value = 0.0; }
      _orig(...args);
    };
  }

  api.applyTime = () => {
    const p = world && world.preset ? world.preset : null;
    if (api.clouds) api.clouds.setPreset(p);
  };
  api.applyTime();
  return api;
}

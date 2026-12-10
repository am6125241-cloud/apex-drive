import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { WORLD } from './world.js';

/* ============================================================
   ASSET PATH FIX — repo me files ROOT par hain (npc/, car.glb,
   houses/, textures/, draco/) par code "./assets/..." maangta hai,
   isliye REAL NPC human (camper.glb) load nahi hota aur blocky
   fallback dikhta hai. Ye har loader ki URL se "assets/" hata deta
   hai. Module import hote hi chalta hai — world banne se PEHLE —
   isliye NPC, houses aur draco sahi path se load ho jaate hain.
   ============================================================ */
try {
  THREE.DefaultLoadingManager.setURLModifier((url) => {
    if (typeof url !== 'string') return url;
    return url.replace(/(^|\.?\/)assets\//, '$1');
  });
} catch (e) { /* ignore */ }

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
   REAL NPC HUMANS — camper.glb ab sahi path se load hoga.
   Jab load ho jaye to uski body par soft PBR laga do taaki
   plastic na lage; chalne ki animation details.js sambhalta hai.
   Ye bas scene me ghoom ke skinned humans ko polish karta hai.
   ============================================================ */
function polishNPCs(scene) {
  scene.traverse((o) => {
    if (!o.isSkinnedMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m || m.userData._npc) continue;
      m.userData._npc = true;
      m.roughness = 0.82;
      m.metalness = 0.0;
      m.envMapIntensity = 0.8;
      m.needsUpdate = true;
    }
    o.castShadow = true;
    o.frustumCulled = true;
  });
}

/* ============================================================
   GTA-STYLE ASPHALT — medium-dark grey, real surface depth.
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

  const g = a.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#3a3c40'); g.addColorStop(0.5, '#313338'); g.addColorStop(1, '#383a3e');
  a.fillStyle = g; a.fillRect(0, 0, S, S);
  h.fillStyle = '#7d7d7d'; h.fillRect(0, 0, S, S);
  r.fillStyle = '#cfcfcf'; r.fillRect(0, 0, S, S);

  for (const lx of [S * 0.3, S * 0.7]) {
    const grd = a.createLinearGradient(lx - 70, 0, lx + 70, 0);
    grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(0.5, 'rgba(10,10,12,0.22)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    a.fillStyle = grd; a.fillRect(lx - 70, 0, 140, S);
    r.fillStyle = 'rgba(150,150,150,0.5)'; r.fillRect(lx - 55, 0, 110, S);
  }

  for (let i = 0; i < 7; i++) {
    const w = 150 + R() * 340, hh = 150 + R() * 340;
    const x = 70 + R() * (S - 260), y = 70 + R() * (S - 260);
    const tone = R() < 0.5 ? 16 : -14;
    a.fillStyle = `rgba(${55 + tone},${57 + tone},${62 + tone},0.5)`;
    a.fillRect(x, y, w, hh);
    a.strokeStyle = 'rgba(12,12,14,0.5)'; a.lineWidth = 2 + R() * 2;
    a.strokeRect(x, y, w, hh);
    h.fillStyle = 'rgba(95,95,95,0.4)'; h.fillRect(x, y, w, hh);
  }

  for (let i = 0; i < 34000; i++) {
    const x = R() * S, y = R() * S, rad = 0.5 + R() * 1.3;
    const light = R() < 0.5;
    const v = light ? 150 + R() * 70 : 30 + R() * 40;
    a.fillStyle = `rgba(${v},${v},${v + 3},${0.18 + R() * 0.3})`;
    a.beginPath(); a.arc(x, y, rad, 0, 6.283); a.fill();
    const hv = light ? 160 + R() * 55 : 65 + R() * 30;
    h.fillStyle = `rgba(${hv},${hv},${hv},0.45)`;
    h.beginPath(); h.arc(x, y, rad, 0, 6.283); h.fill();
  }

  for (let i = 0; i < 4; i++) {
    let x = 60 + R() * (S - 120), y = 40 + R() * 60;
    a.strokeStyle = 'rgba(16,16,18,0.75)'; a.lineWidth = 2 + R() * 3;
    r.strokeStyle = '#6a6a6a'; r.lineWidth = 4 + R() * 4;
    a.beginPath(); a.moveTo(x, y); r.beginPath(); r.moveTo(x, y);
    const steps = 10 + (R() * 6 | 0);
    for (let s = 0; s < steps; s++) { x += (R() - 0.5) * 70; y += (S - 80) / steps; a.lineTo(x, y); r.lineTo(x, y); }
    a.stroke(); r.stroke();
  }

  for (let i = 0; i < 10; i++) {
    let x = 70 + R() * (S - 140), y = 70 + R() * (S - 140);
    a.strokeStyle = 'rgba(10,10,12,0.6)'; a.lineWidth = 1 + R();
    h.strokeStyle = 'rgba(45,45,45,0.7)'; h.lineWidth = 1 + R();
    a.beginPath(); a.moveTo(x, y); h.beginPath(); h.moveTo(x, y);
    const steps = 6 + (R() * 5 | 0);
    for (let s = 0; s < steps; s++) { x += (R() - 0.5) * 55; y += (R() - 0.5) * 55; a.lineTo(x, y); h.lineTo(x, y); }
    a.stroke(); h.stroke();
  }

  const map = new THREE.CanvasTexture(ac);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rc);
  const normalMap = heightToNormal(h, S, 2.0);
  for (const t of [map, roughnessMap, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, normalMap, roughnessMap };
}

function applyGTARoad(world, renderer) {
  const m = world && world.materials ? world.materials.roadMat : null;
  if (!m) return;
  const tex = makeAsphalt();
  let rx = WORLD.roadW / 4, ry = 365;
  if (m.map && m.map.repeat && m.map.repeat.x) { rx = m.map.repeat.x; ry = m.map.repeat.y; }
  const maxA = Math.min(renderer.capabilities.getMaxAnisotropy(), 16);
  for (const k of ['map', 'normalMap', 'roughnessMap']) { tex[k].repeat.set(rx, ry); tex[k].anisotropy = maxA; }
  m.map = tex.map;
  m.normalMap = tex.normalMap;
  m.normalScale = new THREE.Vector2(0.6, 0.6);
  m.roughnessMap = tex.roughnessMap;
  m.bumpMap = null;
  m.color.setHex(0xffffff);
  if (m.emissive) m.emissive.setHex(0x000000);
  m.emissiveIntensity = 0;
  m.roughness = 1.0;
  m.metalness = 0.0;
  m.envMapIntensity = 0.5;
  m.transparent = false; m.opacity = 1;
  m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
  m.needsUpdate = true;
}

function deGreenGround(scene) {
  const _bb = new THREE.Box3(); const _sz = new THREE.Vector3();
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    const m = o.material;
    if (!m || Array.isArray(m) || !m.color) return;
    const c = m.color;
    const greenish = c.g > c.r * 1.08 && c.g > c.b * 1.08;
    if (!greenish) return;
    try { _bb.setFromObject(o); } catch (e) { return; }
    _bb.getSize(_sz);
    const area = _sz.x * _sz.z;
    if (area < 400 || _bb.min.y > 0.6) return;
    m.color.setHex(0x24262b);
    if (m.emissive) m.emissive.setHex(0x000000);
    m.needsUpdate = true;
    if (o.position.y > -0.05) o.position.y -= 0.06;
  });
}

function makeZebraTile() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  x.clearRect(0, 0, S, S);
  x.fillStyle = 'rgba(236,236,230,0.96)';
  x.fillRect(0, S * 0.08, S, S * 0.42);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function fixCrosswalks(scene, renderer) {
  const zebra = makeZebraTile();
  zebra.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  const seen = new Set();
  scene.traverse((o) => {
    if (!(o.isMesh || o.isInstancedMesh)) return;
    const m = o.material;
    if (!m || Array.isArray(m) || !m.map) return;
    if (m.transparent && m.polygonOffset && m.depthWrite === false && m.isMeshStandardMaterial) {
      if (seen.has(m.uuid)) return; seen.add(m.uuid);
      const z = zebra.clone();
      z.repeat.set(1, 7);
      z.needsUpdate = true;
      m.map = z;
      m.color.setHex(0xffffff);
      m.opacity = 0.92;
      m.roughness = 0.95;
      m.metalness = 0;
      m.needsUpdate = true;
    }
  });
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

  try { applyGTARoad(world, renderer); } catch (e) { console.warn('road skip', e); }
  try { deGreenGround(scene); } catch (e) { console.warn('green skip', e); }
  try { fixCrosswalks(scene, renderer); } catch (e) { console.warn('zebra skip', e); }

  /* real NPC humans thodi der baad load hote hain — polish repeat karo */
  const polishLoop = (n) => { try { polishNPCs(scene); } catch (e) {} if (n > 0) setTimeout(() => polishLoop(n - 1), 1500); };
  polishLoop(6);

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

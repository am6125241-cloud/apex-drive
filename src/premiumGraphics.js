import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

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

  /* ---------- PERF: ye teen cheezein lag khatam karti hain ---------- */
  /* 1) pixel ratio cap — retina/scaled laptop screens par sabse bada fix */
  const pr = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.1 : 1.0);
  renderer.setPixelRatio(pr);
  if (composer) {
    composer.setPixelRatio(pr);
    composer.setSize(window.innerWidth, window.innerHeight);
  }
  /* 2) SSAO bahut mehenga tha — band (shadows + bloom kaafi hain) */
  if (composer && composer.passes) {
    for (const p of composer.passes) {
      const n = (p && p.constructor && p.constructor.name) || '';
      if (/SSAO/i.test(n)) p.enabled = false;
    }
  }

  sharpenAll(scene, renderer);

  // find sun
  if (world && world.sun && world.sun.isDirectionalLight) api._sun = world.sun;
  if (!api._sun) scene.traverse(o => { if (!api._sun && o.isDirectionalLight) api._sun = o; });

  /* 3) shadow: 4K ki jagah 2048 — crisp bhi, tez bhi */
  if (api._sun && api._sun.shadow) {
    api._sun.shadow.bias = -0.00035;
    api._sun.shadow.normalBias = 0.028;
    if (api._sun.shadow.mapSize.x > 2048) {
      api._sun.shadow.mapSize.set(2048, 2048);
      if (api._sun.shadow.map) { api._sun.shadow.map.dispose(); api._sun.shadow.map = null; }
    }
  }

  /* ---------- ROAD: matte asphalt, shiny plastic look hataya ---------- */
  const rm = world && world.materials ? world.materials.roadMat : null;
  if (rm) {
    rm.roughness = 0.82;
    rm.metalness = 0.04;
    rm.envMapIntensity = 0.5;
    if (rm.color) rm.color.setHex(0xffffff);
    if (rm.emissive) rm.emissive.setHex(0x000000);
    rm.emissiveIntensity = 0;
    rm.needsUpdate = true;
  }

  // clouds — count kam kiya FPS ke liye
  if (quality !== 'low') api.clouds = addClouds(scene, quality === 'high' ? 22 : 14);

  // god rays / sharpen pass (high only, ab halka)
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

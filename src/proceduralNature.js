import * as THREE from 'three';

/* ============================================================
   PROCEDURAL NATURE — pure 3D trees + grass, no external models.
   Additive & visual-only: never touches colliders / physics / HUD.
   ============================================================ */
const PI = Math.PI;
const S = 512;
let _seed = 1;
const rnd = () => ((_seed = (_seed * 1664525 + 1013904223) >>> 0) / 4294967296);

function makeCanvas(w = S, h = S) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(canvas, srgb = false) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/* procedural bark: vertical grooves, warm brown/grey, micro noise */
function barkSet() {
  _seed = 1907;
  const albedo = makeCanvas(), ac = albedo.getContext('2d');
  const bump = makeCanvas(), bc = bump.getContext('2d');
  const rough = makeCanvas(), rc = rough.getContext('2d');
  ac.fillStyle = '#5a4334'; ac.fillRect(0, 0, S, S);
  bc.fillStyle = '#808080'; bc.fillRect(0, 0, S, S);
  rc.fillStyle = '#d8d8d8'; rc.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 7) {
    const shade = rnd();
    ac.fillStyle = `rgba(${30 + shade * 50},${22 + shade * 35},${16 + shade * 25},${0.25 + rnd() * 0.4})`;
    ac.fillRect(x, 0, 2 + rnd() * 3, S);
    bc.fillStyle = `rgba(${rnd() < 0.5 ? 40 : 200},${rnd() < 0.5 ? 40 : 200},${rnd() < 0.5 ? 40 : 200},0.55)`;
    bc.fillRect(x, 0, 2 + rnd() * 2, S);
    rc.fillStyle = `rgba(255,255,255,${rnd() * 0.1})`;
    rc.fillRect(x, 0, 1 + rnd() * 2, S);
  }
  for (let i = 0; i < 4000; i++) {
    const v = rnd() < 0.5 ? 0 : 255;
    ac.fillStyle = `rgba(${v},${v},${v},${rnd() * 0.05})`;
    ac.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  return { map: tex(albedo, true), bumpMap: tex(bump), roughnessMap: tex(rough) };
}

/* procedural leaf cluster: angled leaves w/ veins + natural variation + alpha */
function leafClusterTexture() {
  _seed = 4242;
  const c = makeCanvas(256, 256), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  const palette = ['#2f5a2a', '#3e6b30', '#4a7a3a', '#2c5226', '#5a8a3a', '#3a6b2e'];
  for (let i = 0; i < 110; i++) {
    const x = 20 + rnd() * 216, y = 20 + rnd() * 216;
    const w = 10 + rnd() * 16, h = 16 + rnd() * 26;
    const ang = rnd() * PI;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const col = palette[Math.floor(rnd() * palette.length)];
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.72 + rnd() * 0.28;
    ctx.beginPath();
    ctx.moveTo(0, -h / 2);
    ctx.quadraticCurveTo(w / 2, 0, 0, h / 2);
    ctx.quadraticCurveTo(-w / 2, 0, 0, -h / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,40,18,0.45)';
    ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(0, -h / 2); ctx.lineTo(0, h / 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  return tex(c, true);
}

function shadowTexture() {
  const c = makeCanvas(128, 128), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return tex(c);
}

/* tapered grass blade: wider base, narrow tip, slight curve; base at y=0 */
function grassBladeGeo() {
  const pos = [
    -0.013, 0, 0, 0.013, 0, 0, 0.005, 0.55, 0.045,
    -0.013, 0, 0, 0.005, 0.55, 0.045, -0.004, 0.55, 0.045,
    -0.004, 0.55, 0.045, 0.005, 0.55, 0.045, 0.0, 1.0, 0.11,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function treeTrunkGeo(h) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.06 * h * 0.05, h * 0.35, 0.04),
    new THREE.Vector3(-0.04, h * 0.72, -0.03),
    new THREE.Vector3(0.02, h, 0.02),
  ]);
  const g = new THREE.TubeGeometry(curve, 14, 0.34 * (h / 6), 9, false);
  g.scale(0.78, 1, 0.78);
  return g;
}

/* custom vertex wind sway via onBeforeCompile (no game-loop changes) */
function applyWind(material, strength = 1) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec2 instPos = instanceMatrix[3].xz;
        float phase = dot(instPos, vec2(0.035)) + uTime;
        float sway = sin(phase + uTime * 1.6) * 0.5 + sin(phase * 1.7 + uTime * 2.3) * 0.25;
        float anchor = clamp(transformed.y, 0.0, 1.0);
        transformed.x += sway * ${0.10 * strength} * pow(anchor, 1.4);
        transformed.z += sway * ${0.07 * strength} * pow(anchor, 1.4);
      `);
    material.userData.shader = shader;
  };
  material.needsUpdate = true;
}

function makeInstanced(geo, mat, matrices, { cast = true, receive = true } = {}) {
  if (!matrices.length) return new THREE.Object3D();
  const m = new THREE.InstancedMesh(geo, mat, matrices.length);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.frustumCulled = false;
  const d = new THREE.Object3D();
  matrices.forEach((mtx, i) => { d.matrixAutoUpdate = true; m.setMatrixAt(i, mtx); });
  m.instanceMatrix.needsUpdate = true;
  return m;
}

function matrix(x, y, z, rx, ry, rz, sx, sy, sz) {
  const d = new THREE.Object3D();
  d.position.set(x, y, z);
  d.rotation.set(rx, ry, rz);
  d.scale.set(sx, sy, sz);
  d.updateMatrix();
  return d.matrix.clone();
}

export function addProceduralTreesAndGrass(scene, world, group) {
  const targets = world.details?.group ? world.details.group : scene;

  /* hide original solid-sphere trees/bushes + old grass; keep trunks colliders */
  targets.traverse((o) => {
    if (o.name === 'leaf' || o.name === 'leaf2' || o.name === 'bush-spheres' ||
        o.name === 'grass-tufts' || o.name === 'leaf-cards' ||
        o.name === 'original-grass' || o.name === 'trunk') o.visible = false;
  });

  const bark = barkSet();
  const leafTex = leafClusterTexture();
  const shadowTex = shadowTexture();

  const trunkMat = new THREE.MeshStandardMaterial({
    map: bark.map, bumpMap: bark.bumpMap, roughnessMap: bark.roughnessMap,
    color: 0x8a6a4c, roughness: 0.95, metalness: 0.02,
  });
  const branchMat = trunkMat.clone();
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide,
    color: 0xffffff, roughness: 0.92, metalness: 0,
    transparent: false,
  });
  applyWind(leafMat, 1);
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.0,
  });
  applyWind(grassMat, 0.7);

  const trunks = [], branches = [], leaves = [], shadows = [], grassBlades = [];

  /* ---------- trees ---------- */
  for (const t of world.treePositions || []) {
    _seed = (Math.abs(t.x * 1000 + t.z) | 0) + 7;
    const s = (t.s || 1);
    const h = 5.2 * s + rnd() * 1.4;
    const px = t.x, pz = t.z;

    /* trunk geometry is built at height 6 -> scale y by h/6 to total height h */
    trunks.push(matrix(px, 0.3, pz, 0, rnd() * PI, 0, s, h / 6, s));

    /* secondary branches: inside trunk, outward, never above the crown */
    const nB = 3 + Math.floor(rnd() * 3);
    for (let b = 0; b < nB; b++) {
      const a = rnd() * PI * 2;
      const len = 0.7 + rnd() * 0.7;
      const by = 0.3 + h * (0.4 + rnd() * 0.22); // stay well below crown
      branches.push(matrix(
        px + Math.cos(a) * 0.25 * s, by, pz + Math.sin(a) * 0.25 * s,
        -0.12 + rnd() * 0.18, a, (rnd() - 0.5) * 0.2, s * 0.55, len * s, s * 0.55,
      ));
    }

    /* organic crown: dozens of angled leaf-cluster cards with gaps */
    const crownR = 2.1 * s, crownH = 2.2 * s, crownY = 0.3 + h - 0.5;
    const nLeaves = 12 + Math.floor(rnd() * 6);
    for (let i = 0; i < nLeaves; i++) {
      const a = rnd() * PI * 2;
      const rad = crownR * (0.25 + rnd() * 0.85);
      const y = crownY + (rnd() - 0.5) * crownH;
      const lx = px + Math.cos(a) * rad;
      const lz = pz + Math.sin(a) * rad;
      const tilt = (rnd() - 0.5) * 0.9;
      const lean = 0.4 + rnd() * 0.6;
      // two crossed cards per cluster for volume
      leaves.push(matrix(lx, y, lz, tilt, rnd() * PI, tilt * 0.4, 1.5 * s + rnd() * 0.5, 1.5 * s + rnd() * 0.5, 1));
      leaves.push(matrix(lx, y, lz, tilt + PI / 2, rnd() * PI + PI / 2, 0, 1.5 * s + rnd() * 0.5, 1.5 * s + rnd() * 0.5, 1));
      (void lean);
    }

    /* soft dark contact shadow under the tree */
    shadows.push(matrix(px, 0.325, pz, -PI / 2, 0, 0, crownR * 1.7, crownR * 1.7, 1));
  }

  /* ---------- grass blades on grassy ground/medians/yards ---------- */
  const grassTarget = 2200;
  for (let i = 0; i < grassTarget; i++) {
    // pick inside city, avoid roads + building footprints
    const x = (rnd() * 2 - 1) * 690;
    const z = (rnd() * 2 - 1) * 690;
    if (onRoad(x, z)) continue;
    if (world.isOnRoad && world.isOnRoad(x, z)) continue;
    const g = 0.6 + rnd() * 0.7;
    grassBlades.push(matrix(x, 0.3, z, 0, rnd() * PI, (rnd() - 0.5) * 0.25, g, g, g));
  }

  const bladeGeo = grassBladeGeo();
  const trunkMesh = makeInstanced(treeTrunkGeo(6), trunkMat, trunks);
  const branchMesh = makeInstanced(new THREE.CylinderGeometry(0.03, 0.1, 1, 6), branchMat, branches);
  const leafMesh = makeInstanced(new THREE.PlaneGeometry(1, 1), leafMat, leaves, { cast: false });
  const shadowMesh = makeInstanced(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    map: shadowTex, transparent: true, depthWrite: false, opacity: 0.85,
  }), shadows, { cast: false, receive: false });
  const grassMesh = makeInstanced(bladeGeo, grassMat, grassBlades, { cast: false, receive: true });

  /* per-instance grass color: deeper green base -> warmer tip variation */
  if (grassMesh.isInstancedMesh) {
    const col = new THREE.Color();
    for (let i = 0; i < grassBlades.length; i++) {
      col.setHSL(0.24 + rnd() * 0.06, 0.45 + rnd() * 0.2, 0.18 + rnd() * 0.12);
      grassMesh.setColorAt(i, col);
    }
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  }
  /* per-instance leaf color variation */
  if (leafMesh.isInstancedMesh) {
    const col = new THREE.Color();
    for (let i = 0; i < leaves.length; i++) {
      col.setHSL(0.25 + rnd() * 0.08, 0.4 + rnd() * 0.2, 0.3 + rnd() * 0.12);
      leafMesh.setColorAt(i, col);
    }
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
  }

  leafMesh.name = 'leaf-cards';
  grassMesh.name = 'grass-tufts';
  shadowMesh.name = 'nature-shadow';
  group.add(trunkMesh, branchMesh, leafMesh, shadowMesh, grassMesh);

  /* drive uTime for the wind shaders without touching the game loop */
  const animated = [leafMesh, grassMesh];
  for (const m of animated) {
    m.onBeforeRender = () => {
      const sh = m.material.userData.shader;
      if (sh) sh.uniforms.uTime.value = performance.now() * 0.001;
    };
  }
}

function onRoad(x, z) {
  const G = 160, roadW = 22;
  const kx = Math.round(x / G), kz = Math.round(z / G);
  const onRoadX = Math.abs(kx) <= 4 && Math.abs(x - kx * G) < roadW / 2 + 1;
  const onRoadZ = Math.abs(kz) <= 4 && Math.abs(z - kz * G) < roadW / 2 + 1;
  return onRoadX || onRoadZ;
}

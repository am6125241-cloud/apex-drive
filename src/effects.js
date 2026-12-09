import * as THREE from 'three';
import { makeCanvas, softCircleTexture } from './utils.js';

/* ============================================================
   SKID MARKS + SMOKE + SPARKS
   ============================================================ */
const MAX_SKIDS = 560;
const MAX_SMOKE = 320;
const MAX_SPARKS = 140;

function makeSkidTexture() {
  const c = makeCanvas(64, 256);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 256);
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.2, 'rgba(0,0,0,0.9)');
  g.addColorStop(0.5, 'rgba(0,0,0,1)');
  g.addColorStop(0.8, 'rgba(0,0,0,0.9)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  // streaks
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.15})`;
    const x = 8 + Math.random() * 48;
    ctx.fillRect(x, Math.random() * 256, 1 + Math.random() * 2, 20 + Math.random() * 70);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Effects {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.skidIndex = 0;
    this.smokeIndex = 0;
    this.sparkIndex = 0;

    /* ---------- skid marks ---------- */
    const skidGeo = new THREE.PlaneGeometry(0.42, 1.3);
    skidGeo.rotateX(-Math.PI / 2);
    this.skidAlpha = new Float32Array(MAX_SKIDS);
    const alphaAttr = new THREE.InstancedBufferAttribute(this.skidAlpha, 1);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);
    skidGeo.setAttribute('aAlpha', alphaAttr);

    this.skidMat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: makeSkidTexture() } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      vertexShader: /* glsl */`
        attribute float aAlpha;
        varying float vAlpha;
        varying vec2 vUv;
        void main() {
          vAlpha = aAlpha;
          vUv = uv;
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D uTex;
        varying float vAlpha;
        varying vec2 vUv;
        void main() {
          float a = texture2D(uTex, vUv).a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.015, 0.015, 0.018, a);
        }
      `,
    });

    this.skids = new THREE.InstancedMesh(skidGeo, this.skidMat, MAX_SKIDS);
    this.skids.frustumCulled = false;
    this.skids.renderOrder = 1;
    this.skids.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const d = new THREE.Object3D();
    d.scale.set(0, 0, 0);
    d.updateMatrix();
    for (let i = 0; i < MAX_SKIDS; i++) this.skids.setMatrixAt(i, d.matrix);
    scene.add(this.skids);

    /* ---------- smoke ---------- */
    this.smoke = [];
    const smokeGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(MAX_SMOKE * 3);
    this.smokeSizes = new Float32Array(MAX_SMOKE);
    this.smokeAlphas = new Float32Array(MAX_SMOKE);
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(this.smokeSizes, 1).setUsage(THREE.DynamicDrawUsage));
    smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.smokeAlphas, 1).setUsage(THREE.DynamicDrawUsage));

    this.smokeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: softCircleTexture(128, 'rgba(255,255,255,0.9)', 'rgba(255,255,255,0)') },
        uColor: { value: new THREE.Color(0xcdd2d8) },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */`
        attribute float aSize;
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (430.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D uTex;
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uTex, gl_PointCoord);
          float a = t.a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    this.smokePoints = new THREE.Points(smokeGeo, this.smokeMat);
    this.smokePoints.frustumCulled = false;
    this.smokePoints.renderOrder = 5;
    scene.add(this.smokePoints);
    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smoke.push({ life: 0, maxLife: 1, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, size: 1 });
    }

    /* ---------- sparks ---------- */
    this.sparks = [];
    const sparkGeo = new THREE.BufferGeometry();
    const spPos = new Float32Array(MAX_SPARKS * 3);
    this.sparkSizes = new Float32Array(MAX_SPARKS);
    this.sparkAlphas = new Float32Array(MAX_SPARKS);
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3).setUsage(THREE.DynamicDrawUsage));
    sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sparkSizes, 1).setUsage(THREE.DynamicDrawUsage));
    sparkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.sparkAlphas, 1).setUsage(THREE.DynamicDrawUsage));

    this.sparkMat = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: softCircleTexture(64, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)') },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute float aSize;
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (400.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D uTex;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uTex, gl_PointCoord);
          vec3 col = mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.95, 0.6), t.a);
          gl_FragColor = vec4(col, t.a * vAlpha);
        }
      `,
    });
    this.sparkPoints = new THREE.Points(sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.sparkPoints.renderOrder = 6;
    scene.add(this.sparkPoints);
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({ life: 0, maxLife: 1, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0 });
    }

    this._dummy = new THREE.Object3D();
  }

  emitSkid(x, z, heading, intensity = 1) {
    const y = this.world.getGroundHeight(x, z) + 0.012;
    const d = this._dummy;
    d.position.set(x, y, z);
    d.rotation.set(0, heading, 0);
    d.scale.set(0.8 + intensity * 0.5, 1, 0.85 + intensity * 0.6);
    d.updateMatrix();
    const i = this.skidIndex;
    this.skids.setMatrixAt(i, d.matrix);
    this.skids.instanceMatrix.needsUpdate = true;
    this.skidAlpha[i] = Math.min(0.85, 0.35 + intensity * 0.5);
    this.skids.geometry.attributes.aAlpha.needsUpdate = true;
    this.skidIndex = (i + 1) % MAX_SKIDS;
  }

  emitSmoke(x, y, z, vx = 0, vy = 1, vz = 0, size = 1) {
    const p = this.smoke[this.smokeIndex];
    this.smokeIndex = (this.smokeIndex + 1) % MAX_SMOKE;
    p.life = p.maxLife = 0.9 + Math.random() * 1.4;
    p.x = x + (Math.random() - 0.5) * 0.5;
    p.y = y;
    p.z = z + (Math.random() - 0.5) * 0.5;
    p.vx = vx + (Math.random() - 0.5) * 1.2;
    p.vy = vy + Math.random() * 0.7;
    p.vz = vz + (Math.random() - 0.5) * 1.2;
    p.size = size * (0.8 + Math.random() * 0.8);
  }

  emitImpact(point, normal, strength = 1) {
    const count = Math.floor(10 + strength * 22);
    for (let i = 0; i < count; i++) {
      const p = this.sparks[this.sparkIndex];
      this.sparkIndex = (this.sparkIndex + 1) % MAX_SPARKS;
      p.life = p.maxLife = 0.35 + Math.random() * 0.5;
      p.x = point.x;
      p.y = point.y;
      p.z = point.z;
      const sp = 3 + Math.random() * 9 * strength;
      p.vx = normal.x * sp * 0.6 + (Math.random() - 0.5) * sp;
      p.vy = Math.random() * sp * 0.9;
      p.vz = normal.z * sp * 0.6 + (Math.random() - 0.5) * sp;
    }
    for (let i = 0; i < 4; i++) {
      this.emitSmoke(point.x, point.y, point.z, normal.x * 2, 1.5, normal.z * 2, 0.8);
    }
  }

  update(dt) {
    /* skid fade */
    let any = false;
    for (let i = 0; i < MAX_SKIDS; i++) {
      if (this.skidAlpha[i] > 0.001) {
        this.skidAlpha[i] *= Math.exp(-0.055 * dt);
        any = true;
      }
    }
    if (any) this.skids.geometry.attributes.aAlpha.needsUpdate = true;

    /* smoke */
    const sPos = this.smokePoints.geometry.attributes.position.array;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = this.smoke[i];
      if (p.life > 0) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy += 0.55 * dt;
        p.vx *= 0.985;
        p.vz *= 0.985;
        const t = Math.max(0, p.life / p.maxLife);
        this.smokeAlphas[i] = t * t * 0.5;
        this.smokeSizes[i] = p.size * (1.2 + (1 - t) * 2.6);
        sPos[i * 3] = p.x;
        sPos[i * 3 + 1] = p.y;
        sPos[i * 3 + 2] = p.z;
      } else {
        this.smokeAlphas[i] = 0;
        sPos[i * 3 + 1] = -100;
      }
    }
    this.smokePoints.geometry.attributes.position.needsUpdate = true;
    this.smokePoints.geometry.attributes.aSize.needsUpdate = true;
    this.smokePoints.geometry.attributes.aAlpha.needsUpdate = true;

    /* sparks */
    const pPos = this.sparkPoints.geometry.attributes.position.array;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const p = this.sparks[i];
      if (p.life > 0) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy -= 14 * dt;
        p.vx *= 0.98;
        p.vz *= 0.98;
        const t = Math.max(0, p.life / p.maxLife);
        this.sparkAlphas[i] = t;
        this.sparkSizes[i] = 0.16 + (1 - t) * 0.1;
        pPos[i * 3] = p.x;
        pPos[i * 3 + 1] = p.y;
        pPos[i * 3 + 2] = p.z;
      } else {
        this.sparkAlphas[i] = 0;
        pPos[i * 3 + 1] = -100;
      }
    }
    this.sparkPoints.geometry.attributes.position.needsUpdate = true;
    this.sparkPoints.geometry.attributes.aSize.needsUpdate = true;
    this.sparkPoints.geometry.attributes.aAlpha.needsUpdate = true;
  }
}

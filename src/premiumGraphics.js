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
    o.material = p

import * as THREE from 'three';
import { clamp, damp } from './utils.js';

/* ============================================================
   ARCADE VEHICLE PHYSICS
   ============================================================ */
export class Vehicle {
  constructor(model, cfg, world) {
    this.model = model;
    this.cfg = cfg;
    this.world = world;

    this.pos = new THREE.Vector2(world.spawn.x, world.spawn.z);
    this.heading = world.spawn.heading;
    this.velocity = new THREE.Vector2(0, 0);

    this.steer = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.slip = 0;
    this.drifting = false;
    this.skid = 0;
    this.y = 0;
    this.wheelSpin = 0;
    this.distance = 0;
    this.topSpeed = 0;
    this.nitro = 100;
    this.nitroActive = false;
    this.impactCooldown = 0;
    this.lastAccel = 0;
    this.bodyRoll = 0;
    this.bodyPitch = 0;
    this.onImpact = null;
    this.onDrift = null;
    this.time = 0;

    this._f = new THREE.Vector2();
    this._r = new THREE.Vector2();
    this._tmp = new THREE.Vector2();

    this.reset();
  }

  reset() {
    this.pos.set(this.world.spawn.x, this.world.spawn.z);
    this.heading = this.world.spawn.heading;
    this.velocity.set(0, 0);
    this.steer = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.slip = 0;
    this.drifting = false;
    this.skid = 0;
    this.y = this.world.getGroundHeight(this.pos.x, this.pos.y);
    this.nitro = 100;
    this.nitroActive = false;
    this.impactCooldown = 0;
    this.bodyRoll = 0;
    this.bodyPitch = 0;
    this.syncModel(0);
  }

  syncModel(dt) {
    const m = this.model;
    m.root.position.set(this.pos.x, this.y, this.pos.y);
    m.root.rotation.y = this.heading;
    m.tilt.rotation.z = this.bodyRoll;
    m.tilt.rotation.x = this.bodyPitch;
    for (const w of m.wheels) {
      w.spin.rotation.x = this.wheelSpin;
    }
    for (const p of m.frontPivots) {
      p.rotation.y = this.steer * 0.42;
    }
  }

  update(dt, input) {
    this.time += dt;
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);

    const cfg = this.cfg;
    const onRoad = this.world.isOnRoad(this.pos.x, this.pos.y);

    /* --- nitro --- */
    const wantNitro = input.nitro && this.nitro > 1 && this.forwardSpeed > 2;
    this.nitroActive = wantNitro;
    if (wantNitro) {
      this.nitro = Math.max(0, this.nitro - 26 * dt);
    } else {
      this.nitro = Math.min(100, this.nitro + 9 * dt);
    }

    const maxV = cfg.maxSpeed * (this.nitroActive ? 1.24 : 1);
    const accel = cfg.accel * (this.nitroActive ? 1.55 : 1) * (onRoad ? 1 : 0.62);

    /* --- steering input --- */
    this.steer = damp(this.steer, input.steer, 10, dt);

    const f = this._f.set(Math.sin(this.heading), Math.cos(this.heading));
    const r = this._r.set(-Math.cos(this.heading), Math.sin(this.heading));

    let vf = this.velocity.x * f.x + this.velocity.y * f.y;
    let vr = this.velocity.x * r.x + this.velocity.y * r.y;

    /* --- engine / brakes --- */
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);

    if (throttle > 0.01) {
      const ratio = clamp(vf / maxV, 0, 1);
      const curve = 0.34 + 0.66 * (1 - ratio * ratio);
      vf += accel * throttle * curve * dt;
    }
    if (brake > 0.01) {
      if (vf > 0.4) {
        vf -= cfg.brake * brake * dt;
      } else {
        vf = Math.max(vf - accel * 0.55 * brake * dt, -cfg.maxSpeed * 0.33);
      }
    }
    if (throttle < 0.01 && brake < 0.01) {
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), (1.3 + Math.abs(vf) * 0.05) * dt);
    }
    // aero drag + rolling
    vf *= Math.exp(-0.018 * dt);
    if (!onRoad) vf *= Math.exp(-0.16 * dt);

    vf = clamp(vf, -cfg.maxSpeed * 0.34, maxV);

    /* --- lateral grip / drift --- */
    const hand = input.handbrake;
    let grip = cfg.grip * (onRoad ? 1 : 0.5);
    if (hand) grip *= 0.14;
    vr *= Math.exp(-grip * dt);

    /* --- yaw --- */
    const absV = Math.abs(vf);
    const speedF = clamp(absV / 7, 0, 1);
    const highDamp = 1 - clamp(absV / cfg.maxSpeed, 0, 1) * 0.42;
    const reverseSign = vf < -0.5 ? -1 : 1;
    const yawRate = this.steer * cfg.steer * speedF * highDamp * reverseSign * (hand ? 1.22 : 1);
    this.heading += yawRate * dt;
    this.heading = ((this.heading + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;

    // rotate velocity into the new heading (keeps momentum -> drift)
    const f2 = this._f.set(Math.sin(this.heading), Math.cos(this.heading));
    const r2 = this._r.set(-Math.cos(this.heading), Math.sin(this.heading));
    this.velocity.set(f2.x * vf + r2.x * vr, f2.y * vf + r2.y * vr);

    /* --- integrate --- */
    this.pos.x += this.velocity.x * dt;
    this.pos.y += this.velocity.y * dt;

    /* --- collisions --- */
    this.resolveCollisions(dt);

    /* --- state for HUD / effects --- */
    const f3x = Math.sin(this.heading), f3z = Math.cos(this.heading);
    const r3x = -Math.cos(this.heading), r3z = Math.sin(this.heading);
    this.forwardSpeed = this.velocity.x * f3x + this.velocity.y * f3z;
    this.lateralSpeed = this.velocity.x * r3x + this.velocity.y * r3z;
    this.slip = Math.abs(this.lateralSpeed);
    this.drifting = this.slip > 2.1 && Math.abs(this.forwardSpeed) > 4;
    this.skid = clamp((this.slip - 1.6) / 6, 0, 1);
    if (hand && Math.abs(this.forwardSpeed) > 3) this.skid = Math.max(this.skid, 0.55);
    if (throttle > 0.9 && Math.abs(this.forwardSpeed) < 2.5) this.skid = Math.max(this.skid, 0.35);

    this.distance += this.velocity.length() * dt;
    this.topSpeed = Math.max(this.topSpeed, Math.abs(this.forwardSpeed) * 3.6);

    /* --- ground height --- */
    const gh = this.world.getGroundHeight(this.pos.x, this.pos.y);
    this.y = damp(this.y, gh, 13, dt);

    /* --- wheel spin --- */
    this.wheelSpin += (this.forwardSpeed / this.model.dimensions.wheelR) * dt;

    /* --- body roll & pitch --- */
    const rollTarget = -this.steer * 0.055 * speedF - clamp(this.lateralSpeed * 0.004, -0.06, 0.06);
    const pitchTarget = brake > 0.1 && this.forwardSpeed > 1 ? 0.028 : (throttle > 0.1 ? -0.02 : 0);
    this.bodyRoll = damp(this.bodyRoll, rollTarget, 6, dt);
    this.bodyPitch = damp(this.bodyPitch, pitchTarget, 5, dt);

    /* --- brake lights --- */
    this.model.setBrake(brake > 0.1 || hand);

    this.syncModel(dt);
  }

  resolveCollisions(dt) {
    const px = this.pos.x;
    const pz = this.pos.y;
    const radius = 1.45;
    const colliders = this.world.colliders;

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (px + radius < c.minX || px - radius > c.maxX || pz + radius < c.minZ || pz - radius > c.maxZ) continue;

      const cx = clamp(px, c.minX, c.maxX);
      const cz = clamp(pz, c.minZ, c.maxZ);
      let dx = px - cx;
      let dz = pz - cz;
      let d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;

      let nx, nz, pen;
      if (d2 > 0.000001) {
        const d = Math.sqrt(d2);
        nx = dx / d;
        nz = dz / d;
        pen = radius - d;
      } else {
        const left = px - c.minX;
        const right = c.maxX - px;
        const top = pz - c.minZ;
        const bottom = c.maxZ - pz;
        const m = Math.min(left, right, top, bottom);
        if (m === left) { nx = -1; nz = 0; pen = radius + left; }
        else if (m === right) { nx = 1; nz = 0; pen = radius + right; }
        else if (m === top) { nx = 0; nz = -1; pen = radius + top; }
        else { nx = 0; nz = 1; pen = radius + bottom; }
      }

      this.pos.x += nx * pen;
      this.pos.y += nz * pen;

      const vn = this.velocity.x * nx + this.velocity.y * nz;
      if (vn < 0) {
        const strength = -vn;
        this.velocity.x -= 1.28 * vn * nx;
        this.velocity.y -= 1.28 * vn * nz;
        this.velocity.multiplyScalar(0.82);
        if (strength > 2.2 && this.impactCooldown <= 0) {
          this.impactCooldown = 0.4;
          const point = new THREE.Vector3(px + nx * radius, 0.8, pz + nz * radius);
          this.onImpact?.(clamp(strength / 24, 0.15, 1), point, new THREE.Vector3(nx, 0, nz));
        }
      }
    }

    /* --- traffic --- */
    for (let i = 0; i < this.world.traffic.length; i++) {
      const t = this.world.traffic[i];
      const dx = this.pos.x - t.x;
      const dz = this.pos.y - t.z;
      const d = Math.hypot(dx, dz);
      const minD = 3.0;
      if (d < minD && d > 0.001) {
        const nx = dx / d;
        const nz = dz / d;
        const pen = minD - d;
        this.pos.x += nx * pen;
        this.pos.y += nz * pen;
        const vn = this.velocity.x * nx + this.velocity.y * nz;
        if (vn < 0) {
          this.velocity.x -= 1.1 * vn * nx;
          this.velocity.y -= 1.1 * vn * nz;
          this.velocity.multiplyScalar(0.7);
          if (-vn > 4 && this.impactCooldown <= 0) {
            this.impactCooldown = 0.5;
            this.onImpact?.(clamp(-vn / 22, 0.2, 1), new THREE.Vector3((this.pos.x + t.x) / 2, 0.8, (this.pos.y + t.z) / 2), new THREE.Vector3(nx, 0, nz));
          }
        }
      }
    }

    /* --- world bounds --- */
    const lim = 698;
    if (this.pos.x > lim) { this.pos.x = lim; this.velocity.x = -Math.abs(this.velocity.x) * 0.3; }
    if (this.pos.x < -lim) { this.pos.x = -lim; this.velocity.x = Math.abs(this.velocity.x) * 0.3; }
    if (this.pos.y > lim) { this.pos.y = lim; this.velocity.y = -Math.abs(this.velocity.y) * 0.3; }
    if (this.pos.y < -lim) { this.pos.y = -lim; this.velocity.y = Math.abs(this.velocity.y) * 0.3; }
  }

  get speedKmh() { return Math.abs(this.forwardSpeed) * 3.6; }
  get gear() {
    if (this.forwardSpeed < -0.6) return 'R';
    if (Math.abs(this.forwardSpeed) < 0.6) return 'N';
    const s = this.speedKmh;
    if (s < 38) return '1';
    if (s < 75) return '2';
    if (s < 118) return '3';
    if (s < 168) return '4';
    if (s < 225) return '5';
    return '6';
  }
}

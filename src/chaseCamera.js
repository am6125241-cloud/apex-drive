import * as THREE from 'three';
import { damp } from './utils.js';

/* ============================================================
   CHASE / CINEMATIC / HOOD CAMERA
   ============================================================ */
export class ChaseCamera {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.mode = 0;
    this.modes = [
      { name: 'CHASE', dist: 7.5, height: 2.95, look: 4.8, fov: 58 },
      { name: 'CINEMATIC', dist: 12.5, height: 5.0, look: 8.2, fov: 54 },
      { name: 'HOOD', dist: 0, height: 0, look: 34, fov: 68 },
    ];
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.fov = 60;
    this.shake = 0;
    this._desired = new THREE.Vector3();
    this._target = new THREE.Vector3();
  }

  next() {
    this.mode = (this.mode + 1) % this.modes.length;
    return this.modes[this.mode].name;
  }

  addShake(amount) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  snap(vehicle) {
    const m = this.modes[this.mode];
    const yaw = vehicle.heading;
    this.pos.set(
      vehicle.pos.x - Math.sin(yaw) * m.dist,
      vehicle.y + m.height,
      vehicle.pos.y - Math.cos(yaw) * m.dist
    );
    this.look.set(
      vehicle.pos.x + Math.sin(yaw) * m.look,
      vehicle.y + 1.1,
      vehicle.pos.y + Math.cos(yaw) * m.look
    );
    this.fov = m.fov;
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  update(dt, vehicle, input) {
    if (dt <= 0) return;
    const v = vehicle;
    const m = this.modes[this.mode];
    const speedNorm = Math.min(1, Math.abs(v.forwardSpeed) / v.cfg.maxSpeed);

    // auto-recentre the orbit camera while driving
    if (!input.dragging && Math.abs(v.forwardSpeed) > 3) {
      input.camYaw = damp(input.camYaw, 0, 1.6, dt);
      input.camPitch = damp(input.camPitch, 0, 1.1, dt);
    }

    let targetFov;

    if (this.mode === 2) {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const top = v.model.dimensions.top;
      this.pos.set(v.pos.x + fx * 0.4, v.y + top + 0.12, v.pos.y + fz * 0.4);
      this.look.set(v.pos.x + fx * 42, v.y + top * 0.72, v.pos.y + fz * 42);
      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.look);
      targetFov = 68 + speedNorm * 9;
    } else {
      const yaw = v.heading + input.camYaw;
      const dist = m.dist + speedNorm * 1.5;
      const height = m.height + input.camPitch * 5.2 + speedNorm * 0.35;

      this._desired.set(
        v.pos.x - Math.sin(yaw) * dist,
        v.y + height,
        v.pos.y - Math.cos(yaw) * dist
      );

      this.pos.x = damp(this.pos.x, this._desired.x, 6.5, dt);
      this.pos.y = damp(this.pos.y, this._desired.y, 5.5, dt);
      this.pos.z = damp(this.pos.z, this._desired.z, 6.5, dt);

      const minY = this.world.getGroundHeight(this.pos.x, this.pos.z) + 1.1;
      if (this.pos.y < minY) this.pos.y = minY;

      this._target.set(
        v.pos.x + Math.sin(v.heading) * m.look,
        v.y + 1.15,
        v.pos.y + Math.cos(v.heading) * m.look
      );
      this.look.x = damp(this.look.x, this._target.x, 9, dt);
      this.look.y = damp(this.look.y, this._target.y, 7, dt);
      this.look.z = damp(this.look.z, this._target.z, 9, dt);

      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.look);
      targetFov = m.fov + speedNorm * 14 + (v.nitroActive ? 5 : 0);
    }

    this.fov = damp(this.camera.fov, targetFov, 4.5, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();

    if (this.shake > 0.003) {
      const s = this.shake * 0.35;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.camera.position.z += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-6.5 * dt);
    }
  }
}

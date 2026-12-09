/* ============================================================
   INPUT — keyboard, mouse orbit, touch
   ============================================================ */
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, hand: false, nitro: false, steerWheel: 0 };
    this.steerMode = 'pad';
    this._wheelDown = false;
    this.camYaw = 0;
    this.camPitch = 0;
    this.dragging = false;
    this.onAction = null;
    this._lastX = 0;
    this._lastY = 0;

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        const action = {
          KeyC: 'camera', KeyT: 'time', KeyR: 'reset',
          KeyM: 'mute', Escape: 'pause',
        }[e.code];
        if (action) this.onAction?.(action);
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touch = { left: false, right: false, gas: false, brake: false, hand: false, nitro: false, steerWheel: 0 };
    });

    // mouse / touch camera orbit
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      this.dragging = true;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      try { canvas.setPointerCapture?.(e.pointerId); } catch (err) { /* ignore */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this._lastX;
      const dy = e.clientY - this._lastY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      this.camYaw -= dx * 0.005;
      this.camPitch = Math.max(-0.5, Math.min(0.9, this.camPitch + dy * 0.004));
    });
    const endDrag = () => { this.dragging = false; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', endDrag);

    // touch buttons + mobile action buttons
    document.querySelectorAll('#touchControls [data-key], #touchControls [data-action]').forEach((btn) => {
      const key = btn.dataset.key;
      const action = btn.dataset.action;
      const set = (v) => {
        if (!key) return;
        if (key === 'gas') this.touch.gas = v;
        else if (key === 'brake') this.touch.brake = v;
        else if (key === 'hand') this.touch.hand = v;
        else if (key === 'nitro') this.touch.nitro = v;
        else this.touch[key] = v;
      };
      const down = (e) => {
        e.preventDefault();
        try { btn.setPointerCapture?.(e.pointerId); } catch (err) { /* ignore */ }
        btn._pid = e.pointerId;
        btn.classList.add('pressed');
        if (action) this.onAction?.(action);
        else set(true);
      };
      const up = (e) => {
        if (btn._pid !== undefined && e.pointerId !== btn._pid) return;
        e.preventDefault();
        btn._pid = undefined;
        btn.classList.remove('pressed');
        set(false);
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    /* analog steering wheel */
    const wheel = document.getElementById('steerWheel');
    if (wheel) {
      const ring = wheel.querySelector('.wheel-ring');
      const apply = (e) => {
        const r = wheel.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        let rel = Math.atan2(dy, dx) + Math.PI / 2;
        if (rel > Math.PI) rel -= Math.PI * 2;
        const v = Math.max(-1, Math.min(1, -rel / (Math.PI * 0.62)));
        this.touch.steerWheel = v;
        ring.style.setProperty('--steer', String(v));
      };
      wheel.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { wheel.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        this._wheelDown = true;
        wheel.classList.add('active');
        apply(e);
      });
      wheel.addEventListener('pointermove', (e) => {
        if (!this._wheelDown) return;
        e.preventDefault();
        apply(e);
      });
      const end = () => {
        this._wheelDown = false;
        this.touch.steerWheel = 0;
        ring.style.setProperty('--steer', '0');
        wheel.classList.remove('active');
      };
      wheel.addEventListener('pointerup', end);
      wheel.addEventListener('pointercancel', end);
      wheel.addEventListener('lostpointercapture', end);
    }
  }

  get steer() {
    if (this.steerMode === 'wheel') return this.touch.steerWheel;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touch.left;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touch.right;
    return (left ? 1 : 0) - (right ? 1 : 0);
  }

  toggleSteerMode() {
    this.steerMode = this.steerMode === 'wheel' ? 'pad' : 'wheel';
    this.touch.steerWheel = 0;
    this._wheelDown = false;
    document.getElementById('touchControls')?.classList.toggle('wheel-mode', this.steerMode === 'wheel');
    const btn = document.getElementById('steerModeBtn');
    if (btn) btn.textContent = this.steerMode === 'wheel' ? 'PAD' : 'WHEEL';
  }

  get throttle() {
    return (this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touch.gas) ? 1 : 0;
  }

  get brake() {
    return (this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touch.brake) ? 1 : 0;
  }

  get handbrake() {
    return this.keys.has('Space') || this.touch.hand;
  }

  get nitro() {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touch.nitro;
  }

  state() {
    return {
      steer: this.steer,
      throttle: this.throttle,
      brake: this.brake,
      handbrake: this.handbrake,
      nitro: this.nitro,
    };
  }

  resetCamera() {
    this.camYaw = 0;
    this.camPitch = 0;
  }

  clear() {
    this.keys.clear();
    this.touch = { left: false, right: false, gas: false, brake: false, hand: false, nitro: false, steerWheel: 0 };
  }
}

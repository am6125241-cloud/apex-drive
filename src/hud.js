import { CAR_CONFIGS } from './car.js';

const $ = (id) => document.getElementById(id);

/* ============================================================
   HUD + MENU BINDINGS
   ============================================================ */
export class Hud {
  constructor(world) {
    this.world = world;
    this.selected = 0;
    this.toastTimer = 0;
    this.driftVisibleTimer = 0;

    this.el = {
      menu: $('menu'),
      hud: $('hud'),
      loading: $('loading'),
      loadingFill: $('loadingFill'),
      loadingText: $('loadingText'),
      pause: $('pause'),
      carCards: $('carCards'),
      carIndexLabel: $('carIndexLabel'),
      carClass: $('carClass'),
      carName: $('carName'),
      carSwatch: $('carSwatch'),
      carBlurb: $('carBlurb'),
      statSpeed: $('statSpeed'),
      statAccel: $('statAccel'),
      statGrip: $('statGrip'),
      statDrift: $('statDrift'),
      barSpeed: $('barSpeed'),
      barAccel: $('barAccel'),
      barGrip: $('barGrip'),
      barDrift: $('barDrift'),
      hudCarName: $('hudCarName'),
      hudTimeMode: $('hudTimeMode'),
      driftPanel: $('driftPanel'),
      driftScore: $('driftScore'),
      driftBar: $('driftBar'),
      minimap: $('minimap'),
      toast: $('toast'),
      speedValue: $('speedValue'),
      speedArc: $('speedArc'),
      gearValue: $('gearValue'),
      nitroFill: $('nitroFill'),
      nitroPct: $('nitroPct'),
      odoValue: $('odoValue'),
      boostTag: $('boostTag'),
      pStatTop: $('pStatTop'),
      pStatDist: $('pStatDist'),
      pStatDrift: $('pStatDrift'),
    };

    this.mmCtx = this.el.minimap.getContext('2d');
    this.buildMapImage();
    this.buildCards();
  }

  /* ---------------- menu car cards ---------------- */
  buildCards() {
    const wrap = this.el.carCards;
    wrap.innerHTML = '';
    CAR_CONFIGS.forEach((cfg, i) => {
      const btn = document.createElement('button');
      btn.className = 'car-card' + (i === 0 ? ' active' : '');
      btn.style.setProperty('--cardColor', cfg.colorHex);
      btn.dataset.id = cfg.id;
      btn.innerHTML = `
        <div class="cc-icon" style="color:${cfg.colorHex}">
          <svg viewBox="0 0 100 40" fill="currentColor">
            <path d="M6 27c0-4 2-7 6-8l10-3 10-9c1.5-1.5 4-2.4 6.5-2.4h22c2.6 0 4.6.9 6.4 2.6l8.6 8.4 13.5 3.2c3.8.9 6 3.5 6 7.2v3.4c0 1.3-1 2.3-2.3 2.3H8.3C7 31.4 6 30.4 6 29.1V27z"/>
            <path d="M30 17l7-6.5c.8-.8 1.7-1 2.7-1h9v7.5H30zM51 9.5h11c1.1 0 1.9.4 2.7 1.2l6 6.3H51V9.5z" fill="rgba(0,0,0,.35)"/>
          </svg>
        </div>
        <div class="cc-name">${cfg.name}</div>
        <div class="cc-class">${cfg.klass}</div>
      `;
      btn.addEventListener('click', () => this.onSelect?.(i));
      wrap.appendChild(btn);
    });
    this.setCar(0);
  }

  setCar(index) {
    this.selected = index;
    const cfg = CAR_CONFIGS[index];
    const cards = [...this.el.carCards.children];
    cards.forEach((c, i) => c.classList.toggle('active', i === index));
    this.el.carIndexLabel.textContent = `${String(index + 1).padStart(2, '0')} / ${String(CAR_CONFIGS.length).padStart(2, '0')}`;
    this.el.carClass.textContent = cfg.klass;
    this.el.carName.textContent = cfg.name;
    this.el.carSwatch.style.background = cfg.colorHex;
    this.el.carSwatch.style.setProperty('--swatchGlow', cfg.colorHex + '99');
    this.el.carBlurb.textContent = cfg.blurb;
    this.el.hudCarName.textContent = cfg.name;
    this.el.statSpeed.textContent = cfg.topSpeed + ' KM/H';
    this.el.statAccel.textContent = cfg.stats.accel;
    this.el.statGrip.textContent = cfg.stats.grip;
    this.el.statDrift.textContent = cfg.stats.drift;
    this.el.barSpeed.style.width = cfg.stats.speed + '%';
    this.el.barAccel.style.width = cfg.stats.accel + '%';
    this.el.barGrip.style.width = cfg.stats.grip + '%';
    this.el.barDrift.style.width = cfg.stats.drift + '%';
  }

  /* ---------------- static minimap ---------------- */
  buildMapImage() {
    const SIZE = 700;
    const c = document.createElement('canvas');
    c.width = SIZE;
    c.height = SIZE;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0a0e15';
    ctx.fillRect(0, 0, SIZE, SIZE);
    const s = SIZE / 1400;
    const toPx = (v) => (v + 700) * s;

    // blocks
    for (const b of this.world.mapBlocks) {
      let col = '#181d27';
      if (b.type === 'park') col = '#1b3325';
      if (b.type === 'plaza') col = '#2a2030';
      if (b.type === 'landmark') col = '#3a2233';
      ctx.fillStyle = col;
      const size = b.size * s;
      ctx.fillRect(toPx(b.x) - size / 2, toPx(b.z) - size / 2, size, size);
    }

    // roads
    ctx.strokeStyle = '#333945';
    ctx.lineWidth = 22 * s;
    ctx.lineCap = 'butt';
    for (let k = -4; k <= 4; k++) {
      const p = toPx(k * 160);
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(SIZE, p); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, SIZE); ctx.stroke();
    }

    // lane hint
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let k = -4; k <= 4; k++) {
      const p = toPx(k * 160);
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(SIZE, p); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, SIZE); ctx.stroke();
    }

    // landmark glow
    ctx.strokeStyle = 'rgba(255,45,111,0.5)';
    ctx.lineWidth = 2;
    const lx = toPx(80), lz = toPx(80), ls = 138 * s;
    ctx.strokeRect(lx - ls / 2, lz - ls / 2, ls, ls);

    this.mapImage = c;
  }

  /* ---------------- minimap ---------------- */
  drawMinimap(player, heading, traffic) {
    const ctx = this.mmCtx;
    const W = 200, cx = 100, cy = 100;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 99, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, W, W);

    const px0 = player.x;
    const pz0 = player.z ?? player.y; // vehicle pos is a Vector2 (x, y)
    const a = heading - Math.PI;
    const scale = 0.62; // pixels per metre
    ctx.translate(cx, cy);
    ctx.rotate(a);
    const mapSize = 1400 * scale;
    ctx.drawImage(
      this.mapImage,
      -(px0 + 700) * scale,
      -(pz0 + 700) * scale,
      mapSize,
      mapSize
    );
    ctx.restore();

    // screen-space overlay (map is rotated, these must not inherit that transform)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 99, 0, Math.PI * 2);
    ctx.clip();

    // traffic dots
    const cos = Math.cos(a), sin = Math.sin(a);
    for (const t of traffic) {
      const dx = t.x - px0;
      const dz = t.z - pz0;
      const rx = dx * cos - dz * sin;
      const ry = dx * sin + dz * cos;
      const px = cx + rx * scale;
      const py = cy + ry * scale;
      if (Math.hypot(px - cx, py - cy) > 94) continue;
      ctx.fillStyle = 'rgba(255, 190, 90, 0.85)';
      ctx.beginPath();
      ctx.arc(px, py, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // north marker
    const nx = Math.sin(a), ny = -Math.cos(a);
    ctx.save();
    ctx.translate(cx + nx * 86, cy + ny * 86);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = 'bold 9px Bahnschrift, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, 0);
    ctx.restore();

    ctx.restore();

    // player arrow
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#ff2d6f';
    ctx.shadowColor = 'rgba(255,45,111,0.9)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // range ring
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.stroke();
  }

  /* ---------------- per-frame ---------------- */
  update(dt, data) {
    const v = data.vehicle;
    const speed = Math.round(v.speedKmh);
    this.el.speedValue.textContent = speed;
    const pct = Math.min(1, speed / 320);
    this.el.speedArc.style.strokeDashoffset = String(396 * (1 - pct));
    this.el.gearValue.textContent = v.gear;

    const n = Math.round(v.nitro);
    this.el.nitroFill.style.width = n + '%';
    this.el.nitroPct.textContent = n + '%';
    this.el.nitroFill.parentElement.classList.toggle('low', n < 25);

    this.el.odoValue.textContent = (v.distance / 1000).toFixed(2) + ' KM';
    this.el.hudTimeMode.textContent = this.world.preset.label;

    if (v.nitroActive) {
      this.el.boostTag.textContent = 'NITRO ACTIVE';
      this.el.boostTag.classList.add('active');
    } else if (v.nitro < 25) {
      this.el.boostTag.textContent = 'NITRO LOW';
      this.el.boostTag.classList.remove('active');
    } else {
      this.el.boostTag.textContent = 'NITRO READY';
      this.el.boostTag.classList.remove('active');
    }

    if (v.drifting) this.driftVisibleTimer = 0.9;
    else this.driftVisibleTimer = Math.max(0, this.driftVisibleTimer - dt);
    const showDrift = this.driftVisibleTimer > 0 && data.driftScore > 0;
    this.el.driftPanel.classList.toggle('show', showDrift);
    if (showDrift) {
      this.el.driftScore.textContent = Math.round(data.driftScore).toLocaleString('en-US');
      this.el.driftBar.style.width = Math.min(100, data.driftCombo * 100) + '%';
    }

    this.drawMinimap(v.pos, v.heading, this.world.traffic);
  }

  showToast(text, ms = 2000) {
    const t = this.el.toast;
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  setLoading(pct, text) {
    this.el.loadingFill.style.width = pct + '%';
    if (text) this.el.loadingText.textContent = text;
  }

  hideLoading() {
    this.el.loading.classList.add('done');
    setTimeout(() => this.el.loading.classList.add('hidden'), 700);
  }

  showMenu(show) {
    this.el.menu.classList.toggle('hidden', !show);
    this.el.hud.classList.toggle('hidden', show);
  }

  showPause(show) {
    this.el.pause.classList.toggle('hidden', !show);
  }

  setPauseStats(v) {
    this.el.pStatTop.textContent = Math.round(v.topSpeed);
    this.el.pStatDist.textContent = (v.distance / 1000).toFixed(1);
    this.el.pStatDrift.textContent = Math.round(v.totalDrift || 0).toLocaleString('en-US');
  }
}

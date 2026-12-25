(() => {
  'use strict';
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const mini = document.getElementById('minimap');
  const mx = mini.getContext('2d');
  const W = 3600, H = 980, floor = 775;
  const roofs = [
    { x: 485, h: 320, name: 'Chelsea Canopy' },
    { x: 1130, h: 455, name: 'Hudson Gardens' },
    { x: 1815, h: 285, name: 'Midtown Meadows' },
    { x: 2470, h: 410, name: 'East River Forest' },
    { x: 3160, h: 345, name: 'Queens Skyfarm' }
  ];
  const pods = [
    { x: 810, y: 355 }, { x: 1480, y: 500 }, { x: 2150, y: 290 }, { x: 2820, y: 465 }, { x: 3400, y: 310 }
  ];
  // An always-on shared skyway, packed with individually drivable autonomous EVs.
  const fleet = Array.from({ length: 30 }, (_, i) => ({
    x: 35 + i * 121, y: i % 2 ? 738 : 707, dir: i % 2 ? -1 : 1,
    speed: 48 + (i * 17 % 48), color: ['#d7e2c9','#8ed3bd','#e7b884','#a9bbce','#eddfbd','#80b9b3','#d7a88d'][i % 7],
    style: i % 4, occupied: false
  }));
  const fleetStart = fleet.map(({ x, y, dir }) => ({ x, y, dir }));
  const buildings = [];
  let seed = 7319;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  // A deliberate skyline rhythm: towers, breathing gaps, and rooftop habitat terraces.
  for (let x = -100; x < W + 200;) {
    const width = 105 + rand() * 125;
    const height = 175 + rand() * 315;
    buildings.push({ x, w: width, h: height, tone: Math.floor(rand() * 4), type: Math.floor(rand() * 4) });
    x += width + 16 + rand() * 33;
  }
  const farBuildings = [];
  for (let x = -150; x < W + 200; x += 58 + rand() * 72) farBuildings.push({ x, w: 65 + rand() * 95, h: 150 + rand() * 240, tone: Math.floor(rand() * 4) });
  const keys = new Set();
  const player = { x: 95, y: 410, vx: 0, vy: 0, battery: 100, seeds: 1, angle: 0, bob: 0 };
  let planted = 0, collected = 0, remaining = 180, running = false, finished = false, lastTime = 0, soundOn = false, toastTimer = 0;
  const foundPods = new Set();
  let cameraX = 0, cameraY = 0, particles = [], motes = [], soundCtx = null;
  let viewW = innerWidth, viewH = innerHeight, dpr = 1;
  const overlay = document.getElementById('overlay');
  const startBtn = document.getElementById('startBtn');
  const toastEl = document.getElementById('toast');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function resize() {
    viewW = innerWidth; viewH = innerHeight; dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewW * dpr); canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', resize); resize();
  function roundedRect(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#172e40'); g.addColorStop(.48, '#557c80'); g.addColorStop(.77, '#e2a57b'); g.addColorStop(1, '#f2c28e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const sunX = 2670, sunY = 195;
    const halo = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 235);
    halo.addColorStop(0, 'rgba(255,226,171,.75)'); halo.addColorStop(.15, 'rgba(255,214,157,.27)'); halo.addColorStop(1, 'rgba(255,218,171,0)');
    ctx.fillStyle = halo; ctx.fillRect(sunX - 240, sunY - 240, 480, 480);
    ctx.fillStyle = '#ffe2af'; ctx.beginPath(); ctx.arc(sunX, sunY, 43, 0, Math.PI * 2); ctx.fill();
    // Soft atmospheric clouds.
    for (let i = 0; i < 15; i++) {
      const x = (i * 311 + 90) % (W + 180) - 60, y = 95 + (i * 71 % 190);
      ctx.fillStyle = `rgba(238,223,201,${.025 + (i % 4) * .012})`;
      ctx.beginPath(); ctx.ellipse(x, y, 66 + i % 3 * 18, 10 + i % 2 * 5, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  function drawFarCity() {
    for (const b of farBuildings) {
      const y = floor - b.h * .78;
      ctx.fillStyle = ['#526d75', '#607c7d', '#45616d', '#718782'][b.tone];
      ctx.globalAlpha = .47; ctx.fillRect(b.x, y, b.w, b.h * .78); ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(246,212,166,.22)';
      for (let wx = b.x + 8; wx < b.x + b.w - 5; wx += 13) for (let wy = y + 14; wy < floor - 4; wy += 19) {
        if ((Math.floor(wx + wy) % 3) !== 0) ctx.fillRect(wx, wy, 4, 7);
      }
    }
  }
  function drawBuilding(b, i) {
    const y = floor - b.h;
    const palettes = [ ['#284953','#18343e','#8ac4b1'], ['#33505a','#213a43','#b8d3b1'], ['#344a58','#202f3d','#e3b78a'], ['#31555a','#1d373e','#94d6bc'] ];
    const p = palettes[b.tone];
    ctx.fillStyle = p[0]; ctx.fillRect(b.x, y, b.w, b.h);
    const sideW = Math.max(12, b.w * .13);
    ctx.fillStyle = p[1]; ctx.fillRect(b.x + b.w - sideW, y, sideW, b.h);
    // Glazed vertical ribbons and warm, inhabited windows.
    for (let wx = b.x + 12; wx < b.x + b.w - sideW - 6; wx += 17) {
      ctx.fillStyle = (Math.floor(wx) % 3 === 0) ? 'rgba(175,216,196,.17)' : 'rgba(17,41,50,.26)';
      ctx.fillRect(wx, y + 12, 7, b.h - 18);
    }
    for (let wy = y + 18; wy < floor - 13; wy += 27) {
      for (let wx = b.x + 9; wx < b.x + b.w - sideW - 7; wx += 17) {
        const lit = (Math.floor(wx * .17 + wy * .41) % 7) < 2;
        if (lit) { ctx.fillStyle = 'rgba(255,210,151,.52)'; ctx.fillRect(wx, wy, 5, 8); }
      }
    }
    ctx.fillStyle = '#aec7ad'; ctx.fillRect(b.x - 3, y - 5, b.w + 6, 7);
    // Bio-terrace planters / rooftop gardens.
    ctx.fillStyle = '#1b3939'; ctx.fillRect(b.x + 8, y - 1, b.w - 18, 8);
    for (let px = b.x + 14; px < b.x + b.w - 17; px += 13) {
      const ht = 6 + ((px * 17 + i * 13) % 13);
      ctx.strokeStyle = ['#70b69a','#a6ce9e','#68a888'][Math.floor(px + i) % 3]; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px, y - 3); ctx.lineTo(px + ((px % 2) ? 3 : -2), y - ht); ctx.stroke();
      ctx.fillStyle = '#89c39a'; ctx.beginPath(); ctx.ellipse(px + 2, y - ht, 4, 2, -.35, 0, Math.PI * 2); ctx.fill();
    }
    // Vertical sky gardens on select towers.
    if (b.type === 1 || b.type === 3) {
      for (let band = y + 90; band < floor - 30; band += 118) {
        ctx.fillStyle = 'rgba(125,199,160,.35)'; ctx.fillRect(b.x + 2, band, b.w - sideW - 4, 4);
        for (let leaf = b.x + 11; leaf < b.x + b.w - sideW; leaf += 19) {
          ctx.strokeStyle = 'rgba(135,216,166,.72)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(leaf, band + 3); ctx.lineTo(leaf + 3, band + 12 + leaf % 6); ctx.stroke();
        }
      }
    }
    // Turbine cap.
    if (i % 5 === 0) {
      const tx = b.x + b.w * .64, ty = y - 9;
      ctx.strokeStyle = '#d5e6ce'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(tx, ty + 1); ctx.lineTo(tx, ty - 25); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx - 9, ty - 17); ctx.lineTo(tx + 9, ty - 17); ctx.moveTo(tx, ty - 17); ctx.lineTo(tx - 6, ty - 23); ctx.moveTo(tx, ty - 17); ctx.lineTo(tx + 6, ty - 11); ctx.stroke();
    }
  }
  function drawCityDetails(t) {
    // Elevated maglev ribbon and glass station.
    const railY = 650;
    ctx.fillStyle = 'rgba(28,54,58,.75)'; ctx.fillRect(0, railY + 17, W, 11);
    ctx.fillStyle = '#bdd9c5'; ctx.fillRect(0, railY + 15, W, 3);
    for (let x = 170 + (t * .055 % 430); x < W; x += 430) {
      ctx.fillStyle = '#263e43'; ctx.fillRect(x, railY + 26, 6, 120);
      ctx.fillStyle = '#9df1d1'; ctx.fillRect(x - 1, railY + 16, 8, 2);
    }
    // Canal, promenade and water glints.
    ctx.fillStyle = '#254a51'; ctx.fillRect(0, floor, W, H - floor);
    const water = ctx.createLinearGradient(0, floor, 0, H); water.addColorStop(0, '#32616a'); water.addColorStop(1, '#142e3c'); ctx.fillStyle = water; ctx.fillRect(0, floor + 4, W, H - floor);
    for (let i = 0; i < 65; i++) {
      const x = (i * 97 + (t * (.009 + i % 3 * .003)) % W) % W;
      const yy = floor + 22 + (i * 31 % 155);
      ctx.fillStyle = `rgba(174,230,211,${.08 + (i % 4) * .035})`; ctx.fillRect(x, yy, 12 + i % 27, 1.2);
    }
    ctx.fillStyle = '#8db7a3'; ctx.fillRect(0, floor - 5, W, 7);
    // Busy four-lane elevated EV avenue above the canal.
    for (let x = 95; x < W; x += 320) {
      ctx.fillStyle = 'rgba(24,46,51,.8)'; ctx.fillRect(x, 758, 12, 54);
      ctx.fillStyle = 'rgba(170,210,187,.24)'; ctx.fillRect(x - 8, 757, 28, 3);
    }
    ctx.fillStyle = '#172c35'; ctx.fillRect(0, 687, W, 77);
    ctx.fillStyle = '#526b69'; ctx.fillRect(0, 687, W, 4); ctx.fillRect(0, 760, W, 4);
    ctx.fillStyle = 'rgba(226,222,185,.75)';
    for (let x = 0; x < W; x += 68) ctx.fillRect(x + ((t * .018) % 68), 725, 34, 2);
    ctx.fillStyle = 'rgba(142,187,174,.18)'; ctx.fillRect(0, 690, W, 2); ctx.fillRect(0, 756, W, 2);
    // Tiny autonomous ferry on the river.
    const fx = ((t * .022) % (W + 170)) - 90;
    ctx.fillStyle = '#d4e7d7'; ctx.beginPath(); ctx.moveTo(fx, 872); ctx.lineTo(fx + 112, 872); ctx.lineTo(fx + 94, 885); ctx.lineTo(fx + 14, 885); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#9cf0cb'; ctx.fillRect(fx + 43, 864, 30, 8);
  }
  function drawTarget(r, i, time) {
    const y = floor - r.h;
    ctx.fillStyle = '#17343a'; ctx.fillRect(r.x - 57, y - 9, 114, 11);
    ctx.fillStyle = '#638b75'; ctx.fillRect(r.x - 53, y - 12, 106, 5);
    const isDone = i < planted;
    ctx.save();
    if (!isDone) {
      const pulse = 0.6 + Math.sin(time * .003 + i) * .23;
      ctx.globalAlpha = pulse; ctx.strokeStyle = '#b6f2c9'; ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.ellipse(r.x, y - 26, 65, 43, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#d7f5d4'; ctx.font = '10px monospace'; ctx.textAlign = 'center';
      ctx.fillText(player.seeds ? 'E  ·  SEED GARDEN' : 'SEED REQUIRED', r.x, y - 72);
    } else {
      // Garden steadily matures into a small forest, visible even from a distance.
      for (let q = 0; q < 13; q++) {
        const tx = r.x - 47 + q * 7.8, th = 10 + ((q * 19 + i * 7) % 21);
        ctx.strokeStyle = q % 2 ? '#a5e69e' : '#71c59c'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(tx, y - 11); ctx.lineTo(tx - 2, y - th); ctx.stroke();
        ctx.fillStyle = q % 3 ? '#8bdfa3' : '#b8e8a1'; ctx.beginPath(); ctx.arc(tx - 2, y - th, 5, 0, Math.PI * 2); ctx.fill();
      }
      for (let n = 0; n < 6; n++) {
        const px = r.x - 35 + n * 14, py = y - 47 - Math.sin(time * .002 + n) * 4;
        ctx.fillStyle = 'rgba(198,255,201,.8)'; ctx.beginPath(); ctx.arc(px, py, 1.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
  function drawPods(time) {
    pods.forEach((p, i) => {
      if (foundPods.has(i)) return;
      const bob = Math.sin(time * .0025 + i * 2) * 5;
      ctx.save(); ctx.translate(p.x, p.y + bob);
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 29); glow.addColorStop(0, 'rgba(152,246,194,.4)'); glow.addColorStop(1, 'rgba(152,246,194,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 29, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(time * .0007 + i); ctx.strokeStyle = '#b9ffce'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(-8, -8, 16, 16, 4); ctx.stroke();
      ctx.rotate(-time * .0014 - i); ctx.fillStyle = '#c5ffcf'; ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
  }
  function nearestCar() {
    let best = null, bestDistance = Infinity;
    for (const car of fleet) {
      if (car.occupied) continue;
      const d = Math.hypot(player.x - car.x, player.y - car.y);
      if (d < bestDistance) { best = car; bestDistance = d; }
    }
    return { car: best, distance: bestDistance };
  }
  function drawCar(car, time, driven = false) {
    ctx.save(); ctx.translate(car.x, car.y + (driven ? Math.sin(time * .018) * .5 : 0));
    if (car.dir < 0) ctx.scale(-1, 1);
    if (driven) { ctx.fillStyle = 'rgba(134,255,207,.2)'; ctx.beginPath(); ctx.ellipse(0, 0, 31, 17, 0, 0, Math.PI * 2); ctx.fill(); }
    // Distinct little EV silhouettes make the skyway feel busy, not decorative.
    const half = car.style === 2 ? 18 : 15, tall = car.style === 1 ? 10 : 8;
    ctx.fillStyle = 'rgba(7,21,27,.48)'; ctx.beginPath(); ctx.ellipse(0, 9, 21, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = car.color; ctx.beginPath();
    ctx.moveTo(-half, 1); ctx.lineTo(-half + 2, -4); ctx.lineTo(-8, -tall); ctx.lineTo(7, -tall); ctx.lineTo(half - 1, -4); ctx.lineTo(half + 2, 0); ctx.lineTo(half, 5); ctx.lineTo(-half + 2, 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#243f48'; ctx.beginPath(); ctx.moveTo(-7, -tall + 1); ctx.lineTo(-3, -tall + 1); ctx.lineTo(-3, -4); ctx.lineTo(-12, -4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -tall + 1); ctx.lineTo(6, -tall + 1); ctx.lineTo(11, -4); ctx.lineTo(0, -4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b6f6da'; ctx.fillRect(half - 3, -2, 3, 2); ctx.fillStyle = '#f3a38a'; ctx.fillRect(-half, -2, 2, 2);
    for (const wx of [-10, 10]) { ctx.fillStyle = '#172831'; ctx.beginPath(); ctx.arc(wx, 5, 3, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#98b9b3'; ctx.beginPath(); ctx.arc(wx, 5, 1.2, 0, Math.PI * 2); ctx.fill(); }
    if (driven) { ctx.fillStyle = '#b8ffdc'; ctx.fillRect(-2, -tall - 5, 5, 2); }
    ctx.restore();
  }
  function drawCars(time) {
    fleet.forEach(car => { if (!car.occupied) drawCar(car, time); });
    if (player.driving) drawCar({ ...player.driving, x: player.x, y: player.y, dir: player.facing || player.driving.dir }, time, true);
    else if (running) {
      const near = nearestCar();
      if (near.car && near.distance < 60) {
        ctx.fillStyle = 'rgba(11,29,34,.86)'; roundedRect(ctx, near.car.x - 35, near.car.y - 30, 70, 15, 3); ctx.fill();
        ctx.fillStyle = '#baffd8'; ctx.font = '9px monospace'; ctx.textAlign = 'center'; ctx.fillText('E  ·  DRIVE', near.car.x, near.car.y - 19);
      }
    }
  }
  function drawDrone(time) {
    if (player.driving) return;
    player.bob += .045;
    const bob = Math.sin(player.bob) * 2;
    ctx.save(); ctx.translate(player.x, player.y + bob); ctx.rotate(player.angle);
    // soft hover shadow
    ctx.fillStyle = 'rgba(12,29,34,.25)'; ctx.beginPath(); ctx.ellipse(0, 18, 25, 7, 0, 0, Math.PI * 2); ctx.fill();
    // rotor arms and cyan spinning tips
    ctx.strokeStyle = '#b3d9ce'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-12, -4); ctx.lineTo(-21, -11); ctx.moveTo(12, -4); ctx.lineTo(21, -11); ctx.stroke();
    const rotor = 3 + Math.abs(Math.sin(time * .035)) * 5;
    for (const rx of [-22, 22]) {
      ctx.fillStyle = '#9af0ce'; ctx.beginPath(); ctx.ellipse(rx, -12, rotor, 1.4, .2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#e8f3dd'; ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(8, 8); ctx.lineTo(-13, 7); ctx.lineTo(-17, 0); ctx.lineTo(-12, -7); ctx.lineTo(7, -7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5e8f82'; ctx.beginPath(); ctx.moveTo(8, -5); ctx.lineTo(15, 0); ctx.lineTo(8, 5); ctx.lineTo(-4, 4); ctx.lineTo(-4, -4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b5ffe0'; ctx.beginPath(); ctx.ellipse(3, 0, 6, 3.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#93f8d1'; ctx.fillRect(-19, -1, 3, 2);
    // propulsion trail when boosting
    if (keys.has('Shift') && player.battery > 0 && running) {
      ctx.fillStyle = `rgba(145,244,199,${.4 + Math.random() * .3})`; ctx.beginPath(); ctx.arc(-18, (Math.random() - .5) * 5, 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function drawWorld(time) {
    drawSky(); drawFarCity();
    buildings.forEach(drawBuilding);
    roofs.forEach((r, i) => drawTarget(r, i, time));
    drawPods(time); drawCityDetails(time); drawCars(time); drawDrone(time);
    // distant airborne taxis
    for (let i = 0; i < 4; i++) {
      const x = (time * (.012 + i * .002) + 330 + i * 900) % W;
      const y = 250 + i * 73;
      ctx.fillStyle = 'rgba(220,239,216,.68)'; ctx.fillRect(x, y, 16, 3); ctx.fillStyle = '#9df0ce'; ctx.fillRect(x + 4, y + 3, 7, 1);
    }
  }
  function drawMinimap() {
    const w = mini.width, h = mini.height;
    mx.clearRect(0, 0, w, h); mx.fillStyle = 'rgba(14,38,45,.9)'; mx.fillRect(0, 0, w, h);
    mx.fillStyle = '#51756f'; mx.fillRect(0, h * .73, w, 3);
    buildings.forEach(b => { const x = b.x / W * w; mx.fillStyle = '#57777a'; mx.fillRect(x, h * .73 - b.h / H * h * .7, Math.max(2, b.w / W * w), b.h / H * h * .7); });
    roofs.forEach((r, i) => { mx.fillStyle = i < planted ? '#b5f3c7' : '#9bc8a8'; mx.beginPath(); mx.arc(r.x / W * w, h * .73 - r.h / H * h * .7, 2.5, 0, Math.PI * 2); mx.fill(); });
    pods.forEach((p, i) => { if (!foundPods.has(i)) { mx.fillStyle = '#e9d79e'; mx.fillRect(p.x / W * w, h * .35, 2, 2); } });
    mx.fillStyle = '#bdffe0'; mx.beginPath(); mx.arc(player.x / W * w, clamp(player.y / H * h, 7, h - 7), 3, 0, Math.PI * 2); mx.fill();
    mx.strokeStyle = 'rgba(187,255,224,.35)'; mx.strokeRect(cameraX / W * w, 0, viewW / W * w, h);
  }
  function updateUI() {
    document.getElementById('objectives').innerHTML = `<div class="objective ${collected >= 4 ? 'done' : ''}"><span class="objective-mark">${collected >= 4 ? '✓' : '✦'}</span><span>Collect seed capsules</span><span class="objective-count">${collected}/4</span></div><div class="objective ${planted >= 4 ? 'done' : ''}"><span class="objective-mark">${planted >= 4 ? '✓' : '⌁'}</span><span>Grow rooftop forests</span><span class="objective-count">${planted}/4</span></div>`;
    document.getElementById('batteryFill').style.width = `${player.battery}%`;
    document.getElementById('touchPlant').innerHTML = player.driving ? 'PARK <span>E</span>' : 'INTERACT <span>E</span>';
    document.getElementById('moveHint').textContent = player.driving ? 'DRIVE' : 'FLY';
    document.getElementById('interactHint').textContent = player.driving ? 'PARK / EXIT' : 'INTERACT / DRIVE';
    document.getElementById('batteryFill').style.background = player.battery < 20 ? '#f5a77f' : '#95edc6';
    document.getElementById('altitude').innerHTML = `${Math.max(80, Math.round((H - player.y) * .47))} <small>m</small>`;
    const sec = Math.max(0, Math.ceil(remaining));
    document.getElementById('clock').textContent = `0${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const near = roofs.find(r => Math.abs(player.x - r.x) < 170);
    document.getElementById('location').textContent = player.driving ? 'ELEVATED EV SKYWAY · DRIVE' : near ? `${near.name.toUpperCase()} · ROOFTOP` : player.x < 1250 ? 'HUDSON YARDS · EAST' : player.x < 2450 ? 'MIDTOWN · GREENWAY' : 'EAST RIVER · SECTOR 07';
  }
  function showToast(text) { toastEl.textContent = text; toastEl.classList.add('show'); toastTimer = 2.2; }
  function chirp(freq = 570, duration = .08) {
    if (!soundOn) return;
    try { soundCtx ||= new (window.AudioContext || window.webkitAudioContext)(); const osc = soundCtx.createOscillator(), gain = soundCtx.createGain(); osc.type = 'sine'; osc.frequency.value = freq; gain.gain.setValueAtTime(.045, soundCtx.currentTime); gain.gain.exponentialRampToValueAtTime(.001, soundCtx.currentTime + duration); osc.connect(gain); gain.connect(soundCtx.destination); osc.start(); osc.stop(soundCtx.currentTime + duration); } catch (_) {}
  }
  function interact() {
    if (!running) return;
    if (player.driving) {
      const car = player.driving;
      car.occupied = false; car.x = player.x; car.y = player.y; car.dir = player.facing || car.dir;
      player.driving = null; player.vx = 0; player.vy = 0; player.y = clamp(player.y - 78, 93, floor - 53);
      showToast('VEHICLE PARKED · FLIGHT CONTROLS ACTIVE'); chirp(480); updateUI(); return;
    }
    const target = roofs[planted];
    if (target && Math.hypot(player.x - target.x, player.y - (floor - target.h - 35)) < 86) { plant(); return; }
    const nearest = nearestCar();
    if (nearest.car && nearest.distance < 64) {
      player.driving = nearest.car; nearest.car.occupied = true;
      player.x = nearest.car.x; player.y = nearest.car.y; player.vx = nearest.car.dir * nearest.car.speed;
      player.vy = 0; player.facing = nearest.car.dir;
      showToast('ELECTRIC SKYWAY · DRIVE ANYWHERE'); chirp(680); updateUI(); return;
    }
    plant();
  }
  function plant() {
    if (!running) return;
    const target = roofs.find((r, i) => i === planted && Math.hypot(player.x - r.x, player.y - (floor - r.h - 35)) < 86);
    if (!target) { showToast('MOVE CLOSER TO A MARKED ROOFTOP'); return; }
    if (player.seeds <= 0) { showToast('NO SEED CAPSULE · FIND A GLOWING POD'); chirp(190); return; }
    planted++; player.seeds--; showToast(`${target.name.toUpperCase()} · GARDEN ONLINE`); chirp(760, .16); burst(target.x, floor - target.h - 30, '#a5f1bb');
    if (planted >= 4) endGame(true);
    updateUI();
  }
  function burst(x, y, color) { for (let i = 0; i < 25; i++) particles.push({ x, y, vx: (Math.random() - .5) * 90, vy: -Math.random() * 95, life: .7 + Math.random() * .6, color }); }
  function endGame(win) {
    running = false; finished = true; overlay.classList.remove('hidden');
    document.getElementById('overlaySymbol').textContent = win ? '✳' : '◷';
    document.getElementById('overlayEyebrow').textContent = win ? 'ECOSYSTEM RESTORED · 2189' : 'DAYLIGHT CYCLE COMPLETE';
    document.getElementById('overlayTitle').innerHTML = win ? 'The city is<br><em>alive again.</em>' : 'The city is<br><em>waiting.</em>';
    document.getElementById('overlayText').textContent = win ? 'Four new forests crown the skyline. Clean air is returning to the avenues—and the whole city is blooming.' : `You grew ${planted} rooftop ${planted === 1 ? 'garden' : 'gardens'} before the sun went down. Tomorrow is another chance to make room for life.`;
    document.querySelector('.briefing b').innerHTML = win ? '5 rooftops restored <i>·</i> ecosystem flourishing' : `${collected} seed capsules found <i>·</i> ${planted}/4 gardens grown`;
    startBtn.innerHTML = 'FLY AGAIN <span>↗</span>';
  }
  function reset() {
    player.x = 95; player.y = 410; player.vx = player.vy = 0; player.battery = 100; player.seeds = 1; player.angle = 0; player.driving = null; player.facing = 1;
    fleet.forEach((car, i) => { Object.assign(car, fleetStart[i]); car.occupied = false; });
    foundPods.clear(); planted = 0; collected = 0; remaining = 180; finished = false; particles = []; running = true; lastTime = performance.now();
    overlay.classList.add('hidden'); startBtn.innerHTML = 'BEGIN FLIGHT <span>↗</span>'; updateUI();
  }
  startBtn.addEventListener('click', reset);
  document.getElementById('soundBtn').addEventListener('click', e => { soundOn = !soundOn; e.currentTarget.innerHTML = soundOn ? '♫ <span>SOUND ON</span>' : '♫ <span>SOUND</span>'; if (soundOn) chirp(640); });
  document.getElementById('touchPlant').addEventListener('pointerdown', e => { e.preventDefault(); interact(); });
  document.getElementById('touchBoost').addEventListener('pointerdown', e => { e.preventDefault(); keys.add('Shift'); });
  for (const b of document.querySelectorAll('[data-dir]')) {
    const k = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[b.dataset.dir];
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); keys.add(k); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => b.addEventListener(ev, () => keys.delete(k)));
  }
  document.getElementById('touchBoost').addEventListener('pointerup', () => keys.delete('Shift'));
  document.getElementById('touchBoost').addEventListener('pointercancel', () => keys.delete('Shift'));
  addEventListener('keydown', e => {
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
    keys.add(e.key === ' ' ? 'Shift' : e.key.length === 1 ? e.key.toLowerCase() : e.key);
    if ((e.key.toLowerCase() === 'e' || e.key === 'Enter') && !e.repeat) { if (!running && !finished && !overlay.classList.contains('hidden')) reset(); else interact(); }
    if (e.key.toLowerCase() === 'r' && finished) reset();
  });
  addEventListener('keyup', e => keys.delete(e.key === ' ' ? 'Shift' : e.key.length === 1 ? e.key.toLowerCase() : e.key));
  addEventListener('blur', () => keys.clear());
  function update(dt) {
    fleet.forEach(car => {
      if (car.occupied) return;
      car.x += car.dir * car.speed * dt;
      if (car.dir > 0 && car.x > W + 35) car.x = -35;
      else if (car.dir < 0 && car.x < -35) car.x = W + 35;
    });
    if (running) {
      remaining -= dt;
      if (remaining <= 0) { remaining = 0; endGame(false); }
      const boost = (keys.has('Shift') || keys.has(' ')) && player.battery > 0;
      const ax = (keys.has('d') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('a') || keys.has('ArrowLeft') ? 1 : 0);
      const ay = (keys.has('s') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('w') || keys.has('ArrowUp') ? 1 : 0);
      if (player.driving) {
        const car = player.driving;
        if (ax) player.facing = ax;
        const targetVx = ax ? ax * (boost ? 420 : 260) : player.vx * .62;
        player.vx += (targetVx - player.vx) * Math.min(1, dt * 3.5);
        const targetY = ay < 0 ? 707 : ay > 0 ? 738 : player.y;
        player.vy += (targetY - player.y) * Math.min(1, dt * 4);
        player.x = clamp(player.x + player.vx * dt, 36, W - 40);
        player.y = clamp(player.y + player.vy * dt, 699, 746);
        car.x = player.x; car.y = player.y; car.dir = player.facing;
      } else {
        const speed = boost ? 390 : 245;
        const normal = ax && ay ? .7071 : 1;
        player.vx += (ax * speed * normal - player.vx) * Math.min(1, dt * 3.3);
        player.vy += (ay * speed * normal - player.vy) * Math.min(1, dt * 3.3);
        player.x = clamp(player.x + player.vx * dt, 36, W - 40);
        player.y = clamp(player.y + player.vy * dt, 93, floor - 53);
        if (Math.abs(player.vx) > 12) player.angle = clamp(player.vy * .0009, -.19, .19);
      }
      if (boost && (ax || ay || player.driving) ) player.battery = Math.max(0, player.battery - dt * 13);
      else player.battery = Math.min(100, player.battery + dt * .58);
      cameraX += (clamp(player.x - viewW * .49, 0, W - viewW) - cameraX) * Math.min(1, dt * 2.8);
      cameraY += (clamp(player.y - viewH * .51, 0, H - viewH) - cameraY) * Math.min(1, dt * 2.1);
      pods.forEach((p, i) => {
        if (!foundPods.has(i) && Math.hypot(player.x - p.x, player.y - p.y) < 35) {
          foundPods.add(i); collected++; player.seeds++; showToast('SEED CAPSULE SECURED  +1'); chirp(900, .12); burst(p.x, p.y, '#e9d897'); updateUI();
        }
      });
      if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) toastEl.classList.remove('show'); }
    } else {
      cameraX += (clamp(player.x - viewW * .49, 0, W - viewW) - cameraX) * .04;
      cameraY += (clamp(player.y - viewH * .51, 0, H - viewH) - cameraY) * .04;
    }
    particles.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 70 * dt; p.life -= dt; }); particles = particles.filter(p => p.life > 0);
  }
  // Pixel-space camera: use the actual viewport for world framing.
  function frame(now) {
    const dt = Math.min(.04, Math.max(0, (now - (lastTime || now)) / 1000)); lastTime = now;
    update(dt);
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.save(); ctx.translate(-cameraX, -cameraY);
    drawWorld(now);
    particles.forEach(p => { ctx.globalAlpha = clamp(p.life, 0, 1); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill(); }); ctx.globalAlpha = 1;
    ctx.restore();
    drawMinimap(); updateUI();
    requestAnimationFrame(frame);
  }
  updateUI(); requestAnimationFrame(frame);
})();

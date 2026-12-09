(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const planeButton = document.getElementById('game-plane');
  if (!ctx) { planeButton.hidden = true; return; }
  canvas.width = 384; canvas.height = 210; ctx.imageSmoothingEnabled = false;
  let scene = createPixelScene(canvas.width);
  const game = new FlightEngine(Math.random, canvas.width - 48, 142);
  const world = document.getElementById('game-world');
  const pauseButton = document.getElementById('game-pause');
  const overlay = document.getElementById('game-overlay');
  const heading = document.getElementById('game-heading');
  const result = document.getElementById('game-result');
  const status = document.getElementById('game-status');
  const score = document.getElementById('game-score');
  const lives = document.getElementById('game-lives');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const keys = new Set();
  let target = null, frame = 0, last = 0, visible = true, particles = [], warps = [], previousScore = -1, previousHP = -1, resetTimer = 0;
  const gameOverDelay = 3000;
  setPixelText(pauseButton, 'Pause', 4);
  const rand = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const playerSprite = ['0000010000000','0000110000000','0000111000000','0111122221000','1111222222210','0111122221000','0000111000000','0000110000000','0000010000000'];
  const sprites = [
    ['110000011','011000110','001111100','000121000','001111100','011000110','010000010'],
    ['100000001','110000011','011111110','001222100','001121100','000111000','000010000'],
    ['0011000001100','0111100011110','1111111111111','1111222221111','0111122211110','0011111111100','0011001001100','0000001000000']
  ].map(pattern => [...pattern[0]].map((_, column) => pattern.map(row => row[column]).reverse().join('')));
  function rect(color, x, y, w, h) { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), w, h); }
  function sprite(pattern, x, y, colors, scale = 1) {
    const width = pattern[0].length, height = pattern.length;
    pattern.forEach((row, sy) => [...row].forEach((cell, sx) => { if (cell !== '0') rect(colors[cell], x + (sx - width / 2) * scale, y + (sy - height / 2) * scale, scale, scale); }));
  }
  function hud() {
    if (previousScore !== game.score) { setPixelText(score, String(game.score).padStart(6, '0')); score.setAttribute('aria-label', `Score ${game.score}`); previousScore = game.score; }
    if (previousHP !== game.player.hp) { setPixelText(lives, Array.from({ length: 3 }, (_, i) => i < game.player.hp ? '■' : '□').join(' '), 2, `${game.player.hp} lives`); lives.setAttribute('aria-label', `${game.player.hp} lives`); previousHP = game.player.hp; }
  }
  function positionPlaneButton() {
    planeButton.style.left = `${(24 + game.player.x) / canvas.width * 100}%`;
    planeButton.style.top = `${(26 + game.player.y) / 210 * 100}%`;
  }
  function sync() {
    const playing = game.state === 'playing';
    world.classList.toggle('is-running', playing);
    world.dataset.state = game.state;
    overlay.hidden = game.state === 'ready' || playing;
    pauseButton.hidden = game.state !== 'paused';
    planeButton.hidden = game.state !== 'ready' && game.state !== 'paused';
    planeButton.setAttribute('aria-label', game.state === 'paused' ? 'Resume flight' : 'Play');
    positionPlaneButton();
    heading.hidden = game.state !== 'over';
    setPixelText(heading, 'Game Over', 4);
    result.hidden = game.state !== 'over';
    setPixelText(result, String(game.score).padStart(6, '0'));
    if (!playing) { keys.clear(); target = null; }
    hud(); draw(); schedule();
  }
  function start() {
    if (game.state !== 'ready' && game.state !== 'paused') return;
    clearTimeout(resetTimer);
    if (game.state === 'paused') game.state = 'playing'; else { game.reset(); particles = []; warps = []; }
    last = 0; sync(); canvas.focus({ preventScroll: true }); status.textContent = 'Playing.';
  }
  function returnToReady(notify = true) {
    clearTimeout(resetTimer); resetTimer = 0;
    game.reset('ready'); particles = []; warps = []; target = null; keys.clear(); last = 0;
    sync(); status.textContent = 'Ready.';
    if (notify) world.dispatchEvent(new Event('flight:finished'));
  }
  function pause() { if (game.state === 'playing') { game.state = 'paused'; sync(); status.textContent = 'Pause.'; } }
  planeButton.addEventListener('click', start);
  pauseButton.addEventListener('click', start);
  world.addEventListener('flight:start', start);
  world.addEventListener('flight:pause', pause);
  world.addEventListener('flight:reset', () => returnToReady(false));
  canvas.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (['arrowup','arrowdown','arrowleft','arrowright','w','a','s','d'].includes(key)) {
      event.preventDefault(); if (game.state === 'playing') { keys.add(key); target = null; }
    }
    if (event.code === 'Space' && !event.repeat) { event.preventDefault(); game.state === 'playing' ? pause() : start(); }
    if (event.key === 'Escape' && game.state === 'playing') { pause(); pauseButton.focus({ preventScroll: true }); }
  });
  addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
  const point = event => { const bounds = canvas.getBoundingClientRect(); target = { x: (event.clientX - bounds.left) * canvas.width / bounds.width - 24, y: (event.clientY - bounds.top) * 210 / bounds.height - 26 }; };
  canvas.addEventListener('pointerdown', event => {
    if (game.state !== 'playing' || event.button !== 0) return;
    event.preventDefault(); canvas.focus({ preventScroll: true }); canvas.setPointerCapture(event.pointerId); keys.clear(); point(event);
    const path = game.warpTo(target.x, target.y);
    if (path) { warps.push({ ...path, life: .36 }); status.textContent = 'Warp.'; draw(); }
  });
  canvas.addEventListener('pointermove', event => { if (game.state === 'playing' && (event.pointerType === 'mouse' || canvas.hasPointerCapture(event.pointerId))) { keys.clear(); point(event); } });
  canvas.addEventListener('pointerup', event => { if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId); if (event.pointerType !== 'mouse') target = null; });
  canvas.addEventListener('pointercancel', () => { target = null; keys.clear(); });
  canvas.addEventListener('pointerleave', () => { target = null; });
  canvas.addEventListener('blur', () => { keys.clear(); target = null; });
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else schedule(); });
  function burst(event) {
    const count = event.type === 'hit' ? 16 : event.type === 'pickup' ? 9 : 12;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4, speed = 12 + Math.random() * 40;
      particles.push({ x: event.x, y: event.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: .2 + Math.random() * .3, color: event.type === 'hit' ? '#cd83ec' : event.type === 'pickup' ? '#83d7ff' : '#a5b9ff' });
    }
    if (particles.length > 180) particles.splice(0, particles.length - 180);
  }
  function draw() {
    const palette = scene.palette;
    ctx.clearRect(0, 0, canvas.width, 210);
    ctx.drawImage(scene.sky, 0, 0);
    for (let i = 0; i < 8; i++) {
      const x = ((rand(i + 6) * canvas.width - game.time * (8 + i % 3)) % canvas.width + canvas.width) % canvas.width;
      rect(palette.trail, x, 58 + rand(i + 4) * 95, 3 + i % 4, 1);
    }
    ctx.save();
    ctx.translate(24, 26);
    for (const warp of warps) {
      ctx.save(); ctx.globalAlpha = warp.life / .36;
      if (!reduced.matches) {
        for (let i = -1; i <= 1; i++) {
          ctx.strokeStyle = i ? '#895bf5' : '#6bc8ff'; ctx.lineWidth = i ? 1 : 2;
          ctx.beginPath(); ctx.moveTo(warp.fromX, warp.fromY + i * 4); ctx.lineTo(warp.x, warp.y + i * 4); ctx.stroke();
        }
      }
      for (const [x, y] of [[warp.fromX, warp.fromY], [warp.x, warp.y]]) {
        const half = reduced.matches ? 7 : 6 + (1 - warp.life / .36) * 10;
        rect('#6bc8ff', x - 3, y - half, 2, half * 2);
        rect('#b69aff', x + 3, y - half + 3, 2, half * 2 - 6);
      }
      ctx.restore();
    }
    if (game.state === 'ready') {
      sprite(sprites[0], game.width * .7, 51, { '1': palette.enemy, '2': palette.enemyAccent }, 1.5);
      sprite(sprites[1], game.width * .85, 90, { '1': palette.enemy, '2': palette.enemyAccent }, 1.5);
    }
    for (const enemy of game.enemies) sprite(sprites[enemy.type], enemy.x, enemy.y, { '1': enemy.flash ? palette.flash : palette.enemy, '2': enemy.flash ? palette.flash : palette.enemyAccent }, enemy.type === 2 ? 1.9 : 1.6);
    for (const bullet of game.bullets) rect(game.player.level > 1 ? palette.powered : palette.bullet, bullet.x - 3, bullet.y, 6, 1.5);
    for (const bullet of game.hostile) { rect(palette.hostile, bullet.x - 1, bullet.y - 1, 3, 3); rect('#f7d8ff', bullet.x, bullet.y, 1, 1); }
    for (const pickup of game.pickups) {
      rect('#91b8d0', pickup.x - 5, pickup.y - 5, 10, 10); rect('#111', pickup.x - 4, pickup.y - 4, 8, 8);
      if (pickup.kind === 'life') { rect('#ddd', pickup.x - 1, pickup.y - 3, 2, 6); rect('#ddd', pickup.x - 3, pickup.y - 1, 6, 2); }
      else { rect('#bde7ff', pickup.x - 2, pickup.y - 3, 1, 6); rect('#bde7ff', pickup.x - 1, pickup.y - 3, 3, 1); rect('#bde7ff', pickup.x + 2, pickup.y - 2, 1, 2); rect('#bde7ff', pickup.x - 1, pickup.y, 3, 1); }
    }
    const p = game.player;
    const show = game.state !== 'over' && (game.state !== 'playing' || reduced.matches || warps.length || p.shield <= 0 || Math.floor(game.time * 9) % 2 === 0);
    if (show) {
      sprite(playerSprite, p.x, p.y, { '1': palette.player, '2': palette.playerAccent }, 1.4);
      if (game.state === 'playing') rect(palette.bullet, p.x - 14 - Math.floor(game.time * 14) % 3, p.y - 1, 6, 2);
    }
    for (const particle of particles) rect(particle.color, particle.x, particle.y, 2, 2);
    ctx.restore();
    if (game.state === 'paused' || game.state === 'over') {
      ctx.save(); ctx.globalAlpha = .65;
      rect(palette.paper, 0, 0, canvas.width, 210); ctx.restore();
    }
    ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(scene.mask, 0, 0); ctx.globalCompositeOperation = 'source-over';
  }
  function tick(timestamp) {
    frame = 0;
    const dt = Math.min(.04, last ? (timestamp - last) / 1000 : 0); last = timestamp;
    if (game.state === 'playing') {
      const control = { x: Number(keys.has('arrowright') || keys.has('d')) - Number(keys.has('arrowleft') || keys.has('a')), y: Number(keys.has('arrowdown') || keys.has('s')) - Number(keys.has('arrowup') || keys.has('w')), target };
      game.step(dt, control);
      for (const event of game.events) {
        if (event.type === 'over') {
          sync(); status.textContent = `Game Over. Score ${game.score}.`;
          clearTimeout(resetTimer); resetTimer = setTimeout(returnToReady, gameOverDelay);
        }
        else { burst(event); if (event.type === 'pickup') status.textContent = event.kind === 'power' ? 'Power up.' : 'Life restored.'; }
      }
      for (const particle of particles) { particle.x += particle.vx * dt; particle.y += particle.vy * dt; particle.life -= dt; }
      particles = particles.filter(item => item.life > 0);
      for (const warp of warps) warp.life -= dt;
      warps = warps.filter(warp => warp.life > 0);
      hud();
    }
    draw();
    if (game.state === 'playing') schedule();
  }
  function schedule() { if (!frame && visible && !world.hidden && !document.hidden) frame = requestAnimationFrame(tick); }
  addEventListener('theme:change', () => { scene = createPixelScene(canvas.width); draw(); });
  new IntersectionObserver(entries => { visible = entries[0].isIntersecting; if (!visible) pause(); else { last = 0; schedule(); } }, { threshold: .3 }).observe(canvas);
  new ResizeObserver(() => {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const width = Math.round(210 * bounds.width / bounds.height);
    if (width === canvas.width) return;
    canvas.width = width; canvas.height = 210; ctx.imageSmoothingEnabled = false;
    game.resize(width - 48, 142); target = null; particles = []; warps = [];
    scene = createPixelScene(width); positionPlaneButton(); draw();
  }).observe(canvas);
  sync();
})();

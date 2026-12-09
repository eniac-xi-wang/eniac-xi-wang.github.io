(() => {
  const header = document.getElementById('flight-header');
  const navigation = document.getElementById('timeline-surface');
  const viewport = document.getElementById('timeline-viewport');
  const track = document.getElementById('timeline-track');
  let items = [...track.querySelectorAll('.timeline-item')];
  let posts = [...document.querySelectorAll('.portal-post')];
  const notes = document.getElementById('notes');
  const filters = notes.querySelector('.post-filters');
  const search = notes.querySelector('.post-search');
  const plane = document.getElementById('timeline-plane');
  const world = document.getElementById('game-world');
  const exit = document.getElementById('game-exit');
  const effect = new PixelDissolve(world, document.getElementById('game'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let stops = [], timelineFrame = 0, switching = null, sliding = null, trackOffset = 0;
  const clamp = value => Math.max(0, Math.min(1, value));

  function updateTimeline(immediate = false) {
    timelineFrame = 0;
    if (navigation.hidden || switching || (sliding && !immediate) || !posts.length || !stops.length) return;
    const available = posts.map((post, index) => ({ post, index })).filter(({ post }) => !post.hidden);
    if (!available.length) {
      items.forEach(item => item.removeAttribute('aria-current'));
      trackOffset = 0;
      track.style.transform = 'translateX(0px)';
      return;
    }
    const readingTop = Math.max(header.getBoundingClientRect().bottom, filters.getBoundingClientRect().bottom, search.getBoundingClientRect().bottom);
    const readingHeight = Math.max(1, innerHeight - readingTop);
    const visibility = available.map(({ post }) => {
      const bounds = post.getBoundingClientRect();
      const visible = Math.max(0, Math.min(bounds.bottom, innerHeight) - Math.max(bounds.top, readingTop));
      return visible / Math.min(bounds.height, readingHeight);
    });
    let current = visibility.findIndex(ratio => ratio >= .5);
    if (current < 0) current = visibility.indexOf(Math.max(...visibility));
    const focused = available.findIndex(({ post }) => post.contains(document.activeElement));
    if (focused >= 0 && visibility[focused] > 0) current = focused;
    current = available[current].index;
    trackOffset = -stops[current];
    track.style.transform = `translateX(${trackOffset}px)`;
    items.forEach((item, index) => {
      if (index === current) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
  }
  function scheduleTimeline() {
    if (!timelineFrame) timelineFrame = requestAnimationFrame(() => updateTimeline());
  }
  function measureTimeline(immediate = false) {
    if (navigation.hidden || sliding || !items.length) return;
    track.style.paddingLeft = `${Math.max(0, plane.offsetLeft - 32)}px`;
    const visibleItems = items.filter(item => !item.hidden);
    const first = visibleItems[0]?.offsetLeft || 0;
    stops = items.map(item => item.hidden ? 0 : item.offsetLeft - first);
    if (immediate === true) {
      cancelAnimationFrame(timelineFrame);
      updateTimeline(true);
    } else scheduleTimeline();
  }

  function finishSlide() {
    if (!sliding) return;
    const previous = sliding;
    sliding = null;
    previous.animations.forEach(animation => animation.cancel());
    previous.departing.remove();
    viewport.inert = false;
    measureTimeline();
  }

  function filterTimeline({ entries, animate }) {
    posts = [...notes.querySelectorAll('.portal-post')];
    if (items.length === entries.length && items.every((item, i) => item.dataset.post === entries[i].slug)) {
      measureTimeline();
      return;
    }
    const shouldSlide = animate && !reduced.matches && !navigation.hidden && !switching;
    let departing;
    if (shouldSlide) {
      departing = document.createElement('div');
      departing.className = 'timeline-departing';
      departing.setAttribute('aria-hidden', 'true');
      departing.inert = true;
      const oldTrack = track.cloneNode(true);
      oldTrack.removeAttribute('id');
      oldTrack.style.transform = getComputedStyle(track).transform;
      departing.append(oldTrack);
    }
    finishSlide();
    track.querySelector('.timeline-group').innerHTML = entries.map(entry => entry.timeline).join('');
    items = [...track.querySelectorAll('.timeline-item')];
    trackOffset = 0;
    track.style.transform = 'translateX(0px)';
    stops = [];
    measureTimeline(true);
    if (!shouldSlide) return;

    navigation.append(departing);
    viewport.inert = true;
    const distance = viewport.clientWidth;
    const timing = { duration: 620, easing: 'cubic-bezier(.22, .7, .25, 1)' };
    const animations = [
      track.animate([
        { transform: `translateX(${trackOffset + distance}px)` },
        { transform: `translateX(${trackOffset}px)` }
      ], timing),
      departing.animate([{ transform: 'translateX(0px)' }, { transform: `translateX(${-distance}px)` }], timing)
    ];
    const motion = { animations, departing };
    sliding = motion;
    animations[0].finished.then(() => { if (sliding === motion) finishSlide(); }, () => {});
  }
  addEventListener('scroll', scheduleTimeline, { passive: true });
  addEventListener('resize', () => { finishSlide(); measureTimeline(); });
  notes.addEventListener('focusin', scheduleTimeline);
  notes.addEventListener('posts:filter', event => {
    if (event.detail) filterTimeline(event.detail);
    else measureTimeline();
  });
  notes.addEventListener('focusout', () => queueMicrotask(scheduleTimeline));
  track.addEventListener('focusin', event => {
    const item = event.target.closest('.timeline-item');
    const index = items.indexOf(item);
    if (!posts[index]) return;
    const filterBounds = filters.getBoundingClientRect(), searchBounds = search.getBoundingClientRect();
    const toolbarHeight = Math.max(filterBounds.bottom, searchBounds.bottom) - Math.min(filterBounds.top, searchBounds.top);
    const top = posts[index].getBoundingClientRect().top + scrollY - header.clientHeight - toolbarHeight;
    scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    scheduleTimeline();
  });

  function drawDissolve(progress, mode) {
    const width = Math.round(world.clientWidth), height = Math.round(world.clientHeight);
    effect.resize(width, height);
    effect.draw(context => {
      const cell = width / 3 < 180 ? 6 : 8;
      const phase = mode === 'game' ? progress : 1 - progress;
      const rows = Math.ceil(height / cell);
      for (let row = 0; row < rows; row++) {
        const delay = row / Math.max(1, rows - 1) * .68;
        const amount = clamp((phase - delay) / .32);
        const eased = amount * amount * (3 - 2 * amount);
        const side = cell * eased;
        if (side <= 0) continue;
        if (side >= cell) { context.fillRect(0, row * cell, width, cell); continue; }
        const inset = (cell - side) / 2;
        for (let x = 0; x < width; x += cell) {
          context.fillRect(x + inset, row * cell + inset, side, side);
        }
      }
    });
  }

  function finishSwitch() {
    if (!switching) return;
    const { mode, frame } = switching;
    cancelAnimationFrame(frame);
    const gameMode = mode === 'game';
    navigation.hidden = gameMode;
    navigation.inert = gameMode;
    navigation.setAttribute('aria-hidden', String(gameMode));
    world.hidden = !gameMode;
    world.inert = !gameMode;
    world.setAttribute('aria-hidden', String(!gameMode));
    effect.clear();
    header.dataset.mode = mode;
    switching = null;
    header.classList.remove('is-switching');
    plane.disabled = exit.disabled = false;
    if (gameMode) {
      world.dispatchEvent(new Event('flight:start'));
    } else {
      world.dispatchEvent(new Event('flight:reset'));
      plane.focus({ preventScroll: true });
      measureTimeline();
    }
  }

  function switchMode(mode) {
    if (switching || mode === header.dataset.mode) return;
    finishSlide();
    if (mode === 'nav') world.dispatchEvent(new Event('flight:pause'));
    switching = { mode, frame: 0, started: performance.now() };
    plane.disabled = exit.disabled = true;
    navigation.inert = world.inert = true;
    navigation.setAttribute('aria-hidden', 'true');
    world.setAttribute('aria-hidden', 'true');
    header.classList.add('is-switching');
    header.dataset.layout = mode;
    navigation.hidden = world.hidden = false;
    if (reduced.matches || !effect.supported) { finishSwitch(); return; }
    drawDissolve(0, mode);
    function animate(time) {
      if (!switching) return;
      const progress = Math.min(1, (time - switching.started) / 1000);
      drawDissolve(progress, mode);
      if (progress < 1) switching.frame = requestAnimationFrame(animate);
      else finishSwitch();
    }
    switching.frame = requestAnimationFrame(animate);
  }

  plane.addEventListener('click', () => switchMode('game'));
  exit.addEventListener('click', () => switchMode('nav'));
  world.addEventListener('flight:finished', () => switchMode('nav'));
  document.addEventListener('click', event => {
    if (event.target.closest('a[href="#game-world"]')) {
      event.preventDefault();
      scrollTo({ top: 0, behavior: reduced.matches ? 'instant' : 'smooth' });
      switchMode('game');
    }
  });
  reduced.addEventListener('change', () => {
    finishSlide();
    if (switching) finishSwitch();
  });
  new ResizeObserver(() => measureTimeline()).observe(viewport);
  new ResizeObserver(scheduleTimeline).observe(notes);
  measureTimeline();
  if (location.hash === '#game-world') switchMode('game');
})();

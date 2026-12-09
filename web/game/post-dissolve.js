(() => {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const steps = 32;
  const states = new WeakMap();
  const activeStates = new Set();
  const smooth = value => {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  };

  function geometry(width, height) {
    const cell = width < 180 ? 6 : 8;
    const leftFade = Math.min(width, cell * (width < 180 ? 9 : 12));
    const columns = [];
    for (let x = 0; x < leftFade; x += cell) {
      columns.push({
        x,
        resting: Math.round(cell * smooth((x + cell / 2) / leftFade)),
        expanded: Math.round(cell * smooth((x + cell / 2) / (leftFade * .5)))
      });
    }
    return { width, height, cell, leftFade, columns };
  }

  function display(state, position) {
    state.current = position;
    if (!state.geometry) return;
    const { width, height, cell, leftFade, columns } = state.geometry;
    state.effect.draw(paint => {
      paint.fillRect(leftFade, 0, width - leftFade, height);
      for (const { x, resting, expanded } of columns) {
        const side = resting + (expanded - resting) * position / steps;
        const inset = (cell - side) / 2;
        for (let y = 0; y < height; y += cell) {
          paint.fillRect(x + inset, y + inset, side, side);
        }
      }
    });
  }

  function update(state) {
    const active = state.hovered || state.title.matches(':focus-visible');
    state.image.classList.toggle('is-active', active);
    if (!state.geometry) return;
    const target = active ? steps : 0;
    if (target === state.target && (state.animation || state.current === target)) return;
    state.target = target;
    cancelAnimationFrame(state.animation);
    state.animation = 0;
    if (reducedMotion.matches) {
      display(state, target);
      return;
    }
    const start = performance.now(), from = state.current;
    const animate = now => {
      const progress = Math.min(1, (now - start) / 280);
      display(state, from + (target - from) * smooth(progress));
      state.animation = progress < 1 ? requestAnimationFrame(animate) : 0;
    };
    state.animation = requestAnimationFrame(animate);
  }

  function resize(state) {
    const bounds = state.image.getBoundingClientRect();
    const width = Math.round(bounds.width), height = Math.round(bounds.height);
    if (!width || !height || state.size === `${width}:${height}`) return;
    state.size = `${width}:${height}`;
    state.geometry = geometry(width, height);
    state.effect.resize(width, height);
    display(state, state.current);
    state.image.classList.add('pixel-dissolve-ready');
    update(state);
  }

  const observer = new ResizeObserver(entries => {
    for (const { target } of entries) resize(states.get(target));
  });

  function initialize() {
  for (const image of document.querySelectorAll('.post-art-link')) {
    if (states.has(image)) continue;
    const row = image.closest('.post-layout');
    const title = row.querySelector('.post-title .post-link');
    if (!title) continue;
    const state = { image, title, effect: new PixelDissolve(image), current: 0, target: 0, animation: 0, hovered: title.matches(':hover'), geometry: null, size: '' };
    states.set(image, state);
    activeStates.add(state);
    if (state.effect.supported) {
      observer.observe(image);
      resize(state);
    }
    title.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return;
      state.hovered = true; update(state);
    });
    title.addEventListener('pointerleave', () => { state.hovered = false; update(state); });
    title.addEventListener('focusin', () => update(state));
    title.addEventListener('focusout', () => queueMicrotask(() => update(state)));
    update(state);
  }
  }
  reducedMotion.addEventListener('change', () => {
    for (const state of activeStates) {
      cancelAnimationFrame(state.animation);
      state.animation = 0;
      display(state, state.target);
    }
  });
  const notes = document.getElementById('notes');
  addEventListener('theme:change', () => {
    for (const state of activeStates) display(state, state.current);
  });
  notes.addEventListener('posts:before-render', () => {
    for (const state of activeStates) {
      observer.unobserve(state.image);
      cancelAnimationFrame(state.animation);
      states.delete(state.image);
    }
    activeStates.clear();
  });
  notes.addEventListener('posts:render', initialize);
  initialize();
})();

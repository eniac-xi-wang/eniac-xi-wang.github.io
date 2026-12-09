(() => {
  const notes = document.getElementById('notes');
  const header = document.getElementById('flight-header');
  new ResizeObserver(() => {
    notes.style.setProperty('--header-height', `${header.getBoundingClientRect().height}px`);
  }).observe(header);
  const list = document.getElementById('post-list');
  const pagination = notes.querySelector('.post-pagination');
  const pageCount = pagination.querySelector('.page-count');
  const pageButtons = [...pagination.querySelectorAll('button')];
  const errorMessage = notes.querySelector('.listing-error');
  const { load, config } = window.ListingData;
  const categoryButtons = [...notes.querySelectorAll('.post-filters button')];
  const filters = notes.querySelector('.post-filters');
  const marker = filters.querySelector('.filter-marker');
  const query = document.getElementById('post-query');
  const column = notes.querySelector('.article-column');
  const surface = notes.querySelector('.listing-surface');
  const context = notes.querySelector('.filter-context');
  const description = document.getElementById('filter-description');
  const status = document.getElementById('search-status');
  const empty = notes.querySelector('.empty-list');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const effect = new PixelDissolve(surface);
  const renamed = { '交互实验': '项目', '像素手记': '手记' };
  function readURL() {
    const parameters = new URLSearchParams(location.search);
    let category = parameters.get('category') || '';
    category = renamed[category] || category;
    if (!categoryButtons.some(button => button.dataset.category === category)) category = '';
    const number = Number(parameters.get('page'));
    return { category, query: (parameters.get('q') || '').trim(), page: Number.isSafeInteger(number) && number > 0 ? number : 1 };
  }
  let applied = null, requested = readURL(), failed = null;
  let busy = false, finishMask = null, heightAnimation = null, composing = false, historyMode = 'replace';
  query.value = requested.query;
  const same = (a, b) => a && a.category === b.category && a.query === b.query && a.page === b.page;
  const smooth = value => {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  };

  function positionMarker() {
    const active = categoryButtons.find(button => button.dataset.category === requested.category);
    marker.style.transform = `translateX(${active.offsetLeft + active.offsetWidth / 2 - 2}px)`;
  }
  function selectCategory() {
    categoryButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.category === requested.category)));
    positionMarker();
  }
  new ResizeObserver(positionMarker).observe(filters);
  document.fonts.ready.then(positionMarker);

  function render(state, result, animate) {
    state.page = result.page;
    requested.page = result.page;
    selectCategory();
    notes.dispatchEvent(new Event('posts:before-render'));
    list.innerHTML = result.entries.map(entry => entry.html).join('');
    [...list.children].forEach((post, i) => post.classList.toggle('is-following', i > 0));
    notes.dispatchEvent(new Event('posts:render'));
    context.hidden = !state.category && !state.query;
    description.textContent = [state.category, `${result.total} 篇`].filter(Boolean).join(' · ');
    empty.hidden = result.total > 0;
    const pages = Math.max(1, Math.ceil(result.total / config.pageSize));
    pagination.hidden = pages === 1;
    pageCount.textContent = `${state.page} / ${pages}`;
    pageButtons[0].disabled = state.page === 1;
    pageButtons[1].disabled = state.page === pages;
    status.textContent = `共 ${result.total} 篇文章，第 ${state.page} / ${pages} 页`;
    const url = new URL(location.href);
    url.searchParams.delete('month');
    for (const [key, value] of [['category', state.category], ['q', state.query], ['page', state.page > 1 ? String(state.page) : '']]) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (historyMode === 'push' && url.href !== location.href) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    notes.dispatchEvent(new CustomEvent('posts:filter', { detail: { entries: result.entries, animate } }));
    applied = { ...state };
  }

  function dissolve(incoming, duration) {
    if (reduced.matches || !effect.supported) return Promise.resolve();
    const layers = [{ target: surface, effect }];
    const cell = surface.clientWidth / 3 < 180 ? 6 : 8;
    const fields = layers.filter(layer => layer.effect.supported).map(layer => {
      const bounds = layer.target.getBoundingClientRect();
      const readingTop = Math.max(0, header.getBoundingClientRect().bottom,
        filters.getBoundingClientRect().bottom, notes.querySelector('.post-search').getBoundingClientRect().bottom);
      const top = Math.max(bounds.top, readingTop);
      const width = Math.ceil(layer.target.clientWidth);
      const height = Math.max(0, Math.ceil(Math.min(bounds.bottom, innerHeight) - top));
      // Dissolve the visible part of a long page, including its bottom pagination.
      layer.effect.canvas.style.top = `${Math.max(0, top - bounds.top)}px`;
      layer.effect.resize(width, height);
      return { ...layer, width, height, rows: Math.ceil(height / cell), columns: Math.ceil(width / cell) };
    }).filter(layer => layer.width && layer.height);
    if (!fields.length) return Promise.resolve();
    return new Promise(resolve => {
      let frame = 0;
      const started = performance.now();
      const finish = () => {
        cancelAnimationFrame(frame);
        finishMask = null;
        resolve();
      };
      finishMask = finish;
      function draw(now) {
        const progress = Math.min(1, (now - started) / duration);
        for (const { effect: layerEffect, width, rows, columns } of fields) layerEffect.draw(paint => {
          for (let row = 0; row < rows; row++) {
            const rowDelay = row / Math.max(1, rows - 1) * .48;
            const earliest = (progress - rowDelay) / .4;
            const latest = (progress - rowDelay - .12) / .4;
            if (earliest <= 0 || latest >= 1) {
              if (incoming ? latest >= 1 : earliest <= 0) paint.fillRect(0, row * cell, width, cell);
              continue;
            }
            for (let col = 0; col < columns; col++) {
              const variation = ((col * 17 + row * 31) % 23) / 23 * .12;
              const amount = smooth((progress - rowDelay - variation) / .4);
              const side = cell * (incoming ? amount : 1 - amount);
              if (side <= 0) continue;
              const inset = (cell - side) / 2;
              paint.fillRect(col * cell + inset, row * cell + inset, side, side);
            }
          }
        });
        if (progress < 1) frame = requestAnimationFrame(draw);
        else finish();
      }
      draw(started);
    });
  }

  async function transition() {
    if (busy || same(applied, requested)) return;
    busy = true;
    errorMessage.hidden = true;
    filters.setAttribute('aria-busy', 'true');
    column.setAttribute('aria-busy', 'true');
    try {
      while (!same(applied, requested)) {
        const state = { ...requested };
        let result;
        status.textContent = '正在加载文章';
        try { result = await load(state); }
        catch (error) {
          if (!same(state, requested)) continue;
          throw error;
        }
        if (!same(state, requested)) continue;
        const animate = Boolean(applied);
        column.classList.add('is-changing');
        surface.inert = true;
        const before = surface.offsetHeight;
        column.style.height = `${before}px`;
        if (animate) await dissolve(false, 280);
        if (!same(state, requested)) continue;
        if (animate) {
          const top = notes.getBoundingClientRect().top + scrollY - header.clientHeight;
          scrollTo({ top: Math.max(0, top), behavior: 'instant' });
        }
        render(state, result, animate);
        const after = surface.offsetHeight;
        column.style.height = `${after}px`;
        if (animate && !reduced.matches) {
          heightAnimation = column.animate([{ height: `${before}px` }, { height: `${after}px` }], {
            duration: 360, easing: 'cubic-bezier(.4, 0, .2, 1)'
          });
        }
        if (animate) await dissolve(true, 400);
        heightAnimation?.finish();
        heightAnimation = null;
      }
    } catch {
      failed = { ...requested };
      if (applied) { requested = { ...applied }; selectCategory(); }
      errorMessage.hidden = false;
      status.textContent = '加载失败，当前文章已保留，可重试。';
    } finally {
      effect.clear();
      filters.removeAttribute('aria-busy');
      column.style.removeProperty('height');
      column.classList.remove('is-changing');
      column.removeAttribute('aria-busy');
      surface.inert = false;
      busy = false;
      notes.dispatchEvent(new Event('posts:filter'));
    }
  }

  function request(state, mode = 'push') {
    requested = { ...state };
    historyMode = mode;
    selectCategory();
    transition();
  }
  categoryButtons.forEach(button => button.addEventListener('click', () => {
    request({ ...requested, category: button.dataset.category, page: 1 });
  }));
  query.addEventListener('compositionstart', () => { composing = true; });
  query.addEventListener('compositionend', () => { composing = false; });
  query.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.isComposing || composing || event.keyCode === 229)) event.preventDefault();
  });
  notes.querySelector('.post-search').addEventListener('submit', event => {
    event.preventDefault();
    if (composing) return;
    request({ ...requested, query: query.value.trim(), page: 1 });
  });
  document.getElementById('clear-filters').addEventListener('click', () => {
    query.value = '';
    categoryButtons[0].focus({ preventScroll: true });
    request({ category: '', query: '', page: 1 });
  });
  pageButtons.forEach(button => button.addEventListener('click', () => {
    request({ ...requested, page: Math.max(1, requested.page + Number(button.dataset.pageStep)) });
  }));
  document.getElementById('retry-listing').addEventListener('click', () => {
    if (failed) request(failed, historyMode);
  });
  addEventListener('popstate', () => {
    const state = readURL();
    query.value = state.query;
    request(state, 'replace');
  });
  const finishMotion = () => {
    finishMask?.();
    heightAnimation?.finish();
  };
  reduced.addEventListener('change', finishMotion);
  addEventListener('resize', finishMotion);
  selectCategory();
  transition();
  requestAnimationFrame(() => filters.classList.add('is-ready'));
})();

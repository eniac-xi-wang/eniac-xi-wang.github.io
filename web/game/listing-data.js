(() => {
  const config = JSON.parse(document.getElementById('listing-config').textContent);
  const cache = new Map();
  const dataURL = file => new URL(`data/${file}?v=${config.revision}`, location.href).href;
  const initialTimeline = [...document.querySelectorAll('.timeline-item')];
  const initial = [...document.querySelectorAll('.portal-post')].map((post, i) => {
    const copy = post.cloneNode(true);
    copy.querySelectorAll('.pixel-dissolve-canvas').forEach(canvas => canvas.remove());
    copy.querySelectorAll('.pixel-dissolve-ready').forEach(image => image.classList.remove('pixel-dissolve-ready'));
    return { slug: post.dataset.post, html: copy.outerHTML, timeline: initialTimeline[i].outerHTML };
  });
  cache.set('all-1', Promise.resolve({ entries: initial }));

  async function loadPage(key, page) {
    const name = `${key}-${page}`;
    if (!cache.has(name)) {
      const pending = fetch(dataURL(`${name}.json`)).then(response => {
        if (!response.ok) throw new Error('Listing data unavailable');
        return response.json();
      }).catch(error => { cache.delete(name); throw error; });
      cache.set(name, pending);
      if (cache.size > 24) cache.delete(cache.keys().next().value);
    }
    return cache.get(name);
  }

  let worker, workerUnavailable = !window.Worker, nextId = 0, fallbackIndex;
  const pendingSearches = new Map();
  async function search(state) {
    if (!workerUnavailable) {
      if (!worker) {
        try {
          worker = new Worker('search-worker.js?v=1');
          worker.onmessage = ({ data }) => {
            const pending = pendingSearches.get(data.id);
            if (!pending) return;
            pendingSearches.delete(data.id);
            if (data.error) pending.reject(new Error('Search data unavailable'));
            else pending.resolve(data);
          };
          worker.onerror = () => {
            workerUnavailable = true;
            worker.terminate(); worker = null;
            pendingSearches.forEach(pending => pending.reject(new Error('Worker unavailable')));
            pendingSearches.clear();
          };
        } catch { workerUnavailable = true; }
      }
      if (worker) {
        try {
          return await new Promise((resolve, reject) => {
            const id = ++nextId;
            pendingSearches.set(id, { resolve, reject });
            worker.postMessage({ id, url: dataURL('search-index.json'), ...state, pageSize: config.pageSize });
          });
        } catch (error) { if (!workerUnavailable) throw error; }
      }
    }
    // Static hosts and browsers that block workers retain the same on-demand search.
    if (!fallbackIndex) fallbackIndex = fetch(dataURL('search-index.json')).then(response => {
      if (!response.ok) throw new Error('Search data unavailable');
      return response.json();
    }).catch(error => { fallbackIndex = null; throw error; });
    const tokens = state.query.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (await fallbackIndex).filter(post => (!state.category || post.category === state.category) && tokens.every(token => post.text.includes(token)));
    const page = Math.min(state.page, Math.max(1, Math.ceil(matches.length / config.pageSize)));
    return { total: matches.length, page, matches: matches.slice((page - 1) * config.pageSize, page * config.pageSize) };
  }

  async function load(state) {
    if (!state.query) {
      const collection = config.collections.find(item => item.category === state.category);
      const page = Math.min(state.page, Math.max(1, Math.ceil(collection.total / config.pageSize)));
      const { entries } = await loadPage(collection.key, page);
      return { entries, total: collection.total, page };
    }
    const result = await search(state);
    const pages = [...new Set(result.matches.map(match => match.page))];
    const chunks = await Promise.all(pages.map(page => loadPage('all', page)));
    const entries = new Map(chunks.flatMap(chunk => chunk.entries).map(entry => [entry.slug, entry]));
    return { ...result, entries: result.matches.map(match => entries.get(match.slug)) };
  }
  window.ListingData = { load, config };
})();

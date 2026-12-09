// Loaded only after a submitted, non-empty search. Keep full-text scans off the UI thread.
let indexPromise, cachedKey = '', cachedMatches;
self.onmessage = async ({ data: { id, url, query, category, page, pageSize } }) => {
  try {
    if (!indexPromise) {
      indexPromise = fetch(url).then(response => {
        if (!response.ok) throw new Error('Search data unavailable');
        return response.json();
      }).catch(error => { indexPromise = null; throw error; });
    }
    const index = await indexPromise;
    const tokens = query.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
    const key = JSON.stringify([category, tokens]);
    if (!cachedMatches || key !== cachedKey) {
      cachedMatches = index.filter(post => (!category || post.category === category) && tokens.every(token => post.text.includes(token)));
      cachedKey = key;
    }
    const total = cachedMatches.length;
    const current = Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)));
    const matches = cachedMatches.slice((current - 1) * pageSize, current * pageSize).map(({ slug, page }) => ({ slug, page }));
    self.postMessage({ id, total, page: current, matches });
  } catch {
    self.postMessage({ id, error: true });
  }
};

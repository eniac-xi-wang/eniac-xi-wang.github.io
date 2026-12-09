'use strict';

let indexPromise;
let generation = 0;

function loadIndex(url) {
  if (!indexPromise) {
    indexPromise = fetch(url).then(response => {
      if (!response.ok) throw new Error('Search index could not be loaded.');
      return response.json();
    }).then(index => {
      if (!Array.isArray(index.posts) || !Number.isInteger(index.pageSize) || index.pageSize < 1 || index.pageSize > 100) throw new Error('Invalid search index.');
      if (!index.posts.every(post => typeof post.text === 'string' && typeof post.html === 'string')) throw new Error('Invalid search entry.');
      return index;
    }).catch(error => { indexPromise = undefined; throw error; });
  }
  return indexPromise;
}

self.onmessage = async event => {
  const request = event.data;
  const current = ++generation;
  if (request.type === 'cancel') return;
  if (request.type !== 'search') return;
  try {
    const index = await loadIndex(request.indexURL);
    if (current !== generation) return;
    const terms = [...new Set(String(request.query).normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean))];
    const matches = [];
    for (let i = 0; i < index.posts.length; i++) {
      if (terms.every(term => index.posts[i].text.includes(term))) matches.push(i);
      if ((i + 1) % 256 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (current !== generation) return;
      }
    }
    const pages = Math.max(1, Math.ceil(matches.length / index.pageSize));
    const requestedPage = Number.isSafeInteger(request.page) && request.page > 0 ? request.page : 1;
    const page = Math.min(pages, requestedPage);
    const offset = (page - 1) * index.pageSize;
    const rows = matches.slice(offset, offset + index.pageSize).map(i => index.posts[i].html);
    if (current === generation) self.postMessage({id: request.id, total: matches.length, page, pages, rows});
  } catch (_) {
    if (current === generation) self.postMessage({id: request.id, error: true});
  }
};

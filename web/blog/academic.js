(() => {
  'use strict';
  const searchToggle = document.querySelector('[data-search-toggle]');
  const searchForm = document.querySelector('.site-search');
  const searchInput = searchForm.querySelector('input');
  const header = document.querySelector('.site-header');
  const updateHeader = () => document.documentElement.style.setProperty('--header-height', `${header.getBoundingClientRect().height}px`);
  if ('ResizeObserver' in window) new ResizeObserver(updateHeader).observe(header);
  window.addEventListener('resize', updateHeader, { passive: true });
  updateHeader();
  const showSearch = (open, focus = false) => {
    searchForm.hidden = !open;
    searchToggle.setAttribute('aria-expanded', String(open));
    updateHeader();
    if (focus) (open ? searchInput : searchToggle).focus();
  };
  document.addEventListener('article-search-open', () => showSearch(true));
  searchToggle.addEventListener('click', () => showSearch(searchForm.hidden, true));
  searchForm.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); showSearch(false, true); }
  });

  const toc = document.querySelector('.toc');
  if (toc) {
    const links = [...toc.querySelectorAll('nav a')];
    const targets = links.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))));
    const small = matchMedia('(max-width: 900px)');
    toc.open = !small.matches;
    small.addEventListener('change', event => { toc.open = !event.matches; });
    let ticking = false;
    const updateProgress = () => {
      ticking = false;
      const threshold = header.getBoundingClientRect().bottom + 70;
      let active = 0;
      targets.forEach((target, index) => { if (target && target.getBoundingClientRect().top <= threshold) active = index; });
      links.forEach((link, index) => {
        if (index === active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    };
    window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(updateProgress); } }, { passive: true });
    window.addEventListener('resize', updateProgress, { passive: true });
    links.forEach(link => link.addEventListener('click', () => { if (small.matches) toc.open = false; }));
    updateProgress();
  }

  Promise.all([
    document.fonts.load('400 16px "Petrona"', 'Article & Research'),
    document.fonts.load('italic 400 16px "Petrona"', 'Research'),
    document.fonts.load('400 16px "Source Han Serif"', '研究笔记'),
    document.fonts.load('500 26px "Source Han Serif"', '论文阅读')
  ]).then(fonts => { document.body.dataset.fontsReady = String(fonts.every(font => font.length > 0)); });
})();

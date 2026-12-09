(() => {
  const toc = document.getElementById('article-toc');
  const links = [...toc.querySelectorAll('a[href^="#"]')];
  const headings = links.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))));
  const track = document.querySelector('.toc-track');
  const plane = document.querySelector('.toc-plane');
  const route = document.querySelector('.route-progress');
  const details = document.getElementById('toc-details');
  const mobile = matchMedia('(max-width: 700px)');
  let active = -1, furthest = -1, requestedFrame = 0;
  function placePlane(index) {
    const link = links[index];
    if (!link || !details.open) return;
    const trackTop = track.getBoundingClientRect().top;
    const center = item => item.getBoundingClientRect().top - trackTop + item.offsetHeight / 2;
    const y = center(link), start = center(links[0]);
    plane.style.transform = `translateY(${y - 9}px)`;
    track.style.setProperty('--route-start', `${start}px`);
    track.style.setProperty('--route-tail', `${track.offsetHeight - center(links.at(-1))}px`);
    route.style.height = `${Math.max(0, center(links[furthest]) - start)}px`;
  }
  function update() {
    requestedFrame = 0;
    if (!headings.length) return;
    let index = 0;
    headings.forEach((heading, i) => { if (heading && heading.getBoundingClientRect().top <= (mobile.matches ? 110 : 135)) index = i; });
    const atBottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
    if (atBottom) index = headings.length - 1;
    if (index !== active) {
      active = index;
      furthest = Math.max(furthest, active);
      links.forEach((link, i) => {
        if (i === active) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
        link.classList.toggle('is-read', i <= furthest && i !== active);
      });
      document.getElementById('current-heading').textContent = headings[active].textContent;
    }
    placePlane(active);
  }
  const schedule = () => { if (!requestedFrame) requestedFrame = requestAnimationFrame(update); };
  function layout() { details.open = !mobile.matches; schedule(); }
  links.forEach(link => link.addEventListener('click', () => { if (mobile.matches) details.open = false; schedule(); }));
  details.addEventListener('toggle', schedule);
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  addEventListener('hashchange', schedule);
  addEventListener('pageshow', schedule);
  mobile.addEventListener('change', layout);
  document.fonts.ready.then(schedule);
  layout();
})();

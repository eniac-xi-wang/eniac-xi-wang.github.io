(() => {
  const glyphs = {
    '0': ['01110','11011','11011','11011','11011','11011','01110'],
    '1': ['00100','01100','00100','00100','00100','00100','01110'],
    '2': ['01110','10001','00001','00010','00100','01000','11111'],
    '3': ['11110','00001','00001','01110','00001','00001','11110'],
    '4': ['00010','00110','01010','10010','11111','00010','00010'],
    '5': ['11111','10000','10000','11110','00001','00001','11110'],
    '6': ['01110','10000','10000','11110','10001','10001','01110'],
    '7': ['11111','00001','00010','00100','01000','01000','01000'],
    '8': ['01110','10001','10001','01110','10001','10001','01110'],
    '9': ['01110','10001','10001','01111','00001','00001','01110'],
    'A': ['01110','10001','10001','11111','10001','10001','10001'],
    'E': ['11111','10000','10000','11110','10000','10000','11111'],
    'G': ['01110','10001','10000','10111','10001','10001','01110'],
    'M': ['10001','11011','10101','10101','10001','10001','10001'],
    'O': ['01110','10001','10001','10001','10001','10001','01110'],
    'P': ['11110','10001','10001','11110','10000','10000','10000'],
    'R': ['11110','10001','10001','11110','10100','10010','10001'],
    'S': ['01111','10000','10000','01110','00001','00001','11110'],
    'U': ['10001','10001','10001','10001','10001','10001','01110'],
    'V': ['10001','10001','10001','10001','10001','01010','00100'],
    '■': ['00000','00000','01110','01110','01110','00000','00000'],
    '□': ['00000','00000','01110','01010','01110','00000','00000']
  };
  globalThis.setPixelText = (element, text, scale = 2, label = text) => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const path = document.createElementNS(ns, 'path');
    let cursor = 0, outline = '';
    for (const letter of text.toUpperCase()) {
      if (letter === ' ') { cursor += 4; continue; }
      const glyph = glyphs[letter];
      if (!glyph) continue;
      glyph.forEach((row, y) => [...row].forEach((cell, x) => { if (cell === '1') outline += `M${cursor + x} ${y}h1v1h-1z`; }));
      cursor += 6;
    }
    const width = Math.max(1, cursor - 1);
    svg.setAttribute('viewBox', `0 0 ${width} 7`);
    svg.setAttribute('width', width * scale); svg.setAttribute('height', 7 * scale);
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'pixel-type');
    svg.setAttribute('shape-rendering', 'crispEdges');
    path.setAttribute('d', outline); path.setAttribute('fill', 'currentColor'); svg.append(path);
    const accessible = document.createElement('span'); accessible.className = 'sr-only'; accessible.textContent = label;
    element.replaceChildren(svg, accessible);
  };
})();

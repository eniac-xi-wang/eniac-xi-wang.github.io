(() => {
  function createPixelScene(width) {
    const W = width, H = 210;
    const dark = document.documentElement.dataset.theme === 'dark';
    const palette = dark ? {
      clouds: ['#32354c', '#25314b', '#2d2944'], mountains: ['#292b43', '#22253a', '#1a1f2d'],
      orb: '#bca4ee', star: '#59668b', brightStar: '#aec7f2',
      island: ['#82aaff', '#665da3', '#444175', '#292c58'], islandEdge: '#91d6ff',
      player: '#d9edff', playerAccent: '#a78bf0', enemy: '#a7a5dc', enemyAccent: '#bb88ee',
      bullet: '#82d9ff', powered: '#c7b5ff', hostile: '#e18bea', flash: '#ffffff', trail: '#a2b5ff6b'
    } : {
      clouds: ['#e4e7f7', '#e8edf8', '#dee7f7'], mountains: ['#e4eaf7', '#d5def0', '#c4d2e9'],
      orb: '#d7d0f1', star: '#c7d5ee', brightStar: '#a9bce0',
      island: ['#7ea8df', '#8999c2', '#7180aa', '#596b93'], islandEdge: '#aacbed',
      player: '#5276bd', playerAccent: '#8667be', enemy: '#697dab', enemyAccent: '#9569b6',
      bullet: '#387eb9', powered: '#8556c0', hostile: '#ad4b9b', flash: '#425887', trail: '#9caed45c'
    };
    palette.paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
    const sky = document.createElement('canvas');
    const mask = document.createElement('canvas');
    let rocks;
    const noise = (n, seed = 1) => { const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); };
    const rectangle = (context, color, x, y, w, h) => { context.fillStyle = color; context.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  function cloud(context, x, y, size, color) {
    rectangle(context, color, x, y, size, 3);
    rectangle(context, color, x + size * .14, y - 4, size * .67, 5);
    rectangle(context, color, x + size * .35, y - 7, size * .28, 4);
  }
  function mountain(context, base, amplitude, color, seed) {
    context.fillStyle = color; context.beginPath(); context.moveTo(0, H);
    for (let x = 0; x <= W + 5; x += 5) {
      const y = Math.round((base + Math.sin(x / 71 + seed) * amplitude + Math.sin(x / 23 + seed) * 7) / 4) * 4;
      context.lineTo(x, y); context.lineTo(x + 5, y);
    }
    context.lineTo(W, H); context.closePath(); context.fill();
  }
  function island(context, x, y, size) {
    const cells = [[0, 0, 13, 2], [-2, 2, 17, 3], [0, 5, 14, 3], [2, 8, 10, 4], [4, 12, 7, 3], [5, 15, 4, 4], [6, 19, 2, 3]];
    for (let i = 0; i < cells.length; i++) {
      const [dx, dy, w, h] = cells[i];
      rectangle(context, palette.island[i === 0 ? 0 : i === 1 ? 1 : i % 2 ? 3 : 2], x + dx * size, y + dy * size, w * size, h * size);
    }
    rectangle(context, palette.islandEdge, x + size, y - size, size * 9, size);
    rectangle(context, '#514279', x + size * 9, y - size * 5, size * 2, size * 5);
    rectangle(context, '#c2a4ff', x + size * 8, y - size * 7, size * 4, size * 2);
    rectangle(context, '#836abd', x + size * 7, y - size * 5, size * 6, size * 2);
  }
  function makeScene() {
    sky.width = mask.width = W; sky.height = mask.height = H;
    const bg = sky.getContext('2d'); const m = mask.getContext('2d');
    bg.fillStyle = palette.paper; bg.fillRect(0, 0, W, H);
    for (let i = 0; i < (dark ? 80 : 12); i++) {
      const x = noise(i, 2) * W, y = noise(i, 7) * H * .7;
      rectangle(bg, i % 7 ? palette.star : palette.brightStar, x, y, 1, i % 11 ? 1 : 2);
    }
    // Daylight disk / crescent moon, with the same paper-colored sky as the page.
    const mx = W * .79, my = H * .25;
    for (let y = -12; y <= 12; y += 2) {
      const width = Math.floor(Math.sqrt(144 - y * y) / 2) * 2;
      rectangle(bg, palette.orb, mx - width, my + y, width * 2, 2);
    }
    if (dark) {
      for (let y = -10; y <= 10; y += 2) {
        const width = Math.floor(Math.sqrt(100 - y * y) / 2) * 2;
        rectangle(bg, palette.paper, mx + 6 - width, my - 3 + y, width * 2, 2);
      }
    }
    cloud(bg, W * .74, my + 10, W * .11, palette.clouds[0]);
    cloud(bg, W * .13, 60, W * .17, palette.clouds[1]);
    cloud(bg, W * .45, 46, W * .1, palette.clouds[2]);
    mountain(bg, 163, 15, palette.mountains[0], 2);
    mountain(bg, 181, 12, palette.mountains[1], 4);
    mountain(bg, 205, 15, palette.mountains[2], 7);
    rocks = [{ x: W * .22, y: H * .74, size: 1.35 }, { x: W * .76, y: H * .69, size: 1.1 }];
    for (const rock of rocks) island(bg, rock.x, rock.y, rock.size);
    island(bg, W * .055, H * .38, .62);
    island(bg, W * .92, H * .52, .65);
    rectangle(m, '#fff', 0, 0, W, H);
  }
    makeScene();
    return { sky, mask, palette };
  }
  globalThis.createPixelScene = createPixelScene;
})();

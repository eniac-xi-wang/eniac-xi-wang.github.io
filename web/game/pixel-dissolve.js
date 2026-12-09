(() => {
  let paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  addEventListener('theme:change', () => {
    paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  });
  class PixelDissolve {
    constructor(target, source = null) {
      this.target = target;
      this.source = source;
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'pixel-dissolve-canvas';
      this.canvas.setAttribute('aria-hidden', 'true');
      this.canvas.hidden = true;
      this.canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:5';
      this.mask = document.createElement('canvas');
      this.context = this.canvas.getContext('2d');
      this.paint = this.mask.getContext('2d');
      this.supported = Boolean(this.context && this.paint);
      target.append(this.canvas);
    }

    resize(width, height) {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      if (this.width === width && this.height === height && this.ratio === ratio) return;
      this.width = width; this.height = height; this.ratio = ratio;
      this.canvas.width = this.mask.width = Math.ceil(width * ratio);
      this.canvas.height = this.mask.height = Math.ceil(height * ratio);
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      this.paint.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    draw(drawPixels) {
      if (!this.supported || !this.width || !this.height) return;
      const { context, paint, canvas, mask } = this;
      paint.clearRect(0, 0, this.width, this.height);
      paint.fillStyle = '#fff';
      drawPixels(paint);
      context.globalCompositeOperation = 'source-over';
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (this.source) {
        if (canvas.hidden) {
          const origin = this.target.getBoundingClientRect();
          this.details = [...this.target.querySelectorAll('canvas.pixel-type')]
            .filter(item => !item.closest('[hidden]'))
            .map(item => {
              const bounds = item.getBoundingClientRect();
              return { item, x: bounds.left - origin.left, y: bounds.top - origin.top, width: bounds.width, height: bounds.height };
            });
        }
        context.imageSmoothingEnabled = false;
        context.drawImage(this.source, 0, 0, canvas.width, canvas.height);
        for (const detail of this.details) {
          context.drawImage(detail.item, detail.x * this.ratio, detail.y * this.ratio, detail.width * this.ratio, detail.height * this.ratio);
        }
        context.globalCompositeOperation = 'destination-in';
        this.target.classList.add('is-dissolving');
      } else {
        context.fillStyle = paper;
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.globalCompositeOperation = 'destination-out';
      }
      // Composite synchronously in one canvas; never serialize animation frames to images.
      context.drawImage(mask, 0, 0);
      this.canvas.hidden = false;
    }

    clear() {
      this.canvas.hidden = true;
      this.target.classList.remove('is-dissolving');
    }
  }
  window.PixelDissolve = PixelDissolve;
})();

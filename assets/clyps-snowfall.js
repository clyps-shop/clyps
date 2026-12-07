/**
 * clyps Snowfall
 * Subtle canvas snow: small sharp flakes (background) and a few large soft flakes (foreground).
 * Flakes are drawn from two pre-rendered sprites (no ctx.filter, no shadowBlur), so a frame
 * costs only a handful of drawImage calls.
 */
(function () {
  'use strict';

  if (!window.customElements || customElements.get('clyps-snowfall')) return;

  var STORAGE_KEY = 'clyps-snowfall-hidden';
  var MOBILE_BREAKPOINT = 750;
  var SIZE_SCALE = 1.1; // flake size multiplier (1 = original size)

  function readHidden() {
    try { return window.localStorage.getItem(STORAGE_KEY) === '1'; } catch (e) { return false; }
  }

  function writeHidden(value) {
    try {
      if (value) window.localStorage.setItem(STORAGE_KEY, '1');
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* storage unavailable (private mode) */ }
  }

  function whenIdle(callback) {
    var run = function () {
      if ('requestIdleCallback' in window) window.requestIdleCallback(callback, { timeout: 2000 });
      else window.setTimeout(callback, 200);
    };
    if (document.readyState === 'complete') run();
    else window.addEventListener('load', run, { once: true });
  }

  function makeSprite(size, rgb, stops) {
    var sprite = document.createElement('canvas');
    sprite.width = sprite.height = size;
    var ctx = sprite.getContext('2d');
    var half = size / 2;
    var gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
    stops.forEach(function (stop) {
      var color = stop[2] ? stop[2] : rgb;
      gradient.addColorStop(stop[0], 'rgba(' + color + ',' + stop[1] + ')');
    });
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    return sprite;
  }

  class ClypsSnowfall extends HTMLElement {
    connectedCallback() {
      this.canvas = this.querySelector('canvas');
      if (!this.canvas || !this.canvas.getContext) return;
      this.ctx = this.canvas.getContext('2d');
      if (!this.ctx) return;

      var data = this.dataset;
      var rgb = /^\d{1,3},\d{1,3},\d{1,3}$/.test(data.rgb || '') ? data.rgb : '255,255,255';
      this.options = {
        density: Math.max(0, parseInt(data.density, 10) || 40),
        mobile: (parseInt(data.mobile, 10) || 50) / 100,
        speed: (parseInt(data.speed, 10) || 100) / 100,
        opacity: (parseInt(data.opacity, 10) || 85) / 100,
        foreground: data.foreground === 'true',
        outline: data.outline === 'true',
        rgb: rgb
      };
      this.designMode = data.designMode === 'true';
      this.userHidden = this.designMode ? false : readHidden();
      this.button = this.querySelector('[data-snow-toggle]');
      this.motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
      this.flakes = [];
      this.frame = 0;
      this.lastTime = 0;

      this.tick = this.tick.bind(this);
      this.onResize = this.onResize.bind(this);
      this.onVisibility = this.update.bind(this);
      this.onMotionChange = this.update.bind(this);
      this.onToggle = this.onToggle.bind(this);

      whenIdle(this.init.bind(this));
    }

    init() {
      if (!this.isConnected || this.ready) return;
      this.ready = true;
      this.buildSprites();
      this.resize(true);

      window.addEventListener('resize', this.onResize, { passive: true });
      document.addEventListener('visibilitychange', this.onVisibility);
      if (this.motionQuery) {
        if (this.motionQuery.addEventListener) this.motionQuery.addEventListener('change', this.onMotionChange);
        else if (this.motionQuery.addListener) this.motionQuery.addListener(this.onMotionChange);
      }
      if (this.button) {
        this.button.addEventListener('click', this.onToggle);
        this.button.hidden = false;
      }
      this.update();
    }

    disconnectedCallback() {
      this.stop();
      window.removeEventListener('resize', this.onResize);
      document.removeEventListener('visibilitychange', this.onVisibility);
      if (this.motionQuery) {
        if (this.motionQuery.removeEventListener) this.motionQuery.removeEventListener('change', this.onMotionChange);
        else if (this.motionQuery.removeListener) this.motionQuery.removeListener(this.onMotionChange);
      }
      if (this.button) this.button.removeEventListener('click', this.onToggle);
      window.clearTimeout(this.resizeTimer);
      this.ready = false;
    }

    buildSprites() {
      var rgb = this.options.rgb;
      var shade = '0,0,0';
      // Sharp flake: solid core, crisp edge, optional faint shade ring for light backgrounds.
      this.sharpSprite = makeSprite(64, rgb, this.options.outline
        ? [[0, 1], [0.55, 1], [0.66, 0.9], [0.72, 0.3, shade], [0.86, 0.08, shade], [1, 0, shade]]
        : [[0, 1], [0.6, 1], [0.78, 0.5], [1, 0]]);
      // Foreground flake: soft "out of focus" falloff.
      this.softSprite = makeSprite(128, rgb, this.options.outline
        ? [[0, 0.75], [0.35, 0.55], [0.7, 0.18], [0.85, 0.05, shade], [1, 0, shade]]
        : [[0, 0.75], [0.35, 0.55], [0.7, 0.18], [1, 0]]);
    }

    targetCounts() {
      var isMobile = this.width < MOBILE_BREAKPOINT;
      var total = Math.round(this.options.density * (isMobile ? this.options.mobile : 1));
      var soft = 0;
      if (this.options.foreground && total > 0) {
        soft = Math.max(isMobile ? 1 : 2, Math.round(total * 0.08));
      }
      return { sharp: Math.max(0, total - soft), soft: soft };
    }

    createFlake(soft, spreadY) {
      var w = this.width;
      var h = this.height;
      var flake = { soft: soft, phase: Math.random() * Math.PI * 2 };
      if (soft) {
        flake.r = (7 + Math.random() * 9) * SIZE_SCALE;
        flake.vy = 42 + Math.random() * 30;
        flake.alpha = 0.28 + Math.random() * 0.22;
        flake.amp = 18 + Math.random() * 22;
        flake.freq = 0.25 + Math.random() * 0.25;
      } else {
        var t = Math.random();
        var baseR = 1.1 + t * t * 2.1;
        flake.r = baseR * SIZE_SCALE;
        flake.vy = 16 + baseR * 10 + Math.random() * 8;
        flake.alpha = 0.55 + Math.random() * 0.4;
        flake.amp = 6 + Math.random() * 16;
        flake.freq = 0.3 + Math.random() * 0.5;
      }
      flake.x = Math.random() * w;
      flake.y = spreadY ? Math.random() * h : -flake.r * 2 - Math.random() * 40;
      return flake;
    }

    populate(spreadY) {
      var counts = this.targetCounts();
      var sharp = this.flakes.filter(function (f) { return !f.soft; }).slice(0, counts.sharp);
      var soft = this.flakes.filter(function (f) { return f.soft; }).slice(0, counts.soft);
      while (sharp.length < counts.sharp) sharp.push(this.createFlake(false, spreadY));
      while (soft.length < counts.soft) soft.push(this.createFlake(true, spreadY));
      // Sharp (far) flakes first, soft (near) flakes drawn on top.
      this.flakes = sharp.concat(soft);
    }

    resize(initial) {
      var width = this.canvas.clientWidth || window.innerWidth;
      var height = this.canvas.clientHeight || window.innerHeight;
      // Ignore height-only changes from mobile browser toolbars (canvas uses 100vh anyway).
      if (!initial && width === this.width && Math.abs(height - this.height) < 120) return;
      var dpr = Math.min(window.devicePixelRatio || 1, width < MOBILE_BREAKPOINT ? 1.5 : 2);
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.populate(true);
      if (this.isStatic()) this.draw(0);
    }

    onResize() {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(this.resize.bind(this, false), 150);
    }

    isStatic() {
      return !!(this.motionQuery && this.motionQuery.matches);
    }

    update() {
      if (!this.ready) return;
      this.stop();
      this.canvas.hidden = this.userHidden;
      this.syncButton();
      if (this.userHidden) {
        this.ctx.clearRect(0, 0, this.width, this.height);
        return;
      }
      if (this.isStatic()) {
        this.draw(0);
        return;
      }
      if (document.hidden) return;
      this.lastTime = 0;
      this.frame = window.requestAnimationFrame(this.tick);
    }

    stop() {
      if (this.frame) window.cancelAnimationFrame(this.frame);
      this.frame = 0;
    }

    tick(time) {
      var dt = this.lastTime ? Math.min((time - this.lastTime) / 1000, 0.05) : 0;
      this.lastTime = time;
      this.draw(dt);
      this.frame = window.requestAnimationFrame(this.tick);
    }

    draw(dt) {
      var ctx = this.ctx;
      var w = this.width;
      var h = this.height;
      var speed = this.options.speed;
      var wind = 6 * speed;
      var opacity = this.options.opacity;
      ctx.clearRect(0, 0, w, h);

      for (var i = 0; i < this.flakes.length; i++) {
        var f = this.flakes[i];
        if (dt) {
          f.y += f.vy * speed * dt;
          f.x += wind * dt;
          f.phase += f.freq * dt * Math.PI * 2 * Math.min(speed, 1.5);
          if (f.y - f.r * 2 > h) {
            var fresh = this.createFlake(f.soft, false);
            this.flakes[i] = f = fresh;
          }
          if (f.x > w + 40) f.x -= w + 80;
          else if (f.x < -40) f.x += w + 80;
        }
        var x = f.x + Math.sin(f.phase) * f.amp;
        var size = f.r * (f.soft ? 2.6 : 2.4);
        ctx.globalAlpha = f.alpha * opacity;
        ctx.drawImage(f.soft ? this.softSprite : this.sharpSprite, x - size / 2, f.y - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
    }

    syncButton() {
      if (!this.button) return;
      var label = this.userHidden ? this.dataset.labelShow : this.dataset.labelHide;
      if (label) {
        this.button.setAttribute('aria-label', label);
        this.button.setAttribute('title', label);
      }
      this.button.setAttribute('data-state', this.userHidden ? 'off' : 'on');
    }

    onToggle() {
      this.userHidden = !this.userHidden;
      if (!this.designMode) writeHidden(this.userHidden);
      this.update();
    }
  }

  customElements.define('clyps-snowfall', ClypsSnowfall);
})();

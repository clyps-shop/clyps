/*
  clyps Story Bubbles – full-screen story viewer.
  Loaded on demand by the inline loader in sections/clyps-story-bubbles.liquid.
  - Native <dialog> (showModal): focus stays inside, Esc closes, focus returns to the bubble.
  - Tap left/right to go back/forward, hold to pause, swipe left/right between stories,
    swipe down to close. Arrow keys and Space work with a keyboard.
  - Auto-advance pauses while held, while the link is focused, while the tab is hidden and
    starts paused for prefers-reduced-motion (visitors press play to start it).
*/
(() => {
  if (customElements.get('clyps-story-bubbles')) return;

  const SEEN_KEY = 'clyps-story-seen';
  const HOLD_DELAY = 220;
  const SWIPE = 50;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const ICONS = {
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>',
    muted: '<path d="M4 9v6h4l5 4V5L8 9zM17 9l4 6M21 9l-4 6"/>',
    sound: '<path d="M4 9v6h4l5 4V5L8 9zM17 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12"/>',
    prev: '<path d="M15 5l-7 7 7 7"/>',
    bag: '<path d="M5 8h14l-1 12H6zM9 8V6.5a3 3 0 0 1 6 0V8"/>',
    heart: '<path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1z"/>',
    share: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
    next: '<path d="M9 5l7 7-7 7"/>'
  };
  const icon = (name) =>
    `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

  const cssReady = () => {
    const link = document.querySelector('link[data-csb-css]');
    if (!link || link.sheet) return Promise.resolve();
    return new Promise((resolve) => {
      link.addEventListener('load', resolve, { once: true });
      link.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 3000);
    });
  };

  /* Stored as "blockId:version" – a changed story (new version) counts as unseen again. */
  const markSeen = (id, version) => {
    try {
      const seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
      const key = `${id}:${version || ''}`;
      const list = (Array.isArray(seen) ? seen : []).filter(
        (entry) => typeof entry === 'string' && entry.indexOf(`${id}:`) !== 0 && entry !== id
      );
      list.push(key);
      localStorage.setItem(SEEN_KEY, JSON.stringify(list.slice(-100)));
    } catch (e) {
      /* storage unavailable (private mode) – ignore */
    }
  };

  class ClypsStoryBubbles extends HTMLElement {
    connectedCallback() {
      this.duration = Math.max(1, parseFloat(this.dataset.duration) || 5) * 1000;
      this.reasons = new Set();
      this.muted = true;
      this.isOpen = false;
      this.onClick = (event) => {
        const bubble = event.target.closest('.csb__bubble');
        if (!bubble || !this.contains(bubble)) return;
        event.preventDefault();
        this.openStory(this.items().indexOf(bubble.closest('[data-story]')));
      };
      this.addEventListener('click', this.onClick);

      const pending = this.getAttribute('data-pending');
      if (pending) {
        this.removeAttribute('data-pending');
        this.openStory(this.items().findIndex((item) => item.dataset.story === pending));
      }
    }

    disconnectedCallback() {
      this.removeEventListener('click', this.onClick);
      if (this.isOpen) this.close(false);
      if (this.dialog) {
        this.dialog.remove();
        this.dialog = null;
      }
    }

    items() {
      return Array.from(this.querySelectorAll('[data-story]'));
    }

    /* ---------- dialog ---------- */

    build() {
      const d = this.dataset;
      const dialog = document.createElement('dialog');
      dialog.className = 'csb-viewer';
      dialog.setAttribute('aria-label', d.labelDialog || '');
      dialog.innerHTML = `
        <div class="csb-viewer__stage" data-stage>
          <div class="csb-viewer__media" data-media></div>
          <div class="csb-viewer__top" data-chrome>
            <div class="csb-viewer__bars" data-bars aria-hidden="true"></div>
            <div class="csb-viewer__bar-row">
              <span class="csb-viewer__avatar" data-avatar aria-hidden="true"></span>
              <p class="csb-viewer__title" data-title></p>
              <button type="button" class="csb-viewer__btn" data-mute hidden></button>
              <button type="button" class="csb-viewer__btn" data-pause></button>
              <button type="button" class="csb-viewer__btn" data-close>${icon('close')}</button>
            </div>
          </div>
          <button type="button" class="csb-viewer__zone csb-viewer__zone--prev" data-prev>${icon('prev')}</button>
          <button type="button" class="csb-viewer__zone csb-viewer__zone--next" data-next>${icon('next')}</button>
          <div class="csb-viewer__bottom" data-chrome data-bottom>
            <div class="csb-viewer__text" data-text hidden></div>
            <div class="csb-viewer__actions">
              <div class="csb-viewer__actions-start">
                <button type="button" class="csb-viewer__btn csb-viewer__bag" data-bag aria-expanded="false" hidden>
                  ${icon('bag')}<span class="csb-viewer__badge" data-bag-count aria-hidden="true"></span>
                </button>
              </div>
              <a class="csb-viewer__cta" data-cta hidden></a>
              <div class="csb-viewer__actions-end">
                <button type="button" class="csb-viewer__btn csb-viewer__wish" data-wish-slide aria-pressed="false" hidden>${icon('heart')}</button>
                <button type="button" class="csb-viewer__btn" data-share>${icon('share')}</button>
              </div>
            </div>
          </div>
          <section class="csb-viewer__sheet" data-sheet hidden>
            <div class="csb-viewer__sheet-head">
              <h2 class="csb-viewer__sheet-title" data-sheet-title></h2>
              <button type="button" class="csb-viewer__btn" data-sheet-close>${icon('close')}</button>
            </div>
            <div class="csb-viewer__sheet-list" data-sheet-list></div>
            <p class="csb-viewer__sheet-status" data-sheet-status role="status" aria-live="polite"></p>
          </section>
          <div class="csb-viewer__toast" data-toast role="status" aria-live="polite" hidden></div>
          <p class="csb-viewer__sr" data-live aria-live="polite"></p>
        </div>`;

      const $ = (sel) => dialog.querySelector(sel);
      this.dialog = dialog;
      this.stage = $('[data-stage]');
      this.media = $('[data-media]');
      this.barsEl = $('[data-bars]');
      this.titleEl = $('[data-title]');
      this.avatarEl = $('[data-avatar]');
      this.textEl = $('[data-text]');
      this.ctaEl = $('[data-cta]');
      this.liveEl = $('[data-live]');
      this.pauseBtn = $('[data-pause]');
      this.muteBtn = $('[data-mute]');
      this.closeBtn = $('[data-close]');
      this.closeBtn.setAttribute('aria-label', d.labelClose || '');
      this.bagBtn = $('[data-bag]');
      this.bagCount = $('[data-bag-count]');
      this.wishBtn = $('[data-wish-slide]');
      this.shareBtn = $('[data-share]');
      this.sheet = $('[data-sheet]');
      this.sheetList = $('[data-sheet-list]');
      this.sheetStatus = $('[data-sheet-status]');
      this.toastEl = $('[data-toast]');
      const sheetTitle = $('[data-sheet-title]');
      sheetTitle.id = `csb-sheet-${Math.random().toString(36).slice(2, 9)}`;
      sheetTitle.textContent = d.labelProductsTitle || '';
      this.sheet.setAttribute('aria-labelledby', sheetTitle.id);
      this.sheet.id = `${sheetTitle.id}-region`;
      this.bagBtn.setAttribute('aria-controls', this.sheet.id);
      $('[data-sheet-close]').setAttribute('aria-label', d.labelProductsClose || '');
      this.wishBtn.setAttribute('aria-label', d.labelWishSlide || '');
      this.shareBtn.setAttribute('aria-label', d.labelShare || '');
      this.bagBtn.addEventListener('click', () => this.openSheet());
      $('[data-sheet-close]').addEventListener('click', () => this.closeSheet());
      this.wishBtn.addEventListener('click', () => this.toggleSlideWishlist());
      this.shareBtn.addEventListener('click', () => this.share());
      this.sheetList.addEventListener('click', (event) => this.onSheetClick(event));
      this.sheetList.addEventListener('change', (event) => this.onVariantChange(event));
      $('[data-prev]').setAttribute('aria-label', d.labelPrev || '');
      $('[data-next]').setAttribute('aria-label', d.labelNext || '');

      $('[data-prev]').addEventListener('click', () => this.consumeTap() && this.prev());
      $('[data-next]').addEventListener('click', () => this.consumeTap() && this.next());
      this.closeBtn.addEventListener('click', () => this.close());
      this.pauseBtn.addEventListener('click', () => this.togglePause());
      this.muteBtn.addEventListener('click', () => this.toggleMute());

      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        if (this.sheetOpen) this.closeSheet();
        else this.close();
      });
      dialog.addEventListener('close', () => {
        if (this.isOpen) this.close(false);
      });
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) this.close();
      });
      dialog.addEventListener('keydown', (event) => this.onKey(event));

      /* Keyboard focus on the tap zones or the link pauses auto-advance. */
      const pausesOnFocus = '[data-prev], [data-next], [data-cta]';
      dialog.addEventListener('focusin', (event) => {
        const target = event.target;
        let visible = true;
        try {
          visible = target.matches(':focus-visible');
        } catch (e) {
          /* :focus-visible unsupported – treat as keyboard focus */
        }
        this.setReason('focus', target.matches(pausesOnFocus) && (visible || target.matches('[data-cta]')));
      });
      dialog.addEventListener('focusout', (event) => {
        if (!dialog.contains(event.relatedTarget)) this.setReason('focus', false);
      });

      this.stage.addEventListener('pointerdown', (event) => this.onPointerDown(event));
      this.stage.addEventListener('pointermove', (event) => this.onPointerMove(event));
      this.stage.addEventListener('pointerup', (event) => this.onPointerUp(event));
      this.stage.addEventListener('pointercancel', () => this.resetGesture());
      this.stage.addEventListener('contextmenu', (event) => {
        if (event.target.closest('.csb-slide')) event.preventDefault();
      });

      this.onVisibility = () => this.setReason('hidden', document.hidden);
      document.body.appendChild(dialog);
    }

    async openStory(index) {
      const items = this.items();
      if (index < 0 || index >= items.length || this.isOpen) return;
      this.isOpen = true;
      await cssReady();
      if (!this.dialog) this.build();
      this.reasons.clear();
      if (reducedMotion.matches) this.reasons.add('user');
      document.documentElement.classList.add('csb-lock');
      document.addEventListener('visibilitychange', this.onVisibility);
      if (!this.dialog.open) this.dialog.showModal();
      this.showStory(index, 0, true);
      this.closeBtn.focus({ preventScroll: true });
      this.lastTime = performance.now();
      this.loop = requestAnimationFrame((t) => this.tick(t));
    }

    close(closeDialog = true) {
      if (!this.isOpen) return;
      this.isOpen = false;
      cancelAnimationFrame(this.loop);
      this.stopVideo();
      document.removeEventListener('visibilitychange', this.onVisibility);
      document.documentElement.classList.remove('csb-lock');
      this.resetGesture();
      this.closeSheet(false);
      this.hideToast();
      if (closeDialog && this.dialog && this.dialog.open) this.dialog.close();
      if (this.media) this.media.replaceChildren();
      if (/^#story=/.test(window.location.hash) && window.history.replaceState) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      const item = this.items()[this.storyIndex];
      const bubble = item && item.querySelector('.csb__bubble');
      if (bubble) {
        bubble.focus({ preventScroll: true });
        if (bubble.scrollIntoView) bubble.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }

    /* ---------- stories & slides ---------- */

    showStory(index, slide = 0, announce = true) {
      const items = this.items();
      const item = items[index];
      if (!item) return this.close();
      this.stopVideo();
      this.storyIndex = index;

      const template = item.querySelector('template[data-slides]');
      this.media.replaceChildren(template ? template.content.cloneNode(true) : document.createDocumentFragment());
      this.slides = Array.from(this.media.querySelectorAll('.csb-slide'));

      this.barsEl.replaceChildren(
        ...this.slides.map(() => {
          const bar = document.createElement('span');
          bar.className = 'csb-viewer__bar';
          bar.innerHTML = '<span class="csb-viewer__fill"></span>';
          return bar;
        })
      );
      this.fills = Array.from(this.barsEl.querySelectorAll('.csb-viewer__fill'));

      const title = item.dataset.title || '';
      this.titleEl.textContent = title;
      const cover = item.querySelector('.csb__media img');
      this.avatarEl.replaceChildren();
      if (cover) {
        const img = document.createElement('img');
        img.src = cover.currentSrc || cover.src;
        img.alt = '';
        this.avatarEl.appendChild(img);
      }

      if (announce) {
        this.liveEl.textContent = (this.dataset.labelStatus || '')
          .replace('[current]', index + 1)
          .replace('[total]', items.length)
          .replace('[title]', title);
      }

      item.classList.add('csb__item--seen');
      markSeen(item.dataset.story, item.dataset.version);
      this.showSlide(Math.min(slide, this.slides.length - 1));
    }

    showSlide(index) {
      this.stopVideo();
      this.slideIndex = index;
      this.elapsed = 0;
      this.slides.forEach((slide, i) => {
        slide.classList.toggle('is-active', i === index);
        if (i === index || i === index + 1) {
          const img = slide.querySelector('img');
          if (img) img.loading = 'eager';
        }
      });
      this.fills.forEach((fill, i) => this.setFill(fill, i < index ? 1 : 0));

      const slide = this.slides[index];
      this.closeSheet(false);
      this.updateCaption(slide);
      this.updateActions(slide);
      this.video = slide ? slide.querySelector('video') : null;
      this.muteBtn.hidden = !this.video;
      if (this.video) {
        const video = this.video;
        video.muted = this.muted;
        video.playsInline = true;
        video.setAttribute('playsinline', '');
        video.preload = 'auto';
        video.loop = false;
        video.onended = () => {
          if (this.video === video) this.next();
        };
        try {
          video.currentTime = 0;
        } catch (e) {
          /* metadata not loaded yet */
        }
        if (!this.isPaused()) this.playVideo();
      }
      this.updateButtons();
    }

    /* Text and link button belong to each slide (the section falls back to the story's values). */
    updateCaption(slide) {
      const data = slide ? slide.dataset : {};
      const item = this.items()[this.storyIndex];
      const story = item ? item.dataset : {};
      /* Rich text is rendered server-side in hidden elements: the slide's own text, else the story default. */
      const caption =
        (slide && slide.querySelector('[data-caption]')) || this.media.querySelector('[data-default-caption]');
      this.textEl.replaceChildren(...(caption ? Array.from(caption.childNodes, (node) => node.cloneNode(true)) : []));
      this.textEl.scrollTop = 0;
      this.textEl.hidden = !caption;
      const link = data.link || story.link || '';
      if (link) {
        this.ctaEl.href = link;
        this.ctaEl.textContent = data.linkLabel || story.linkLabel || this.dataset.labelCta || '';
      } else {
        this.ctaEl.removeAttribute('href');
      }
      this.ctaEl.hidden = !link;
    }

    /* ---------- shopping: products, wishlist, share ---------- */

    commerce() {
      return window.clypsCommerce || null;
    }

    slideHandles(slide = this.slides && this.slides[this.slideIndex]) {
      const value = slide ? slide.dataset.productHandles || '' : '';
      return value ? value.split(',').filter(Boolean) : [];
    }

    /* With linked products the bag replaces the link button; without products the button stays. */
    updateActions(slide) {
      const count = slide ? parseInt(slide.dataset.productCount, 10) || 0 : 0;
      const hasProducts = count > 0 && !!slide.querySelector('[data-products]');
      this.bagBtn.hidden = !hasProducts;
      this.bagCount.textContent = hasProducts ? String(count) : '';
      this.bagBtn.setAttribute('aria-label', (this.dataset.labelProducts || '').replace('[count]', count));
      if (hasProducts) this.ctaEl.hidden = true;
      this.wishBtn.hidden = !hasProducts || !this.commerce();
      this.updateWishButtons();
    }

    updateWishButtons() {
      const commerce = this.commerce();
      if (!commerce || !this.wishBtn) return;
      const handles = this.slideHandles();
      const all = handles.length > 0 && handles.every((handle) => commerce.wishlist.has(handle));
      this.wishBtn.setAttribute('aria-pressed', String(all));
      this.sheetList.querySelectorAll('[data-handle]').forEach((card) => {
        const button = card.querySelector('[data-wish]');
        if (button) button.setAttribute('aria-pressed', String(commerce.wishlist.has(card.dataset.handle)));
      });
    }

    openSheet() {
      const slide = this.slides[this.slideIndex];
      const products = slide && slide.querySelector('[data-products]');
      if (!products) return;
      this.sheetList.replaceChildren(...Array.from(products.children, (node) => node.cloneNode(true)));
      const commerce = this.commerce();
      this.sheetList.querySelectorAll('[data-wish]').forEach((button) => {
        button.hidden = !commerce;
      });
      this.sheetStatus.textContent = '';
      this.updateWishButtons();
      this.sheet.hidden = false;
      this.sheetOpen = true;
      this.bagBtn.setAttribute('aria-expanded', 'true');
      this.stage.classList.add('has-sheet');
      this.setReason('sheet', true);
      const first = this.sheet.querySelector('[data-sheet-close]');
      if (first) first.focus({ preventScroll: true });
    }

    closeSheet(returnFocus = true) {
      if (!this.sheetOpen) return;
      this.sheetOpen = false;
      this.sheet.hidden = true;
      this.sheetList.replaceChildren();
      this.bagBtn.setAttribute('aria-expanded', 'false');
      this.stage.classList.remove('has-sheet');
      this.setReason('sheet', false);
      if (returnFocus && !this.bagBtn.hidden) this.bagBtn.focus({ preventScroll: true });
    }

    onVariantChange(event) {
      const select = event.target.closest('[data-variant-select]');
      if (!select) return;
      const card = select.closest('[data-handle]');
      const option = select.options[select.selectedIndex];
      if (!card || !option) return;
      const price = card.querySelector('[data-price]');
      const compare = card.querySelector('[data-compare]');
      if (price) price.textContent = option.dataset.price || '';
      if (compare) {
        compare.textContent = option.dataset.compare || '';
        compare.hidden = !option.dataset.compare;
      }
      const add = card.querySelector('[data-add]');
      if (add) add.dataset.variantId = option.value;
    }

    async onSheetClick(event) {
      const commerce = this.commerce();
      const wish = event.target.closest('[data-wish]');
      if (wish && commerce) {
        const card = wish.closest('[data-handle]');
        const saved = commerce.wishlist.toggle(card.dataset.handle);
        this.updateWishButtons();
        this.sheetStatus.textContent = saved ? this.dataset.labelWishAdded || '' : this.dataset.labelWishRemoved || '';
        return;
      }
      const add = event.target.closest('[data-add]');
      if (!add || add.disabled) return;
      if (!commerce) {
        /* helper missing – fall back to the product page */
        const link = add.closest('[data-handle]').querySelector('a[href]');
        if (link) window.location.href = link.href;
        return;
      }
      add.disabled = true;
      add.setAttribute('aria-busy', 'true');
      try {
        await commerce.addToCart(add.dataset.variantId, { openDrawer: false });
        this.showSheetStatus(this.dataset.labelAdded || '', this.dataset.cartUrl, this.dataset.labelCart);
      } catch (error) {
        this.showSheetStatus(error.shopMessage || this.dataset.labelError || '');
      } finally {
        add.disabled = false;
        add.removeAttribute('aria-busy');
      }
    }

    showSheetStatus(text, url, linkText) {
      this.sheetStatus.textContent = text;
      if (url && linkText) {
        const link = document.createElement('a');
        link.href = url;
        link.textContent = linkText;
        this.sheetStatus.append(' ', link);
      }
    }

    toggleSlideWishlist() {
      const commerce = this.commerce();
      const handles = this.slideHandles();
      if (!commerce || !handles.length) return;
      const all = handles.every((handle) => commerce.wishlist.has(handle));
      handles.forEach((handle) => (all ? commerce.wishlist.remove(handle) : commerce.wishlist.add(handle)));
      this.updateWishButtons();
      if (all) this.showToast(this.dataset.labelWishRemoved || '');
      else this.showToast(this.dataset.labelWishAdded || '', this.dataset.wishlistUrl, this.dataset.labelWishView);
    }

    async share() {
      const item = this.items()[this.storyIndex];
      if (!item) return;
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}#story=${item.dataset.story}`;
      const title = item.dataset.title || document.title;
      this.setReason('share', true);
      try {
        if (navigator.share) {
          await navigator.share({ title, url });
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(url);
          this.showToast(this.dataset.labelCopied || '');
        } else {
          window.prompt(this.dataset.labelShare || '', url);
        }
      } catch (error) {
        /* share sheet dismissed */
      } finally {
        this.setReason('share', false);
      }
    }

    showToast(text, url, linkText) {
      clearTimeout(this.toastTimer);
      this.toastEl.textContent = text;
      if (url && linkText) {
        const link = document.createElement('a');
        link.href = url;
        link.textContent = linkText;
        this.toastEl.append(' ', link);
      }
      this.toastEl.hidden = false;
      this.toastTimer = setTimeout(() => this.hideToast(), url ? 5000 : 2500);
    }

    hideToast() {
      clearTimeout(this.toastTimer);
      if (this.toastEl) this.toastEl.hidden = true;
    }

    next() {
      if (this.slideIndex < this.slides.length - 1) return this.showSlide(this.slideIndex + 1);
      if (this.storyIndex < this.items().length - 1) return this.showStory(this.storyIndex + 1);
      return this.close();
    }

    prev() {
      if (this.slideIndex > 0) return this.showSlide(this.slideIndex - 1);
      if (this.storyIndex > 0) return this.showStory(this.storyIndex - 1);
      return this.showSlide(0);
    }

    nextStory() {
      if (this.storyIndex < this.items().length - 1) return this.showStory(this.storyIndex + 1);
      return this.close();
    }

    prevStory() {
      if (this.storyIndex > 0) return this.showStory(this.storyIndex - 1);
      return this.showSlide(0);
    }

    /* ---------- progress ---------- */

    tick(now) {
      if (!this.isOpen) return;
      const delta = Math.min(now - this.lastTime, 100);
      this.lastTime = now;
      const fill = this.fills[this.slideIndex];
      if (fill) {
        if (this.video) {
          const { duration, currentTime } = this.video;
          if (duration && isFinite(duration)) this.setFill(fill, currentTime / duration);
        } else if (!this.isPaused()) {
          this.elapsed += delta;
          const progress = this.elapsed / this.duration;
          this.setFill(fill, progress);
          if (progress >= 1) this.next();
        }
      }
      if (this.isOpen) this.loop = requestAnimationFrame((t) => this.tick(t));
    }

    setFill(fill, value) {
      fill.style.transform = `scaleX(${Math.max(0, Math.min(1, value))})`;
    }

    /* ---------- pause, sound ---------- */

    isPaused() {
      return this.reasons.size > 0;
    }

    setReason(reason, active) {
      const wasPaused = this.isPaused();
      if (active) this.reasons.add(reason);
      else this.reasons.delete(reason);
      const paused = this.isPaused();
      if (paused !== wasPaused && this.video) {
        if (paused) this.video.pause();
        else this.playVideo();
      }
      this.updateButtons();
    }

    togglePause() {
      this.setReason('user', !this.reasons.has('user'));
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.video) this.video.muted = this.muted;
      this.updateButtons();
    }

    playVideo() {
      const video = this.video;
      if (!video) return;
      const attempt = video.play();
      if (attempt && attempt.catch) {
        attempt.catch(() => {
          if (this.video !== video || video.muted) return;
          this.muted = true;
          video.muted = true;
          this.updateButtons();
          video.play().catch(() => {});
        });
      }
    }

    stopVideo() {
      if (!this.video) return;
      this.video.onended = null;
      this.video.pause();
      this.video = null;
    }

    updateButtons() {
      if (!this.pauseBtn) return;
      const d = this.dataset;
      const userPaused = this.reasons.has('user');
      this.pauseBtn.innerHTML = icon(userPaused ? 'play' : 'pause');
      this.pauseBtn.setAttribute('aria-label', (userPaused ? d.labelPlay : d.labelPause) || '');
      this.muteBtn.innerHTML = icon(this.muted ? 'muted' : 'sound');
      this.muteBtn.setAttribute('aria-label', (this.muted ? d.labelUnmute : d.labelMute) || '');
      this.stage.classList.toggle('is-paused', this.isPaused());
    }

    /* ---------- input ---------- */

    onKey(event) {
      const target = event.target;
      const onControl = target.closest && target.closest('a, button');
      if (this.sheetOpen) return;
      switch (event.key) {
        case 'ArrowRight':
          event.preventDefault();
          this.next();
          break;
        case 'ArrowLeft':
          event.preventDefault();
          this.prev();
          break;
        case ' ':
        case 'Spacebar':
          if (onControl) return;
          event.preventDefault();
          this.togglePause();
          break;
        default:
      }
    }

    onPointerDown(event) {
      if (!event.isPrimary || event.button > 0) return;
      if (event.target.closest('.csb-viewer__top button, .csb-viewer__bottom a, .csb-viewer__bottom button, [data-sheet], [data-toast]')) return;
      this.gesture = { x: event.clientX, y: event.clientY, dx: 0, dy: 0, moved: false };
      clearTimeout(this.holdTimer);
      this.holdTimer = setTimeout(() => {
        this.holding = true;
        this.stage.classList.add('is-holding');
        this.setReason('hold', true);
      }, HOLD_DELAY);
    }

    onPointerMove(event) {
      const g = this.gesture;
      if (!g || !event.isPrimary) return;
      g.dx = event.clientX - g.x;
      g.dy = event.clientY - g.y;
      if (!g.moved && Math.hypot(g.dx, g.dy) > 10) {
        g.moved = true;
        clearTimeout(this.holdTimer);
      }
      if (g.moved && g.dy > 0 && g.dy > Math.abs(g.dx) && !reducedMotion.matches) {
        const scale = 1 - Math.min(g.dy / 2000, 0.1);
        this.stage.style.transform = `translate3d(0, ${g.dy}px, 0) scale(${scale})`;
      }
    }

    onPointerUp(event) {
      const g = this.gesture;
      if (!g || !event.isPrimary) return;
      const wasHolding = this.holding;
      this.resetGesture();
      if (wasHolding) {
        this.suppressTapUntil = performance.now() + 400;
        return;
      }
      if (!g.moved) return;
      this.suppressTapUntil = performance.now() + 400;
      const vertical = Math.abs(g.dy) > Math.abs(g.dx);
      if (vertical && g.dy > SWIPE * 1.6) this.close();
      else if (!vertical && g.dx < -SWIPE) this.nextStory();
      else if (!vertical && g.dx > SWIPE) this.prevStory();
    }

    resetGesture() {
      clearTimeout(this.holdTimer);
      this.gesture = null;
      if (this.holding) {
        this.holding = false;
        this.setReason('hold', false);
      }
      if (this.stage) {
        this.stage.classList.remove('is-holding');
        this.stage.style.transform = '';
      }
    }

    consumeTap() {
      /* A hold or swipe ends with a click on the tap zone underneath: ignore that one. */
      if (!this.suppressTapUntil || performance.now() > this.suppressTapUntil) return true;
      this.suppressTapUntil = 0;
      return false;
    }
  }

  customElements.define('clyps-story-bubbles', ClypsStoryBubbles);
})();

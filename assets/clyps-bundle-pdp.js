/*
 * clyps Bundle Builder – product page block (snippets/clyps-bundle-pdp.liquid).
 * "Just this product" vs. a mix & match set. Picker tiles are fetched on demand from
 * sections/clyps-bundle-picker.liquid via the Section Rendering API. Set items are added as
 * separate cart lines so the shop's automatic discounts apply.
 */
(function () {
  if (window.customElements.get('clyps-bundle-pdp')) return;

  const PICKER_SECTION = 'clyps-bundle-picker';

  class ClypsBundlePdp extends HTMLElement {
    connectedCallback() {
      if (this._ready) return;
      this._ready = true;

      this.minClips = parseInt(this.dataset.minClips, 10) || 1;
      this.clipDiscount = parseFloat(this.dataset.clipDiscount) || 0;
      this.moneyFormat = this.dataset.moneyFormat || '{{amount}}';
      this.products = {};
      this.variants = {};
      this.pickers = {}; // role -> Promise<HTMLElement>
      this.registerProducts(this);

      this.bundle = this.querySelector('[data-cbp-bundle]');
      this.body = this.querySelector('[data-cbp-body]');
      this.actions = this.querySelector('[data-cbp-actions]');
      this.addBtn = this.querySelector('[data-cbp-add]');
      this.dialog = this.querySelector('[data-cbp-dialog]');
      this.dialogBody = this.querySelector('[data-cbp-dialog-body]');
      this.dialogTitle = this.querySelector('[data-cbp-dialog-title]');
      this.productScope = this.closest('[id^="x-product-template-"]') || this.parentElement;

      this.addEventListener('change', this.onChange.bind(this));
      this.addEventListener('click', this.onClick.bind(this));
      if (this.dialog) {
        this.dialog.addEventListener('click', (event) => {
          if (event.target === this.dialog) this.closePicker(); // backdrop
        });
        this.dialog.addEventListener('close', () => this.onDialogClosed());
      }

      // Keep the set's current product and the single price in sync with the page's variant picker.
      this.onVariantUpdate = (event) => {
        const variant = event.detail && event.detail.currentVariant;
        if (variant && variant.id) this.syncCurrentVariant(variant);
      };
      document.addEventListener(`eurus:product-card-variant-select:updated:${this.dataset.sectionId}`, this.onVariantUpdate);

      const checked = this.querySelector('.cbp-radio:checked');
      this.setMode(checked ? checked.value : 'single');
      this.update();
    }

    disconnectedCallback() {
      document.removeEventListener(`eurus:product-card-variant-select:updated:${this.dataset.sectionId}`, this.onVariantUpdate);
      if (this.productScope) this.productScope.classList.remove('cbp-set-active');
    }

    registerProducts(root) {
      root.querySelectorAll('script[data-cbb-product]').forEach((el) => {
        try {
          const product = JSON.parse(el.textContent);
          this.products[product.id] = product;
          product.variants.forEach((v) => {
            this.variants[v.id] = Object.assign({ productId: product.id, productTitle: product.title }, v);
          });
        } catch (e) {
          /* ignore malformed product data */
        }
      });
    }

    onChange(event) {
      if (event.target.classList.contains('cbp-radio')) {
        this.setMode(event.target.value);
        return;
      }
      if (event.target.matches('[data-cbp-variant]')) {
        this.setMessage('');
        this.update();
      }
    }

    onClick(event) {
      const choose = event.target.closest('[data-cbp-choose]');
      if (choose) {
        this.openPicker(choose.closest('[data-cbp-slot]'));
        return;
      }
      const remove = event.target.closest('[data-cbp-remove]');
      if (remove) {
        const slot = remove.closest('[data-cbp-slot]');
        this.setSlot(slot, null);
        const btn = slot.querySelector('[data-cbp-choose]');
        if (btn) btn.focus();
        return;
      }
      const tile = event.target.closest('[data-cbb-pick]');
      if (tile) {
        this.pick(tile);
        return;
      }
      if (event.target.closest('[data-cbp-close]')) {
        this.closePicker();
        return;
      }
      if (event.target.closest('[data-cbp-add]')) this.addToCart();
    }

    setMode(mode) {
      const isSet = mode === 'bundle';
      this.querySelectorAll('[data-cbp-opt]').forEach((opt) => {
        opt.classList.toggle('is-selected', opt.dataset.cbpOpt === mode);
      });
      if (this.body) this.body.hidden = !isSet;
      if (this.actions) this.actions.hidden = !isSet;
      if (this.productScope) this.productScope.classList.toggle('cbp-set-active', isSet);
      this.setMessage('');
    }

    syncCurrentVariant(variant) {
      const current = this.querySelector('[data-cbp-current]');
      if (current && this.variants[variant.id]) {
        current.value = String(variant.id);
        this.update();
      }
      const price = this.querySelector('[data-cbp-single-price]');
      const compare = this.querySelector('[data-cbp-single-compare]');
      if (price && typeof variant.price === 'number') price.textContent = this.formatMoney(variant.price);
      if (compare) {
        compare.textContent =
          variant.compare_at_price && variant.compare_at_price > variant.price ? this.formatMoney(variant.compare_at_price) : '';
      }
    }

    /* ---------- Picker ---------- */

    loadPicker(role) {
      if (this.pickers[role]) return this.pickers[role];
      const url = role === 'cuff' ? this.dataset.cuffUrl : this.dataset.clipUrl;
      if (!url) return Promise.resolve(null);
      const sep = url.indexOf('?') === -1 ? '?' : '&';
      this.pickers[role] = fetch(`${url}${sep}section_id=${PICKER_SECTION}`, { credentials: 'same-origin' })
        .then((response) => {
          if (!response.ok) throw new Error(String(response.status));
          return response.text();
        })
        .then((html) => {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const picker = doc.querySelector('[data-cbp-picker]');
          if (!picker) return null;
          this.registerProducts(picker);
          picker.querySelectorAll('script').forEach((s) => s.remove());
          return picker;
        })
        .catch((error) => {
          delete this.pickers[role];
          throw error;
        });
      return this.pickers[role];
    }

    async openPicker(slot) {
      if (!slot || !this.dialog) return;
      const role = slot.dataset.role;
      this.activeSlot = slot;
      this.dialogTitle.textContent = role === 'cuff' ? this.dataset.textDialogCuff : this.dataset.textDialogClip;
      this.setDialogStatus(this.dataset.textLoading);

      if (typeof this.dialog.showModal === 'function') {
        if (!this.dialog.open) this.dialog.showModal();
      } else {
        this.dialog.setAttribute('open', '');
      }
      this._prevOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';

      try {
        // Ear cuffs may also sit in the ear clip collection (e.g. "alle"): hide them from the ear clip list.
        const [picker, cuffPicker] = await Promise.all([
          this.loadPicker(role),
          role === 'clip' && this.dataset.cuffUrl ? this.loadPicker('cuff').catch(() => null) : Promise.resolve(null),
        ]);
        if (this.activeSlot !== slot || !this.dialog.open) return;
        if (!picker) {
          this.setDialogStatus(this.dataset.textEmpty);
          return;
        }
        const exclude = new Set();
        if (cuffPicker) cuffPicker.querySelectorAll('[data-cbb-pick]').forEach((t) => exclude.add(t.dataset.productId));

        const list = picker.querySelector('.cbb-tiles').cloneNode(true);
        list.querySelectorAll('[data-cbb-pick]').forEach((tile) => {
          if (exclude.has(tile.dataset.productId)) {
            tile.closest('li').remove();
            return;
          }
          tile.setAttribute('aria-pressed', String(tile.dataset.productId === slot.dataset.productId));
        });
        if (!list.querySelector('[data-cbb-pick]')) {
          this.setDialogStatus(this.dataset.textEmpty);
          return;
        }
        this.dialogBody.textContent = '';
        this.dialogBody.appendChild(list);
        const first = list.querySelector('[data-cbb-pick][aria-pressed="true"]') || list.querySelector('[data-cbb-pick]:not(:disabled)');
        if (first) first.focus({ preventScroll: true });
      } catch (error) {
        this.setDialogStatus(this.dataset.textLoadError, true);
      }
    }

    setDialogStatus(text, isError) {
      this.dialogBody.textContent = '';
      const p = document.createElement('p');
      p.className = `cbp-dialog__status${isError ? ' cbp-dialog__status--error' : ''}`;
      p.setAttribute('role', 'status');
      p.textContent = text || '';
      this.dialogBody.appendChild(p);
    }

    closePicker() {
      if (!this.dialog) return;
      if (typeof this.dialog.close === 'function' && this.dialog.open) {
        this.dialog.close();
      } else {
        this.dialog.removeAttribute('open');
        this.onDialogClosed();
      }
    }

    onDialogClosed() {
      document.documentElement.style.overflow = this._prevOverflow || '';
      const slot = this.activeSlot;
      this.activeSlot = null;
      if (slot) {
        const btn = slot.querySelector('[data-cbp-choose]');
        if (btn) btn.focus({ preventScroll: true });
      }
    }

    pick(tile) {
      if (tile.disabled || !this.activeSlot) return;
      this.setSlot(this.activeSlot, tile.dataset.productId);
      this.closePicker();
    }

    setSlot(slot, productId) {
      if (!slot) return;
      const product = productId ? this.products[productId] : null;
      slot.dataset.productId = product ? String(productId) : '';
      slot.classList.toggle('is-filled', Boolean(product));

      const media = slot.querySelector('[data-cbp-slot-media]');
      if (media) {
        if (!slot._plus) slot._plus = media.innerHTML;
        media.textContent = '';
        if (product && product.image) {
          const img = document.createElement('img');
          img.src = product.image;
          img.alt = '';
          img.width = 120;
          img.height = 120;
          img.loading = 'lazy';
          media.appendChild(img);
        } else if (!product) {
          media.innerHTML = slot._plus;
        }
      }

      const name = slot.querySelector('[data-cbp-slot-name]');
      if (name) {
        name.textContent = product ? product.title : '';
        name.hidden = !product;
      }
      const choose = slot.querySelector('[data-cbp-choose]');
      if (choose) {
        choose.textContent = product ? this.dataset.textChange : choose.dataset.chooseLabel;
        if (product) {
          choose.setAttribute('aria-label', `${this.dataset.textChange}: ${slot.dataset.label} (${product.title})`);
        } else {
          choose.removeAttribute('aria-label');
        }
      }
      const remove = slot.querySelector('[data-cbp-remove]');
      if (remove) {
        remove.hidden = !product;
        const label = remove.querySelector('[data-cbp-remove-label]');
        if (label) label.textContent = product ? (this.dataset.textRemove || '').replace('[product]', product.title) : '';
      }

      this.fillVariants(slot, product);
      this.setMessage('');
      this.update();
    }

    fillVariants(slot, product) {
      const wrapper = slot.querySelector('[data-cbp-slot-variant]');
      const select = slot.querySelector('[data-cbp-variant]');
      if (!select) return;
      select.textContent = '';
      if (!product) {
        if (wrapper) wrapper.hidden = true;
        return;
      }
      let selected = false;
      product.variants.forEach((v) => {
        const option = document.createElement('option');
        option.value = v.id;
        option.textContent = v.available ? v.title : `${v.title} – ${this.dataset.textSoldOut}`;
        option.disabled = !v.available;
        if (v.available && !selected) {
          option.selected = true;
          selected = true;
        }
        select.appendChild(option);
      });
      if (wrapper) wrapper.hidden = product.variants.length < 2;
    }

    /* ---------- Price preview ---------- */

    getItems() {
      const items = [];
      if (!this.bundle) return items;
      this.bundle.querySelectorAll('[data-cbp-item]').forEach((itemEl) => {
        const input = itemEl.querySelector('[data-cbp-variant]');
        const id = input ? parseInt(input.value, 10) : NaN;
        const variant = this.variants[id];
        if (!variant) return;
        items.push({ id, role: itemEl.dataset.role, variant });
      });
      return items;
    }

    calculate(items) {
      const clips = items.filter((i) => i.role === 'clip');
      const clipDiscountActive = clips.length >= this.minClips;
      let compare = 0;
      let total = 0;
      items.forEach((item) => {
        const price = item.variant.price;
        // Compare-at prices (e.g. ear cuffs on sale) count as the regular price in the preview.
        const compareAt = Math.max(item.variant.compare_at_price || 0, price);
        // The automatic ear clip discount is applied on top of the current price in the cart.
        const pct = item.role === 'clip' && clipDiscountActive ? this.clipDiscount : 0;
        compare += compareAt;
        total += Math.round(price * (1 - pct / 100));
      });
      return { compare, total, saving: compare - total, clipCount: clips.length };
    }

    update() {
      const items = this.getItems();
      const result = this.calculate(items);
      const complete = result.clipCount >= this.minClips;
      const allAvailable = items.length > 0 && items.every((i) => i.variant.available);

      const totalEl = this.querySelector('[data-cbp-total]');
      const compareEl = this.querySelector('[data-cbp-compare]');
      const savingEl = this.querySelector('[data-cbp-saving]');

      if (totalEl) {
        totalEl.textContent = '';
        if (complete) {
          totalEl.textContent = this.formatMoney(result.total);
        } else if (this.clipDiscount > 0) {
          // Until all ear clips are chosen, advertise the discount instead of a partial price.
          const pill = document.createElement('span');
          pill.className = 'cbp-pill';
          pill.textContent = this.dataset.textSavePct || '';
          totalEl.appendChild(pill);
        }
      }
      if (compareEl) compareEl.textContent = complete && result.saving > 0 ? this.formatMoney(result.compare) : '';
      if (savingEl) {
        savingEl.textContent =
          complete && result.saving > 0 ? (this.dataset.textSave || '').replace('[amount]', this.formatMoney(result.saving)) : '';
      }
      if (this.addBtn) this.addBtn.setAttribute('aria-disabled', String(!(complete && allAvailable)));
    }

    setMessage(text, isError) {
      const msg = this.querySelector('[data-cbp-msg]');
      if (!msg) return;
      msg.textContent = text;
      msg.classList.toggle('cbp-msg--error', Boolean(isError));
    }

    /* ---------- Cart ---------- */

    async addToCart() {
      const button = this.addBtn;
      if (!button || button.getAttribute('aria-busy') === 'true') return;

      const items = this.getItems();
      const result = this.calculate(items);
      if (button.getAttribute('aria-disabled') === 'true') {
        if (result.clipCount < this.minClips) {
          this.setMessage(this.dataset.textSelectClips, true);
          const empty = this.bundle.querySelector('[data-cbp-slot][data-role="clip"]:not(.is-filled) [data-cbp-choose]');
          if (empty) empty.focus();
        }
        return;
      }

      const merged = {};
      items.forEach((item) => {
        merged[item.id] = (merged[item.id] || 0) + 1;
      });
      const payload = { items: Object.keys(merged).map((id) => ({ id: parseInt(id, 10), quantity: merged[id] })) };

      const cartHelper = this.getStore('xCartHelper');
      const sectionsToRender =
        cartHelper && typeof cartHelper.getSectionsToRender === 'function' ? cartHelper.getSectionsToRender() : [];
      if (sectionsToRender.length) payload.sections = sectionsToRender.map((s) => s.id);

      button.setAttribute('aria-busy', 'true');
      this.setMessage('');

      try {
        const root = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/';
        const response = await fetch(this.dataset.cartAddUrl ? `${this.dataset.cartAddUrl}.js` : `${root}cart/add.js`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await response.json();
        if (!response.ok || data.status) {
          this.setMessage(data.description || data.message || this.dataset.textError, true);
          return;
        }
        this.setMessage(this.dataset.textAdded);
        this.refreshCart(data, sectionsToRender);
      } catch (error) {
        this.setMessage(this.dataset.textError, true);
      } finally {
        button.removeAttribute('aria-busy');
      }
    }

    refreshCart(data, sectionsToRender) {
      const miniCart = this.getStore('xMiniCart');
      const cartHelper = this.getStore('xCartHelper');

      if (!miniCart || !data.sections) {
        window.location.href = this.dataset.cartUrl || '/cart';
        return;
      }

      sectionsToRender.forEach((section) => {
        const html = data.sections[section.id];
        if (!html) return;
        section.selector.split(',').forEach((selector) => {
          const el = document.querySelector(selector);
          if (!el) return;
          // getSectionInnerHTML is a top-level const in the theme's theme.js (global lexical scope, not on window).
          el.innerHTML =
            typeof getSectionInnerHTML === 'function' ? getSectionInnerHTML(html, selector) : this.sectionInnerHTML(html, selector);
        });
      });

      const cartNoti = this.getStore('xCartNoti');
      if (cartNoti && cartNoti.enable && typeof cartNoti.setItem === 'function') {
        cartNoti.setItem(data);
      } else if (typeof miniCart.openCart === 'function') {
        miniCart.openCart();
        document.dispatchEvent(new CustomEvent('eurus:cart:redirect'));
      }

      const bubble = document.querySelector('#cart-icon-bubble span');
      if (cartHelper && bubble) cartHelper.currentItemCount = parseInt(bubble.innerHTML, 10) || 0;
      document.dispatchEvent(new CustomEvent('eurus:cart:items-changed'));
      if (cartHelper && typeof cartHelper.updateEstimateShippingFull === 'function') {
        cartHelper.updateEstimateShippingFull();
      }
    }

    sectionInnerHTML(html, selector) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const el = doc.querySelector(selector) || doc.querySelector('.shopify-section');
      return el ? el.innerHTML : '';
    }

    getStore(name) {
      try {
        return window.Alpine && typeof window.Alpine.store === 'function' ? window.Alpine.store(name) : null;
      } catch (e) {
        return null;
      }
    }

    formatMoney(cents) {
      const helper = this.getStore('xHelper');
      if (helper && typeof helper.formatMoney === 'function') return helper.formatMoney(cents, this.moneyFormat);
      const amount = (cents / 100).toFixed(2);
      const [whole, decimals] = amount.split('.');
      const formatted = {
        amount: `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimals}`,
        amount_no_decimals: whole.replace(/\B(?=(\d{3})+(?!\d))/g, ','),
        amount_with_comma_separator: `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimals}`,
        amount_no_decimals_with_comma_separator: whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
      };
      return this.moneyFormat.replace(/\{\{\s*(\w+)\s*\}\}/, (match, key) => formatted[key] || formatted.amount);
    }
  }

  window.customElements.define('clyps-bundle-pdp', ClypsBundlePdp);
})();

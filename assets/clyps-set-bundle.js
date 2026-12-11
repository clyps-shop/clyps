/*
 * clyps Set Bundle – product page block (snippets/clyps-set-bundle.liquid).
 * "Just this product" vs. fixed sets (this product + one partner product). Set items are
 * added as separate cart lines so the shop's automatic discount applies.
 */
(function () {
  if (window.customElements.get('clyps-set-bundle')) return;

  class ClypsSetBundle extends HTMLElement {
    connectedCallback() {
      if (this._ready) return;
      this._ready = true;
      this.discount = parseFloat(this.dataset.discount) || 0;
      this.moneyFormat = this.dataset.moneyFormat || '{{amount}}';
      this.actions = this.querySelector('[data-csb-actions]');
      this.addBtn = this.querySelector('[data-csb-add]');
      this.msg = this.querySelector('[data-csb-msg]');
      this.productScope = this.closest('[id^="x-product-template-"]') || this.parentElement;

      this.addEventListener('change', (event) => this.onChange(event));
      if (this.addBtn) this.addBtn.addEventListener('click', () => this.addToCart());

      const checked = this.querySelector('.cbp-radio:checked');
      this.setMode(checked ? checked.value : 'single');
    }

    onChange(event) {
      const target = event.target;
      if (target.classList.contains('cbp-radio')) {
        this.setMode(target.value);
        return;
      }
      if (target.matches('select[data-csb-variant]')) {
        this.updateImage(target);
        this.updatePrice(target.closest('[data-csb-set]'));
      }
    }

    setMode(mode) {
      this.mode = mode;
      const isSet = mode !== 'single';
      this.querySelectorAll('[data-csb-opt]').forEach((opt) => {
        const active = opt.dataset.csbOpt === mode;
        opt.classList.toggle('is-selected', active);
        const body = opt.querySelector('[data-csb-body]');
        if (body) body.hidden = !active;
      });
      if (this.actions) this.actions.hidden = !isSet;
      if (this.productScope) this.productScope.classList.toggle('cbp-set-active', isSet);
      this.setMessage('');
    }

    activeSet() {
      return this.querySelector(`[data-csb-opt="${this.mode}"][data-csb-set]`);
    }

    updateImage(select) {
      const option = select.options[select.selectedIndex];
      const img = select.closest('[data-csb-item]').querySelector('.cbp-item__media img');
      if (option && option.dataset.image && img) {
        img.removeAttribute('srcset');
        img.src = option.dataset.image;
      }
    }

    getVariants(set) {
      return Array.from(set.querySelectorAll('[data-csb-variant]')).map((el) => {
        const node = el.tagName === 'SELECT' ? el.options[el.selectedIndex] : el;
        return { id: parseInt(el.value, 10), price: parseInt(node.dataset.price, 10) || 0 };
      });
    }

    updatePrice(set) {
      if (!set) return;
      const total = this.getVariants(set).reduce((sum, v) => sum + v.price, 0);
      const price = total - Math.round((total * this.discount) / 100);
      const totalEl = set.querySelector('[data-csb-total]');
      const compareEl = set.querySelector('[data-csb-compare]');
      if (totalEl) totalEl.textContent = this.formatMoney(price);
      if (compareEl) compareEl.textContent = this.formatMoney(total);
    }

    setMessage(text, isError) {
      if (!this.msg) return;
      this.msg.textContent = text || '';
      this.msg.classList.toggle('cbp-msg--error', !!isError);
    }

    async addToCart() {
      const set = this.activeSet();
      const button = this.addBtn;
      if (!set || !button || button.getAttribute('aria-busy') === 'true') return;

      const payload = { items: this.getVariants(set).map((v) => ({ id: v.id, quantity: 1 })) };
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

  window.customElements.define('clyps-set-bundle', ClypsSetBundle);
})();

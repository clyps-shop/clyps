/*
  clyps Wishlist page – renders the products saved with the heart (clyps-commerce.js wishlist)
  from /products/<handle>.js. Products that no longer exist are removed from the list.
  Sharing: "Share wishlist" creates <page>?items=handle1,handle2. Opened by someone else, that link
  shows the shared products (read-only) with hearts and "Save all" – their own list is untouched.
*/
(() => {
  if (customElements.get('clyps-wishlist')) return;

  const HEART =
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1z"/></svg>';

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  const sizedImage = (src, width) => {
    if (!src) return '';
    const url = src.startsWith('//') ? `https:${src}` : src;
    return `${url}${url.indexOf('?') > -1 ? '&' : '?'}width=${width}`;
  };

  const HANDLE = /^[\p{L}\p{N}_-]{1,255}$/u;
  const MAX_SHARED = 50;

  const sharedHandles = () => {
    const value = new URLSearchParams(window.location.search).get('items');
    if (value == null) return null;
    const handles = [];
    value.split(',').forEach((handle) => {
      const h = handle.trim().toLowerCase();
      if (HANDLE.test(h) && handles.indexOf(h) === -1 && handles.length < MAX_SHARED) handles.push(h);
    });
    return handles;
  };

  class ClypsWishlist extends HTMLElement {
    connectedCallback() {
      this.grid = this.querySelector('[data-grid]');
      this.empty = this.querySelector('[data-empty]');
      this.status = this.querySelector('[data-status]');
      this.actions = this.querySelector('[data-actions]');
      this.shared = sharedHandles();
      this.root = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/';
      if (window.clypsCommerce) this.init();
      else document.addEventListener('clyps:commerce:ready', () => this.init(), { once: true });
    }

    init() {
      if (this.ready) return;
      this.ready = true;
      this.commerce = window.clypsCommerce;
      if (this.shared) this.setupShared();
      this.render();
      this.commerce.wishlist.onChange(() => this.syncRemoved());
      this.actions.addEventListener('click', (event) => this.onAction(event));
      this.grid.addEventListener('click', (event) => this.onClick(event));
      this.grid.addEventListener('change', (event) => this.onChange(event));
    }

    async render() {
      const handles = this.shared || this.commerce.wishlist.get();
      this.grid.replaceChildren();
      this.updateEmpty(handles.length);
      if (!handles.length) return;
      this.setAttribute('aria-busy', 'true');
      const products = await Promise.all(
        handles.map((handle) =>
          fetch(`${this.root}products/${encodeURIComponent(handle)}.js`, { headers: { Accept: 'application/json' } })
            .then((response) => (response.ok ? response.json() : null))
            .catch(() => undefined)
        )
      );
      products.forEach((product, index) => {
        if (product === null && !this.shared) this.commerce.wishlist.remove(handles[index]); /* deleted or unpublished */
        else if (product) this.grid.appendChild(this.card(product));
      });
      this.removeAttribute('aria-busy');
      this.updateEmpty(this.grid.children.length);
    }

    card(product) {
      const d = this.dataset;
      const variant = product.variants.find((v) => v.available) || product.variants[0];
      const url = product.url || `${this.root}products/${product.handle}`;
      const item = el('li', 'cwl-card');
      item.dataset.handle = product.handle;

      const imageLink = el('a', 'cwl-card__image');
      imageLink.href = url;
      imageLink.tabIndex = -1;
      imageLink.setAttribute('aria-hidden', 'true');
      if (product.featured_image) {
        const img = el('img');
        img.src = sizedImage(product.featured_image, 540);
        img.srcset = [270, 360, 540, 720].map((w) => `${sizedImage(product.featured_image, w)} ${w}w`).join(', ');
        img.sizes = '(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw';
        img.alt = product.title;
        img.loading = 'lazy';
        img.width = 540;
        img.height = 540;
        imageLink.appendChild(img);
      }

      let remove;
      if (this.shared) {
        /* someone else's list: the heart saves to the visitor's own list (clyps-wishlist-buttons.js) */
        remove = el('button', 'clyps-card-wish button button-disable-effect button--quickview not-icon rounded-full');
        remove.dataset.clypsWish = product.handle;
        remove.setAttribute('aria-pressed', String(this.commerce.wishlist.has(product.handle)));
        remove.setAttribute('aria-label', (d.labelWish || '').replace('[product]', product.title));
      } else {
        remove = el('button', 'cwl-card__remove');
        remove.dataset.remove = '';
        remove.setAttribute('aria-label', (d.labelRemove || '').replace('[product]', product.title));
      }
      remove.type = 'button';
      remove.innerHTML = HEART;

      const title = el('a', 'cwl-card__title', product.title);
      title.href = url;

      const price = el('p', 'cwl-card__price');
      const compare = el('s', 'cwl-card__compare');
      const current = el('span');
      price.append(compare, current);

      item.append(imageLink, remove, title, price);

      if (product.variants.length > 1) {
        const select = el('select', 'cwl-card__select');
        select.dataset.variant = '';
        select.setAttribute('aria-label', `${d.labelVariant || ''}: ${product.title}`);
        product.variants.forEach((v) => {
          const option = el('option', '', v.available ? v.title : `${v.title} – ${d.labelSoldOut || ''}`);
          option.value = v.id;
          option.disabled = !v.available;
          option.selected = v.id === variant.id;
          select.appendChild(option);
        });
        item.appendChild(select);
      }

      const add = el('button', 'cwl-card__add');
      add.type = 'button';
      add.dataset.add = '';
      item.append(add, el('p', 'cwl-card__msg'));
      item.variants = product.variants;
      this.applyVariant(item, variant);
      return item;
    }

    applyVariant(item, variant) {
      const format = this.dataset.moneyFormat;
      const compare = item.querySelector('.cwl-card__compare');
      const current = item.querySelector('.cwl-card__price span');
      const hasCompare = variant.compare_at_price && variant.compare_at_price > variant.price;
      compare.textContent = hasCompare ? this.commerce.formatMoney(variant.compare_at_price, format) : '';
      compare.hidden = !hasCompare;
      current.textContent = this.commerce.formatMoney(variant.price, format);
      const add = item.querySelector('[data-add]');
      add.dataset.variantId = variant.id;
      add.disabled = !variant.available;
      add.textContent = variant.available ? this.dataset.labelAdd || '' : this.dataset.labelSoldOut || '';
    }

    onChange(event) {
      const select = event.target.closest('[data-variant]');
      if (!select) return;
      const item = select.closest('.cwl-card');
      const variant = item.variants.find((v) => String(v.id) === select.value);
      if (variant) this.applyVariant(item, variant);
    }

    async onClick(event) {
      const remove = event.target.closest('[data-remove]');
      if (remove) {
        const item = remove.closest('.cwl-card');
        const next = item.nextElementSibling || item.previousElementSibling;
        this.commerce.wishlist.remove(item.dataset.handle);
        item.remove();
        this.updateEmpty(this.grid.children.length);
        const focusTarget = next ? next.querySelector('.cwl-card__title') : this.empty.querySelector('a');
        if (focusTarget) focusTarget.focus();
        return;
      }
      const add = event.target.closest('[data-add]');
      if (!add || add.disabled) return;
      const msg = add.closest('.cwl-card').querySelector('.cwl-card__msg');
      add.disabled = true;
      add.setAttribute('aria-busy', 'true');
      try {
        await this.commerce.addToCart(add.dataset.variantId, { openDrawer: true });
        msg.textContent = this.dataset.labelAdded || '';
      } catch (error) {
        msg.textContent = error.shopMessage || this.dataset.labelError || '';
      } finally {
        add.disabled = false;
        add.removeAttribute('aria-busy');
      }
    }

    setupShared() {
      const heading = this.querySelector('.cwl__heading');
      if (heading && this.dataset.labelSharedHeading) heading.textContent = this.dataset.labelSharedHeading;
      this.querySelector('[data-shared-note]').hidden = false;
      const emptyText = this.empty.querySelector('p');
      if (emptyText && this.dataset.labelSharedEmpty) emptyText.textContent = this.dataset.labelSharedEmpty;
      this.querySelector('[data-share]').hidden = true;
      this.querySelector('[data-save-all]').hidden = false;
      this.querySelector('[data-own-link]').hidden = false;
    }

    async onAction(event) {
      if (event.target.closest('[data-save-all]')) {
        Array.from(this.grid.children).forEach((item) => this.commerce.wishlist.add(item.dataset.handle));
        this.status.textContent = this.dataset.labelSavedAll || '';
        return;
      }
      if (!event.target.closest('[data-share]')) return;
      const handles = Array.from(this.grid.children, (item) => item.dataset.handle).slice(0, MAX_SHARED);
      if (!handles.length) return;
      const url = `${window.location.origin}${window.location.pathname}?items=${handles.map(encodeURIComponent).join(',')}`;
      try {
        if (navigator.share) {
          await navigator.share({ title: this.dataset.shareTitle || document.title, url });
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(url);
          this.status.textContent = this.dataset.labelCopied || '';
        } else {
          window.prompt('', url);
        }
      } catch (e) {
        /* share sheet dismissed */
      }
    }

    /* Removed in another tab or in a story */
    syncRemoved() {
      if (this.shared) return;
      const handles = this.commerce.wishlist.get();
      Array.from(this.grid.children).forEach((item) => {
        if (handles.indexOf(item.dataset.handle) === -1) item.remove();
      });
      this.updateEmpty(this.grid.children.length);
    }

    updateEmpty(count) {
      this.empty.hidden = count > 0;
      this.actions.hidden = count === 0;
      const label = count === 1 ? this.dataset.labelCountOne : this.dataset.labelCountOther;
      this.status.textContent = count > 0 ? (label || '').replace('[count]', count) : '';
    }
  }

  customElements.define('clyps-wishlist', ClypsWishlist);
})();

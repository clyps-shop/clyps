/*
  clyps commerce helpers – shared by the story viewer (clyps-story-bubbles.js) and the wishlist page
  (clyps-wishlist.js). Loaded on demand only where those features are used.
  - window.clypsCommerce.wishlist: product handles stored in this browser (localStorage, no account).
  - window.clypsCommerce.addToCart(variantId): adds one item and refreshes the theme's cart drawer.
  - window.clypsCommerce.formatMoney(cents, format)
*/
(() => {
  if (window.clypsCommerce) return;

  const WISHLIST_KEY = 'clyps-wishlist';
  const listeners = new Set();

  const read = () => {
    try {
      const list = JSON.parse(localStorage.getItem(WISHLIST_KEY) || '[]');
      return Array.isArray(list) ? list.filter((handle) => typeof handle === 'string' && handle) : [];
    } catch (e) {
      return [];
    }
  };

  const write = (list) => {
    try {
      localStorage.setItem(WISHLIST_KEY, JSON.stringify(list.slice(-100)));
    } catch (e) {
      /* storage unavailable (private mode) – the change only lasts for this page view */
    }
    listeners.forEach((fn) => fn(list));
  };

  const wishlist = {
    get: read,
    has: (handle) => read().indexOf(handle) > -1,
    add(handle) {
      const list = read();
      if (list.indexOf(handle) === -1) list.push(handle);
      write(list);
    },
    remove(handle) {
      write(read().filter((h) => h !== handle));
    },
    /* Returns true when the handle is on the list afterwards. */
    toggle(handle) {
      if (wishlist.has(handle)) {
        wishlist.remove(handle);
        return false;
      }
      wishlist.add(handle);
      return true;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };

  /* Other tabs */
  window.addEventListener('storage', (event) => {
    if (event.key === WISHLIST_KEY) listeners.forEach((fn) => fn(read()));
  });

  const store = (name) => {
    try {
      return window.Alpine && typeof window.Alpine.store === 'function' ? window.Alpine.store(name) : null;
    } catch (e) {
      return null;
    }
  };

  const sectionInnerHTML = (html, selector) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const el = doc.querySelector(selector) || doc.querySelector('.shopify-section');
    return el ? el.innerHTML : '';
  };

  /* Same cart refresh as the theme (Eurus Alpine stores), falls back to the cart page. */
  const refreshCart = (data, sectionsToRender, cartUrl, openDrawer) => {
    const miniCart = store('xMiniCart');
    const cartHelper = store('xCartHelper');
    if (!miniCart || !data.sections) {
      if (openDrawer) window.location.href = cartUrl;
      return;
    }
    sectionsToRender.forEach((section) => {
      const html = data.sections[section.id];
      if (!html) return;
      section.selector.split(',').forEach((selector) => {
        const el = document.querySelector(selector);
        if (!el) return;
        /* getSectionInnerHTML is a top-level const in the theme's theme.js */
        el.innerHTML =
          typeof getSectionInnerHTML === 'function' ? getSectionInnerHTML(html, selector) : sectionInnerHTML(html, selector);
      });
    });
    if (openDrawer) {
      const cartNoti = store('xCartNoti');
      if (cartNoti && cartNoti.enable && typeof cartNoti.setItem === 'function') {
        cartNoti.setItem(data);
      } else if (typeof miniCart.openCart === 'function') {
        miniCart.openCart();
        document.dispatchEvent(new CustomEvent('eurus:cart:redirect'));
      }
    }
    const bubble = document.querySelector('#cart-icon-bubble span');
    if (cartHelper && bubble) cartHelper.currentItemCount = parseInt(bubble.innerHTML, 10) || 0;
    document.dispatchEvent(new CustomEvent('eurus:cart:items-changed'));
    if (cartHelper && typeof cartHelper.updateEstimateShippingFull === 'function') {
      cartHelper.updateEstimateShippingFull();
    }
  };

  /*
    Adds one unit of a variant. Resolves with the cart response, rejects with an Error whose
    shopMessage is the shop's description (e.g. "sold out"), if any. openDrawer: false keeps the drawer closed (story viewer).
  */
  const addToCart = async (variantId, { openDrawer = true } = {}) => {
    const root = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/';
    const cartHelper = store('xCartHelper');
    const sectionsToRender =
      cartHelper && typeof cartHelper.getSectionsToRender === 'function' ? cartHelper.getSectionsToRender() : [];
    const payload = { items: [{ id: Number(variantId), quantity: 1 }] };
    if (sectionsToRender.length) payload.sections = sectionsToRender.map((s) => s.id);
    const response = await fetch(`${root}cart/add.js`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    });
    let data = null;
    try {
      data = await response.json();
    } catch (e) {
      data = null;
    }
    if (!response.ok || !data || data.status) {
      /* error.shopMessage: the shop's own, translated reason (e.g. "sold out"); else callers show their text */
      const error = new Error('cart/add failed');
      error.shopMessage = (data && (data.description || data.message)) || '';
      throw error;
    }
    refreshCart(data, sectionsToRender, `${root}cart`, openDrawer);
    return data;
  };

  const formatMoney = (cents, format = '{{amount}}') => {
    const helper = store('xHelper');
    if (helper && typeof helper.formatMoney === 'function') return helper.formatMoney(cents, format);
    const amount = (cents / 100).toFixed(2);
    const [whole, decimals] = amount.split('.');
    const formatted = {
      amount: `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimals}`,
      amount_no_decimals: whole.replace(/\B(?=(\d{3})+(?!\d))/g, ','),
      amount_with_comma_separator: `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimals}`,
      amount_no_decimals_with_comma_separator: whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    };
    return format.replace(/\{\{\s*(\w+)\s*\}\}/, (match, key) => formatted[key] || formatted.amount);
  };

  window.clypsCommerce = { wishlist, addToCart, formatMoney };
  document.dispatchEvent(new CustomEvent('clyps:commerce:ready'));
})();

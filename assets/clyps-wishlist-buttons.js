/*
  clyps: wishlist hearts on product cards and product pages ([data-clyps-wish="<handle>"]).
  One delegated click handler; pressed state kept in sync for cards added later (AJAX filters,
  recommendations, quick view) and across tabs. Uses window.clypsCommerce (clyps-commerce.js).
*/
(() => {
  if (window.clypsWishlistButtons) return;
  window.clypsWishlistButtons = true;

  const SELECTOR = '[data-clyps-wish]';
  let toastTimer;

  const commerce = () => window.clypsCommerce;

  const sync = (root = document) => {
    const c = commerce();
    if (!c) return;
    const nodes = root.querySelectorAll ? root.querySelectorAll(SELECTOR) : [];
    nodes.forEach((button) => {
      button.setAttribute('aria-pressed', String(c.wishlist.has(button.dataset.clypsWish)));
    });
  };

  const wishlistUrl = (toast) => {
    const headerLink = document.querySelector('.header-icon-wishlist a[href]');
    return (headerLink && headerLink.getAttribute('href')) || toast.dataset.url || '';
  };

  const showToast = (saved) => {
    const toast = document.querySelector('[data-clyps-wish-toast]');
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.textContent = saved ? toast.dataset.labelAdded || '' : toast.dataset.labelRemoved || '';
    const url = wishlistUrl(toast);
    if (saved && url && window.location.pathname !== url) {
      const link = document.createElement('a');
      link.href = url;
      link.textContent = toast.dataset.labelView || '';
      toast.appendChild(link);
    }
    toast.hidden = false;
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, saved ? 4000 : 2500);
  };

  document.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest && event.target.closest(SELECTOR);
      if (!button) return;
      /* cards: the heart sits inside the product link – never follow it */
      event.preventDefault();
      event.stopPropagation();
      const c = commerce();
      if (!c) return;
      const saved = c.wishlist.toggle(button.dataset.clypsWish);
      sync();
      showToast(saved);
    },
    true
  );

  const start = () => {
    sync();
    commerce().wishlist.onChange(() => sync());
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        sync();
      });
    }).observe(document.body, { childList: true, subtree: true });
  };

  if (commerce()) start();
  else document.addEventListener('clyps:commerce:ready', start, { once: true });
})();

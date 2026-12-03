import { productFor } from './cart.mjs';

const storageKey = 'radongruppen-kurv-v1';

function fromStorage() {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? 'null');
  } catch {
    return null;
  }
}

/** @returns {{items: Array<{id: string, quantity: number}>, attempt?: string}} */
export function readCart() {
  const saved = fromStorage();
  const seen = new Set();
  const items = (Array.isArray(saved?.items) ? saved.items : []).flatMap(item => {
    const product = productFor(item?.id);
    if (!product || seen.has(product.id) || !Number.isInteger(item.quantity) ||
      item.quantity < product.min || item.quantity > product.max) return [];
    seen.add(product.id);
    return [{ id: item.id, quantity: item.quantity }];
  });
  return { items, attempt: typeof saved?.attempt === 'string' ? saved.attempt : undefined };
}

/** @param {Array<{id: string, quantity: number}>} items */
export function saveCart(items, attempt = crypto.randomUUID()) {
  localStorage.setItem(storageKey, JSON.stringify({ items, attempt }));
  window.dispatchEvent(new Event('radongruppen:cart'));
  return attempt;
}

export function mountCartCount() {
  const render = () => {
    const count = readCart().items.reduce((sum, item) => sum + item.quantity, 0);
    for (const badge of document.querySelectorAll('[data-cart-count]')) {
      badge.textContent = String(count);
      badge.hidden = count === 0;
    }
  };
  window.addEventListener('storage', render);
  window.addEventListener('radongruppen:cart', render);
  render();
}

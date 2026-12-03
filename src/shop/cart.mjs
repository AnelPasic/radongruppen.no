import data from './catalog.json' with { type: 'json' };

const ids = new Set();
for (const product of data.products) {
  if (ids.has(product.id) || !Number.isSafeInteger(product.price) || product.price <= 0 ||
    !Number.isSafeInteger(product.min) || !Number.isSafeInteger(product.max) || product.min < 1 || product.max < product.min) {
    throw new Error('Invalid product catalog');
  }
  ids.add(product.id);
}
export const products = Object.freeze(data.products.map(product => Object.freeze(product)));
export const shipping = Object.freeze(data.shipping);
export const termsVersion = data.termsVersion;
export const productFor = id => products.find(product => product.id === id);
const kroner = new Intl.NumberFormat('nb-NO', { style: 'currency', currency: 'NOK', minimumFractionDigits: 0 });
export const formatPrice = minor => kroner.format(minor / 100);

export function quote(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > products.length) {
    throw new Error('Handlekurven må inneholde minst én vare.');
  }
  const seen = new Set();
  const lines = items.map(item => {
    const product = productFor(item?.id);
    if (!product || seen.has(product.id) || !Number.isInteger(item.quantity) ||
      item.quantity < product.min || item.quantity > product.max ||
      Object.keys(item).some(key => !['id', 'quantity'].includes(key))) {
      throw new Error('Sjekk varene og antallet i handlekurven.');
    }
    seen.add(product.id);
    return { id: product.id, name: product.name, quantity: item.quantity, unit: product.price, total: product.price * item.quantity };
  }).sort((a, b) => a.id.localeCompare(b.id));
  const subtotal = lines.reduce((sum, item) => sum + item.total, 0);
  const total = subtotal + shipping.price;
  if (!Number.isSafeInteger(total) || total > 99_999_999) throw new Error('Ordren er for stor.');
  return { lines, subtotal, shipping, total, currency: 'NOK' };
}

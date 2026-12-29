import { shipping, termsVersion } from '../src/shop/cart.mjs';
import { orderAdminConfigured } from './order-auth.mjs';

export function merchantId(env) {
  if (!['test', 'production'].includes(env.VIPPS_ENV) || !/^\d{4,10}$/.test(env.VIPPS_MSN ?? '') ||
    !env.VIPPS_CLIENT_ID || !env.VIPPS_CLIENT_SECRET || !env.VIPPS_SUBSCRIPTION_KEY) return null;
  return env.VIPPS_ENV + ':' + env.VIPPS_MSN;
}

export function webhookSecret(env) {
  return env.VIPPS_ENV === 'production' && env.SHOP_ORIGIN === 'https://radongruppen.no'
    ? env.VIPPS_PRODUCTION_WEBHOOK_SECRET
    : env.VIPPS_WEBHOOK_SECRET;
}

export function checkoutEnabled(env, origin) {
  return Boolean(env.ORDERS && env.SHOP_ENABLED === 'true' && env.SHOP_ORIGIN === origin &&
    origin.startsWith('https://') && merchantId(env) && webhookSecret(env) && env.ORDER_RATE_SECRET && env.RESEND_ORDER_API_KEY &&
    env.ORDER_EMAIL_FROM && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.ORDER_NOTIFICATION_TO ?? '') && orderAdminConfigured(env) &&
    Number.isInteger(Number(env.ORDER_PROFILE_RETENTION_DAYS)) && Number(env.ORDER_PROFILE_RETENTION_DAYS) > 0 &&
    (env.VIPPS_ENV === 'test' || env.SHOP_APPROVED_TERMS === termsVersion));
}

export class VippsError extends Error {
  constructor(status) {
    super('Vipps API response ' + status);
    this.status = status;
  }
}

export function createVipps(env, request = fetch) {
  const test = env.VIPPS_ENV === 'test';
  const origin = test ? 'https://apitest.vipps.no' : 'https://api.vipps.no';
  const landingPages = new Set(test
    ? ['https://pay-mt.vipps.no', 'https://apitest.vipps.no']
    : ['https://pay.vipps.no', 'https://api.vipps.no', 'https://landing.vipps.no']);
  const headers = {
    'Ocp-Apim-Subscription-Key': env.VIPPS_SUBSCRIPTION_KEY,
    'Merchant-Serial-Number': env.VIPPS_MSN,
    'Vipps-System-Name': 'radongruppen-web',
    'Vipps-System-Version': '1.0.0',
  };
  let token;
  async function accessToken() {
    if (token) return token;
    const response = await request(origin + '/accesstoken/get', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json',
        client_id: env.VIPPS_CLIENT_ID, client_secret: env.VIPPS_CLIENT_SECRET },
      body: '',
      signal: AbortSignal.timeout(6_000), redirect: 'error',
    });
    if (!response.ok) throw new VippsError(response.status);
    const payload = await response.json();
    if (typeof payload.access_token !== 'string' || !payload.access_token) throw new VippsError(502);
    token = payload.access_token;
    return token;
  }
  async function api(path, body, key) {
    const response = await request(origin + '/epayment/v1/payments' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...headers, Authorization: 'Bearer ' + await accessToken(),
        ...(body !== undefined ? { 'Content-Type': 'application/json', 'Idempotency-Key': key } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8_000), redirect: 'error',
    });
    if (!response.ok) throw new VippsError(response.status);
    return response.status === 204 ? null : response.json();
  }
  return {
    async create(order) {
      const result = await api('', {
        amount: { currency: 'NOK', value: order.subtotal },
        paymentMethod: { type: 'WALLET' },
        reference: order.reference,
        userFlow: 'WEB_REDIRECT',
        returnUrl: env.SHOP_ORIGIN + '/bestilling/ferdig?ref=' + order.view_token,
        paymentDescription: 'Radongruppen AS · ' + order.reference,
        profile: { scope: 'name email address' },
        shipping: {
          allowedCountries: [shipping.country],
          fixedOptions: [{
            brand: shipping.brand, type: shipping.type, isDefault: true,
            options: [{ id: order.shipping_id, name: shipping.name,
              amount: { currency: 'NOK', value: order.shipping_price } }],
          }],
        },
      }, order.reference + '-create');
      const url = new URL(result?.redirectUrl);
      if (!landingPages.has(url.origin) ||
        url.username || url.password || result.reference !== order.reference) throw new VippsError(502);
      return url.href;
    },
    get: reference => api('/' + reference),
    modify: (order, operation) => api('/' + order.reference + '/' + operation,
      operation === 'cancel' ? {} : { modificationAmount: { currency: 'NOK', value: order.total } },
      order.reference + '-' + operation),
  };
}

const webhookPrefix = 'HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=';
const encoder = new TextEncoder();
function base64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
export async function validWebhook(request, body, secret, now = Date.now()) {
  const url = new URL(request.url);
  const date = request.headers.get('x-ms-date') ?? '';
  const time = Date.parse(date);
  const signature = request.headers.get('authorization') ?? '';
  if (!secret || !Number.isFinite(time) || Math.abs(now - time) > 5 * 60_000 ||
    !signature.startsWith(webhookPrefix) || !/^[A-Za-z0-9+/]{43}=$/.test(signature.slice(webhookPrefix.length))) return false;
  const hash = base64(await crypto.subtle.digest('SHA-256', body));
  if (hash !== request.headers.get('x-ms-content-sha256')) return false;
  const signed = 'POST\n' + url.pathname + url.search + '\n' + date + ';' + url.host + ';' + hash;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const bytes = Uint8Array.from(atob(signature.slice(webhookPrefix.length)), char => char.charCodeAt(0));
  return crypto.subtle.verify('HMAC', key, bytes, encoder.encode(signed));
}

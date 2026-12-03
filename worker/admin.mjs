import { createRemoteJWKSet, jwtVerify } from 'jose';
import { formatPrice } from '../src/shop/cart.mjs';
import { HttpError, privateHeaders, readBody, referencePattern, requireOrigin } from './http.mjs';
import { orderAction, syncOrder, withOrderLease } from './orders.mjs';
import { createVipps, merchantId } from './vipps.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const money = value => escape(formatPrice(value));
const jwks = new Map();
const labels = {
  cancel: 'Kanseller reservasjon', refund: 'Refunder hele beløpet', ship: 'Bekreft utsending',
  PENDING: 'Venter på Vipps', AUTHORIZED: 'Reservert', CAPTURED: 'Betalt', CANCELLED: 'Kansellert',
  ABORTED: 'Avbrutt', EXPIRED: 'Utløpt', REFUNDED: 'Refundert',
};

export async function hasAccess(request, env) {
  const issuer = env.ORDERS_ACCESS_ISSUER ?? '';
  const audience = env.ORDERS_ACCESS_AUD;
  const token = request.headers.get('Cf-Access-Jwt-Assertion') ?? '';
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
    !audience || !token || token.length > 8192 || new URL(request.url).origin !== env.SHOP_ORIGIN) return false;
  if (!jwks.has(issuer)) jwks.set(issuer, createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs'), { timeoutDuration: 4000 }));
  try {
    await jwtVerify(token, jwks.get(issuer), {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'sub'],
    });
    return true;
  } catch { return false; }
}

function page(title, content, status = 200) {
  return new Response(`<!doctype html><html lang="nb"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title>
    <style>body{font-family:system-ui;max-width:70rem;margin:auto;padding:1.5rem;color:#17271e}
    table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #dce6da;text-align:left;padding:.55rem}
    .table{overflow:auto}form{margin:1rem 0}button{font:inherit;padding:.4rem .7rem;cursor:pointer}
    a{color:#156033}:focus-visible{outline:3px solid #156033;outline-offset:3px}</style></head>
    <body><header><a href="/ordre">Radongruppen · Ordrer</a></header><main><h1>${escape(title)}</h1>${content}</main></body></html>`, {
    status, headers: { ...privateHeaders, 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" },
  });
}

function actionForm(order, operation) {
  const label = operation === 'ship' && order.status === 'AUTHORIZED' ? 'Bekreft utsending og trekk betaling' : labels[operation];
  return `<form method="post" action="/ordre/${escape(order.reference)}">
    <input type="hidden" name="operation" value="${operation}">
    <label><input type="checkbox" name="confirm" value="yes" required> ${label}</label>
    <button type="submit">${label}</button></form>`;
}

function detail(order) {
  const profile = order.profile ? JSON.parse(order.profile) : null;
  const operations = order.review ? [] : order.status === 'AUTHORIZED' && profile ? ['ship','cancel']
    : order.status === 'CAPTURED' ? (order.shipped_at || !profile ? ['refund'] : ['ship','refund']) : [];
  return page(order.reference, `
    <p>Status: ${order.review ? 'Må kontrolleres mot Vipps' : labels[order.status]} · ${money(order.total)}</p>
    <ul>${JSON.parse(order.lines).map(item => `<li>${item.quantity} × ${escape(item.name)} · ${money(item.total)}</li>`).join('')}
      <li>Hjem i posten · ${money(order.shipping_price)}</li></ul>
    ${profile ? `<h2>Leveringsadresse</h2><address>${escape(profile.firstName)} ${escape(profile.lastName)}<br>
      ${escape(profile.address1)}<br>${profile.address2 ? escape(profile.address2) + '<br>' : ''}
      ${escape(profile.postcode)} ${escape(profile.city)}<br>${escape(profile.email)}</address>` : ''}
    ${order.shipped_at ? `<p>Sendt ${escape(new Date(order.shipped_at).toISOString().slice(0, 10))}.</p>` : ''}
    ${order.shipping_requested_at && !order.shipped_at ? '<p>Utsending er påbegynt. Kontroller betalingen før du sender varen.</p>' : ''}
    <p>Ordrebekreftelse: ${order.email_sent_at ? 'Sendt til e-postleverandør' : 'Avventer eller må følges opp'}</p>
    ${operations.map(operation => actionForm(order, operation)).join('')}
    <form method="post"><button type="submit" name="operation" value="sync">Oppdater fra Vipps</button></form>`);
}

export async function adminRequest(request, env) {
  if (!env.ORDERS || !await hasAccess(request, env)) return page('Ingen tilgang', '<p>Logg inn via Cloudflare Access.</p>', 403);
  const url = new URL(request.url);
  const ref = url.pathname.replace(/^\/ordre\/?/, '').replace(/\/$/, '');
  try {
    if (request.method === 'GET' && !ref) {
      const limit = 50;
      const before = Number(url.searchParams.get('before') || Date.now() + 1);
      const { results } = await env.ORDERS.prepare(`SELECT reference, status, review, total, created_at FROM shop_orders
        WHERE merchant = ? AND created_at < ? ORDER BY created_at DESC LIMIT ?`)
        .bind(merchantId(env), Number.isSafeInteger(before) ? before : 0, limit).all();
      return page('Ordrer', `<div class="table"><table><thead><tr><th>Ordrenummer</th><th>Status</th><th>Total</th><th>Dato (UTC)</th></tr></thead>
        <tbody>${results.map(row => `<tr><td><a href="/ordre/${escape(row.reference)}">${escape(row.reference)}</a></td>
        <td>${row.review ? 'Må kontrolleres' : labels[row.status]}</td><td>${money(row.total)}</td>
        <td>${escape(new Date(row.created_at).toISOString().slice(0, 16).replace('T',' '))}</td></tr>`).join('')}</tbody></table></div>
        ${results.length === limit ? `<p><a href="?before=${results.at(-1).created_at}">Eldre ordrer</a></p>` : ''}`);
    }
    if (!referencePattern.test(ref)) throw new HttpError(404, 'Fant ikke ordren.');
    const order = await env.ORDERS.prepare('SELECT * FROM shop_orders WHERE reference = ? AND merchant = ?')
      .bind(ref, merchantId(env)).first();
    if (!order) throw new HttpError(404, 'Fant ikke ordren.');
    if (request.method === 'GET') return detail(order);
    if (request.method !== 'POST') throw new HttpError(405, 'Ugyldig metode.');
    requireOrigin(request);
    if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) {
      throw new HttpError(415, 'Ugyldig format.');
    }
    const fields = new URLSearchParams(new TextDecoder().decode(await readBody(request, 1024)));
    const operation = fields.get('operation');
    if (operation === 'sync') {
      const result = await withOrderLease(env.ORDERS, order.reference, row => syncOrder(env.ORDERS, row, createVipps(env)));
      if (!result) throw new HttpError(409, 'Ordren er opptatt. Prøv igjen.');
    } else {
      if (!['cancel','refund','ship'].includes(operation) || fields.get('confirm') !== 'yes') {
        throw new HttpError(400, 'Bekreft handlingen først.');
      }
      await orderAction(env, order.reference, operation);
    }
    return new Response(null, { status: 303, headers: { ...privateHeaders, Location: '/ordre/' + order.reference } });
  } catch (error) {
    const message = error instanceof HttpError ? error.message : 'Vipps svarte ikke som forventet. Kontroller ordren før du prøver igjen.';
    return page(message, ref && referencePattern.test(ref) ? `<p><a href="/ordre/${ref}">Til ordren</a></p>` : '', error instanceof HttpError ? error.status : 502);
  }
}

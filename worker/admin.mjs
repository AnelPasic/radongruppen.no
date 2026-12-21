import { formatPrice } from '../src/shop/cart.mjs';
import { HttpError, privateHeaders, readBody, referencePattern, requireOrigin } from './http.mjs';
import { orderAdminConfigured, orderAdminSignedIn, orderAdminUsername, signInOrderAdmin, signOutOrderAdmin } from './order-auth.mjs';
import { formatOrderNumber, orderAction, syncOrder, withOrderLease } from './orders.mjs';
import { createVipps, merchantId } from './vipps.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const money = value => escape(formatPrice(value));
const labels = {
  cancel: 'Kanseller reservasjon', refund: 'Refunder hele beløpet', ship: 'Bekreft utsending',
  PENDING: 'Venter på Vipps', AUTHORIZED: 'Reservert', CAPTURED: 'Betalt', CANCELLED: 'Kansellert',
  ABORTED: 'Avbrutt', EXPIRED: 'Utløpt', REFUNDED: 'Refundert',
};

function page(title, content, status = 200, headers = {}, signedIn = false) {
  return new Response(`<!doctype html><html lang="nb"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title>
    <style>body{font-family:system-ui;max-width:70rem;margin:auto;padding:1.5rem;color:#17271e}
    table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #dce6da;text-align:left;padding:.55rem}
    .table{overflow:auto}form{margin:1rem 0}button{font:inherit;padding:.4rem .7rem;cursor:pointer}
    .login label{display:block;margin:.8rem 0}.login input{display:block;font:inherit;padding:.4rem;width:min(100%,24rem);box-sizing:border-box}
    dl{display:grid;grid-template-columns:max-content 1fr;column-gap:1rem}dd{margin:0}
    a{color:#156033}:focus-visible{outline:3px solid #156033;outline-offset:3px}</style></head>
    <body><header><a href="/ordre">Radongruppen · Ordrer</a>
    ${signedIn ? '<form method="post" action="/ordre/utlogging"><button class="btn" type="submit">Logg ut</button></form>' : ''}
    </header><main><h1>${escape(title)}</h1>${content}</main></body></html>`, {
    status, headers: { ...privateHeaders, ...headers, 'Content-Type': 'text/html; charset=utf-8',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" },
  });
}

function loginPage(message = '', status = 200, headers = {}, ref = '') {
  return page('Logg inn på ordreoversikten', `
    ${message ? `<p role="alert">${escape(message)}</p>` : ''}
    <form class="login" method="post" action="/ordre/innlogging">
      ${referencePattern.test(ref) ? `<input type="hidden" name="ref" value="${escape(ref)}">` : ''}
      <label>Brukernavn <input class="input" name="username" autocomplete="username" value="${orderAdminUsername}" required></label>
      <label>Passord <input class="input" name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn" type="submit">Logg inn</button>
    </form>`, status, headers);
}

const redirectToOrders = (cookie, ref = '') => new Response(null, {
  status: 303, headers: { ...privateHeaders, Location: referencePattern.test(ref) ? '/ordre/' + ref : '/ordre', 'Set-Cookie': cookie },
});

async function orderForm(request, limit) {
  requireOrigin(request);
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new HttpError(415, 'Ugyldig format.');
  }
  return new URLSearchParams(new TextDecoder().decode(await readBody(request, limit)));
}

async function login(request, env) {
  let ref;
  try {
    const fields = await orderForm(request, 512);
    ref = fields.get('ref') ?? '';
    const cookie = await signInOrderAdmin(request, env, fields);
    return cookie ? redirectToOrders(cookie, ref) : loginPage('Innloggingen mislyktes. Kontroller passordet.', 401, {}, ref);
  } catch (error) {
    if (!(error instanceof HttpError)) return loginPage('Innlogging er midlertidig utilgjengelig.', 503);
    const headers = error.details.retryAfter ? { 'Retry-After': String(error.details.retryAfter) } : {};
    return loginPage(error.message, error.status, headers, ref);
  }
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
  return page(formatOrderNumber(order), `
    <dl><dt>Betaling</dt><dd>${order.review ? 'Må kontrolleres mot Vipps' : labels[order.status]} · ${money(order.total)}</dd>
      <dt>Trukket i Vipps</dt><dd>${money(order.captured)}</dd>
      <dt>Refundert</dt><dd>${money(order.refunded)}</dd>
      <dt>Utsending</dt><dd>${order.shipped_at ? `Sendt ${escape(new Date(order.shipped_at).toISOString().slice(0, 10))}` : 'Avventer'}</dd>
      <dt>Vipps-referanse</dt><dd>${escape(order.reference)}</dd></dl>
    <ul>${JSON.parse(order.lines).map(item => `<li>${item.quantity} × ${escape(item.name)} · ${money(item.total)}</li>`).join('')}
      <li>Hjem i posten · ${money(order.shipping_price)}</li></ul>
    ${profile ? `<h2>Leveringsadresse</h2><address>${escape(profile.firstName)} ${escape(profile.lastName)}<br>
      ${escape(profile.address1)}<br>${profile.address2 ? escape(profile.address2) + '<br>' : ''}
      ${escape(profile.postcode)} ${escape(profile.city)}<br>${escape(profile.email)}</address>` : ''}
    ${order.shipping_requested_at && !order.shipped_at ? '<p>Utsending er påbegynt. Kontroller betalingen før du sender varen.</p>' : ''}
    <p>Ordrebekreftelse: ${order.email_sent_at ? 'Sendt til e-postleverandør' : 'Avventer eller må følges opp'}</p>
    <p>Ordrevarsel: ${order.notice_sent_at ? 'Sendt til e-postleverandør' : 'Avventer eller må følges opp'}</p>
    ${operations.map(operation => actionForm(order, operation)).join('')}
    <form method="post"><button class="btn" type="submit" name="operation" value="sync">Oppdater fra Vipps</button></form>`, 200, {}, true);
}

export async function adminRequest(request, env) {
  const url = new URL(request.url);
  if (url.protocol !== 'https:' || url.origin !== env.SHOP_ORIGIN || !orderAdminConfigured(env)) {
    return page('Ordreoversikten er utilgjengelig', '', 403);
  }
  const ref = url.pathname.replace(/^\/ordre\/?/, '').replace(/\/$/, '');
  if (ref === 'innlogging' && request.method === 'POST') return login(request, env);
  let signedIn;
  try { signedIn = await orderAdminSignedIn(request, env); }
  catch { return page('Ordreoversikten er midlertidig utilgjengelig', '', 503); }
  if (!signedIn) {
    return request.method === 'GET' && (!ref || ref === 'innlogging')
      ? loginPage() : loginPage('Logg inn for å se eller endre en ordre.', 403, {}, ref);
  }
  try {
    if (ref === 'utlogging' && request.method === 'POST') {
      requireOrigin(request);
      return redirectToOrders(await signOutOrderAdmin(request, env));
    }
    if (request.method === 'GET' && !ref) {
      const limit = 50;
      const before = Number(url.searchParams.get('before') || Date.now() + 1);
      const { results } = await env.ORDERS.prepare(`SELECT reference, order_number, status, review, total, created_at FROM shop_orders
        WHERE merchant = ? AND created_at < ? ORDER BY created_at DESC LIMIT ?`)
        .bind(merchantId(env), Number.isSafeInteger(before) ? before : 0, limit).all();
      return page('Ordrer', `<div class="table"><table><thead><tr><th>Ordrenummer</th><th>Status</th><th>Total</th><th>Dato (UTC)</th></tr></thead>
        <tbody>${results.map(row => `<tr><td><a href="/ordre/${escape(row.reference)}">${escape(formatOrderNumber(row))}</a></td>
        <td>${row.review ? 'Må kontrolleres' : labels[row.status]}</td><td>${money(row.total)}</td>
        <td>${escape(new Date(row.created_at).toISOString().slice(0, 16).replace('T',' '))}</td></tr>`).join('')}</tbody></table></div>
        ${results.length === limit ? `<p><a href="?before=${results.at(-1).created_at}">Eldre ordrer</a></p>` : ''}`, 200, {}, true);
    }
    if (!referencePattern.test(ref)) throw new HttpError(404, 'Fant ikke ordren.');
    const order = await env.ORDERS.prepare('SELECT * FROM shop_orders WHERE reference = ? AND merchant = ?')
      .bind(ref, merchantId(env)).first();
    if (!order) throw new HttpError(404, 'Fant ikke ordren.');
    if (request.method === 'GET') return detail(order);
    if (request.method !== 'POST') throw new HttpError(405, 'Ugyldig metode.');
    const fields = await orderForm(request, 1024);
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

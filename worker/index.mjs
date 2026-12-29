import leadConfig from '../lead-intake/frontend-config.mjs';
import { handleLeadRequest } from '../lead-intake/src/frontend.mjs';
import { adminRequest } from './admin.mjs';
import { sendConfirmation, sendOrderNotice } from './email.mjs';
import { HttpError, json, privateHeaders, readBody, readJson, referencePattern, requireOrigin } from './http.mjs';
import { limitCreation, orderStatus, startOrder, syncOrder, times, withOrderLease } from './orders.mjs';
import { checkoutEnabled, createVipps, merchantId, validWebhook, webhookSecret } from './vipps.mjs';

const shopPaths = new Set(['/api/shop/config', '/api/shop/create', '/api/shop/status', '/api/shop/vipps']);
const contactOrigin = env => env.CONTACT_ORIGIN ?? leadConfig.SITE_ORIGIN;
const contactEnabled = (env, origin) => Boolean(env.INTAKE && env.CONTACT_ENABLED === 'true' &&
  leadConfig.PRIVACY_APPROVED === 'true' && origin === contactOrigin(env));

async function shop(request, env, url) {
  const { pathname, origin } = url;
  if (pathname === '/api/shop/config' && request.method === 'GET') {
    return json({ enabled: checkoutEnabled(env, origin), test: env.VIPPS_ENV === 'test',
      contactEnabled: contactEnabled(env, origin) });
  }
  if (request.method !== 'POST' || pathname === '/api/shop/config') throw new HttpError(405, 'Ugyldig metode.');
  if (!env.ORDERS || origin !== env.SHOP_ORIGIN) throw new HttpError(503, 'Nettbutikken er midlertidig utilgjengelig.');
  if (pathname === '/api/shop/vipps') {
    const body = await readBody(request, 16_384);
    if (!await validWebhook(request, body, webhookSecret(env))) throw new HttpError(401, 'Ugyldig signatur.');
    let event;
    try { event = JSON.parse(new TextDecoder().decode(body)); }
    catch { throw new HttpError(400, 'Ugyldig hendelse.'); }
    if (referencePattern.test(event?.reference ?? '') && String(event?.msn) === env.VIPPS_MSN && merchantId(env)) {
      // The webhook schedules verification. Only the ePayment details API can change the order state.
      await env.ORDERS.prepare(`UPDATE shop_orders SET next_sync_at = MIN(next_sync_at, ?), webhook_version = webhook_version + 1
        WHERE reference = ? AND merchant = ?`)
        .bind(Date.now(), event.reference, merchantId(env)).run();
    }
    return new Response(null, { status: 204, headers: privateHeaders });
  }
  requireOrigin(request);
  const input = await readJson(request);
  if (pathname === '/api/shop/status') return json(await orderStatus(env, input?.token));
  if (!checkoutEnabled(env, origin)) throw new HttpError(503, 'Vipps-betaling er ikke tilgjengelig akkurat nå.');
  await limitCreation(env.ORDERS, env.ORDER_RATE_SECRET, request.headers.get('CF-Connecting-IP') || 'unknown');
  return json(await startOrder(env, input));
}

async function scheduled(env) {
  if (!env.ORDERS) return;
  const merchant = merchantId(env);
  const now = Date.now();
  await env.ORDERS.batch([
    env.ORDERS.prepare('DELETE FROM shop_limits WHERE expires_at < ?').bind(now),
    env.ORDERS.prepare('DELETE FROM shop_admin_sessions WHERE expires_at <= ?').bind(now),
  ]);
  if (!merchant) return;
  const retryAfter = now - 23 * times.HOUR;
  const [due, emails] = await env.ORDERS.batch([
    env.ORDERS.prepare(`SELECT reference FROM shop_orders WHERE merchant = ? AND next_sync_at <= ?
      AND (status IN ('PENDING','AUTHORIZED','CAPTURED') OR review = 1) ORDER BY next_sync_at LIMIT 12`)
      .bind(merchant, now),
    env.ORDERS.prepare(`SELECT reference FROM shop_orders WHERE merchant = ? AND status IN ('AUTHORIZED','CAPTURED')
      AND ((profile IS NOT NULL AND terms_document IS NOT NULL AND review = 0 AND email_sent_at IS NULL
      AND (email_started_at IS NULL OR email_started_at > ?))
      OR (notice_sent_at IS NULL AND (notice_started_at IS NULL OR notice_started_at > ?)))
      ORDER BY updated_at LIMIT 12`).bind(merchant, retryAfter, retryAfter),
  ]);
  const pending = new Set(due.results.map(row => row.reference));
  const references = new Set([...pending, ...emails.results.map(row => row.reference)]);
  const vipps = createVipps(env);
  for (const reference of references) {
    try {
      await withOrderLease(env.ORDERS, reference, async order => {
        const current = pending.has(reference) ? await syncOrder(env.ORDERS, order, vipps) : order;
        if (current) {
          const results = await Promise.allSettled([sendConfirmation(env, current), sendOrderNotice(env, current)]);
          if (results.some(result => result.status === 'rejected')) console.error('radongruppen-order-email-error');
        }
      });
    } catch { console.error('radongruppen-order-background-error'); }
  }
  const retention = Number(env.ORDER_PROFILE_RETENTION_DAYS);
  if (Number.isInteger(retention) && retention > 0) {
    await env.ORDERS.prepare(`UPDATE shop_orders SET profile = NULL WHERE profile IS NOT NULL AND merchant = ?
      AND COALESCE(lease_until, 0) < ? AND
      (CASE WHEN status IN ('CANCELLED','REFUNDED') THEN terminal_at ELSE shipped_at END) <= ?`)
      .bind(merchant, now, now - retention * times.DAY).run();
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/leads') {
      if (!contactEnabled(env, url.origin)) return json({ ok: false, error: 'unavailable' }, 503);
      return handleLeadRequest(request, {
        ...leadConfig, SITE_ORIGIN: contactOrigin(env), INTAKE: env.INTAKE, PUBLIC_LEADS_ENABLED: 'true',
      }, ctx,
        () => env.ASSETS.fetch(request));
    }
    if (url.pathname === '/ordre' || url.pathname.startsWith('/ordre/')) return adminRequest(request, env);
    if (!url.pathname.startsWith('/api/shop/')) return env.ASSETS.fetch(request);
    if (!shopPaths.has(url.pathname)) return json({ error: 'Ukjent adresse.' }, 404);
    try {
      return await shop(request, env, url);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message, ...error.details }, error.status);
      console.error('radongruppen-shop-request-error');
      return json({ error: 'Kunne ikke bekrefte svaret fra Vipps. Prøv igjen om litt med samme handlekurv.' }, 502);
    }
  },
  async scheduled(_event, env) { await scheduled(env); },
};

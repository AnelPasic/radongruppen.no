import { quote, termsVersion } from '../src/shop/cart.mjs';
import policies from '../src/shop/policies.json' with { type: 'json' };
import { HttpError, uuid } from './http.mjs';
import { finalStates, reconcile } from './payment-state.mjs';
import { createVipps, merchantId, VippsError } from './vipps.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const encoder = new TextEncoder();
const measure = result => result.meta.changes === 1;

export const formatOrderNumber = order => 'RG-' + order.order_number;

export async function withOrderLease(db, reference, action) {
  const now = Date.now();
  const owner = crypto.randomUUID();
  const order = await db.prepare(`UPDATE shop_orders SET lease_owner = ?, lease_until = ?
    WHERE reference = ? AND COALESCE(lease_until, 0) < ? RETURNING *`)
    .bind(owner, now + 45_000, reference, now).first();
  if (!order) return undefined;
  try {
    return await action(order);
  } finally {
    await db.prepare('UPDATE shop_orders SET lease_owner = NULL, lease_until = NULL WHERE reference = ? AND lease_owner = ?')
      .bind(reference, owner).run();
  }
}

export async function limitCreation(db, secret, connectingIp, now = Date.now()) {
  const interval = Math.floor(now / (10 * MINUTE));
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(interval + ':' + connectingIp));
  const bucket = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const inserted = await db.prepare(`INSERT INTO shop_limits (bucket, hits, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1 WHERE hits < 12`)
    .bind(bucket, (interval + 1) * 10 * MINUTE).run();
  if (!measure(inserted)) throw new HttpError(429, 'For mange betalingsforsøk. Vent litt og prøv igjen.');
}

export async function startOrder(env, input, vipps = createVipps(env)) {
  if (!uuid.test(input?.attempt ?? '') || input.termsVersion !== termsVersion) {
    throw new HttpError(409, 'Oppdater siden for å se gjeldende priser og vilkår.');
  }
  let offer;
  try { offer = quote(input.items); }
  catch (error) { throw new HttpError(400, error.message); }
  if (input.total !== offer.total) throw new HttpError(409, 'Prisen har endret seg. Oppdater siden og sjekk totalbeløpet.');
  const lines = JSON.stringify(offer.lines);
  const merchant = merchantId(env);
  const now = Date.now();
  const reference = 'rg-' + crypto.randomUUID().replaceAll('-', '');
  const token = crypto.randomUUID();
  const db = env.ORDERS;
  await db.prepare(`INSERT INTO shop_orders
    (reference, attempt, view_token, merchant, terms_version, terms_document, lines, subtotal, shipping_id, shipping_price, total,
    created_at, updated_at, next_sync_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(attempt) DO NOTHING`).bind(
    reference, input.attempt, token, merchant, termsVersion, JSON.stringify(policies), lines, offer.subtotal, offer.shipping.id,
    offer.shipping.price, offer.total, now, now, now + MINUTE).run();
  const order = await db.prepare('SELECT * FROM shop_orders WHERE attempt = ?').bind(input.attempt).first();
  if (order.merchant !== merchant || order.lines !== lines || order.terms_version !== termsVersion ||
    order.total !== offer.total || order.shipping_id !== offer.shipping.id) {
    throw new HttpError(409, 'Handlekurven må bekreftes på nytt.', { expired: true });
  }
  const result = await withOrderLease(db, order.reference, async row => {
    if (finalStates.has(row.status)) throw new HttpError(409, 'Betalingsforsøket er avsluttet. Prøv på nytt.', { expired: true });
    if (row.review || row.status !== 'PENDING' || (row.redirect_url && now - row.created_at > 10 * MINUTE)) {
      return { token: row.view_token, redirectUrl: env.SHOP_ORIGIN + '/bestilling/ferdig?ref=' + row.view_token };
    }
    const redirectUrl = row.redirect_url ?? await vipps.create(row);
    if (!row.redirect_url) {
      await db.prepare('UPDATE shop_orders SET redirect_url = ? WHERE reference = ? AND lease_owner = ?')
        .bind(redirectUrl, row.reference, row.lease_owner).run();
    }
    return { token: row.view_token, redirectUrl };
  });
  if (!result) throw new HttpError(409, 'Vipps starter. Vent litt og prøv igjen med samme handlekurv.');
  return result;
}

export async function syncOrder(db, order, vipps, now = Date.now()) {
  let payment;
  try {
    payment = await vipps.get(order.reference);
  } catch (error) {
    if (error instanceof VippsError && error.status === 404 && !order.redirect_url && order.status === 'PENDING') {
      const status = now - order.created_at > HOUR ? 'EXPIRED' : 'PENDING';
      return db.prepare(`UPDATE shop_orders SET status = CASE WHEN webhook_version = ? THEN ? ELSE status END,
        updated_at = ?, next_sync_at = CASE WHEN webhook_version = ? THEN ? ELSE next_sync_at END
        WHERE reference = ? AND lease_owner = ? RETURNING *`)
        .bind(order.webhook_version, status, now, order.webhook_version, now + MINUTE, order.reference, order.lease_owner).first();
    }
    await db.prepare('UPDATE shop_orders SET next_sync_at = ? WHERE reference = ? AND lease_owner = ?')
      .bind(now + MINUTE, order.reference, order.lease_owner).run();
    throw error;
  }
  let balance;
  try { balance = reconcile(order, payment); }
  catch {
    return db.prepare(`UPDATE shop_orders SET review = 1, next_sync_at = ?
      WHERE reference = ? AND lease_owner = ? RETURNING *`)
      .bind(now + MINUTE, order.reference, order.lease_owner).first();
  }
  const delay = balance.status === 'PENDING' ? 5_000 : balance.status === 'AUTHORIZED' ? HOUR : DAY;
  const terminalAt = ['CANCELLED','REFUNDED'].includes(balance.status) ? now : null;
  return db.prepare(`UPDATE shop_orders
    SET status = ?, captured = ?, refunded = ?, profile = ?, profile_verified = ?, review = 0,
      updated_at = ?, terminal_at = COALESCE(terminal_at, ?),
      next_sync_at = CASE WHEN webhook_version = ? THEN ? ELSE next_sync_at END
    WHERE reference = ? AND lease_owner = ? RETURNING *`)
    .bind(balance.status, balance.captured, balance.refunded, balance.profile, balance.profileVerified,
      now, terminalAt, order.webhook_version, now + delay, order.reference, order.lease_owner).first();
}

export async function orderStatus(env, token, now = Date.now()) {
  if (!uuid.test(token ?? '')) throw new HttpError(404, 'Fant ikke bestillingen.');
  const db = env.ORDERS;
  let order = await db.prepare('SELECT * FROM shop_orders WHERE view_token = ?').bind(token).first();
  if (!order) throw new HttpError(404, 'Fant ikke bestillingen.');
  if (order.merchant === merchantId(env) && order.next_sync_at <= now && order.status === 'PENDING') {
    const current = await withOrderLease(db, order.reference, row => row.next_sync_at <= now
      ? syncOrder(db, row, createVipps(env), now) : row);
    order = current ?? order;
  }
  return { status: order.review ? 'REVIEW' : order.status, reference: order.reference, orderNumber: formatOrderNumber(order) };
}

async function confirmShipment(db, order, vipps) {
  if (order.shipped_at) return;
  if (!order.profile || !['AUTHORIZED', 'CAPTURED'].includes(order.status)) {
    throw new HttpError(409, 'Ordren må ha verifisert leveringsadresse og gyldig betaling.');
  }
  const requestTime = Date.now();
  const started = await db.prepare(`UPDATE shop_orders
    SET shipping_requested_at = COALESCE(shipping_requested_at, ?), next_sync_at = MIN(next_sync_at, ?)
    WHERE reference = ? AND lease_owner = ?`).bind(requestTime, requestTime, order.reference, order.lease_owner).run();
  if (!measure(started)) throw new HttpError(409, 'Kunne ikke registrere utsending. Oppdater ordren.');
  if (order.status === 'AUTHORIZED') {
    await vipps.modify(order, 'capture');
    const confirmed = await syncOrder(db, order, vipps);
    if (confirmed?.review || confirmed?.status !== 'CAPTURED') {
      throw new HttpError(409, 'Vipps har ikke bekreftet trekket. Vent med å sende varen og kontroller ordren.');
    }
  }
  const now = Date.now();
  const [saved] = await db.batch([
    db.prepare(`UPDATE shop_orders SET shipped_at = ?
      WHERE reference = ? AND lease_owner = ? AND status = 'CAPTURED' AND review = 0 AND shipped_at IS NULL`)
      .bind(now, order.reference, order.lease_owner),
    db.prepare(`INSERT OR IGNORE INTO shop_actions
      SELECT reference, 'ship', ? FROM shop_orders WHERE reference = ? AND lease_owner = ? AND shipped_at = ?`)
      .bind(now, order.reference, order.lease_owner, now),
  ]);
  if (!measure(saved)) throw new HttpError(409, 'Utsending kunne ikke bekreftes. Oppdater ordren.');
}

export async function orderAction(env, reference, operation, vipps = createVipps(env)) {
  if (!['cancel', 'refund', 'ship'].includes(operation)) throw new HttpError(400, 'Ugyldig ordrehandling.');
  const db = env.ORDERS;
  const result = await withOrderLease(db, reference, async order => {
    if (order.merchant !== merchantId(env)) throw new HttpError(409, 'Ordren tilhører et annet Vipps-salgssted.');
    const current = await syncOrder(db, order, vipps);
    if (current.review) throw new HttpError(409, 'Ordren må kontrolleres mot Vipps før den kan endres.');
    if (operation === 'ship') {
      await confirmShipment(db, current, vipps);
      return true;
    }
    const performed = await db.prepare('SELECT 1 FROM shop_actions WHERE reference = ? AND operation = ?')
      .bind(reference, operation).first();
    if (performed) return true;
    const expected = { cancel: 'AUTHORIZED', refund: 'CAPTURED' };
    const completed = { cancel: 'CANCELLED', refund: 'REFUNDED' };
    if (current.status === expected[operation]) {
      await vipps.modify(current, operation);
      const next = await syncOrder(db, current, vipps);
      if (next?.review || next?.status !== completed[operation]) {
        throw new HttpError(409, 'Vipps har ikke bekreftet endringen ennå. Oppdater ordren før du prøver igjen.');
      }
    } else if (current.status !== completed[operation]) {
      throw new HttpError(409, 'Ordrestatusen tillater ikke denne endringen.');
    }
    await db.prepare('INSERT OR IGNORE INTO shop_actions VALUES (?, ?, ?)')
      .bind(reference, operation, Date.now()).run();
    return true;
  });
  if (!result) throw new HttpError(409, 'Ordren er opptatt eller finnes ikke.');
}

export const times = { MINUTE, HOUR, DAY };

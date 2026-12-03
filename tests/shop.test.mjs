import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { createHmac, createHash } from 'node:crypto';
import test from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { quote, termsVersion } from '../src/shop/cart.mjs';
import worker from '../worker/index.mjs';
import { startOrder, orderAction, orderStatus, syncOrder, withOrderLease, limitCreation } from '../worker/orders.mjs';
import { checkoutEnabled, createVipps, validWebhook } from '../worker/vipps.mjs';
import { reconcile } from '../worker/payment-state.mjs';
import { sendConfirmation } from '../worker/email.mjs';

const items = [{ id: 'airthings', quantity: 1 }, { id: 'sporfilm-spar', quantity: 2 }];
const summary = quote(items);
const config = {
  SHOP_ORIGIN: 'https://radongruppen.no', SHOP_ENABLED: 'true', VIPPS_ENV: 'test',
  VIPPS_MSN: '123456', VIPPS_CLIENT_ID: 'fixture', VIPPS_CLIENT_SECRET: 'fixture',
  VIPPS_SUBSCRIPTION_KEY: 'fixture', VIPPS_WEBHOOK_SECRET: 'fixture-hmac', ORDER_RATE_SECRET: 'fixture-rate',
  RESEND_ORDER_API_KEY: 'fixture', ORDER_EMAIL_FROM: 'Radongruppen <fixture@example.test>',
  ORDERS_ACCESS_ISSUER: 'https://example.cloudflareaccess.com', ORDERS_ACCESS_AUD: 'fixture',
  ORDER_PROFILE_RETENTION_DAYS: '30',
};

const money = value => ({ value, currency: 'NOK' });
function payment(reference, status = 'AUTHORIZED', change = {}) {
  const authorized = status === 'AUTHORIZED';
  return {
    reference, state: status, amount: money(authorized ? summary.total : summary.subtotal),
    aggregate: {
      authorizedAmount: money(authorized ? summary.total : 0),
      capturedAmount: money(0), cancelledAmount: money(0), refundedAmount: money(0),
      ...change,
    },
    shippingDetails: {
      shippingCost: 9_900, shippingOptionId: 'hjem-i-posten',
      address: { country: 'NO', addressLine1: 'Fiktiv gate 1', city: 'Oslo', postCode: '0123' },
    },
    userDetails: { firstName: 'Fiktiv', lastName: 'Test', email: 'fixture@example.test' },
  };
}

test('multiple product lines and quantities yield one 99 kroner shipping charge', () => {
  assert.equal(summary.subtotal, 250_000);
  assert.equal(summary.total, 259_900);
  assert.equal(summary.lines.length, 2);
  for (const invalid of [
    [], [{ id: 'sporfilm-spar', quantity: 1 }], [{ id: 'alphae', quantity: 0.5 }],
    [{ id: 'alphae', quantity: 21 }], [{ id: 'fake', quantity: 1 }],
    [{ id: 'airthings', quantity: 1, price: 1 }], [items[0], items[0]],
  ]) assert.throws(() => quote(invalid));
});

test('Vipps receives goods subtotal and one shipping option, then resolves the official payment landing page', async () => {
  const reference = 'rg-7db190083daa42baa6a57acdf2a07fa5';
  const provider = createVipps(config, async (url, init) => {
    if (url.endsWith('/accesstoken/get')) return Response.json({ access_token: 'fixture' });
    assert.equal(init.headers['Idempotency-Key'], reference + '-create');
    const value = JSON.parse(init.body);
    assert.deepEqual(value.amount, money(250_000));
    assert.deepEqual(value.shipping.allowedCountries, ['NO']);
    assert.equal(value.shipping.fixedOptions.length, 1);
    assert.deepEqual(value.shipping.fixedOptions[0].options[0].amount, money(9_900));
    assert.equal(value.shipping.fixedOptions[0].options[0].name, 'Hjem i posten');
    return Response.json({ reference, redirectUrl: 'https://pay-mt.vipps.no/fixture' });
  });
  assert.equal(await provider.create({ reference, subtotal: summary.subtotal,
    view_token: crypto.randomUUID(), shipping_id: summary.shipping.id, shipping_price: summary.shipping.price }),
  'https://pay-mt.vipps.no/fixture');
});

test('settlement rejects amount, currency, address and partial captures before order fulfillment', () => {
  const order = { reference: 'rg-fixture', status: 'PENDING', subtotal: summary.subtotal, total: summary.total,
    shipping_price: 9900, shipping_id: 'hjem-i-posten', profile: null, profile_verified: 0, captured: 0, refunded: 0 };
  const result = reconcile(order, payment(order.reference));
  assert.equal(result.status, 'AUTHORIZED');
  for (const wrong of [
    { ...payment(order.reference), amount: money(summary.subtotal) },
    { ...payment(order.reference), amount: { value: summary.total, currency: 'SEK' } },
    payment(order.reference, 'AUTHORIZED', { capturedAmount: money(100) }),
    { ...payment(order.reference), shippingDetails: { shippingCost: 0 } },
    { ...payment(order.reference), reference: 'other-order' },
  ]) assert.throws(() => reconcile(order, wrong));
  assert.throws(() => reconcile({ ...order, status: 'CAPTURED', captured: summary.total }, payment(order.reference)));
});

test('webhook requires exact HMAC, forwarded path and a recent timestamp', async () => {
  const url = 'https://radongruppen.no/api/shop/vipps';
  const body = JSON.stringify({ reference: 'rg-fixture', msn: '123456' });
  const date = new Date().toUTCString();
  const hash = createHash('sha256').update(body).digest('base64');
  const signature = createHmac('sha256', config.VIPPS_WEBHOOK_SECRET)
    .update('POST\n/api/shop/vipps\n' + date + ';radongruppen.no;' + hash).digest('base64');
  const headers = { 'x-ms-date': date, 'x-ms-content-sha256': hash,
    authorization: 'HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=' + signature };
  const buffer = value => new TextEncoder().encode(value);
  const request = new Request(url, { method: 'POST', headers });
  assert.equal(await validWebhook(request, buffer(body), config.VIPPS_WEBHOOK_SECRET), true);
  assert.equal(await validWebhook(request, buffer(body + ' '), config.VIPPS_WEBHOOK_SECRET), false);
  assert.equal(await validWebhook(request, buffer(body), config.VIPPS_WEBHOOK_SECRET, Date.now() + 600_000), false);
  assert.equal(await validWebhook(new Request(url + '?different', { method: 'POST', headers }), buffer(body), config.VIPPS_WEBHOOK_SECRET), false);
});

test('public routes deny disabled payments, untrusted origins and anonymous order access', async () => {
  const env = { ...config, ORDERS: {}, SHOP_ENABLED: 'false' };
  const result = await worker.fetch(new Request(config.SHOP_ORIGIN + '/api/shop/config'), env, {});
  assert.deepEqual(await result.json(), { enabled: false, test: true, contactEnabled: false });
  const req = origin => new Request(config.SHOP_ORIGIN + '/api/shop/create', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal((await worker.fetch(req(config.SHOP_ORIGIN), env, {})).status, 503);
  assert.equal((await worker.fetch(req('https://another.example'), env, {})).status, 403);
  assert.equal((await worker.fetch(new Request(config.SHOP_ORIGIN + '/ordre'), env, {})).status, 403);
  assert.equal((await worker.fetch(new Request(config.SHOP_ORIGIN + '/api/leads', { method: 'POST' }), env, {})).status, 503);
  assert.equal(checkoutEnabled({ ...env, SHOP_ENABLED: 'true', VIPPS_ENV: 'production' }, config.SHOP_ORIGIN), false);
});

test('D1 preserves one order on retry and serializes capture and fulfillment', async t => {
  const sandbox = resolve('.wrangler');
  mkdirSync(sandbox, { recursive: true });
  const persist = mkdtempSync(join(sandbox, 'test-d1-'));
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: 'export default {fetch(){return new Response("test")}}',
    d1Databases: ['ORDERS'], d1Persist: persist,
  }));
  t.after(async () => {
    await mf.dispose();
    if (persist.startsWith(sandbox + sep)) rmSync(persist, { recursive: true, force: true });
  });
  const db = await mf.getD1Database('ORDERS');
  const schema = ['0001_orders.sql', '0002_shipping_intent.sql']
    .map(file => readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8')).join('\n');
  await db.batch(schema.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => db.prepare(statement)));
  const env = { ...config, ORDERS: db };
  const attempt = crypto.randomUUID();
  const request = { items, total: summary.total, termsVersion, attempt };
  let created = 0;
  let current;
  let modified = 0;
  let lostCaptureResponse = true;
  const provider = {
    async create(order) {
      created++;
      current = payment(order.reference, 'CREATED');
      return 'https://pay-mt.vipps.no/fixture';
    },
    async get() { return current; },
    async modify(order, operation) {
      modified++;
      assert.equal(operation, 'capture');
      current = payment(order.reference, 'AUTHORIZED', { capturedAmount: money(summary.total) });
      if (lostCaptureResponse) {
        lostCaptureResponse = false;
        throw new Error('Simulated lost capture response');
      }
    },
  };
  await assert.rejects(startOrder(env, { ...request, total: 1 }, provider), { status: 409 });
  const initial = await startOrder(env, request, provider);
  assert.deepEqual(await startOrder(env, request, provider), initial);
  assert.equal(created, 1);
  assert.equal((await db.prepare('SELECT count(*) AS total FROM shop_orders').first()).total, 1);
  assert.deepEqual(await orderStatus(env, initial.token), { status: 'PENDING', reference: current.reference });
  await assert.rejects(orderAction(env, current.reference, 'ship', provider), { status: 409 });
  current = payment(current.reference);
  await withOrderLease(db, current.reference, async () => {
    await assert.rejects(orderAction(env, current.reference, 'ship', provider), { status: 409 });
  });
  await assert.rejects(orderAction(env, current.reference, 'ship', provider), /lost capture response/);
  const unfinished = await db.prepare('SELECT * FROM shop_orders').first();
  assert.ok(unfinished.shipping_requested_at);
  assert.equal(unfinished.shipped_at, null);
  await orderAction(env, current.reference, 'ship', provider);
  await orderAction(env, current.reference, 'ship', provider);
  assert.equal(modified, 1);
  const order = await db.prepare('SELECT * FROM shop_orders').first();
  assert.equal(order.captured, summary.total);
  assert.ok(order.shipped_at);
  assert.ok(JSON.parse(order.terms_document).seller.includes('Radongruppen AS'));

  await withOrderLease(db, order.reference, row => syncOrder(db, row, {
    async get() {
      await db.prepare('UPDATE shop_orders SET webhook_version = webhook_version + 1, next_sync_at = 1').run();
      return current;
    },
  }));
  assert.equal((await db.prepare('SELECT next_sync_at FROM shop_orders').first()).next_sync_at, 1);

  const previous = { seller: 'Tidligere selgertekst', terms: [{ heading: 'Vilkår', text: 'Tidligere vilkår' }],
    withdrawalForm: '/dokumenter/tidligere.pdf' };
  await db.prepare('UPDATE shop_orders SET terms_document = ?').bind(JSON.stringify(previous)).run();
  await withOrderLease(db, order.reference, row => sendConfirmation(env, row, async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.match(body.text, /Tidligere vilkår/);
    assert.match(body.text, /dokumenter\/tidligere\.pdf/);
    return Response.json({ id: 'fixture' });
  }));
  assert.ok((await db.prepare('SELECT email_sent_at FROM shop_orders').first()).email_sent_at);
  assert.deepEqual(await orderStatus(env, initial.token), { status: 'CAPTURED', reference: current.reference });
  await assert.rejects(orderStatus(env, crypto.randomUUID()), { status: 404 });
  for (let count = 0; count < 12; count++) await limitCreation(db, 'fixture', '192.0.2.1', 1);
  await assert.rejects(limitCreation(db, 'fixture', '192.0.2.1', 1), { status: 429 });
});

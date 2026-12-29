import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { createHmac, createHash, pbkdf2Sync } from 'node:crypto';
import test from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';
import { quote, termsVersion } from '../src/shop/cart.mjs';
import worker from '../worker/index.mjs';
import { startOrder, orderAction, orderStatus, syncOrder, withOrderLease, limitCreation } from '../worker/orders.mjs';
import { checkoutEnabled, createVipps, validWebhook } from '../worker/vipps.mjs';
import { reconcile } from '../worker/payment-state.mjs';
import { sendConfirmation, sendOrderNotice } from '../worker/email.mjs';
import leadConfig from '../lead-intake/frontend-config.mjs';

const items = [{ id: 'airthings', quantity: 1 }, { id: 'sporfilm-spar', quantity: 2 }];
const summary = quote(items);
const orderNumbersMigration = readFileSync(new URL('../migrations/0004_order_numbers.sql', import.meta.url), 'utf8');
const config = {
  SHOP_ORIGIN: 'https://radongruppen.no', SHOP_ENABLED: 'true', VIPPS_ENV: 'test',
  VIPPS_MSN: '123456', VIPPS_CLIENT_ID: 'fixture', VIPPS_CLIENT_SECRET: 'fixture',
  VIPPS_SUBSCRIPTION_KEY: 'fixture', VIPPS_WEBHOOK_SECRET: 'fixture-hmac', ORDER_RATE_SECRET: 'fixture-rate',
  RESEND_ORDER_API_KEY: 'fixture', ORDER_EMAIL_FROM: 'Radongruppen <fixture@example.test>',
  ORDER_PROFILE_RETENTION_DAYS: '30',
};

const operatorPassword = 'uK7G45jw';
const operatorSalt = '1'.repeat(32);
const sessionSecret = '2'.repeat(64);
const operatorKey = pbkdf2Sync('radongruppen-order-password-v2:' + sessionSecret + ':' + operatorPassword,
  Buffer.from(operatorSalt, 'hex'), 16_384, 32, 'sha256');
const operatorConfig = {
  ORDER_ADMIN_PASSWORD_HASH: 'pbkdf2-v2$' + operatorSalt + '$' +
    createHmac('sha256', operatorKey).update('radongruppen-order-password-check-v2').digest('hex'),
  ORDER_ADMIN_SESSION_SECRET: sessionSecret,
  ORDER_NOTIFICATION_TO: 'orders@example.test',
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
  assert.equal(summary.subtotal, 255_000);
  assert.equal(summary.total, 264_900);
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
    if (url.endsWith('/accesstoken/get')) {
      assert.equal(init.method, 'POST');
      assert.equal(init.headers['Content-Type'], 'application/json');
      assert.equal(init.body, '');
      return Response.json({ access_token: 'fixture' });
    }
    assert.equal(init.headers['Idempotency-Key'], reference + '-create');
    const value = JSON.parse(init.body);
    assert.deepEqual(value.amount, money(255_000));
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

test('Vipps attempts that expire or are aborted never authorize, capture or expose a delivery profile', () => {
  const order = { reference: 'rg-fixture', status: 'PENDING', subtotal: summary.subtotal, total: summary.total,
    shipping_price: 9900, shipping_id: 'hjem-i-posten', profile: null, profile_verified: 0, captured: 0, refunded: 0 };
  for (const state of ['ABORTED', 'EXPIRED']) {
    assert.deepEqual(reconcile(order, payment(order.reference, state)), {
      status: state, captured: 0, refunded: 0, profile: null, profileVerified: 0,
    });
    assert.throws(() => reconcile(order, payment(order.reference, state, { capturedAmount: money(summary.total) })));
  }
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
  const production = { ...env, ...operatorConfig, VIPPS_ENV: 'production', SHOP_ENABLED: 'true' };
  assert.equal(checkoutEnabled(production, config.SHOP_ORIGIN), false);
  assert.equal(checkoutEnabled({ ...production, SHOP_APPROVED_TERMS: termsVersion }, config.SHOP_ORIGIN), false);
  const approved = { ...production, SHOP_APPROVED_TERMS: termsVersion, VIPPS_PRODUCTION_WEBHOOK_SECRET: 'fixture-production' };
  assert.equal(checkoutEnabled(approved, config.SHOP_ORIGIN), true);
  assert.equal(checkoutEnabled({ ...approved, ORDER_ADMIN_SESSION_SECRET: '' }, config.SHOP_ORIGIN), false);
  assert.equal(checkoutEnabled({ ...approved, ORDER_NOTIFICATION_TO: '' }, config.SHOP_ORIGIN), false);
});

test('contact form uses one configured origin and rejects cross-origin submissions', async () => {
  const origin = leadConfig.SITE_ORIGIN;
  const response = (destination, requestOrigin, enabled, contactOrigin) => worker.fetch(new Request(destination + '/api/leads', {
    method: 'POST',
    headers: { Origin: requestOrigin, 'Content-Type': 'application/json', 'Idempotency-Key': 'contact-fixture' },
    body: JSON.stringify({ form: 'kontakt' }),
  }), {
    CONTACT_ENABLED: enabled,
    CONTACT_ORIGIN: contactOrigin,
    INTAKE: { async submit(input, context) {
      assert.equal(input.form, 'kontakt');
      assert.equal(context.origin, contactOrigin ?? origin);
      return { created: true, ok: true };
    } },
  }, {});
  assert.equal((await response(origin, origin, 'false')).status, 503);
  assert.equal((await response(config.SHOP_ORIGIN, config.SHOP_ORIGIN, 'true')).status, 503);
  assert.equal((await response(origin, config.SHOP_ORIGIN, 'true')).status, 403);
  const saved = await response(origin, origin, 'true');
  assert.equal(saved.status, 201);
  assert.deepEqual(await saved.json(), { ok: true });
  assert.equal((await response(origin, origin, 'true', config.SHOP_ORIGIN)).status, 503);
  assert.equal((await response(config.SHOP_ORIGIN, origin, 'true', config.SHOP_ORIGIN)).status, 403);
  assert.equal((await response(config.SHOP_ORIGIN, config.SHOP_ORIGIN, 'true', config.SHOP_ORIGIN)).status, 201);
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
  const schema = ['0001_orders.sql', '0002_shipping_intent.sql', '0003_order_operations.sql']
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
      if (operation === 'refund') {
        current = payment(order.reference, 'AUTHORIZED', {
          capturedAmount: money(summary.total), refundedAmount: money(summary.total),
        });
        return;
      }
      if (operation === 'cancel') {
        current = payment(order.reference, 'AUTHORIZED', { cancelledAmount: money(summary.total) });
        return;
      }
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
  await db.batch(unstable_splitSqlQuery(orderNumbersMigration).map(statement => db.prepare(statement)));
  assert.deepEqual(await startOrder(env, request, provider), initial);
  assert.equal(created, 1);
  assert.deepEqual(await orderStatus(env, initial.token), { status: 'PENDING', reference: current.reference, orderNumber: 'RG-1001' });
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
  const formBytes = new TextEncoder().encode('%PDF-1.7\nfixture');
  let assetRequests = 0;
  let omitForm = true;
  const emailEnv = { ...env, ASSETS: { async fetch(request) {
    assetRequests++;
    assert.equal(new URL(request.url).pathname, previous.withdrawalForm);
    return new Response(omitForm ? null : formBytes, {
      status: omitForm ? 404 : 200, headers: { 'Content-Type': 'application/pdf' },
    });
  } } };
  await withOrderLease(db, order.reference, row => assert.rejects(sendConfirmation(emailEnv, {
    ...row, terms_document: JSON.stringify({ ...previous, withdrawalForm: 'https://outside.example/form.pdf' }),
  }, () => assert.fail('No confirmation should be sent without the order form')), /Invalid order withdrawal form path/));
  await db.prepare('UPDATE shop_orders SET terms_document = ?').bind(JSON.stringify(previous)).run();
  await assert.rejects(withOrderLease(db, order.reference, row => sendConfirmation(emailEnv, row,
    () => assert.fail('No confirmation should be sent without the order form'))), /Order withdrawal form unavailable/);
  assert.equal((await db.prepare('SELECT email_started_at FROM shop_orders').first()).email_started_at, null);
  omitForm = false;
  await withOrderLease(db, order.reference, row => sendConfirmation(emailEnv, row, async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.subject, 'Ordrebekreftelse fra Radongruppen · RG-1001');
    assert.match(body.text, /^Ordre RG-1001 hos Radongruppen AS/);
    assert.match(body.text, /Tidligere vilkår/);
    assert.match(body.text, /dokumenter\/tidligere\.pdf/);
    assert.deepEqual(body.attachments, [{ filename: 'angreskjema.pdf',
      content: Buffer.from(formBytes).toString('base64'), content_type: 'application/pdf' }]);
    return Response.json({ id: 'fixture' });
  }));
  await withOrderLease(db, order.reference, row => sendConfirmation(emailEnv, row,
    () => assert.fail('Confirmation was already sent')));
  assert.equal(assetRequests, 2);
  assert.ok((await db.prepare('SELECT email_sent_at FROM shop_orders').first()).email_sent_at);
  let notices = 0;
  let firstNoticeBody;
  const noticeEnv = { ...env, ...operatorConfig };
  const noticeRequest = async (_url, init) => {
    notices++;
    const body = JSON.parse(init.body);
    assert.deepEqual(body.to, ['orders@example.test']);
    assert.equal(body.subject, 'Vipps-bestilling RG-1001');
    assert.match(body.text, /^Følg opp bestilling RG-1001/);
    if (notices === 1) firstNoticeBody = init.body;
    else assert.equal(init.body, firstNoticeBody);
    assert.equal(init.headers['Idempotency-Key'], 'radongruppen-merchant-order/' + order.reference);
    assert.match(body.text, new RegExp('/ordre/' + order.reference));
    assert.doesNotMatch(body.text, /fixture@example.test|Fiktiv gate/);
    return notices === 1 ? Response.json({}, { status: 503 }) : Response.json({ id: 'fixture-notice' });
  };
  const sendNotice = () => withOrderLease(db, order.reference, row => sendOrderNotice(noticeEnv, row, noticeRequest));
  await assert.rejects(sendNotice(), /Order email provider error/);
  assert.equal((await db.prepare('SELECT notice_sent_at FROM shop_orders').first()).notice_sent_at, null);
  await sendNotice();
  await sendNotice();
  assert.equal(notices, 2);
  assert.ok((await db.prepare('SELECT notice_sent_at FROM shop_orders').first()).notice_sent_at);
  assert.deepEqual(await orderStatus(env, initial.token), { status: 'CAPTURED', reference: current.reference, orderNumber: 'RG-1001' });
  await orderAction(env, order.reference, 'refund', provider);
  await orderAction(env, order.reference, 'refund', provider);
  const refunded = await db.prepare('SELECT status, captured, refunded, shipped_at FROM shop_orders').first();
  assert.deepEqual(refunded, { status: 'REFUNDED', captured: summary.total, refunded: summary.total, shipped_at: order.shipped_at });

  const second = await startOrder(env, { ...request, attempt: crypto.randomUUID() }, provider);
  current = payment(current.reference);
  await withOrderLease(db, current.reference, row => syncOrder(db, row, provider));
  await db.prepare('UPDATE shop_orders SET notice_started_at = ? WHERE reference = ?')
    .bind(Date.now(), current.reference).run();
  await withOrderLease(db, current.reference, row => sendOrderNotice(noticeEnv, row, async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.subject, 'Vipps-bestilling ' + row.reference);
    assert.equal(init.headers['Idempotency-Key'], 'radongruppen-merchant-order/' + row.reference);
    return Response.json({ id: 'fixture-legacy-notice' });
  }));
  await orderAction(env, current.reference, 'cancel', provider);
  await orderAction(env, current.reference, 'cancel', provider);
  assert.deepEqual(await orderStatus(env, second.token), { status: 'CANCELLED', reference: current.reference, orderNumber: 'RG-1002' });
  assert.deepEqual(await db.prepare('SELECT captured, refunded, shipped_at FROM shop_orders WHERE reference = ?')
    .bind(current.reference).first(), { captured: 0, refunded: 0, shipped_at: null });
  assert.equal(modified, 3);
  await assert.rejects(orderStatus(env, crypto.randomUUID()), { status: 404 });
  for (let count = 0; count < 12; count++) await limitCreation(db, 'fixture', '192.0.2.1', 1);
  await assert.rejects(limitCreation(db, 'fixture', '192.0.2.1', 1), { status: 429 });
});

test('order sign-in protects reads and mutations, throttles attempts and revokes logout on the server', async t => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: 'export default {fetch(){return new Response()}}', d1Databases: ['ORDERS'], d1Persist: false,
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('ORDERS');
  const env = { ...config, ...operatorConfig, ORDERS: db };
  const request = (path, init = {}, workerEnv = env) =>
    worker.fetch(new Request(config.SHOP_ORIGIN + path, init), workerEnv, {});
  const headers = { Origin: config.SHOP_ORIGIN, 'CF-Connecting-IP': '192.0.2.8' };
  const login = (password, origin = config.SHOP_ORIGIN) => request('/ordre/innlogging', {
    method: 'POST', headers: { ...headers, Origin: origin },
    body: new URLSearchParams({ username: 'ordreansvarlig', password }),
  });
  const signedOut = await request('/ordre');
  assert.equal(signedOut.status, 200);
  assert.equal(signedOut.headers.get('referrer-policy'), 'same-origin');
  assert.match(await signedOut.text(), /autocomplete="current-password"/);

  const schema = ['0001_orders.sql', '0002_shipping_intent.sql', '0003_order_operations.sql']
    .map(file => readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8')).join('\n');
  await db.batch(unstable_splitSqlQuery(schema + '\n' + orderNumbersMigration).map(statement => db.prepare(statement)));
  let reference;
  await startOrder(env, { items, total: summary.total, termsVersion, attempt: crypto.randomUUID() }, {
    async create(order) { reference = order.reference; return 'https://pay-mt.vipps.no/fixture'; },
  });
  const path = '/ordre/' + reference;
  assert.equal((await request(path)).status, 403);
  assert.equal((await request(path, {
    method: 'POST', headers, body: new URLSearchParams({ operation: 'refund', confirm: 'yes' }),
  })).status, 403);
  assert.equal((await request(path, { headers: { 'Cf-Access-Jwt-Assertion': 'fixture' } })).status, 403);

  assert.equal((await login(operatorPassword, 'https://example.org')).status, 403);
  const successful = await login(operatorPassword);
  assert.equal(successful.status, 303);
  const setCookie = successful.headers.get('set-cookie');
  assert.match(setCookie, /^__Host-rg-order-session=.+; Path=\/; Max-Age=7200; Secure; HttpOnly; SameSite=Strict$/);
  const cookie = setCookie.split(';')[0];
  const order = await request(path, { headers: { Cookie: cookie } });
  assert.equal(order.status, 200);
  assert.match(await order.text(), /<h1>RG-1001<\/h1>/);
  const list = await request('/ordre', { headers: { Cookie: cookie } });
  assert.match(await list.text(), new RegExp('<a href="' + path + '">RG-1001</a>'));
  assert.equal((await request(path, { headers: { Cookie: cookie + 'x' } })).status, 403);
  assert.equal((await request(path, { headers: { Cookie: cookie } }, {
    ...env, ORDER_ADMIN_SESSION_SECRET: '3'.repeat(64),
  })).status, 403);
  assert.equal((await request(path, { headers: { Cookie: cookie } }, {
    ...env, ORDER_ADMIN_PASSWORD_HASH: operatorConfig.ORDER_ADMIN_PASSWORD_HASH.replace(/.$/, char => char === '0' ? '1' : '0'),
  })).status, 403);
  assert.equal((await request(path, {
    method: 'POST', headers: { Origin: 'https://example.org', Cookie: cookie },
    body: new URLSearchParams({ operation: 'refund', confirm: 'yes' }),
  })).status, 403);
  const logout = await request('/ordre/utlogging', { method: 'POST', headers: { ...headers, Cookie: cookie } });
  assert.equal(logout.status, 303);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await request(path, { headers: { Cookie: cookie } })).status, 403);
  for (let count = 0; count < 4; count++) assert.equal((await login('wrong')).status, 401);
  const limited = await login(operatorPassword);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);

  const loginFromAnotherIp = (password, workerEnv) => request('/ordre/innlogging', {
    method: 'POST', headers: { ...headers, 'CF-Connecting-IP': '192.0.2.9' },
    body: new URLSearchParams({ username: 'ordreansvarlig', password }),
  }, workerEnv);
  assert.equal((await loginFromAnotherIp(operatorPassword + 'A', env)).status, 401);
  assert.equal((await loginFromAnotherIp(operatorPassword, {
    ...env, ORDER_ADMIN_SESSION_SECRET: '3'.repeat(64),
  })).status, 401);

  const legacyPassword = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
  const legacyHash = createHmac('sha256', legacyPassword).update('radongruppen-order-password:' + operatorSalt).digest('hex');
  assert.equal((await loginFromAnotherIp(legacyPassword, {
    ...env, ORDER_ADMIN_PASSWORD_HASH: 'hmac-sha256$' + operatorSalt + '$' + legacyHash,
  })).status, 303);
});

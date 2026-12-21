import { formatPrice } from '../src/shop/cart.mjs';
import { readBody } from './http.mjs';
import { formatOrderNumber, times } from './orders.mjs';

const postPaymentStates = new Set(['AUTHORIZED', 'CAPTURED']);

async function deliver(env, order, type, message, request) {
  if (!env.RESEND_ORDER_API_KEY || !env.ORDER_EMAIL_FROM) return;
  const [started, sent, usesNumber, key] = type === 'confirmation'
    ? ['email_started_at', 'email_sent_at', 'email_uses_order_number', 'order']
    : ['notice_started_at', 'notice_sent_at', 'notice_uses_order_number', 'merchant-order'];
  const now = Date.now();
  // Resend retries must use the same payload, including for attempts started by an older Worker.
  const updated = await env.ORDERS.prepare(`UPDATE shop_orders
    SET ${usesNumber} = CASE WHEN ${started} IS NULL THEN 1 ELSE ${usesNumber} END,
        ${started} = COALESCE(${started}, ?)
    WHERE reference = ? AND lease_owner = ? AND ${sent} IS NULL
      AND (${started} IS NULL OR ${started} > ?) RETURNING ${usesNumber} AS uses_number`)
    .bind(now, order.reference, order.lease_owner, now - 23 * times.HOUR).first();
  if (!updated) return;
  const number = updated.uses_number ? formatOrderNumber(order) : order.reference;
  const response = await request('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_ORDER_API_KEY, 'Content-Type': 'application/json',
      'Idempotency-Key': 'radongruppen-' + key + '/' + order.reference },
    body: JSON.stringify({ from: env.ORDER_EMAIL_FROM, reply_to: 'post@radongruppen.no', ...message(number) }),
    signal: AbortSignal.timeout(8_000), redirect: 'error',
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error('Order email provider error');
  await env.ORDERS.prepare(`UPDATE shop_orders SET ${sent} = ? WHERE reference = ? AND lease_owner = ?`)
    .bind(now, order.reference, order.lease_owner).run();
}

export async function sendConfirmation(env, order, request = fetch) {
  if (!env.RESEND_ORDER_API_KEY || !env.ORDER_EMAIL_FROM || order.email_sent_at ||
    !order.profile || !order.terms_document || order.review || !postPaymentStates.has(order.status)) return;
  const profile = JSON.parse(order.profile);
  const policies = JSON.parse(order.terms_document);
  if (!/^\/dokumenter\/[a-z0-9-]+\.pdf$/.test(policies.withdrawalForm)) {
    throw new Error('Invalid order withdrawal form path');
  }
  const formUrl = new URL(policies.withdrawalForm, env.SHOP_ORIGIN);
  const form = await env.ASSETS.fetch(new Request(formUrl, { redirect: 'error' }));
  if (!form.ok || !/^application\/pdf(?:\s*;|$)/i.test(form.headers.get('Content-Type') ?? '')) {
    await form.body?.cancel();
    throw new Error('Order withdrawal form unavailable');
  }
  const formBytes = await readBody(form, 512 * 1024);
  if (new TextDecoder().decode(formBytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error('Invalid order withdrawal form');
  }
  let formBinary = '';
  for (let start = 0; start < formBytes.length; start += 8192) {
    formBinary += String.fromCharCode(...formBytes.subarray(start, start + 8192));
  }
  const lines = JSON.parse(order.lines).map(line => line.quantity + ' × ' + line.name + ' — ' + formatPrice(line.total));
  await deliver(env, order, 'confirmation', number => ({
    to: [profile.email], subject: 'Ordrebekreftelse fra Radongruppen · ' + number,
    text: [
      'Ordre ' + number + ' hos Radongruppen AS', ...lines,
      'Hjem i posten: ' + formatPrice(order.shipping_price), 'Totalt: ' + formatPrice(order.total),
      '', 'Leveringsadresse', profile.firstName + ' ' + profile.lastName, profile.address1, profile.address2,
      profile.postcode + ' ' + profile.city, '',
      'Salgsbetingelser, versjon ' + order.terms_version, policies.seller,
      ...policies.terms.flatMap(section => ['', section.heading, section.text]),
      '', 'Angrerettskjemaet er vedlagt. Du kan også laste det ned her: ' + formUrl.href,
    ].join('\n'),
    attachments: [{ filename: 'angreskjema.pdf', content: btoa(formBinary), content_type: 'application/pdf' }],
  }), request);
}

export async function sendOrderNotice(env, order, request = fetch) {
  if (!env.ORDER_NOTIFICATION_TO || !postPaymentStates.has(order.status)) return;
  await deliver(env, order, 'notice', number => ({
    to: [env.ORDER_NOTIFICATION_TO],
    subject: 'Vipps-bestilling ' + number,
    text: 'Følg opp bestilling ' + number + ' i ordreoversikten. Der finner du betalingsstatus og leveringsopplysninger.\n\n' +
      env.SHOP_ORIGIN + '/ordre/' + order.reference,
  }), request);
}

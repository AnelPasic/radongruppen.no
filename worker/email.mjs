import { formatPrice } from '../src/shop/cart.mjs';
import { times } from './orders.mjs';

const postPaymentStates = new Set(['AUTHORIZED', 'CAPTURED']);

async function deliver(env, order, type, message, request) {
  if (!env.RESEND_ORDER_API_KEY || !env.ORDER_EMAIL_FROM) return;
  const [started, sent, key] = type === 'confirmation'
    ? ['email_started_at', 'email_sent_at', 'order']
    : ['notice_started_at', 'notice_sent_at', 'merchant-order'];
  const now = Date.now();
  const updated = await env.ORDERS.prepare(`UPDATE shop_orders SET ${started} = COALESCE(${started}, ?)
    WHERE reference = ? AND lease_owner = ? AND ${sent} IS NULL
      AND (${started} IS NULL OR ${started} > ?) RETURNING ${started}`)
    .bind(now, order.reference, order.lease_owner, now - 23 * times.HOUR).first();
  if (!updated) return;
  const response = await request('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_ORDER_API_KEY, 'Content-Type': 'application/json',
      'Idempotency-Key': 'radongruppen-' + key + '/' + order.reference },
    body: JSON.stringify({ from: env.ORDER_EMAIL_FROM, reply_to: 'post@radongruppen.no', ...message }),
    signal: AbortSignal.timeout(8_000), redirect: 'error',
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error('Order email provider error');
  await env.ORDERS.prepare(`UPDATE shop_orders SET ${sent} = ? WHERE reference = ? AND lease_owner = ?`)
    .bind(now, order.reference, order.lease_owner).run();
}

export async function sendConfirmation(env, order, request = fetch) {
  if (!order.profile || !order.terms_document || order.review || !postPaymentStates.has(order.status)) return;
  const profile = JSON.parse(order.profile);
  const policies = JSON.parse(order.terms_document);
  const lines = JSON.parse(order.lines).map(line => line.quantity + ' × ' + line.name + ' — ' + formatPrice(line.total));
  const text = [
    'Ordre ' + order.reference + ' hos Radongruppen AS', ...lines,
    'Hjem i posten: ' + formatPrice(order.shipping_price), 'Totalt: ' + formatPrice(order.total),
    '', 'Leveringsadresse', profile.firstName + ' ' + profile.lastName, profile.address1, profile.address2,
    profile.postcode + ' ' + profile.city, '',
    'Salgsbetingelser, versjon ' + order.terms_version, policies.seller,
    ...policies.terms.flatMap(section => ['', section.heading, section.text]),
    '', 'Angrerettskjema: ' + env.SHOP_ORIGIN + policies.withdrawalForm,
  ].join('\n');
  await deliver(env, order, 'confirmation', {
    to: [profile.email], subject: 'Ordrebekreftelse fra Radongruppen · ' + order.reference, text,
  }, request);
}

export async function sendOrderNotice(env, order, request = fetch) {
  if (!env.ORDER_NOTIFICATION_TO || !postPaymentStates.has(order.status)) return;
  await deliver(env, order, 'notice', {
    to: [env.ORDER_NOTIFICATION_TO],
    subject: 'Vipps-bestilling ' + order.reference,
    text: 'Følg opp bestilling ' + order.reference + ' i ordreoversikten. Der finner du betalingsstatus og leveringsopplysninger.\n\n' +
      env.SHOP_ORIGIN + '/ordre/' + order.reference,
  }, request);
}

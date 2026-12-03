import { formatPrice } from '../src/shop/cart.mjs';
import { times } from './orders.mjs';

export async function sendConfirmation(env, order, request = fetch) {
  if (!env.RESEND_ORDER_API_KEY || !env.ORDER_EMAIL_FROM || !order.profile || !order.terms_document ||
    order.review || !['AUTHORIZED', 'CAPTURED'].includes(order.status)) return;
  const now = Date.now();
  const updated = await env.ORDERS.prepare(`UPDATE shop_orders SET email_started_at = COALESCE(email_started_at, ?)
    WHERE reference = ? AND lease_owner = ? AND email_sent_at IS NULL
      AND (email_started_at IS NULL OR email_started_at > ?) RETURNING email_started_at`)
    .bind(now, order.reference, order.lease_owner, now - 23 * times.HOUR).first();
  if (!updated) return;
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
  const response = await request('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_ORDER_API_KEY, 'Content-Type': 'application/json',
      'Idempotency-Key': 'radongruppen-order/' + order.reference },
    body: JSON.stringify({ from: env.ORDER_EMAIL_FROM, to: [profile.email], reply_to: 'post@radongruppen.no',
      subject: 'Ordrebekreftelse fra Radongruppen · ' + order.reference, text }),
    signal: AbortSignal.timeout(8_000), redirect: 'error',
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error('Confirmation email provider error');
  await env.ORDERS.prepare('UPDATE shop_orders SET email_sent_at = ? WHERE reference = ? AND lease_owner = ?')
    .bind(now, order.reference, order.lease_owner).run();
}

const states = {
  PENDING: ['PENDING', 'AUTHORIZED', 'CAPTURED', 'REFUNDED', 'CANCELLED', 'ABORTED', 'EXPIRED'],
  AUTHORIZED: ['AUTHORIZED', 'CAPTURED', 'CANCELLED', 'REFUNDED'],
  CAPTURED: ['CAPTURED', 'REFUNDED'],
  REFUNDED: ['REFUNDED'],
  CANCELLED: ['CANCELLED'],
  ABORTED: ['ABORTED'],
  EXPIRED: ['EXPIRED'],
};

function amount(source) {
  if (source?.currency !== 'NOK' || !Number.isSafeInteger(source.value) ||
    source.value < 0 || source.value > 99_999_999) throw new Error('Invalid amount');
  return source.value;
}

function value(input, limit = 255) {
  if (typeof input !== 'string' || !input.trim() || input.length > limit || /[\u0000-\u001f\u007f]/.test(input)) {
    throw new Error('Invalid shipping or contact field');
  }
  return input.trim();
}

function profile(order, payment) {
  if (order.profile_verified) return order.profile;
  const shipping = payment.shippingDetails;
  const address = shipping?.address;
  const user = payment.userDetails;
  if (shipping?.shippingCost !== order.shipping_price || shipping?.shippingOptionId !== order.shipping_id ||
    address?.country !== 'NO') throw new Error('Invalid shipping selection');
  const email = value(user?.email);
  const postcode = value(address.postCode, 4);
  const firstName = value(user?.firstName);
  const lastName = value(user?.lastName);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{4}$/.test(postcode)) {
    throw new Error('Invalid shipping or contact field');
  }
  return JSON.stringify({
    firstName, lastName, email, address1: value(address.addressLine1),
    address2: address.addressLine2 ? value(address.addressLine2) : '',
    city: value(address.city), postcode,
  });
}

export const finalStates = new Set(['CANCELLED', 'ABORTED', 'EXPIRED', 'REFUNDED']);

export function reconcile(order, payment) {
  if (payment?.reference !== order.reference) throw new Error('Wrong reference');
  const { state, aggregate } = payment;
  const requested = amount(payment.amount);
  const authorized = amount(aggregate?.authorizedAmount);
  const captured = amount(aggregate?.capturedAmount);
  const cancelled = amount(aggregate?.cancelledAmount);
  const refunded = amount(aggregate?.refundedAmount);
  let status;
  let verifiedProfile = order.profile;
  let hasVerifiedProfile = order.profile_verified;
  if (state === 'AUTHORIZED') {
    if (requested !== order.total || authorized !== order.total ||
      ![captured, cancelled, refunded].every(field => field === 0 || field === order.total) ||
      captured + cancelled > authorized || refunded > captured) throw new Error('Payment amount mismatch');
    status = refunded ? 'REFUNDED' : captured ? 'CAPTURED' : cancelled ? 'CANCELLED' : 'AUTHORIZED';
    if (status === 'AUTHORIZED' || status === 'CAPTURED') {
      verifiedProfile = profile(order, payment);
      hasVerifiedProfile = 1;
    }
  } else {
    status = { CREATED: 'PENDING', ABORTED: 'ABORTED', EXPIRED: 'EXPIRED', TERMINATED: 'CANCELLED' }[state];
    if (![order.subtotal, order.total].includes(requested) || authorized || captured || refunded ||
      (cancelled && !(state === 'ABORTED' && cancelled === requested))) {
      throw new Error('Unexpected unauthorized balance');
    }
  }
  if (!states[order.status]?.includes(status) || captured < order.captured || refunded < order.refunded) {
    throw new Error('Non-monotonic state');
  }
  return { status, captured, refunded, profile: verifiedProfile, profileVerified: hasVerifiedProfile };
}

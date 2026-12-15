/**
 * Formats a numeric amount in Indian Rupees (INR).
 * @param {number} amount
 * @returns {string}
 */
export function formatINR(amount) {
  const value = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(value);
}

/**
 * Normalizes a phone number into E.164 format, defaulting 10-digit Indian
 * mobile numbers to +91. Returns null if the input cannot form a valid number.
 * @param {string} rawPhone
 * @returns {string|null}
 */
export function normalizePhone(rawPhone) {
  if (typeof rawPhone !== 'string') return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');

  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  if (hasPlus && digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }
  if (!hasPlus && digits.length >= 11 && digits.length <= 15) {
    return `+${digits}`;
  }

  return null;
}

/**
 * Builds a wa.me deep link for one-click WhatsApp fallback from the browser.
 * @param {string} phone - E.164 phone number (e.g. +919876543210)
 * @param {string} messageText
 * @returns {string}
 */
export function buildWhatsAppLink(phone, messageText) {
  const digits = String(phone || '').replace(/\D/g, '');
  const encoded = encodeURIComponent(messageText || '');
  return `https://wa.me/${digits}?text=${encoded}`;
}

/**
 * Builds an sms: deep link for one-click SMS sending from mobile/desktop browsers.
 * @param {string} phone - E.164 phone number (e.g. +919876543210)
 * @param {string} messageText
 * @returns {string}
 */
export function buildSmsLink(phone, messageText) {
  const cleaned = String(phone || '').trim();
  const encoded = encodeURIComponent(messageText || '');
  return `sms:${cleaned}?body=${encoded}`;
}

/**
 * Renders a message template using customer and shop details.
 * @param {string} template
 * @param {object} vars
 * @returns {string}
 */
export function renderMessageTemplate(template, vars) {
  const excess = Math.max(0, Number(vars.balance || 0) - Number(vars.limit || 0));
  const replacements = {
    '{name}': vars.name || 'Customer',
    '{shop_name}': vars.shopName || 'our shop',
    '{balance}': formatINR(vars.balance || 0),
    '{limit}': formatINR(vars.limit || 0),
    '{excess}': formatINR(excess),
    '{phone}': vars.ownerPhone || '+919000394494',
    '{items}': vars.itemsText || 'Items',
    '{amount}': formatINR(vars.amount || 0),
  };

  let output = String(template || '');
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  return output;
}

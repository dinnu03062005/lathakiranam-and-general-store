import { normalizePhone } from './format.js';

/**
 * Parses and validates customer creation/update payloads.
 * @param {object} body
 * @param {{ partial?: boolean }} [options]
 */
export function validateCustomerInput(body, options = {}) {
  const { partial = false } = options;
  const errors = [];
  const result = {};

  if (!partial || body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length < 2) {
      errors.push('Customer name must be at least 2 characters.');
    } else if (name.length > 100) {
      errors.push('Customer name cannot exceed 100 characters.');
    } else {
      result.name = name;
    }
  }

  if (!partial || body.phone !== undefined) {
    const normalized = normalizePhone(String(body.phone || ''));
    if (!normalized) {
      errors.push('Please enter a valid 10-digit mobile number or international number.');
    } else {
      result.phone = normalized;
    }
  }

  if (!partial || body.credit_limit !== undefined) {
    const limit = Number(body.credit_limit);
    if (!Number.isFinite(limit) || limit < 0) {
      errors.push('Credit limit must be a non-negative number.');
    } else if (limit > 10000000) {
      errors.push('Credit limit cannot exceed ₹1,00,00,000.');
    } else {
      result.credit_limit = Math.round(limit * 100) / 100;
    }
  }

  if (body.area !== undefined) {
    result.area = String(body.area || '').trim().slice(0, 100);
  } else if (!partial) {
    result.area = '';
  }

  if (body.notes !== undefined) {
    result.notes = String(body.notes || '').trim().slice(0, 500);
  } else if (!partial) {
    result.notes = '';
  }

  if (body.auto_alert_enabled !== undefined) {
    result.auto_alert_enabled = body.auto_alert_enabled ? 1 : 0;
  } else if (!partial) {
    result.auto_alert_enabled = 1;
  }

  if (body.has_whatsapp !== undefined) {
    result.has_whatsapp = body.has_whatsapp ? 1 : 0;
  } else if (!partial) {
    result.has_whatsapp = 1;
  }

  if (body.has_sms !== undefined) {
    result.has_sms = body.has_sms ? 1 : 0;
  } else if (!partial) {
    result.has_sms = 1;
  }

  return { valid: errors.length === 0, errors, data: result };
}

/**
 * Parses and validates a credit/payment transaction payload, including optional itemized purchases.
 * @param {object} body
 */
export function validateTransactionInput(body) {
  const errors = [];
  const type = body?.type;
  if (type !== 'credit' && type !== 'payment') {
    errors.push('Transaction type must be "credit" or "payment".');
  }

  const rawItems = Array.isArray(body?.items) ? body.items : [];
  const items = [];
  for (const raw of rawItems) {
    const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 80) : '';
    const qty = typeof raw?.qty === 'string' ? raw.qty.trim().slice(0, 30) : '';
    const price = Number(raw?.price);
    if (!name && !qty && (raw?.price === '' || raw?.price === undefined)) {
      continue; // ignore completely blank rows
    }
    if (!name) {
      errors.push('Each item must have an item name.');
      break;
    }
    if (!Number.isFinite(price) || price <= 0) {
      errors.push(`Item "${name}" must have a price greater than zero.`);
      break;
    }
    items.push({
      name,
      qty,
      price: Math.round(price * 100) / 100,
    });
  }

  const itemsTotal =
    items.length > 0
      ? Math.round(items.reduce((sum, item) => sum + item.price, 0) * 100) / 100
      : null;

  const amount =
    body?.amount !== undefined && body?.amount !== '' && body?.amount !== null
      ? Number(body.amount)
      : itemsTotal;

  if (!Number.isFinite(amount) || amount <= 0) {
    errors.push('Amount must be greater than zero.');
  } else if (amount > 10000000) {
    errors.push('Amount is too large.');
  }

  let description =
    typeof body?.description === 'string' ? body.description.trim().slice(0, 300) : '';

  if (!description && items.length > 0) {
    description = items
      .map((item) =>
        item.qty ? `${item.name} (${item.qty}) ₹${item.price}` : `${item.name} ₹${item.price}`
      )
      .join(', ')
      .slice(0, 300);
  }

  let entryDate = null;
  if (body?.entry_date !== undefined && body?.entry_date !== '' && body?.entry_date !== null) {
    const rawDate = String(body.entry_date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      errors.push('Entry date must be in YYYY-MM-DD format.');
    } else {
      entryDate = rawDate;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: {
      type,
      amount: Math.round((amount || 0) * 100) / 100,
      description,
      items,
      entry_date: entryDate,
    },
  };
}

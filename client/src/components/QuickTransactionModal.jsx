import { useState } from 'react';
import { AlertTriangle, Phone, Plus, Trash2, X } from 'lucide-react';
import { formatINR } from '../api.js';

const ITEM_CATALOG = [
  'Rice (బియ్యం)',
  'Wheat Flour (గోధుమ పిండి)',
  'Sugar (చక్కెర)',
  'Jaggery (బెల్లం)',
  'Toor Dal (కందిపప్పు)',
  'Moong Dal (పెసరపప్పు)',
  'Cooking Oil (వంట నూనె)',
  'Milk (పాలు)',
  'Curd (పెరుగు)',
  'Tea Powder (టీ పొడి)',
  'Coffee (కాఫీ)',
  'Salt (ఉప్పు)',
  'Chilli Powder (కారం)',
  'Turmeric (పసుపు)',
  'Spices / Masala (మసాలాలు)',
  'Tamarind (చింతపండు)',
  'Eggs (గుడ్లు)',
  'Bath Soap (స్నానం సబ్బు)',
  'Washing Soap / Surf (బట్టల సబ్బు)',
  'Shampoo (షాంపూ)',
  'Toothpaste (టూత్ పేస్ట్)',
  'Biscuits / Snacks (బిస్కెట్లు)',
  'Cool Drinks (కూల్ డ్రింక్స్)',
  'Vegetables (కూరగాయలు)',
];

const CUSTOM_OPTION = '__custom__';
const EMPTY_ITEM = () => ({ selected: '', customName: '', qty: '', price: '' });

const COMMON_QTYS = [
  '250 g',
  '500 g',
  '1 kg',
  '2 kg',
  '5 kg',
  '10 kg',
  '500 ml',
  '1 L',
  '2 L',
  '1 pc',
  '2 pcs',
  '5 pcs',
  '1 pack',
];

function getTodayLocalDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resolveItemName(item) {
  if (item.selected === CUSTOM_OPTION) return item.customName.trim();
  return item.selected.trim();
}

export function QuickTransactionModal({ customer, initialType, onClose, onSubmit }) {
  const [type, setType] = useState(initialType || 'credit');
  const [entryDate, setEntryDate] = useState(getTodayLocalDate);
  const [items, setItems] = useState([EMPTY_ITEM()]);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const filledItems = items.filter((item) => {
    const name = resolveItemName(item);
    return name || item.qty.trim() || Number(item.price) > 0;
  });
  const itemsTotal = filledItems.reduce((sum, item) => sum + (Number(item.price) || 0), 0);

  const effectiveAmount =
    type === 'credit' && filledItems.length > 0 && itemsTotal > 0
      ? itemsTotal
      : Number(amount) || 0;

  const projectedBalance =
    type === 'credit'
      ? customer.current_balance + effectiveAmount
      : Math.max(0, customer.current_balance - effectiveAmount);

  const willTriggerAutoMessage =
    type === 'credit' &&
    effectiveAmount > 0 &&
    customer.auto_alert_enabled &&
    projectedBalance >= customer.credit_limit;

  function updateItem(idx, field, value) {
    setItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  }

  function addItemRow() {
    setItems((prev) => [...prev, EMPTY_ITEM()]);
  }

  function removeItemRow(idx) {
    setItems((prev) => (prev.length === 1 ? [EMPTY_ITEM()] : prev.filter((_, i) => i !== idx)));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload =
        type === 'credit' && filledItems.length > 0
          ? {
              type,
              entry_date: entryDate,
              items: filledItems.map((i) => ({
                name: resolveItemName(i),
                qty: i.qty.trim(),
                price: Number(i.price),
              })),
              amount: effectiveAmount,
              description: description.trim(),
            }
          : {
              type,
              entry_date: entryDate,
              amount: Number(amount),
              description: description.trim(),
            };

      await onSubmit(customer.id, payload);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not record transaction.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal modal-lg">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">
              {type === 'credit' ? 'Give Credit' : 'Record Payment'} — {customer.name}
            </h2>
            <div className="field-hint" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <Phone size={12} /> <span className="tabular">{customer.phone}</span>
              {customer.area ? ` · ${customer.area}` : ''}
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-outline" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && <div className="alert-banner danger">{error}</div>}

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <div className="filter-pills">
                <button
                  type="button"
                  className={`filter-pill ${type === 'credit' ? 'active' : ''}`}
                  onClick={() => setType('credit')}
                >
                  + Give Credit (Items Bought)
                </button>
                <button
                  type="button"
                  className={`filter-pill ${type === 'payment' ? 'active' : ''}`}
                  onClick={() => setType('payment')}
                  disabled={customer.current_balance <= 0}
                >
                  - Receive Payment (Jama)
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <label className="field-hint" htmlFor="tx-date">
                  Date:
                </label>
                <input
                  id="tx-date"
                  type="date"
                  className="input"
                  style={{ width: 'auto', padding: '5px 9px', fontSize: '0.84rem' }}
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                />
              </div>
            </div>

            <div className="alert-banner success">
              <div>
                <div>
                  Current Due:{' '}
                  <strong className="tabular">{formatINR(customer.current_balance)}</strong> / Limit:{' '}
                  <strong className="tabular">{formatINR(customer.credit_limit)}</strong> · Available:{' '}
                  <strong className="tabular">{formatINR(customer.remaining_credit)}</strong>
                </div>
                {effectiveAmount > 0 && (
                  <div style={{ marginTop: 4 }}>
                    New Balance:{' '}
                    <strong className="tabular">{formatINR(projectedBalance)}</strong> · Available
                    after entry:{' '}
                    <strong className="tabular">
                      {formatINR(Math.max(0, customer.credit_limit - projectedBalance))}
                    </strong>
                  </div>
                )}
              </div>
            </div>

            {willTriggerAutoMessage && (
              <div className="alert-banner warning">
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                  <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Credit limit reached!</strong> Saving this entry will automatically
                    trigger a Telugu + English alert message to <strong>{customer.phone}</strong>.
                  </div>
                </div>
              </div>
            )}

            {type === 'credit' && (
              <div className="field">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <label className="field-label">Select Items Bought Today</label>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={addItemRow}
                  >
                    <Plus size={14} /> Add Another Item
                  </button>
                </div>

                <datalist id="common-qty-list">
                  {COMMON_QTYS.map((q) => (
                    <option key={q} value={q} />
                  ))}
                </datalist>

                <div className="item-rows">
                  {items.map((item, idx) => (
                    <div key={idx} className="item-row-block">
                      <div className="item-row">
                        <select
                          className="select"
                          value={item.selected}
                          onChange={(e) => updateItem(idx, 'selected', e.target.value)}
                          aria-label={`Select item ${idx + 1}`}
                        >
                          <option value="">-- Select Item --</option>
                          {ITEM_CATALOG.map((catalogItem) => (
                            <option key={catalogItem} value={catalogItem}>
                              {catalogItem}
                            </option>
                          ))}
                          <option value={CUSTOM_OPTION}>Other / Custom Item (Type)...</option>
                        </select>

                        <input
                          className="input"
                          list="common-qty-list"
                          placeholder="Qty (e.g., 2 kg)"
                          value={item.qty}
                          onChange={(e) => updateItem(idx, 'qty', e.target.value)}
                        />

                        <input
                          type="number"
                          min="1"
                          step="0.01"
                          className="input tabular"
                          placeholder="Price ₹"
                          value={item.price}
                          onChange={(e) => updateItem(idx, 'price', e.target.value)}
                        />

                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => removeItemRow(idx)}
                          title="Remove item"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      {item.selected === CUSTOM_OPTION && (
                        <input
                          className="input"
                          style={{ marginTop: 6 }}
                          placeholder="Type custom item name..."
                          value={item.customName}
                          onChange={(e) => updateItem(idx, 'customName', e.target.value)}
                          autoFocus
                        />
                      )}
                    </div>
                  ))}
                </div>

                {itemsTotal > 0 ? (
                  <div className="field-hint">
                    Total calculated from items:{' '}
                    <strong className="tabular">{formatINR(itemsTotal)}</strong>
                  </div>
                ) : (
                  <span className="field-hint">
                    Pick an item from the dropdown list above (auto-totals ₹), or enter a lump-sum
                    amount below.
                  </span>
                )}
              </div>
            )}

            {(type === 'payment' || filledItems.length === 0) && (
              <div className="field">
                <label className="field-label" htmlFor="tx-amount">
                  Amount (₹) *
                </label>
                <input
                  id="tx-amount"
                  type="number"
                  min="1"
                  step="0.01"
                  max={type === 'payment' ? customer.current_balance : undefined}
                  required={type === 'payment' || filledItems.length === 0}
                  className="input"
                  placeholder="Enter amount in ₹"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="tx-desc">
                {type === 'credit' ? 'Extra Note (Optional)' : 'Payment Mode / Note (Optional)'}
              </label>
              <input
                id="tx-desc"
                className="input"
                placeholder={
                  type === 'credit'
                    ? 'e.g., Taken by son / Evening bill'
                    : 'e.g., Cash payment / UPI'
                }
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn ${type === 'credit' ? 'btn-danger' : 'btn-primary'}`}
              disabled={saving || effectiveAmount <= 0}
            >
              {saving
                ? 'Saving...'
                : type === 'credit'
                  ? `Save Credit (${formatINR(effectiveAmount)})`
                  : 'Save Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { Router } from 'express';
import {
  createCustomer,
  deleteCustomer,
  getCustomerDetail,
  listCustomersWithSummary,
  recordTransaction,
  updateCustomer,
} from '../services/ledger.js';
import { validateCustomerInput, validateTransactionInput } from '../utils/validation.js';

export function createCustomersRouter(db, options = {}) {
  const router = Router();

  router.get('/', (req, res) => {
    const { search = '', status = 'all' } = req.query;
    const data = listCustomersWithSummary(db, {
      search: String(search),
      status: String(status),
    });
    res.json(data);
  });

  router.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }
    const detail = getCustomerDetail(db, id);
    if (!detail) {
      return res.status(404).json({ error: 'Customer not found.' });
    }
    res.json(detail);
  });

  router.post('/', (req, res) => {
    const validation = validateCustomerInput(req.body || {});
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join(' ') });
    }

    try {
      const customer = createCustomer(db, validation.data);
      res.status(201).json({ customer });
    } catch (err) {
      if (String(err?.message || '').includes('UNIQUE')) {
        return res
          .status(409)
          .json({ error: 'A customer with this phone number already exists.' });
      }
      throw err;
    }
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const validation = validateCustomerInput(req.body || {}, { partial: true });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join(' ') });
    }

    try {
      const customer = updateCustomer(db, id, validation.data);
      if (!customer) {
        return res.status(404).json({ error: 'Customer not found.' });
      }
      res.json({ customer });
    } catch (err) {
      if (String(err?.message || '').includes('UNIQUE')) {
        return res
          .status(409)
          .json({ error: 'Another customer already uses this phone number.' });
      }
      throw err;
    }
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }
    const deleted = deleteCustomer(db, id);
    if (!deleted) {
      return res.status(404).json({ error: 'Customer not found.' });
    }
    res.json({ deleted: true });
  });

  router.post('/:id/transactions', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid customer ID.' });
      }

      const validation = validateTransactionInput(req.body || {});
      if (!validation.valid) {
        return res.status(400).json({ error: validation.errors.join(' ') });
      }

      const result = await recordTransaction(
        db,
        id,
        validation.data,
        options.fetchImpl
      );
      if (result.error === 'NOT_FOUND') {
        return res.status(404).json({ error: result.message });
      }
      if (result.error === 'PAYMENT_EXCEEDS_BALANCE') {
        return res.status(400).json({ error: result.message });
      }

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

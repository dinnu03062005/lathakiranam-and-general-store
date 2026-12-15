import { Router } from 'express';
import { getDailyRecords } from '../services/ledger.js';

function csvEscape(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function createRecordsRouter(db) {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const date = req.query.date !== undefined ? String(req.query.date) : '';
      const search = req.query.search !== undefined ? String(req.query.search) : '';
      if (date && date !== 'all' && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Date must be YYYY-MM-DD or "all".' });
      }
      const records = await getDailyRecords(db, { date, search });
      res.json(records);
    } catch (err) {
      next(err);
    }
  });

  router.get('/export', async (req, res, next) => {
    try {
      const date = req.query.date !== undefined ? String(req.query.date) : 'all';
      const search = req.query.search !== undefined ? String(req.query.search) : '';
      if (date && date !== 'all' && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Date must be YYYY-MM-DD or "all".' });
      }

      const records = await getDailyRecords(db, { date, search });
      const header = [
        'Date',
        'Time',
        'Customer Name',
        'Contact Number',
        'Area',
        'Type',
        'Items Bought / Note',
        'Amount (INR)',
        'Balance After (INR)',
      ];

      const lines = [header.map(csvEscape).join(',')];
      for (const entry of records.entries) {
        const itemsSummary =
          entry.items && entry.items.length > 0
            ? entry.items
                .map((i) =>
                  i.qty ? `${i.name} (${i.qty}) ₹${i.price}` : `${i.name} ₹${i.price}`
                )
                .join('; ')
            : entry.description || '';

        lines.push(
          [
            entry.entry_date,
            entry.created_at,
            entry.customer_name,
            entry.customer_phone,
            entry.customer_area,
            entry.type === 'credit' ? 'Credit Given' : 'Payment Received',
            itemsSummary,
            entry.amount,
            entry.balance_after,
          ]
            .map(csvEscape)
            .join(',')
        );
      }

      const filename =
        records.selected_date === 'all'
          ? 'village-credit-all-records.csv'
          : `village-credit-${records.selected_date}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(`\uFEFF${lines.join('\r\n')}`);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

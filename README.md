# GramKhata — Village Shop Credit Ledger & Auto-Alert System

A full-stack digital credit ledger (*khata*) built for village shops. Track each customer's name, contact number, credit limit (₹), day-by-day itemized purchases, and automatically send/log Telugu + English WhatsApp alerts when a customer reaches or exceeds their credit limit. Protected by a Shopkeeper PIN so customer numbers and balances stay private when deployed online.

## Features

- **Shopkeeper PIN Lock**: Customer names, phone numbers, and credit records stay locked behind your Shopkeeper PIN (`scrypt` + HMAC-signed `HttpOnly` cookie session).
- **Per-Customer Credit Limits**: Set a custom credit limit in ₹, phone number (auto-normalized to `+91`), area/landmark, and auto-alert preference for each customer.
- **Items Dropdown & Day-by-Day Register**: Pick common grocery items in English & Telugu from a dropdown list (or enter custom items), select entry date, browse records day by day, and download CSV reports.
- **Automatic Telugu + English Alerts**:
  - Automatically triggers a bilingual Telugu + English alert when a customer's balance reaches or exceeds their credit limit.
  - **Simulated Mode (Default)**: Logs every alert in the **Auto-Messages** tab with a 1-click **Send on WhatsApp** (`wa.me`) link.
  - **Twilio WhatsApp API** or **Meta WhatsApp Business Cloud API**: Configure credentials via environment variables and switch delivery mode in **Settings**.
- **SEO Ready for Google**: Includes Open Graph metadata, `/robots.txt`, and dynamic `/sitemap.xml`.

## Local Setup

Requirements: **Node.js 22.5+** (tested on Node 24).

```bash
npm run install:all
npm run build
npm start
```

Open `http://localhost:4000` in your browser and set your Shopkeeper PIN on first visit.

### Run Automated Tests

```bash
npm test
```

## Deploy Online 100% Free (Render Free + Neon Free Database)

1. Create a free database at [Neon.tech](https://neon.tech) (sign in with GitHub, no credit card needed) and copy the `DATABASE_URL` connection string.
2. Push this folder to a GitHub repository.
3. Sign in to [Render.com](https://render.com), click **New + -> Blueprint**, and select your GitHub repository.
4. Render reads [render.yaml](render.yaml) (`plan: free` — ₹0, no card needed), asks for your `DATABASE_URL` from Neon, and gives you a live public `https://...onrender.com` link with permanent data storage.
5. Open your live URL right after deployment to set your Shopkeeper PIN (or pre-set `SHOP_PIN` in Render's Environment settings).

## Make Your Website Appear on Google Search

1. Open [Google Search Console](https://search.google.com/search-console) and add your live `https://...` URL (or custom domain).
2. Verify ownership and submit your sitemap URL: `https://your-app.onrender.com/sitemap.xml`.
3. Only the public Shop Login page is visible to Googlebot—your customer numbers and credit records stay locked behind your Shopkeeper PIN.

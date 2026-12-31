# WhyPen Hosted Credits Gateway (Cloudflare Workers + D1 + Creem)

Optional pay-as-you-go AI credits backend for everyday users who want zero-config WhyPen access.
The open-source WhyPen frontend remains 100% self-contained and free forever for Local CLI, Ollama, and Bring-Your-Own-API-Key users.

## 5-Minute Deployment

1. Create the D1 database and apply migrations:
   ```bash
   cd credits-worker
   npx wrangler d1 create whypen-credits
   # Paste the returned database_id into wrangler.toml
   npx wrangler d1 migrations apply whypen-credits --remote
   ```

2. Create 3 **one-time** products in your Creem dashboard (`$3` Starter, `$9` Standard, `$25` Pro) and paste their `prod_...` IDs into `CREEM_CREDIT_PACKS` in `wrangler.toml`.

3. Set secrets in Cloudflare Workers (never committed to Git):
   ```bash
   npx wrangler secret put UPSTREAM_API_KEY
   npx wrangler secret put CREEM_API_KEY
   npx wrangler secret put CREEM_WEBHOOK_SECRET
   # Optional: email verification codes via Resend
   npx wrangler secret put RESEND_API_KEY
   ```

4. Deploy:
   ```bash
   npx wrangler deploy
   ```

5. Point Creem Webhook URL to `https://<your-worker-domain>/api/webhooks/creem` (events: `checkout.completed`).

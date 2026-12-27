# Deployment & CI/CD Notes

## 1. Containerized Deployment (`docker-compose.yml`)

Services provisioned by `docker compose up --build`:
1. `postgres` (`postgres:16-alpine`) — Primary relational store with healthcheck.
2. `redis` (`redis:7-alpine`) — BullMQ queues (`notifications`, `webhooks`, `maintenance`) and distributed rate limiting.
3. `mailpit` (`axllent/mailpit`) — Local/staging SMTP inbox (`1025` SMTP, `8025` Web UI).
4. `api` (`./backend/Dockerfile`) — Runs `npx prisma migrate deploy && node prisma/seed.js && node src/server.js` as non-root `node` user.
5. `web` (`./frontend/Dockerfile`) — Multi-stage production Next.js build serving on port `3000`.

---

## 2. Production Environment Checklist

Before deploying to cloud infrastructure, configure strong unique values in environment secrets:

* `NODE_ENV=production`
* `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SIGNER_SESSION_SECRET`, `OTP_HMAC_SECRET` (32+ random bytes each)
* `WEBHOOK_ENCRYPTION_KEY` (64 hex chars = 32 bytes for AES-256-GCM)
* `FRONTEND_URL` & `CORS_ORIGINS` set strictly to HTTPS production domain(s)
* **Storage:** Configure `STORAGE_DRIVER=s3` with private bucket credentials (or persistent encrypted disk volume)
* **Email:** Set `EMAIL_DRIVER=smtp` with verified SPF/DKIM/DMARC sender credentials (Resend, AWS SES, Postmark, or SendGrid)

---

## 3. External Provider Onboarding Requirements (Client Dependencies)

| Integration | Required Client Onboarding & Env Variables |
| :--- | :--- |
| **Aadhaar eSign (CCA ESP)** | Agreement with licensed ESP (e.g., Protean / eMudhra), `ESIGN_DRIVER`, `ESIGN_ASP_ID`, `ESIGN_ESP_URL`, `ESIGN_PRIVATE_KEY_PATH`, `ESIGN_ESP_PUBLIC_CERT_PATH`, server IP whitelist. |
| **SMS OTP (India TRAI)** | DLT Principal Entity registration, PE-TM chain, Sender ID, approved OTP Template ID; `SMS_DRIVER=msg91` or `twilio` + provider keys. |
| **Subscription Billing** | Merchant KYC + Plan IDs; `BILLING_DRIVER=razorpay` or `stripe` + webhook secret (`RAZORPAY_WEBHOOK_SECRET` / `STRIPE_WEBHOOK_SECRET`). |

---

## 4. CI/CD Pipeline (`.github/workflows/ci.yml`)

Automated pipeline triggers on `push` / `pull_request` to `main`:
* Spins up ephemeral PostgreSQL 16 + Redis 7 service containers.
* Installs backend dependencies, validates Prisma schema, runs migrations & seed, and executes the full `Vitest` integration suite.
* Installs frontend dependencies, copies `pdf.worker.min.mjs`, runs `next lint`, and verifies `next build`.

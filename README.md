# Electronic Signature Platform — MVP

**Client:** K9Arobix | **Development Company:** Arobix AI Pvt Ltd | **SOW:** `000123` (v1.0.0)  
**Live App:** [https://electronic-signature-1.onrender.com](https://electronic-signature-1.onrender.com) | **API Health:** [https://electronic-signature-k16u.onrender.com/health](https://electronic-signature-k16u.onrender.com/health)

A production-structured B2B SaaS Electronic Signature Platform built in **pure JavaScript** (**Next.js 15 App Router + Express.js Modular Monolith + PostgreSQL/Prisma + Redis/BullMQ**) around three core pillars: **Prepare**, **Sign**, and **Track & Integrate**.

---

## Architecture Overview

* **Frontend (`frontend/`):** Next.js 15 App Router (JavaScript), React 19, Tailwind CSS with centralized design tokens (`src/app/globals.css`), React Hook Form + Zod, `pdfjs-dist` (client canvas viewer with `/public/pdf.worker.min.mjs`), and `signature_pad`.
* **Backend (`backend/`):** Express.js modular monolith with layered routes, controllers, services, Zod validators, and Prisma ORM (`PostgreSQL 16` via **Neon** pooled + unpooled `directUrl` in production).
* **Async Workers (`backend/src/queues/`):** Redis + BullMQ handling outbound HMAC-signed webhook retries (`webhooks`), email/SMS dispatch (`notifications`), and 60s document expiry sweeps (`maintenance`). Core signing/flattening runs synchronously inside PostgreSQL `FOR UPDATE` ACID transactions.
* **Private Object Storage (`backend/src/adapters/storageAdapter.js`):** Supports both `@aws-sdk/client-s3` (`S3PrivateStorageAdapter` for **Supabase Storage** / AWS S3 / Cloudflare R2) and `LocalPrivateStorageAdapter`, serving files strictly through authenticated streams or 60-second HMAC-signed tokens.
* **Transactional Email (`backend/src/adapters/emailAdapter.js`):** Supports **Brevo HTTPS API** (`EMAIL_DRIVER=brevo`, port `443` compatible with Render Free), **SMTP** (`smtp`), and **Console** (`console`).

---

## What Is Live vs. Pending Client Dependencies (SOW §4, §10 & §11)

| SOW Module | Status | Key Location & Scope Note |
| :--- | :--- | :--- |
| 1. Accounts, Orgs & 4 Roles | **Live** | `authService.js`, `orgService.js`, `/settings/team` (`OWNER`, `ADMIN`, `VIEWER`, `RECIPIENT`) |
| 2. PDF Uploads & Templates | **Live** | `pdfService.js`, `templateService.js`, `/templates`, `/documents` (S3 private storage) |
| 3. Sequential & Parallel Signing | **Live** | `workflowService.js`, `signingService.js`, `WorkflowManager.jsx` |
| 4. Drawn & Typed Signatures | **Live** | `SignaturePadBox.jsx`, `pdfService.js` (`finalizeSignedPdf`) |
| 5. Email Magic-Link & SMS OTP | **Live Email / Sandbox OTP** | Real email links live via Brevo (`EMAIL_DRIVER=brevo`). `SMS_DRIVER=sandbox` hides raw OTPs in `production` logs; run locally (`NODE_ENV=development`) to print sandbox OTPs in terminal. Live Indian SMS requires Client TRAI DLT + gateway keys. |
| 6. Provider-Backed Aadhaar eSign | **Pending ESP Onboarding** | `esignAdapter.js` returns `503 ESIGN_PROVIDER_ONBOARDING_REQUIRED` until Client provides licensed CCA ESP credentials (`aspId`, X.509 certs, IP whitelist). Never simulated. |
| 7. Audit Events & Certificate | **Live** | `auditService.js` (SHA-256 hash chain), `certificateService.js` |
| 8. REST API v1 & Webhooks | **Live** | `v1Routes.js`, `apiKeyService.js`, `webhookService.js`, `/settings/developers` |
| 9. Basic Admin Dashboard | **Live** | `dashboardService.js`, `/dashboard` |
| 10. Subscription Billing & Trial | **Quota Live / Checkout Pending** | `billingService.js` (14-day Trial + `10`-doc quota live), `billingAdapter.js` (Razorpay/Stripe webhook verifiers ready; live payment capture requires Client merchant keys). |
| 11. QA, Security & Deployment | **Complete** | `backend/tests/*`, `frontend/e2e/*`, `docker-compose.yml`, `render.yaml`, `docs/*` |

---

## Quick Start (Local Development — Includes Sandbox OTP Console Output)

**Prerequisites:** Node.js `20+`, PostgreSQL `16+`, Redis `7+`.

1. **Create database & configure backend:**
   ```bash
   createdb arobix_esign
   cd backend
   cp ../.env.example .env   # Adjust DB/Redis values if needed
   npm install
   npx prisma generate
   npx prisma migrate dev
   npm run prisma:seed
   npm run dev               # Starts API on http://localhost:4000
   ```

2. **Start frontend:**
   ```bash
   cd frontend
   cp .env.example .env.local
   npm install
   npm run dev               # Starts Next.js on http://localhost:3001
   ```

3. **Run full automated verification:**
   ```bash
   cd backend && npm test
   cd ../frontend && npm run lint && NEXT_DIST_DIR=.next-build npm run build && rm -rf .next-build && npm run test:e2e
   ```

---

## Quick Start (Docker Compose)

Includes **PostgreSQL 16**, **Redis 7**, **Mailpit** (web inbox at `http://localhost:8025`), **API (`:4000`)**, and **Web (`:3000`)**:

```bash
docker compose up --build
```

---

## Documentation Index

* **[Project & Architecture Documentation (Deliverable #1)](docs/PROJECT_DOCUMENTATION.md)**
* **[Software Development Life Cycle (SDLC — Deliverable #2)](docs/SDLC.md)**
* **[Live Prototype & Interview Demo Guide (Deliverable #3)](docs/DEMO_AND_PROTOTYPE_GUIDE.md)**
* [REST API & Webhook Reference](docs/API_REFERENCE.md)
* [Deployment & CI/CD Notes](docs/DEPLOYMENT_AND_CICD.md)
* [QA & Security Review Summary](docs/QA_AND_SECURITY_REVIEW.md)

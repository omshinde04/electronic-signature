# Electronic Signature Platform — MVP

**Client:** K9Arobix | **Development Company:** Arobix AI Pvt Ltd | **SOW:** `000123` (v1.0.0)

A production-structured B2B SaaS Electronic Signature Platform built in pure JavaScript (**Next.js App Router + Express.js Modular Monolith + PostgreSQL/Prisma + Redis/BullMQ**) around three core pillars: **Prepare**, **Sign**, and **Track & Integrate**.

---

## Architecture Overview

* **Frontend (`frontend/`):** Next.js 15 App Router (JavaScript), React 19, Tailwind CSS, React Hook Form + Zod, `pdfjs-dist` (client-only canvas viewer with pinned `/public/pdf.worker.min.mjs`), and `signature_pad`.
* **Backend (`backend/`):** Express.js modular monolith with layered routes, controllers, services, Zod validators, and Prisma ORM (`PostgreSQL 16`).
* **Async Workers (`backend/src/queues/`):** Redis 7 + BullMQ handling outbound HMAC-signed webhook retries (`webhooks`), email/SMS dispatch (`notifications`), and periodic document expiry sweeps (`maintenance`). Core PDF signing/flattening runs synchronously inside ACID database transactions.
* **Private Storage:** Local private disk adapter (`./storage/private` outside webroot with path-containment checks) + S3 adapter boundary, serving PDFs strictly through authenticated streams or short-lived HMAC-signed download tokens.

---

## SOW MVP Modules Implemented

| SOW Module | Implementation Status | Key Location |
| :--- | :--- | :--- |
| 1. Accounts, Orgs & 4 Roles | **Complete** | `authService.js`, `orgService.js`, `/settings/team` |
| 2. PDF Uploads & Pre-Built Templates | **Complete** | `pdfService.js`, `templateService.js`, `/templates`, `/documents` |
| 3. Sequential & Parallel Signing | **Complete** | `workflowService.js`, `signingService.js`, `WorkflowManager.jsx` |
| 4. Drawn & Typed Signatures | **Complete** | `SignaturePadBox.jsx`, `pdfService.js` (`finalizeSignedPdf`) |
| 5. Email Magic-Link & SMS OTP | **Complete (Adapter)** | `emailAdapter.js` (SMTP/Mailpit/Console), `smsAdapter.js` (Sandbox + MSG91/Twilio boundary) |
| 6. Provider-Backed Aadhaar eSign | **Adapter Boundary** | `esignAdapter.js`, `esignService.js` (*Pending ESP Onboarding* — never simulated) |
| 7. Audit Events & Certificate | **Complete** | `auditService.js` (SHA-256 hash chain), `certificateService.js` |
| 8. REST API & Webhooks | **Complete** | `v1Routes.js`, `apiKeyService.js`, `webhookService.js`, `/settings/developers` |
| 9. Basic Admin Dashboard | **Complete** | `dashboardService.js`, `/dashboard` |
| 10. Subscription Billing & Trial | **Complete (Adapter)** | `billingService.js`, `billingAdapter.js`, `/settings/billing` |
| 11. QA, Security & Deployment | **Complete** | `backend/tests/*`, `frontend/e2e/*`, `docker-compose.yml`, `docs/*` |

---

## Quick Start (Local Development)

**Prerequisites:** Node.js `20+`, PostgreSQL `16+`, Redis `7+`.

1. **Create database & configure backend:**
   ```bash
   createdb arobix_esign
   cd backend
   cp .env.example .env   # Already pre-configured in local dev
   npm install
   npx prisma generate
   npx prisma migrate dev
   node prisma/seed.js
   npm run dev            # Starts API on http://localhost:4000
   ```

2. **Start frontend:**
   ```bash
   cd frontend
   cp .env.example .env.local
   npm install
   npm run dev            # Starts Next.js on http://localhost:3001
   ```

3. **Run full automated verification:**
   ```bash
   cd backend && npm test
   cd ../frontend && npm run lint && npm run build && npm run test:e2e
   ```

---

## Quick Start (Docker Compose)

Includes **PostgreSQL 16**, **Redis 7**, **Mailpit** (web inbox at `http://localhost:8025`), **API (`:4000`)**, and **Web (`:3000`)**:

```bash
docker compose up --build
```

---

## Demo Walkthrough

1. Open `http://localhost:3001/register` and create an organization (auto-provisions `OWNER` + 14-day `TRIAL` subscription).
2. Go to **Templates** (`/templates`) → click **Use Template** on *Mutual Non-Disclosure Agreement (NDA)* → fill fields → **Generate Prepared Document**.
3. On `/documents/[id]`, compare **ORIGINAL** vs **PREPARED** SHA-256 hashes, add 1+ recipients (`Sequential` or `Parallel`), and click **Send Document**.
4. Copy the signing link printed in the backend terminal (`[DEV EMAIL ADAPTER]`) or Mailpit (`:8025`), open it in an **Incognito** window, verify link (and sandbox OTP if enabled), sign, and download both the **Completed PDF** and **Completion Certificate**.
5. Refresh `/documents/[id]` to inspect the **Hash Chain Verified** audit trail and certificate, check live KPIs on `/dashboard`, and test API keys/webhooks on `/settings/developers`.

---

## Documentation Index
* [API & Webhook Reference](docs/API_REFERENCE.md)
* [Deployment & CI/CD Notes](docs/DEPLOYMENT_AND_CICD.md)
* [QA & Security Review Summary](docs/QA_AND_SECURITY_REVIEW.md)

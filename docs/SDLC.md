# Software Development Life Cycle (SDLC) — Electronic Signature Platform MVP

**Client:** K9Arobix  
**Vendor / Engineering Team:** Arobix AI Pvt Ltd  
**Contract Reference:** SOW No. `000123` (v1.0.0)  
**Repository:** [https://github.com/omshinde04/electronic-signature](https://github.com/omshinde04/electronic-signature)

---

## 1. SDLC Methodology Chosen

For this delivery, the engineering team adopted a **Gated Iterative Agile SDLC** structured across **7 controlled phases** (mapped to **SOW Sections 5 & 6** milestones `M1`–`M5`).

### Why This Model Fits This Project
* **Zero-Defect Gates on Security & Legal Scope:** E-signature platforms handle legally sensitive agreements and strict compliance boundaries (CCA eSign licensing, TRAI DLT, multi-tenant isolation). Every architectural stage (Analysis → Research → Architecture → Schema → Module Build → QA/Deploy) required explicit sign-off before advancing.
* **Incremental Vertical Slices:** Instead of building disconnected UI screens first, Modules 1–9 delivered end-to-end testable backend + database + UI vertical slices, ensuring a working **Prepare → Sign → Certificate** flow early under aggressive timeline pressure.
* **Real-World Production Feedback Loops:** During cloud deployment, live infrastructure constraints (Render Free SMTP port blocking and Alpine container `argon2` native build failures) were caught, diagnosed via telemetry/logs, resolved through clean adapter/container updates, and re-verified through automated CI tests.

```mermaid
flowchart LR
  P1["1. Requirement Analysis (SOW 000123)"] --> P2["2. Technical Research & Feasibility"]
  P2 --> P3["3. Architecture & DB Schema"]
  P3 --> P4["4. Modular Build (Modules 1-9)"]
  P4 --> P5["5. QA, Security & E2E Testing"]
  P5 --> P6["6. CI/CD & Cloud Release"]
  P6 --> P7["7. Maintenance & Client Onboarding"]
  P5 -.->|Fix & Re-test| P4
  P6 -.->|Runtime Telemetry Feedback| P4
```

---

## 2. Phase-by-Phase Execution Breakdown

### Phase 1: Requirement Analysis & Scope Triage *(SOW §1, §2, §10)*
* **Inputs:** Original SOW PDF (`000123`), Client & Vendor responsibilities (§4), and Out-of-Scope boundaries (§10).
* **Activities:**
  * Extracted all **11 MVP modules** and mapped user journeys (`Owner`/`Admin`, `Viewer`, external `Recipient` magic-link signer, internal `Recipient`).
  * Classified every capability into **MVP Critical** (auth, PDF validation, sequential/parallel signing, signature capture, audit chain, completion certificate), **Important** (dashboard metrics, trial quota, developer API/webhooks), **Integration Dependent** (Aadhaar eSign ESP, TRAI DLT SMS, live payment capture), and **Out of Scope (§10)** (visual template builder, uploaded signature images, Zapier/CRM connectors, multi-ESP routing, native mobile/kiosk apps).
* **Exit Gate:** Ambiguities and external credential dependencies documented transparently prior to design.

### Phase 2: Technical Research & Feasibility Validation
* **Library & Runtime Evaluation:**
  * **`pdf-lib`:** Chosen for server-side AcroForm inspection/population, signature PNG embedding, and form flattening — validated against limitation that **dynamic XFA PDFs** and encrypted PDFs cannot be reliably flattened (`422` rejection enforced on upload).
  * **`pdfjs-dist` (`4.10.38`):** Evaluated for client-side canvas rendering with local `/public/pdf.worker.min.mjs` to avoid CDN breakage and `DOMMatrix` SSR crashes in Next.js (`ssr: false` dynamic import).
  * **`argon2` (Argon2id):** Selected over plain SHA/legacy hashes for password security (`memoryCost: 65536`, `timeCost: 3`).
* **External Provider Feasibility:**
  * Confirmed CCA eSign legally restricts ASP platforms from generating Aadhaar digital signatures or presenting drawn/typed signatures as Aadhaar eSign.
  * Confirmed Indian telecom rules require TRAI DLT entity/template registration before live OTP SMS delivery.
  * Discovered Render Free Web Services block outbound SMTP (`25`/`465`/`587`) and wipe ephemeral local storage on restart, driving clean S3 (`@aws-sdk/client-s3`) and HTTPS port-`443` email (`BrevoApiEmailAdapter`) adapters.

### Phase 3: System Architecture & Database Design *(SOW §3, §5)*
* **Architecture Choice:** **Modular Monolith** (`Express` routes → controllers → services → Prisma/PostgreSQL + isolated external adapters) over unnecessary microservices, guaranteeing ACID transactions (`SELECT ... FOR UPDATE`) across recipient state updates, PDF finalization, quota deduction, and audit logging.
* **Database Schema (`backend/prisma/schema.prisma`):**
  * Designed **20 models** and **13 enums** with strict multi-tenant `organizationId` foreign keys, unique constraints (`@unique` on `SigningToken.tokenHash`, `SignatureRecord.recipientId`, `CompletionCertificate.documentId`), and `onDelete: Restrict` on `AuditEvent` records.
  * Configured Neon's dual-URL best practice: pooled `DATABASE_URL` for Express runtime queries and `directUrl = env("DATABASE_URL_UNPOOLED")` for schema migrations.

### Phase 4: Controlled Iterative Development *(Modules 1–9)*
Each module followed a strict **Implement → Test → Approve → Document (`PROGRESS.md`)** cycle:
1. **Module 1:** Monorepo foundation, Zod env schema, Docker Compose, initial Prisma migration (`20261227121149_init`), idempotent `seed.js`.
2. **Module 2:** Registration, login, rotating refresh tokens (with reuse-family revocation), 4-role RBAC (`OWNER`, `ADMIN`, `VIEWER`, `RECIPIENT`), and tenant isolation.
3. **Module 3:** Private storage adapter (`local` + `S3PrivateStorageAdapter`), Multer memory upload, `%PDF-` magic-byte & XFA checks, pre-built AcroForm templates, PDF.js preview, and 60s HMAC signed download tokens.
4. **Module 4:** Sequential & Parallel signing state machine, single-use magic links, `arobix_signer` HTTP-only cookie, OTP challenge + 5-attempt lockout, `signature_pad` & typed signature flattening, decline & expiry.
5. **Module 5:** Append-only SHA-256 hash-chained `AuditEvent` ledger with canonical JSON hashing & metadata redaction, plus `pdf-lib` Completion Certificates.
6. **Module 6:** Database-backed Admin Dashboard, 14-day Trial & `10`-doc quota locking (`402`), raw-body Razorpay/Stripe webhook verification.
7. **Module 7:** Scoped SHA-256 API keys, `/api/v1/documents` with `Idempotency-Key`, AES-256-GCM encrypted webhook secrets, SSRF guard, BullMQ retry queue, and Razorpay-style AI Agent Integration Kit UI.
8. **Module 8:** CCA Aadhaar eSign adapter boundary (`pending_onboarding` / `sandbox`), `EsignTransaction` tracking, and raw-body callback HMAC verification.
9. **Module 9 & UI Polish:** Centralized CSS tokens (`globals.css`), fixed scroll shell (`DashboardShell.jsx`), responsive `<Select />` & mobile/tablet grids, security hardening, and evaluator landing page telemetry (`LiveBackendStatus.jsx`).

### Phase 5: Quality Assurance, Security Review & Verification
* **Backend Automated Suite (`backend/tests/`, Vitest + Supertest):** **9 suites / 23 tests** verifying health, RBAC/IDOR, PDF upload security, concurrency & OTP lockouts, audit chain tamper detection, billing quotas/webhooks, REST API v1 idempotency, SSRF/HMAC webhooks, eSign boundary, S3 storage key containment, Brevo HTTPS dispatch, and Redis rate limiting.
* **Frontend Verification (`frontend/`):** `next lint` (`0` warnings/errors), isolated `next build` (`12/12` routes), and **Playwright Chromium E2E** (`signing-flow.spec.js`) exercising real registration → template preparation → SMTP invite capture → canvas signing → completed PDF & certificate verification.
* **Live Production Smoke Verification:** Confirmed real Neon Postgres migration/seed, Supabase S3 object persistence, Brevo HTTPS transactional email delivery to external Gmail addresses, sequential `#1 → #2` handoff, and verified `11`-event hash chain + `CERT-20261227-035F88` live on Render.

### Phase 6: Release Engineering, CI/CD & Cloud Deployment
* **CI Pipeline (`.github/workflows/ci.yml`):** Automated Postgres 16 + Redis 7 service containers running migrations, seed, backend Vitest suite, frontend ESLint, and production Next.js build on every push/PR to `main`.
* **Container & Cloud Config (`backend/Dockerfile`, `render.yaml`):**
  * Switched backend container from Alpine to **`node:20-bookworm-slim`** (`openssl`, `ca-certificates`, `python3`, `make`, `g++`) so `argon2` compiles cleanly and `prisma` CLI matches `@prisma/client` for runtime `prisma migrate deploy && node prisma/seed.js`.
  * Enforced cross-origin HTTPS cookie flags (`COOKIE_SAMESITE=none`, `Secure`, `trust proxy = 1`) for Render cross-domain communication.

### Phase 7: Maintenance, Change Management & Onboarding Roadmap *(SOW §9 & §12)*
* **Bug-Fix Warranty & Change Requests:** Any scope outside SOW §2 (such as visual template designers or CRM connectors in §10) follows the formal written Change Request (CR) impact-assessment process defined in SOW §9.
* **Immediate Post-Demo Hygiene:** Rotate shared evaluation secrets (`BREVO_API_KEY`, Supabase `S3_ACCESS_KEY_ID`/`SECRET`, `WEBHOOK_ENCRYPTION_KEY`, `SMTP_PASS`) in Render before client handover.
* **Client Production Onboarding Path (Zero-Rewrite Adapter Swap):**
  1. **Aadhaar eSign:** Plug Client's licensed Protean/eMudhra `aspId`, `ESIGN_ESP_URL`, and X.509 certificates; set `ESIGN_DRIVER=protean|emudhra`.
  2. **SMS OTP:** Plug Client's TRAI DLT Entity/Template IDs and MSG91/Twilio credentials; set `SMS_DRIVER=msg91|twilio`.
  3. **Paid Billing:** Plug Client's live Razorpay or Stripe merchant & webhook secrets; set `BILLING_DRIVER=razorpay|stripe`.

---

## 3. SOW Milestone Alignment (`M1`–`M5`)

| SOW Milestone | Target Output | Actual Status |
| :--- | :--- | :--- |
| **M1 Kickoff & Onboarding** | Requirements, ambiguities, research & schema approved | **Completed** (Stages 1–4) |
| **M2 Core Platform & Signing** | 4 roles, PDF/templates, sequential/parallel signing, auth | **Completed & Tested** (Modules 1–4) |
| **M3 eSign, Audit & API** | eSign adapter boundary, hash-chained audit, certificate, REST v1 & webhooks | **Completed & Tested** (Modules 5, 7, 8) |
| **M4 Dashboard & Billing** | Real DB metrics, 14-day trial quota locking, billing webhooks | **Completed & Tested** (Module 6) |
| **M5 QA, Security & Launch** | CI/CD, security fixes, E2E suite, cloud deployment & handover docs | **Completed Live** (Module 9 + Cloud Rollout) |

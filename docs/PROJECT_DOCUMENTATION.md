# Electronic Signature Platform — MVP: Project & Architecture Documentation

**Client:** K9Arobix  
**Vendor / Engineering Team:** Arobix AI Pvt Ltd  
**Statement of Work:** SOW No. `000123` (v1.0.0)  
**Live Prototype:** [https://electronic-signature-1.onrender.com](https://electronic-signature-1.onrender.com)  
**Live Backend Health:** [https://electronic-signature-k16u.onrender.com/health](https://electronic-signature-k16u.onrender.com/health)  
**Repository:** [https://github.com/omshinde04/electronic-signature](https://github.com/omshinde04/electronic-signature)

---

## 1. Executive Summary & Business Objective

The **Electronic Signature Platform — MVP (Arobix Sign)** is a multi-tenant B2B SaaS platform built around the three core pillars defined in **SOW No. `000123`**:

1. **Prepare:** Upload unencrypted PDFs or instantiate pre-built fillable AcroForm PDF templates (`Mutual Non-Disclosure Agreement (NDA)` and `Employment Offer Letter`), keeping immutable originals alongside populated documents.
2. **Sign:** Orchestrate **Sequential** (`1 → 2 → 3`) and **Parallel** multi-recipient signing workflows authenticated via single-use email magic links, optional 6-digit SMS OTP challenges, or a CCA-compliant Aadhaar eSign adapter boundary, capturing drawn or typed signatures.
3. **Track & Integrate:** Maintain an append-only, SHA-256 hash-chained audit trail, issue verifiable PDF **Completion Certificates**, track real database-backed organization KPIs and trial quotas, and integrate with external CRM/ERP/HR systems via scoped REST API v1 keys and HMAC-signed BullMQ webhooks.

The entire codebase is written strictly in **pure JavaScript** (zero TypeScript `.ts`/`.tsx` files in application source), designed as a **Modular Monolith** to maximize reliability, ACID transaction safety, and delivery velocity under SOW constraints.

---

## 2. Live Cloud Architecture & Tech Stack

```mermaid
flowchart LR
  User["Admin / Viewer / Signer Browser"] -->|HTTPS + HTTP-Only Cookies| Web["Next.js 15 Frontend (Render Web)"]
  ExternalApp["External CRM / ERP / GaavConnect"] -->|Bearer esig_live_ Key| API["Express 4 Modular Monolith (Render Docker)"]
  Web -->|CORS + Credentials| API
  API -->|Prisma Client Pooled + Direct| Neon[("Neon PostgreSQL 16 (ap-southeast-1)")]
  API -->|BullMQ + Rate Limit| Redis[("Render Key Value / Redis")]
  API -->|Private PutObject / GetObject| S3[("Supabase S3 Private Bucket")]
  API -->|HTTPS API Port 443| Brevo["Brevo Transactional Email"]
  API -->|Signed POST + X-Webhook-Signature| ExternalApp
  API -.->|SOW Boundary 503 / Sandbox| ESP["CCA Licensed Aadhaar ESP / DLT SMS / Billing"]
```

| Layer | Technology & Purpose | Source / Host |
| :--- | :--- | :--- |
| **Frontend Web App** | Next.js 15 App Router (JavaScript), React 19, Tailwind CSS, centralized CSS design tokens (`globals.css`), React Hook Form + Zod, `pdfjs-dist` (`4.10.38`), `signature_pad` | `frontend/` (`electronic-signature-1.onrender.com`) |
| **Backend API & Workers** | Node.js 20, Express 4 Modular Monolith, Zod validation, `pdf-lib`, Argon2id, Helmet, CORS, BullMQ workers running in-process (`server.js`) | `backend/` (`electronic-signature-k16u.onrender.com`) |
| **Primary Database** | PostgreSQL 16 via Prisma ORM (`url` pooled + `directUrl` unpooled migrations) | **Neon Postgres** (`ap-southeast-1`) |
| **Cache & Async Queues** | Redis + BullMQ (`notifications`, `webhooks`, `maintenance` queues) & `rate-limit-redis` | **Render Key Value** (internal private URL) |
| **Private PDF Storage** | `@aws-sdk/client-s3` (`S3PrivateStorageAdapter`) with path containment + `LocalPrivateStorageAdapter` for local dev | **Supabase Storage** (`arobix-esign-private`, `eu-west-1`) |
| **Transactional Email** | `BrevoApiEmailAdapter` (HTTPS port `443` — required because Render Free blocks outbound SMTP `25`/`465`/`587`), plus `SmtpEmailAdapter` & `ConsoleEmailAdapter` | **Brevo Transactional Email API** |

---

## 3. Complete SOW Requirement Mapping & Current Status

### A. Implemented & Live End-to-End

| SOW Module | Status | Implemented Capabilities & Key Files |
| :--- | :--- | :--- |
| **1. Accounts, Orgs & 4 Roles** | **Live & Verified** | Multi-tenant organizations; `OWNER`, `ADMIN`, `VIEWER`, `RECIPIENT` roles enforced in middleware (`auth.js`, `orgRoutes.js`, `billingRoutes.js`); Argon2id hashing; 15m JWT access + rotating 7d SHA-256 refresh tokens with family reuse revocation (`authService.js`, `orgService.js`, `cookies.js`). |
| **2. PDF Uploads & Templates** | **Live & Verified** | 15 MB limit (`upload.js`), `%PDF-` magic-byte header verification, encrypted & dynamic XFA PDF rejection (`pdfService.js`), AcroForm extraction & population (`templateService.js`), immutable `ORIGINAL` → `PREPARED` → `COMPLETED` → `CERTIFICATE` files, 60s HMAC signed downloads (`storageAdapter.js`, `downloadRoutes.js`), PDF.js canvas viewer (`PdfCanvasViewer.jsx`). |
| **3. Sequential & Parallel Signing** | **Live & Verified** | PostgreSQL row-locked (`SELECT ... FOR UPDATE`) workflow engine (`workflowService.js`, `signingService.js`), sequential turn enforcement (`409 SEQUENTIAL_ORDER_LOCKED`), parallel independent signing, manual reminders, decline state transition, and BullMQ 60s expiry sweep. |
| **4. Drawn & Typed Signatures** | **Live & Verified** | `signature_pad` PNG capture & stylized typed signatures (`SignaturePadBox.jsx`) permanently stamped and flattened into the final `COMPLETED` PDF via `pdf-lib` (`finalizeSignedPdf`). |
| **5. Email Magic-Link & Auth** | **Live (Email) / Sandbox (OTP)** | 256-bit single-use SHA-256 hashed magic links (`GET` inspection + `POST` exchange into HTTP-only `arobix_signer` cookie) delivered via Brevo HTTPS API. See Section 4 below for SMS OTP cloud vs. local behavior. |
| **7. Audit Events & Certificate** | **Live & Verified** | Append-only `AuditEvent` ledger (`auditService.js`) with recursive canonical JSON serialization, sensitive key redaction, monotonic timestamps, and `prevEventHash → eventHash` chain verification; `pdf-lib` Completion Certificate (`certificateService.js`) recording `ORIGINAL`, `COMPLETED`, and `CERTIFICATE` SHA-256 digests. |
| **8. REST API v1 & Webhooks** | **Live & Verified** | Scoped SHA-256 API keys (`apiKeyService.js`), `/api/v1/documents` + `Idempotency-Key` (`v1Routes.js`), AES-256-GCM encrypted webhook secrets (`secretCipher.js`), SSRF guard blocking private/loopback/metadata hosts (`webhookService.js`), `X-Webhook-Signature` (`t=<unix>,v1=<hmac_sha256>`), BullMQ retries, and Razorpay-style AI Agent Prompt DX (`/settings/developers`). |
| **9. Basic Admin Dashboard** | **Live & Verified** | Real DB-backed KPIs (`Total Documents`, `Pending / In Progress`, `Completed`, `Recipients`), trial usage progress bar, recent agreements, and recent hash-chained audit events (`dashboardService.js`). |
| **10. Subscription Billing & Trial** | **Quota Live / Checkout Boundary** | Seeded `TRIAL` (14 days, `10` docs) & `PRO` plans; atomic `FOR UPDATE` quota enforcement returning `402 USAGE_LIMIT_REACHED` (`billingService.js`); raw-body Razorpay & Stripe webhook signature verifiers (`billingAdapter.js`). |
| **11. QA, Security & CI/CD** | **Complete & Verified** | 9 backend Vitest suites (`23/23` tests), Playwright Chromium E2E test (`frontend/e2e/signing-flow.spec.js`), GitHub Actions workflow (`.github/workflows/ci.yml`), Docker Compose (`docker-compose.yml`), Render & Neon integration. |

---

## 4. What Is Intentionally Pending (Client / Legal Dependencies per SOW §4, §10 & §11)

In strict compliance with **SOW Sections 4, 10, and 11**, the following external integrations are **not simulated or faked**. Clean adapter boundaries are implemented and awaiting Client onboarding/credentials:

| Feature | What Is Built vs. Stubbed in Code | Why Pending (Client / Legal Requirement) | How Evaluators Can Test Now |
| :--- | :--- | :--- | :--- |
| **Aadhaar eSign (CCA Model)** | **Built:** `EsignTransaction` DB tracking, `PENDING_PROVIDER` lock, raw-body `/api/webhooks/esign/callback` HMAC verifier, status readiness endpoint, and `503 ESIGN_PROVIDER_ONBOARDING_REQUIRED` boundary.<br>**Pending Code (`esignAdapter.js`):** Final Protean/eMudhra CCA XML-DSig request builder & ESP X.509 signature verification (`LicensedEspPlaceholderAdapter` throws `503`). | Under CCA guidelines, signing is executed only by a licensed ESP (Protean / eMudhra). Requires Client ASP agreement, `aspId`, X.509 certificate exchange, and static server IP whitelisting. Drawn/typed signatures are **never** misrepresented as Aadhaar eSign. | View `/settings/developers` readiness checklist; set `ESIGN_DRIVER=sandbox` locally or run `cd backend && npm test` (`esign_adapter.test.js`) to inspect CCA v2.1 initiation metadata and raw-body HMAC callback verification. |
| **SMS OTP Telecom Delivery** | **Built:** `OtpChallenge` table, 6-digit CSPRNG OTP + HMAC hashing, 10m expiry, `429` resend cooldown, 5-attempt lockout, timing-safe check, and BullMQ `SEND_OTP_SMS` job.<br>**Pending Code (`smsAdapter.js`):** Final outbound HTTP `fetch` transport in `Msg91SmsAdapter` & `TwilioSmsAdapter` (currently throws `503`/`501`). | Live Indian SMS delivery requires Client TRAI DLT Entity ID, approved Template ID, and paid MSG91 or Twilio credentials. In `NODE_ENV=production`, raw OTP codes are suppressed from logs, so `SMS_OTP` cannot complete on live Render without a gateway. | **Run locally (`NODE_ENV=development`):** Backend terminal prints `[DEV SANDBOX SMS OTP] Phone: ... \| Code: 123456`, letting evaluators complete full 6-digit OTP verification, resend cooldown, and 5-attempt lockout end-to-end (also verified in `signing_workflows.test.js`). |
| **Paid Subscription Checkout** | **Built:** Trial/Pro plans, 14-day Trial auto-provisioning, atomic `FOR UPDATE` quota lock (`402 USAGE_LIMIT_REACHED`), raw-body Razorpay & Stripe webhook HMAC verification, and idempotent `BillingInvoice` activation.<br>**Pending Code (`billingService.js`):** Final Razorpay/Stripe SDK Checkout Session creation inside `initiateProPlanCheckout` (`503 BILLING_PROVIDER_UNCONFIGURED` / `AWAITING_PROVIDER_SDK_SESSION`). | Real payment capture requires Client's live Razorpay or Stripe merchant KYC credentials (`RAZORPAY_KEY_ID`/`SECRET` or `STRIPE_SECRET_KEY`). | Trial expiry & `10`-document quota lock (`402 USAGE_LIMIT_REACHED`) work live on Render; Razorpay and Stripe raw-body webhook handlers are tested in `dashboard_billing.test.js`. |

### Explicit SOW §10 Out-of-Scope Exclusions
Per SOW Section 10, the MVP intentionally omits: visual drag-and-drop template designer, uploaded signature image files, Zapier/CRM/cloud-drive connectors, multi-ESP routing, native mobile/offline/kiosk apps, and EU/US-specific compliance modules.

---

## 5. End-to-End Signing & Audit Flow

```mermaid
sequenceDiagram
  participant Admin as Admin / Owner
  participant API as Express Backend + Prisma
  participant S3 as Private Object Storage (S3)
  participant Mail as Brevo HTTPS / BullMQ
  participant Signer as External Signer (Browser)

  Admin->>API: POST /api/templates/:id/prepare (or /api/documents/upload)
  API->>S3: Store ORIGINAL & PREPARED PDFs (SHA-256)
  API->>API: Append document.created / document.uploaded AuditEvent
  Admin->>API: PUT /recipients + POST /api/documents/:id/send
  API->>API: FOR UPDATE quota check + lock Document -> SENT
  API->>Mail: Queue SEND_SIGNING_INVITE (Order #1 only if SEQUENTIAL)
  Mail-->>Signer: Email containing single-use /sign/<rawToken>
  Signer->>API: POST /api/signing/links/:token/verify
  API-->>Signer: Issue HTTP-only arobix_signer cookie + Audit(authenticated, viewed)
  Signer->>API: POST /api/signing/session/sign (Drawn PNG / Typed)
  API->>API: SELECT ... FOR UPDATE serialize concurrent signers
  API->>S3: Flatten COMPLETED PDF + generate Completion Certificate PDF
  API->>API: Append recipient.signed, document.completed, certificate.generated
  API-->>Admin: Completed PDF + Certificate + Hash Chain Verified
```

---

## 6. Database Schema & Tenant Isolation (`backend/prisma/schema.prisma`)

* **20 Prisma Models & 13 Enums:** `User`, `Organization`, `Membership`, `RefreshToken`, `Template`, `Document`, `DocumentFile`, `Recipient`, `SigningToken`, `OtpChallenge`, `SignatureRecord`, `EsignTransaction`, `AuditEvent`, `CompletionCertificate`, `ApiKey`, `WebhookEndpoint`, `WebhookDelivery`, `SubscriptionPlan`, `OrganizationSubscription`, `BillingInvoice` — all tenant-scoped tables index and query strictly by `organizationId`.
* **4-Role RBAC Matrix (`OrgRole`):**

| Capability | `OWNER` | `ADMIN` | `VIEWER` | `RECIPIENT` |
| :--- | :---: | :---: | :---: | :---: |
| View Dashboard Metrics & Activity | Yes | Yes | Yes | Scoped Notice (`403` org stats) |
| Upload PDFs, Populate Templates, Configure & Send Workflows | Yes | Yes | No (`403`) | No (`403`) |
| Preview / Download Documents & Certificates (`60s` HMAC links) | Yes | Yes | Yes | Assigned `/sign/[token]` only |
| View Organization Member List | Yes | Yes | Yes | No (`403`) |
| Manage `ADMIN` / `VIEWER` / `RECIPIENT` Members | Yes | Yes | No (`403`) | No (`403`) |
| Manage `OWNER` Members & Trigger Billing Checkout | Yes | No (`403`) | No (`403`) | No (`403`) |
| Manage API Keys, Webhook Endpoints & Delivery Retries | Yes | Yes | No (`403`) | No (`403`) |

---

## 7. Key Engineering Decisions & Trade-Offs

1. **Modular Monolith over Microservices:** Keeps PDF finalization, recipient state transitions, quota consumption, and hash-chained audit logging inside single PostgreSQL ACID transactions (`SELECT ... FOR UPDATE`), avoiding distributed sagas within a 24-hour MVP timeline.
2. **Immutable Multi-Stage PDF Artifacts:** Preserves `ORIGINAL`, `PREPARED`, `COMPLETED`, and `CERTIFICATE` as separate private objects with independent SHA-256 hashes rather than overwriting in place.
3. **Cross-Origin Production Cookies + SSR Safety:** `env.js` derives `cookieSameSite` (`none` on HTTPS production origins, `lax` on local HTTP) and Express sets `trust proxy = 1`, ensuring HTTP-only cookies work across separate frontend/backend Render origins without touching `localStorage`.
4. **HTTPS Email Transport (`BrevoApiEmailAdapter`) alongside SMTP:** Render Free Web Services block outbound SMTP ports `25`/`465`/`587`. Adding an HTTPS port-`443` adapter (`EMAIL_DRIVER=brevo`) enables real transactional emails on free-tier hosting while keeping `SmtpEmailAdapter` for standard SMTP/Mailpit environments.
5. **Dual Pooled/Direct Neon URLs:** Uses `DATABASE_URL` (`-pooler`) for persistent Express runtime queries and `DATABASE_URL_UNPOOLED` (`directUrl`) for `prisma migrate deploy`.

---

## 8. Verification & Related Documentation

* **Automated Backend Suite (`cd backend && npm test`):** **9 files, 23 tests passed** (health, 4-role RBAC & IDOR, PDF magic-byte/XFA/AcroForm validation, sequential/parallel signing & OTP lockout, audit hash-chain tamper detection & completion certificates, trial quota enforcement & Razorpay/Stripe webhooks, REST API v1 idempotency & SSRF/HMAC webhooks, eSign adapter boundary, S3 adapter path safety, Brevo HTTPS email adapter, Redis rate limiting).
* **Frontend Checks (`cd frontend`):** `npm run lint` (`0` warnings/errors), `npm run build` (`12/12` routes), and `npm run test:e2e` (Chromium Playwright full signing flow passed).
* **Related Docs:**
  * [REST API & Webhook Reference](API_REFERENCE.md)
  * [Deployment & CI/CD Notes](DEPLOYMENT_AND_CICD.md)
  * [QA & Security Review Summary](QA_AND_SECURITY_REVIEW.md)

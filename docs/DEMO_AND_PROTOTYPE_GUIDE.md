# Live Prototype & Interview Demo Guide

**Client:** K9Arobix | **Vendor:** Arobix AI Pvt Ltd | **SOW:** `000123` (v1.0.0)  
**Live Web Prototype:** [https://electronic-signature-1.onrender.com](https://electronic-signature-1.onrender.com)  
**Live Backend `/health`:** [https://electronic-signature-k16u.onrender.com/health](https://electronic-signature-k16u.onrender.com/health)  
**GitHub Repository:** [https://github.com/omshinde04/electronic-signature](https://github.com/omshinde04/electronic-signature)

---

## 1. Pre-Interview 60-Second Warmup

Render Free Web Services sleep after ~15 minutes of inactivity. **1–2 minutes before your interview**, open both links in Chrome so both containers are warm and responsive:
1. [`https://electronic-signature-k16u.onrender.com/health`](https://electronic-signature-k16u.onrender.com/health) → verify `HTTP 200`, `"database": "ok"`, `"redis": "ok"`, `"storage": "s3"`, `"email": "brevo"`.
2. [`https://electronic-signature-1.onrender.com`](https://electronic-signature-1.onrender.com) → verify the **Live Environment Telemetry** pill turns green (`API Online`).

*(Keep one normal Chrome window for `OWNER` and one **Incognito window** ready for signers / `VIEWER` / `RECIPIENT` tests.)*

---

## 2. 5-Minute Live Interview Demo Script

### Minute 0:00–0:45 — Architecture Honesty & Org Provisioning
* **Show Landing Page (`/`):** Point out the **Live vs. External Credential Boundaries** cards and the **4-Step Evaluator Guide** — demonstrating immediate clarity on what is live vs. legally gated (`Aadhaar eSign`, `TRAI DLT SMS`, `Paid Checkout`).
* **Register Workspace (`/register`):** Create a new organization → automatically creates an `OWNER` account with HTTP-only `SameSite=None; Secure` cookies and provisions a **14-Day Free Trial (10 documents)** in Neon Postgres.

### Minute 0:45–1:45 — Template Preparation & Immutable SHA-256 Pipeline
* Open **Templates** → click **Use Template** on **Mutual Non-Disclosure Agreement (NDA)** → fill in party names, date, and jurisdiction → click **Generate Prepared Document**.
* **Point out on `/documents/[id]`:**
  * **ORIGINAL** and **PREPARED** have distinct **SHA-256 digests** stored privately in Supabase S3 (`arobix-esign-private`).
  * PDF renders via client-side **PDF.js** canvas without exposing any public bucket URL.

### Minute 1:45–3:00 — Sequential Workflow & Real Email Delivery
* In **Signing Workflow**, keep **Sequential (`1 → 2 → 3`)** and **Email Magic Link** *(important: choose `Email Magic Link` on live cloud so real Brevo email delivery completes without hitting production OTP suppression)*.
* Add **#1 Signer** (Order `1`, real accessible Gmail) and **#2 Signer** (Order `2`, second email) → click **Send Document**.
* Show **#1 is `SENT`** while **#2 stays `PENDING`** (backend blocks out-of-order signing via `SELECT ... FOR UPDATE` and `currentSigningOrder`).
* Open **#1's Gmail** → open `/sign/[token]` → draw signature on canvas → submit.
* Refresh **Document Workspace** → **#1 is `SIGNED`**, **#2 automatically became `SENT`**, and #2's email just arrived. Open #2's link and sign!

### Minute 3:00–4:00 — Flattened PDF, Completion Certificate & Audit Trail
* Refresh `/documents/[id]` → status is **`COMPLETED`**.
* Click **Download COMPLETED** (both signatures permanently flattened into the PDF) and **Download Certificate PDF** (`CERT-...` showing `ORIGINAL`, `COMPLETED`, and `CERTIFICATE` SHA-256 hashes + `Provider Validated: No (Drawn/Typed Electronic)`).
* Expand **Append-Only Audit Trail** → highlight **`Hash Chain Verified`** linking every lifecycle event (`prevEventHash → eventHash`).

### Minute 4:00–5:00 — Developer API, Webhooks & Security Proof
* Open **API & Webhooks (`/settings/developers`)**:
  * Generate a scoped `esig_live_...` API key → show the 1-click **AI Agent Prompt**, **Webhook HMAC Verifier**, and live **`curl`** query against `https://electronic-signature-k16u.onrender.com/api/v1/documents`.
  * Register a **`https://webhook.site/...`** URL to show **`DELIVERED • HTTP 200`** with `X-Webhook-Signature` (`t=...,v1=...`), and demonstrate SSRF blocking (`http://127.0.0.1:4000/hook` rejected with `422`).
* **30-Second Security Bonus (Optional):**
  * Upload a renamed `.txt` file as `fake.pdf` on `/documents` → rejected with **`422 INVALID_PDF_MAGIC`** (`%PDF-` magic-byte check).
  * Log in as a `VIEWER` or `RECIPIENT` in Incognito → `Upload PDF` / `API Keys` hidden & blocked with **`403`** on the backend.

---

## 3. Testing Local-Only Sandbox Features (`SMS OTP` & `Aadhaar eSign Callback`)

In `NODE_ENV=production` on Render, raw 6-digit OTPs are intentionally **never** printed to cloud logs. To test **SMS OTP**, **Aadhaar eSign Sandbox Callbacks**, and **Billing Webhooks** locally:

```bash
# Terminal 1 — Start local backend (NODE_ENV=development prints OTPs & console links)
cd backend
npm run dev

# Terminal 2 — Run full 23-test backend integration & security suite
cd backend
npm test

# Terminal 3 — Run Playwright Chromium E2E test
cd frontend
npm run test:e2e
```
* When running locally with `SMS_DRIVER=sandbox` and `NODE_ENV=development`, requesting an OTP prints `[DEV SANDBOX SMS OTP] Phone: ... | Code: 123456` in Terminal 1 so you can test the 6-digit code and 5-attempt lockout end-to-end.

---

## 4. Likely Interview Questions & Crisp Answers

1. **Why did you choose a Modular Monolith instead of Microservices?**  
   Signing transitions, PostgreSQL `FOR UPDATE` row locks, quota checks, PDF flattening, and hash-chained audit inserts must succeed atomically in one transaction. A modular monolith (routes → controllers → services → Prisma + isolated external adapters) gives clean separation of concerns without distributed saga complexity in an MVP timeline, while still running BullMQ async workers (`notifications`, `webhooks`, `maintenance`).

2. **Why aren't JWTs stored in `localStorage`?**  
   Any XSS script can read `localStorage`. Access tokens (`15m`), rotating refresh tokens (`7d` SHA-256 hashed in DB with family reuse revocation), and recipient signing sessions (`arobix_signer`) live strictly in **HTTP-only, SameSite, Secure cookies**.

3. **How do you guarantee a PDF cannot be tampered with after signing?**  
   We never mutate `ORIGINAL`. Each stage (`ORIGINAL`, `PREPARED`, `COMPLETED`, `CERTIFICATE`) stores a separate private S3 object with its SHA-256 digest recorded in `DocumentFile`, `CompletionCertificate`, and hash-chained `AuditEvent` records (`prevEventHash → eventHash`). Any database modification breaks chain verification.

4. **How do you prevent race conditions when two signers sign at once?**  
   `submitSignerSignature` opens a Prisma transaction and locks the document row via `SELECT id FROM "Document" WHERE id = ... FOR UPDATE`, serializing concurrent signers so sequential turn enforcement and finalization run cleanly once.

5. **How did you detect a fake PDF like a renamed `.txt` file?**  
   Three-layer defense: Multer enforces size (`15 MB`) and MIME/extension, `validateAndParsePdf` inspects the first 1024 bytes for `%PDF-` magic bytes (`422 INVALID_PDF_MAGIC`), and `pdf-lib` parses the object tree while rejecting encrypted (`422`) and dynamic XFA (`422`) PDFs.

6. **Why does Aadhaar eSign return `503` instead of letting users sign with a canvas drawing?**  
   Per SOW §10 and CCA regulations, an ASP platform cannot issue Aadhaar digital signatures or disguise drawn/typed images as Aadhaar eSign. The `esignAdapter` cleanly enforces `503 ESIGN_PROVIDER_ONBOARDING_REQUIRED` until the Client provides licensed ESP (`Protean` / `eMudhra`) credentials and X.509 certificates.

7. **What real cloud deployment challenges did you solve on Render?**  
   Three real issues encountered and solved during live deployment:
   * Switched Dockerfile from `node:20-alpine` to `node:20-bookworm-slim` + build tools so `argon2` compiles cleanly and `prisma` CLI matches runtime migrations.
   * Switched private storage from local ephemeral disk to `@aws-sdk/client-s3` backed by **Supabase Storage** (`S3_FORCE_PATH_STYLE=true`) plus auto-seeding templates into S3 during startup.
   * Built `BrevoApiEmailAdapter` over **HTTPS port `443`** after observing outbound SMTP timeouts on Render Free (`Connection timeout`), alongside `COOKIE_SAMESITE=none` + `trust proxy = 1` for cross-origin cookies.

---

## 5. Post-Interview Security Reminder
Rotate/revoke temporary demo credentials configured during evaluation (`BREVO_API_KEY`, Supabase `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`, `SMTP_PASS`, and `WEBHOOK_ENCRYPTION_KEY`) in Render Environment Variables once evaluation concludes.

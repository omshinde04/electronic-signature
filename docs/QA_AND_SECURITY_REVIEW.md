# QA & Security Review Summary

**Platform:** Electronic Signature Platform — MVP (K9Arobix / Arobix AI Pvt Ltd)
**Scope:** SOW `000123` Section 3 & Pre-Launch Security Review

---

## 1. Security Controls Verified

| Security Domain | Implemented Control |
| :--- | :--- |
| **Password & Session Auth** | Argon2id hashing (`memoryCost: 65536`, `timeCost: 3`); short-lived 15m JWT access + rotating 7d SHA-256 hashed refresh tokens stored in **HTTP-only, `SameSite=Lax`, `Secure` (prod)** cookies. Zero `localStorage` tokens. Refresh token reuse revokes the entire token family. |
| **RBAC & Tenant Isolation** | Backend `requireAuth` + `requireRole` enforcing `OWNER`, `ADMIN`, `VIEWER`, and `RECIPIENT` across every endpoint. Every query/mutation derives `organizationId` from verified session/API key and filters strictly by `{ id, organizationId }` (anti-IDOR). |
| **PDF Upload Validation** | Memory-buffered Multer (`15 MB` cap), `%PDF-` magic-byte verification, encrypted PDF rejection (`422`), and dynamic XFA rejection (`422`). |
| **Private Document Storage** | Stored outside public webroot with path-traversal containment checks (`resolveSafeLocalPath`). Served only via authorized streams or 60-second timing-safe HMAC download tokens (`Cache-Control: private, no-store`). |
| **Magic Links & SMS OTP** | 256-bit CSPRNG signing tokens stored as SHA-256 hashes; scanner-safe `GET` inspection + single-use `POST` exchange into scoped HTTP-only `arobix_signer` cookie. 6-digit OTPs HMAC-hashed, 10m TTL, max 5 attempts lockout, and Redis rate limiting. |
| **Workflow Concurrency** | PostgreSQL `SELECT ... FOR UPDATE` row locking prevents out-of-order sequential signing, duplicate signing (`@unique recipientId`), and quota race conditions. |
| **API Keys & Webhooks** | API keys stored as SHA-256 hashes (shown once); outbound webhook secrets encrypted at rest with AES-256-GCM; SSRF guard blocks metadata/private/loopback targets in production; `X-Webhook-Signature` HMAC-SHA256; inbound billing/eSign webhooks verified via `express.raw()` prior to JSON parsing. |
| **Audit Integrity** | Append-only `AuditEvent` ledger (`onDelete: Restrict`), sensitive metadata key stripping, recursive canonical JSON hashing, monotonic timestamps, and `prevEventHash → eventHash` chain verification. |
| **Rate Limiting & Headers** | Helmet security headers, strict CORS allowlist, Redis-backed rate limiters on auth, magic links, OTPs, and `/api/v1`, plus structured log redaction. |

---

## 2. Production Readiness Checklist

* [x] All 11 SOW MVP modules implemented cleanly in pure JavaScript (no `.ts`/`.tsx`).
* [x] Integration tests covering health, RBAC, IDOR, PDF validation/flattening, sequential/parallel signing, OTP lockout, audit hash-chain tampering, trial quotas, API v1 idempotency, SSRF/HMAC webhooks, eSign boundary, and rate limiting.
* [x] Full browser Playwright E2E test covering Org registration → Template preparation → Send → SMTP magic link → Sign → Completed PDF & Certificate verification.
* [ ] Client supplies production credentials for licensed CCA Aadhaar eSign ESP, TRAI DLT SMS gateway, production SMTP, S3 private bucket, and Razorpay/Stripe merchant keys before production go-live.

# REST API & Webhook Reference

Base URL (local): `http://localhost:4000`

---

## 1. Programmatic REST API v1 (`/api/v1`)

Authenticate requests using an organization API key generated in `/settings/developers`:

```http
Authorization: Bearer esig_live_<prefix>_<secret>
```

### Scopes
* `documents:read` — List documents, inspect metadata/status, download files, read audit trails.
* `documents:write` — Create documents from templates, configure workflows, send documents.
* `webhooks:manage` — Reserved for programmatic webhook administration.

### Endpoints

#### `GET /api/v1/documents`
* **Scope:** `documents:read`
* **Query Params:** `status` (`DRAFT | SENT | IN_PROGRESS | PENDING_PROVIDER | COMPLETED | DECLINED | EXPIRED`)
* **Response (`200`):** `{ "success": true, "data": [ ...documents ] }`

#### `POST /api/v1/documents`
* **Scope:** `documents:write`
* **Headers:** Optional `Idempotency-Key: <unique-string>` (replaying the same key returns `200` with `"idempotentReplay": true` and the original document).
* **Body:**
  ```json
  {
    "templateId": "uuid",
    "title": "Vendor NDA",
    "message": "Please sign",
    "fieldValues": {
      "disclosing_party": "K9Arobix",
      "receiving_party": "Partner LLP"
    },
    "signingMode": "SEQUENTIAL",
    "recipients": [
      {
        "name": "Signer One",
        "email": "signer1@example.com",
        "signingOrder": 1,
        "authMethod": "MAGIC_LINK",
        "signatureMethod": "DRAWN"
      }
    ],
    "sendImmediately": true,
    "expiresInHours": 168
  }
  ```
* **Response (`201`):** Created document (`402` if trial expired or monthly quota exceeded).

#### `GET /api/v1/documents/:documentId`
* **Scope:** `documents:read`
* **Response (`200`):** Document metadata, file digests, recipients, and completion certificate summary (`404` across tenants).

#### `POST /api/v1/documents/:documentId/send`
* **Scope:** `documents:write`
* **Body:** `{ "expiresInHours": 168 }`
* **Response (`200`):** Transitions `DRAFT` → `SENT`, consumes 1 quota unit, dispatches signing invitations.

#### `GET /api/v1/documents/:documentId/files/:fileType`
* **Scope:** `documents:read`
* **Path Params:** `fileType` in `ORIGINAL | PREPARED | COMPLETED | CERTIFICATE`
* **Response (`200`):** `application/pdf` binary stream (`Cache-Control: private, no-store`).

#### `GET /api/v1/documents/:documentId/audit`
* **Scope:** `documents:read`
* **Response (`200`):** `{ "integrity": { "valid": true, "checkedCount": 8, "brokenEventId": null }, "certificate": { ... }, "events": [ ... ] }`

---

## 2. Outbound Webhooks

### Subscribed Events
* `document.created`
* `document.sent`
* `document.viewed`
* `recipient.signed`
* `recipient.declined`
* `document.completed`
* `document.expired`

### Headers & HMAC-SHA256 Verification
Every webhook `POST` includes:
* `X-Webhook-Event`: Event name (e.g. `document.completed`)
* `X-Webhook-Delivery`: Unique idempotent event ID (`evt_...`)
* `X-Webhook-Signature`: `t=<unix_timestamp>,v1=<hex_hmac_sha256>`

Verify the signature against the **unparsed raw request body**:

```javascript
const crypto = require('crypto');

function verifyWebhook(rawBodyString, header, signingSecret) {
  const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=')));
  const expected = crypto
    .createHmac('sha256', signingSecret)
    .update(`${parts.t}.${rawBodyString}`)
    .digest('hex');

  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
}
```

---

## 3. Core Platform & Signer Endpoints Summary

* **Auth & Orgs:** `/api/auth/{register,login,refresh,logout,me,switch-org}`, `/api/org`, `/api/org/members`
* **Templates & Docs:** `/api/templates`, `/api/documents/{upload,from-template,:id,:id/files/:type,:id/recipients,:id/send,:id/audit}`
* **Signer Portal:** `/api/signing/links/:token`, `/api/signing/links/:token/verify`, `/api/signing/session/{,pdf,certificate,otp/request,otp/verify,sign,decline,esign/initiate}`
* **Dashboard & Billing:** `/api/dashboard`, `/api/billing`, `/api/webhooks/billing/{razorpay,stripe}`
* **Developers & eSign:** `/api/developers/{keys,webhooks,webhooks/deliveries}`, `/api/esign/status`, `/api/webhooks/esign/callback`

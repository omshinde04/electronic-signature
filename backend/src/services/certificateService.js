import crypto from 'node:crypto';
import { AuditActorType, DocumentFileType } from '@prisma/client';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { storageAdapter } from '../adapters/storageAdapter.js';
import { appendAuditEvent } from './auditService.js';

function formatUtc(dateVal) {
  if (!dateVal) return 'N/A';
  return `${new Date(dateVal).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function formatSignatureLabel(method) {
  if (method === 'AADHAAR_ESIGN') return 'Aadhaar eSign (Licensed ESP)';
  if (method === 'TYPED') return 'Electronic Signature (Typed)';
  return 'Electronic Signature (Drawn)';
}

/**
 * Generates and stores a standalone Completion Certificate PDF and CompletionCertificate record.
 * Must be called inside the completion transaction after COMPLETED PDF is created.
 */
export async function generateCompletionCertificate(
  tx,
  { organizationId, documentId, providerValidated = false }
) {
  const doc = await tx.document.findFirst({
    where: { id: documentId, organizationId },
    include: {
      organization: { select: { name: true } },
      files: true,
      recipients: {
        include: { signatureRecord: true },
        orderBy: { signingOrder: 'asc' },
      },
      auditEvents: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });

  if (!doc) {
    throw new Error(`Document ${documentId} not found for certificate generation`);
  }

  const originalFile = doc.files.find((f) => f.fileType === DocumentFileType.ORIGINAL);
  const preparedFile = doc.files.find((f) => f.fileType === DocumentFileType.PREPARED);
  const completedFile = doc.files.find((f) => f.fileType === DocumentFileType.COMPLETED);

  const originalSha = originalFile?.sha256Hash || 'N/A';
  const completedSha = completedFile?.sha256Hash || 'N/A';

  const issuedAt = new Date();
  const datePart = issuedAt.toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  const certificateNumber = `CERT-${datePart}-${randPart}`;

  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  let page = pdfDoc.addPage([595.28, 841.89]);
  let y = 785;

  const ensureSpace = (needed = 40) => {
    if (y - needed < 50) {
      page = pdfDoc.addPage([595.28, 841.89]);
      y = 795;
    }
  };

  // Header Banner
  page.drawRectangle({
    x: 36,
    y: 772,
    width: 523,
    height: 44,
    color: rgb(0.08, 0.14, 0.28),
  });
  page.drawText('COMPLETION CERTIFICATE', {
    x: 50,
    y: 794,
    size: 14,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(`Certificate No: ${certificateNumber}  |  Issued: ${formatUtc(issuedAt)}`, {
    x: 50,
    y: 779,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.82, 0.88, 0.96),
  });

  y = 746;

  // Document Summary
  page.drawText('1. Document & Organization Details', {
    x: 36,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.1, 0.15, 0.25),
  });
  y -= 18;

  const summaryRows = [
    ['Organization', doc.organization.name],
    ['Document Title', doc.title],
    ['Document ID', doc.id],
    ['Workflow Mode', `${doc.signingMode}  |  Status: ${doc.status}`],
    ['Sent At', formatUtc(doc.sentAt)],
    ['Completed At', formatUtc(doc.completedAt || issuedAt)],
  ];

  for (const [label, value] of summaryRows) {
    ensureSpace(16);
    page.drawText(`${label}:`, { x: 40, y, size: 9, font: fontBold, color: rgb(0.3, 0.35, 0.43) });
    page.drawText(String(value).slice(0, 82), {
      x: 155,
      y,
      size: 9,
      font: fontRegular,
      color: rgb(0.1, 0.12, 0.18),
    });
    y -= 15;
  }

  y -= 10;
  ensureSpace(70);
  page.drawText('2. Document Cryptographic Integrity Evidence (SHA-256)', {
    x: 36,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.1, 0.15, 0.25),
  });
  y -= 18;

  const hashRows = [
    ['ORIGINAL PDF', originalSha],
    ...(preparedFile ? [['PREPARED PDF', preparedFile.sha256Hash]] : []),
    ['COMPLETED PDF', completedSha],
  ];

  for (const [label, hash] of hashRows) {
    ensureSpace(18);
    page.drawText(`${label}:`, { x: 40, y, size: 8.5, font: fontBold, color: rgb(0.3, 0.35, 0.43) });
    page.drawText(hash, { x: 140, y, size: 7.5, font: fontMono, color: rgb(0.12, 0.15, 0.2) });
    y -= 15;
  }

  y -= 12;
  ensureSpace(60);
  page.drawText('3. Recorded Signer Verification & Signatures', {
    x: 36,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.1, 0.15, 0.25),
  });
  y -= 18;

  for (const r of doc.recipients) {
    ensureSpace(68);
    const sig = r.signatureRecord;
    page.drawRectangle({
      x: 38,
      y: y - 48,
      width: 519,
      height: 58,
      borderWidth: 0.75,
      borderColor: rgb(0.82, 0.86, 0.91),
      color: rgb(0.98, 0.99, 1),
    });

    page.drawText(`#${r.signingOrder} ${r.name} <${r.email}> (${r.roleLabel})`, {
      x: 46,
      y: y - 4,
      size: 9.5,
      font: fontBold,
      color: rgb(0.1, 0.15, 0.25),
    });
    page.drawText(
      `Auth: ${r.authMethod}  |  Method: ${formatSignatureLabel(sig?.method || r.signatureMethod)}`,
      { x: 46, y: y - 18, size: 8.5, font: fontRegular, color: rgb(0.25, 0.3, 0.38) }
    );
    page.drawText(
      `Signed: ${formatUtc(sig?.signedAt || r.signedAt)}  |  IP: ${sig?.ipAddress || 'N/A'}`,
      { x: 46, y: y - 31, size: 8, font: fontRegular, color: rgb(0.35, 0.4, 0.48) }
    );
    page.drawText(`Sig SHA-256: ${sig?.signatureSha256 || 'N/A'}`, {
      x: 46,
      y: y - 43,
      size: 7,
      font: fontMono,
      color: rgb(0.35, 0.4, 0.48),
    });
    y -= 66;
  }

  y -= 8;
  ensureSpace(60);
  page.drawText('4. Chronological Audit Trail (Hash-Chained)', {
    x: 36,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.1, 0.15, 0.25),
  });
  y -= 16;

  for (const ev of doc.auditEvents) {
    ensureSpace(24);
    const line = `${formatUtc(ev.createdAt)} | ${ev.eventType} | ${ev.actorLabel || ev.actorType} | hash:${ev.eventHash.slice(0, 14)}...`;
    page.drawText(line.slice(0, 108), {
      x: 40,
      y,
      size: 7.5,
      font: fontMono,
      color: rgb(0.2, 0.24, 0.31),
    });
    y -= 13;
  }

  y -= 12;
  ensureSpace(40);
  page.drawText(
    'Verification Statement: This certificate accurately reflects recorded platform events, authentication checks, and SHA-256 document digests. Drawn/typed electronic signatures are distinct from licensed CCA Aadhaar eSign certificates.',
    {
      x: 36,
      y,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.4, 0.45, 0.52),
      maxWidth: 523,
      lineHeight: 11,
    }
  );

  const bytes = await pdfDoc.save();
  const buffer = Buffer.from(bytes);
  const certificateKey = `docs/${organizationId}/${documentId}/certificate.pdf`;
  const storedCert = await storageAdapter.putObject({
    key: certificateKey,
    buffer,
    contentType: 'application/pdf',
  });

  await tx.documentFile.create({
    data: {
      organizationId,
      documentId,
      fileType: DocumentFileType.CERTIFICATE,
      fileName: `${doc.title.replace(/[^a-zA-Z0-9._-]+/g, '_')}-certificate.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: storedCert.sizeBytes,
      storageKey: storedCert.storageKey,
      sha256Hash: storedCert.sha256Hash,
    },
  });

  const certificate = await tx.completionCertificate.create({
    data: {
      organizationId,
      documentId,
      certificateNumber,
      originalDocSha256: originalSha,
      completedDocSha256: completedSha,
      certificatePdfSha256: storedCert.sha256Hash,
      providerValidated,
      issuedAt,
    },
  });

  await appendAuditEvent(tx, {
    organizationId,
    documentId,
    actorType: AuditActorType.SYSTEM,
    actorLabel: 'CompletionCertificateEngine',
    eventType: 'certificate.generated',
    documentSha256: storedCert.sha256Hash,
    metadataJson: {
      certificateNumber,
      originalDocSha256: originalSha,
      completedDocSha256: completedSha,
    },
  });

  return { certificate, certificateKey };
}

import crypto from 'node:crypto';
import {
  PDFDocument,
  PDFDict,
  PDFName,
  PDFTextField,
  PDFCheckBox,
  PDFDropdown,
  PDFRadioGroup,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import { AppError } from '../utils/appError.js';

export const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

/**
 * Validates that a buffer is a well-formed, unencrypted, non-XFA PDF within size limits.
 */
export async function validateAndParsePdf(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'Uploaded PDF file is empty', 'EMPTY_FILE');
  }

  if (buffer.length > MAX_PDF_BYTES) {
    throw new AppError(413, 'PDF exceeds maximum allowed size of 15 MB', 'FILE_TOO_LARGE');
  }

  const headerSlice = buffer.subarray(0, 1024).toString('latin1');
  if (!headerSlice.includes('%PDF-')) {
    throw new AppError(422, 'File does not contain a valid PDF header (%PDF-)', 'INVALID_PDF_MAGIC');
  }

  let pdfDoc;
  try {
    pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: false });
  } catch (err) {
    const message = String(err?.message || '').toLowerCase();
    if (message.includes('encrypted') || message.includes('password')) {
      throw new AppError(
        422,
        'Password-protected or encrypted PDFs are not supported',
        'PDF_ENCRYPTED'
      );
    }
    throw new AppError(422, 'Corrupted or unreadable PDF document', 'INVALID_PDF');
  }

  if (pdfDoc.getPageCount() < 1) {
    throw new AppError(422, 'PDF must contain at least one page', 'EMPTY_PDF_PAGES');
  }

  const acroFormDict = pdfDoc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (acroFormDict && acroFormDict.has(PDFName.of('XFA'))) {
    throw new AppError(
      422,
      'Dynamic XFA PDF forms are not supported. Please provide a standard AcroForm PDF.',
      'UNSUPPORTED_XFA_PDF'
    );
  }

  return pdfDoc;
}

/**
 * Extracts supported AcroForm fields (text, checkbox, dropdown, radio) and widget bounds.
 */
export function extractAcroFormSchema(pdfDoc) {
  const form = pdfDoc.getForm();
  const fields = form.getFields();
  const pages = pdfDoc.getPages();

  return fields.map((field) => {
    const name = field.getName();
    let type = 'text';
    if (field instanceof PDFCheckBox) type = 'checkbox';
    else if (field instanceof PDFDropdown) type = 'dropdown';
    else if (field instanceof PDFRadioGroup) type = 'radio';
    else if (name.toLowerCase().includes('signature')) type = 'signature';

    const widgets = field.acroField.getWidgets();
    let rect = null;
    let pageNumber = 1;

    if (widgets.length > 0) {
      const widget = widgets[0];
      rect = widget.getRectangle();
      const pageRef = widget.P();
      if (pageRef) {
        const idx = pages.findIndex((p) => p.ref === pageRef);
        if (idx >= 0) pageNumber = idx + 1;
      }
    }

    return {
      name,
      label: name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      type,
      required: type !== 'checkbox',
      page: pageNumber,
      ...(rect ? { rect } : {}),
    };
  });
}

/**
 * Populates supported fillable AcroForm fields in a template PDF without flattening signature slots.
 */
export async function populateTemplatePdf(templateBuffer, fieldValues = {}) {
  const pdfDoc = await validateAndParsePdf(templateBuffer);
  const form = pdfDoc.getForm();

  for (const field of form.getFields()) {
    const name = field.getName();
    if (!(name in fieldValues)) continue;

    const rawValue = fieldValues[name];
    if (rawValue === undefined || rawValue === null) continue;

    if (field instanceof PDFTextField) {
      field.setText(String(rawValue));
    } else if (field instanceof PDFCheckBox) {
      if (rawValue === true || rawValue === 'true' || rawValue === 'on') {
        field.check();
      } else {
        field.uncheck();
      }
    } else if (field instanceof PDFDropdown || field instanceof PDFRadioGroup) {
      field.select(String(rawValue));
    }
  }

  const savedBytes = await pdfDoc.save();
  const buffer = Buffer.from(savedBytes);
  return {
    buffer,
    sizeBytes: buffer.length,
    sha256Hash: crypto.createHash('sha256').update(buffer).digest('hex'),
  };
}

/**
 * Decodes and validates a PNG Data URL from Signature Pad (magic bytes + max 500 KB).
 */
export function parsePngDataUrl(dataUrl) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '').trim());
  if (!match) {
    throw new AppError(422, 'Signature must be a valid base64 PNG data URL', 'INVALID_SIGNATURE_PNG');
  }
  const buffer = Buffer.from(match[1], 'base64');
  if (buffer.length < 32 || buffer.length > 500 * 1024) {
    throw new AppError(422, 'Signature image size is out of allowed bounds', 'INVALID_SIGNATURE_SIZE');
  }
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buffer.subarray(0, 8).equals(pngMagic)) {
    throw new AppError(422, 'Signature payload is not a valid PNG image', 'INVALID_SIGNATURE_PNG');
  }
  return buffer;
}

/**
 * Embeds all collected drawn/typed signatures onto the prepared PDF and flattens form fields
 * into an immutable COMPLETED PDF buffer.
 */
export async function finalizeSignedPdf(workingPdfBuffer, signatureEntries) {
  const pdfDoc = await validateAndParsePdf(workingPdfBuffer);
  const pages = pdfDoc.getPages();
  const labelFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const italicFont = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
  const boldObliqueFont = await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique);

  for (const entry of signatureEntries) {
    const { signatureRecord, recipient, pngBuffer } = entry;
    const placement = signatureRecord.placementJson || {};
    const pageIndex = Math.min(Math.max((Number(placement.page) || 1) - 1, 0), pages.length - 1);
    const page = pages[pageIndex];
    const pageSize = page.getSize();

    const width = Math.min(Number(placement.width) || 210, pageSize.width - 40);
    const height = Number(placement.height) || 55;
    const x = Math.min(Math.max(Number(placement.x) ?? 40, 20), pageSize.width - width - 20);
    const y = Math.min(Math.max(Number(placement.y) ?? 80, 20), pageSize.height - height - 20);

    if (signatureRecord.method === 'DRAWN' && pngBuffer) {
      const pngImage = await pdfDoc.embedPng(pngBuffer);
      const imgAreaHeight = Math.max(height - 14, 24);
      const scale = Math.min(width / pngImage.width, imgAreaHeight / pngImage.height);
      const drawW = pngImage.width * scale;
      const drawH = pngImage.height * scale;

      page.drawImage(pngImage, {
        x: x + 4,
        y: y + 12,
        width: drawW,
        height: drawH,
      });
    } else if (signatureRecord.method === 'TYPED') {
      const sigFont = signatureRecord.fontFamily === 'sans' ? boldObliqueFont : italicFont;
      page.drawText(signatureRecord.typedText || recipient.name, {
        x: x + 6,
        y: y + 20,
        size: 18,
        font: sigFont,
        color: rgb(0.06, 0.14, 0.36),
        maxWidth: width - 12,
      });
    }

    const signedIso = new Date(signatureRecord.signedAt).toISOString().replace('T', ' ').slice(0, 19);
    page.drawText(`Signed by ${recipient.name} (${signatureRecord.method}) • ${signedIso} UTC`, {
      x: x + 4,
      y: y + 2,
      size: 6.5,
      font: labelFont,
      color: rgb(0.35, 0.4, 0.48),
      maxWidth: width - 8,
    });
  }

  try {
    const form = pdfDoc.getForm();
    if (form.getFields().length > 0) {
      form.flatten();
    }
  } catch {
    // Documents without AcroForm dictionaries do not require flattening.
  }

  const bytes = await pdfDoc.save();
  const buffer = Buffer.from(bytes);
  return {
    buffer,
    sizeBytes: buffer.length,
    sha256Hash: crypto.createHash('sha256').update(buffer).digest('hex'),
  };
}

import dotenv from 'dotenv';
import { PrismaClient, PlanCode, TemplateStatus } from '@prisma/client';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { storageAdapter } from '../src/adapters/storageAdapter.js';

dotenv.config();

const prisma = new PrismaClient();

/**
 * Generates a real AcroForm fillable PDF buffer for a pre-built system template.
 */
async function buildTemplatePdf({ title, subtitle, paragraphs, textFields, signatureBoxes }) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const form = pdfDoc.getForm();

  page.drawRectangle({
    x: 40,
    y: 775,
    width: 515,
    height: 36,
    color: rgb(0.08, 0.14, 0.28),
  });

  page.drawText(title, {
    x: 54,
    y: 789,
    size: 15,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  page.drawText(subtitle, {
    x: 40,
    y: 750,
    size: 10,
    font: fontRegular,
    color: rgb(0.35, 0.4, 0.48),
  });

  let cursorY = 715;
  for (const field of textFields) {
    page.drawText(field.label, {
      x: 40,
      y: cursorY,
      size: 10,
      font: fontBold,
      color: rgb(0.12, 0.16, 0.23),
    });

    const tf = form.createTextField(field.name);
    tf.setText(field.defaultValue || '');
    tf.addToPage(page, {
      x: 195,
      y: cursorY - 6,
      width: 350,
      height: 22,
      borderWidth: 1,
      borderColor: rgb(0.75, 0.79, 0.85),
    });
    cursorY -= 36;
  }

  cursorY -= 12;
  for (const paragraph of paragraphs) {
    page.drawText(paragraph, {
      x: 40,
      y: cursorY,
      size: 10,
      font: fontRegular,
      color: rgb(0.2, 0.24, 0.31),
      maxWidth: 515,
      lineHeight: 15,
    });
    cursorY -= 44;
  }

  const schemaFields = textFields.map((field) => ({
    name: field.name,
    label: field.label,
    type: 'text',
    required: true,
    page: 1,
  }));

  for (const sig of signatureBoxes) {
    page.drawText(sig.label, {
      x: sig.x,
      y: sig.y + 62,
      size: 10,
      font: fontBold,
      color: rgb(0.12, 0.16, 0.23),
    });

    page.drawRectangle({
      x: sig.x,
      y: sig.y,
      width: sig.width,
      height: sig.height,
      borderWidth: 1,
      borderColor: rgb(0.65, 0.7, 0.78),
      color: rgb(0.98, 0.99, 1),
    });

    const sigField = form.createTextField(sig.name);
    sigField.addToPage(page, {
      x: sig.x + 4,
      y: sig.y + 4,
      width: sig.width - 8,
      height: sig.height - 8,
      borderWidth: 0,
    });

    schemaFields.push({
      name: sig.name,
      label: sig.label,
      type: 'signature',
      required: true,
      page: 1,
      rect: { x: sig.x, y: sig.y, width: sig.width, height: sig.height },
    });
  }

  const bytes = await pdfDoc.save();
  return {
    buffer: Buffer.from(bytes),
    fieldSchemaJson: schemaFields,
  };
}

async function seedPlans() {
  const plans = [
    {
      code: PlanCode.TRIAL,
      name: '14-Day Free Trial',
      monthlyDocLimit: 10,
      trialDays: 14,
      priceInrPaise: 0,
    },
    {
      code: PlanCode.PRO,
      name: 'Business Pro Plan',
      monthlyDocLimit: 500,
      trialDays: null,
      priceInrPaise: 249900,
    },
  ];

  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        monthlyDocLimit: plan.monthlyDocLimit,
        trialDays: plan.trialDays,
        priceInrPaise: plan.priceInrPaise,
        isActive: true,
      },
      create: plan,
    });
  }
}

async function seedSystemTemplates() {
  const templateSpecs = [
    {
      storageKey: 'templates/system/nda-mutual-v1.pdf',
      name: 'Mutual Non-Disclosure Agreement (NDA)',
      description: 'Standard two-party confidentiality agreement with fillable party details and dual signature slots.',
      category: 'Legal & Compliance',
      pdfSpec: {
        title: 'MUTUAL NON-DISCLOSURE AGREEMENT',
        subtitle: 'Pre-Built Template | Fillable AcroForm Fields & Dual Signature Slots',
        textFields: [
          { name: 'disclosing_party', label: 'Disclosing Party', defaultValue: 'K9Arobix Pvt Ltd' },
          { name: 'receiving_party', label: 'Receiving Party', defaultValue: '' },
          { name: 'effective_date', label: 'Effective Date', defaultValue: '' },
          { name: 'jurisdiction', label: 'Governing Jurisdiction', defaultValue: 'Mumbai, India' },
        ],
        paragraphs: [
          '1. Confidential Information: Both parties agree to protect confidential business, technical, and financial disclosures shared under this Agreement with at least reasonable care.',
          '2. Term & Remedies: Confidentiality obligations remain in effect for three (3) years from the Effective Date. Executed electronically by authorized representatives below.',
        ],
        signatureBoxes: [
          { name: 'party_a_signature', label: 'Disclosing Party Signature', x: 40, y: 140, width: 230, height: 55 },
          { name: 'party_b_signature', label: 'Receiving Party Signature', x: 325, y: 140, width: 230, height: 55 },
        ],
      },
    },
    {
      storageKey: 'templates/system/employment-offer-v1.pdf',
      name: 'Employment Offer Letter',
      description: 'Standard HR offer letter with candidate details, compensation, start date, and dual signatures.',
      category: 'Human Resources',
      pdfSpec: {
        title: 'EMPLOYMENT OFFER LETTER',
        subtitle: 'Pre-Built Template | Fillable HR Fields & Acceptance Signature',
        textFields: [
          { name: 'company_name', label: 'Employer Name', defaultValue: 'K9Arobix' },
          { name: 'candidate_name', label: 'Candidate Full Name', defaultValue: '' },
          { name: 'role_title', label: 'Role / Designation', defaultValue: '' },
          { name: 'start_date', label: 'Proposed Start Date', defaultValue: '' },
          { name: 'annual_ctc', label: 'Annual Compensation', defaultValue: '' },
        ],
        paragraphs: [
          'We are pleased to offer you the position specified above. Employment terms are governed by company policies and applicable local employment laws.',
          'Please sign below to confirm your formal acceptance of this offer on or before the expiry date of this signing invitation.',
        ],
        signatureBoxes: [
          { name: 'employer_signature', label: 'Authorized HR Signatory', x: 40, y: 130, width: 230, height: 55 },
          { name: 'candidate_signature', label: 'Candidate Acceptance Signature', x: 325, y: 130, width: 230, height: 55 },
        ],
      },
    },
  ];

  for (const spec of templateSpecs) {
    const { buffer, fieldSchemaJson } = await buildTemplatePdf(spec.pdfSpec);
    const { sha256Hash } = await storageAdapter.putObject({
      key: spec.storageKey,
      buffer,
      contentType: 'application/pdf',
    });

    await prisma.template.upsert({
      where: { storageKey: spec.storageKey },
      update: {
        name: spec.name,
        description: spec.description,
        category: spec.category,
        sha256Hash,
        fieldSchemaJson,
        status: TemplateStatus.ACTIVE,
        isSystem: true,
      },
      create: {
        organizationId: null,
        isSystem: true,
        name: spec.name,
        description: spec.description,
        category: spec.category,
        storageKey: spec.storageKey,
        sha256Hash,
        fieldSchemaJson,
        status: TemplateStatus.ACTIVE,
      },
    });
  }
}

async function main() {
  await seedPlans();
  await seedSystemTemplates();
  console.log('Seed completed: SubscriptionPlans (TRIAL, PRO) and 2 pre-built AcroForm PDF templates ready.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

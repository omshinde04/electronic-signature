import net from 'node:net';
import { test, expect } from '@playwright/test';

/**
 * Starts a minimal RFC-5321 SMTP listener to capture real Nodemailer emails in E2E runs.
 */
function startSmtpTrap(port) {
  const capturedEmails = [];
  const server = net.createServer((socket) => {
    let dataMode = false;
    let bodyBuffer = '';
    socket.write('220 localhost SMTP Trap Ready\r\n');

    socket.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      if (dataMode) {
        bodyBuffer += text;
        if (bodyBuffer.includes('\r\n.\r\n')) {
          capturedEmails.push(bodyBuffer.replace(/=\r\n/g, '').replace(/=3D/g, '='));
          dataMode = false;
          bodyBuffer = '';
          socket.write('250 OK: Message queued\r\n');
        }
        return;
      }

      const lines = text.split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250 OK\r\n');
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 OK\r\n');
        } else if (upper === 'DATA') {
          dataMode = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({ server, capturedEmails }));
  });
}

test.describe('End-to-End Electronic Signature Journey', () => {
  let smtpTrap;

  test.beforeAll(async () => {
    smtpTrap = await startSmtpTrap(10260);
  });

  test.afterAll(async () => {
    if (smtpTrap?.server) {
      await new Promise((resolve) => smtpTrap.server.close(resolve));
    }
  });

  test('Admin registers, prepares NDA template, sends to recipient, recipient signs, and admin verifies COMPLETED + Certificate', async ({
    browser,
  }) => {
    const runId = Date.now();
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();

    // 1. Register Organization
    await adminPage.goto('/register');
    await adminPage.fill('#fullName', 'E2E Owner');
    await adminPage.fill('#organizationName', `E2E Org ${runId}`);
    await adminPage.fill('#email', `e2e-owner-${runId}@example.com`);
    await adminPage.fill('#password', 'Password123!');
    await adminPage.click('button[type="submit"]');

    await expect(adminPage).toHaveURL(/\/dashboard/);
    await expect(adminPage.getByText(`E2E Org ${runId}`).first()).toBeVisible();

    // 2. Navigate to Templates & Prepare NDA
    await adminPage.goto('/templates');
    await adminPage.getByRole('button', { name: 'Use Template' }).nth(1).click();
    await expect(adminPage.getByText(/Prepare Document from:/i)).toBeVisible();
    await adminPage.getByRole('button', { name: 'Generate Prepared Document' }).click();

    await expect(adminPage).toHaveURL(/\/documents\/[0-9a-f-]+/);
    const docUrl = adminPage.url();

    // 3. Add Recipient & Send Document
    await adminPage.fill('input[placeholder="Full Name"]', 'E2E Signer');
    await adminPage.fill('input[placeholder="signer@example.com"]', `e2e-signer-${runId}@example.com`);
    await adminPage.getByRole('button', { name: 'Send Document' }).click();

    await expect(adminPage.getByText('SENT').first()).toBeVisible();

    // Extract magic signing URL from captured SMTP email
    await expect.poll(() => smtpTrap.capturedEmails.length, { timeout: 10_000 }).toBeGreaterThan(0);
    const emailRaw = smtpTrap.capturedEmails[smtpTrap.capturedEmails.length - 1];
    const match = /http:\/\/127\.0\.0\.1:3010\/sign\/([a-f0-9]{64})/.exec(emailRaw);
    expect(match).not.toBeNull();
    const signingUrl = match[0];

    // 4. Isolated Signer Context Opens Magic Link & Signs
    const signerContext = await browser.newContext();
    const signerPage = await signerContext.newPage();
    await signerPage.goto(signingUrl);

    await signerPage.getByRole('button', { name: /Verify & Open Document/i }).click();
    await expect(signerPage.getByText('Apply Your Signature')).toBeVisible();

    // Switch to Typed Signature for deterministic E2E input
    await signerPage.getByRole('button', { name: 'Type Signature' }).click();
    await signerPage.fill('#typedSig', 'E2E Signer');
    await signerPage.locator('input[type="checkbox"]').check();
    await signerPage.getByRole('button', { name: 'Adopt & Submit Signature' }).click();

    await expect(signerPage.getByText('Signature Recorded')).toBeVisible();
    await expect(signerPage.getByRole('button', { name: 'Download Completed PDF' })).toBeVisible();
    await expect(signerPage.getByRole('button', { name: 'Download Completion Certificate' })).toBeVisible();

    await signerContext.close();

    // 5. Admin Refreshes & Verifies Completed PDF + Audit Hash Chain + Certificate
    await adminPage.goto(docUrl);
    await expect(adminPage.getByText('COMPLETED').first()).toBeVisible();
    await expect(adminPage.getByText(/Hash Chain Verified/i)).toBeVisible();
    await expect(adminPage.getByText(/Completion Certificate Issued: CERT-/i)).toBeVisible();

    await adminContext.close();
  });
});

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { createCleanerAgreements } = require('../lib/cleanerAgreements');

const root = path.join(__dirname, '..');
const templatePdf = path.join(root, 'data', 'marketing-manager', 'Elite_Cleaning_Cleaner_Agreement.pdf');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleaner-agreements-'));

function signatureDataUrl() {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  return `data:image/png;base64,${png.toString('base64')}`;
}

function pdfText(filePath) {
  const out = spawnSync('pdftotext', ['-layout', filePath, '-'], { encoding: 'utf8' });
  if (out.status !== 0) throw new Error(out.stderr || 'pdftotext failed');
  return out.stdout;
}

const agreements = createCleanerAgreements({
  dataDir,
  templatePdf,
  libDir: path.join(root, 'lib'),
  apiPrefix: '/api/elite-invoices',
  signPagePath: '/Elite-Management/sign'
});

assert.throws(() => agreements.createSigningLink(), /company must sign/);

const company = agreements.saveCompanySignature({
  signer: 'Petra',
  fullName: 'Petra Stepankova',
  date: '2026-03-30',
  signatureDataUrl: signatureDataUrl()
});
assert.strictEqual(company.signed, true);
assert.strictEqual(company.fullName, 'Petra Stepankova');

const created = agreements.createSigningLink();
assert.strictEqual(created.status, 'awaiting_cleaner');
assert.ok(created.signPath.includes('/Elite-Management/sign/'));

const stored = agreements.findById(created.id);
const companyText = pdfText(stored.companyPdfPath);
assert.match(companyText, /probation period/);
assert.match(companyText, /Name: Petra Stepankova/);
assert.doesNotMatch(companyText, /Electronic execution record/);
assert.doesNotMatch(companyText, /Date \(document issued\): 2026-10-21/);
assert.strictEqual((companyText.match(/Agent Signature:/g) || []).length, 1);

const token = stored.token;
const signedRow = agreements.cleanerSign(token, {
  fullName: 'Alex Rivera',
  date: '2026-04-06',
  signatureDataUrl: signatureDataUrl()
});
assert.ok(signedRow.signedPdfPath && fs.existsSync(signedRow.signedPdfPath));
const signedText = pdfText(signedRow.signedPdfPath);
assert.match(signedText, /Printed Name: Alex Rivera/);
assert.match(signedText, /Name: Petra Stepankova/);
assert.doesNotMatch(signedText, /Electronic execution record/);

assert.throws(
  () => agreements.cleanerSign(token, {
    fullName: 'Alex Rivera',
    date: '2026-04-06',
    signatureDataUrl: signatureDataUrl()
  }),
  /already signed/
);

assert.strictEqual(agreements.list()[0].status, 'signed');
console.log('cleaner agreement tests passed');

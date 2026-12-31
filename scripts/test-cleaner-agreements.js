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
  // 1x1 PNG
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

assert.throws(() => agreements.prepare({ cleanerName: '', startDate: '2026-04-01' }), /Cleaner name/);
assert.throws(() => agreements.prepare({ cleanerName: 'Alex Rivera', startDate: 'April 1' }), /Start date/);

const prepared = agreements.prepare({
  cleanerName: 'Alex Rivera',
  startDate: '2026-04-06',
  cleanerEmail: 'alex@example.com'
});
assert.strictEqual(prepared.status, 'awaiting_company');
assert.strictEqual(prepared.signPath, '');
assert.strictEqual(prepared.cleanerName, 'Alex Rivera');

const stored = agreements.findById(prepared.id);
const preparedText = pdfText(stored.preparedPdfPath);
assert.match(preparedText, /Alex Rivera/);
assert.match(preparedText, /4\/6\/2026/);
assert.match(preparedText, /probation period/);
assert.doesNotMatch(preparedText, /Petra Stepankova/);
assert.doesNotMatch(preparedText, /Agent Signature:/);

assert.throws(
  () => agreements.cleanerSign(stored.token, {
    fullName: 'Alex Rivera',
    date: '2026-04-06',
    signatureDataUrl: signatureDataUrl()
  }),
  /company has not signed/
);

const company = agreements.companySign(prepared.id, {
  signer: 'Petra',
  fullName: 'Petra Stepankova',
  date: '2026-03-30',
  signatureDataUrl: signatureDataUrl()
});
assert.strictEqual(company.status, 'awaiting_cleaner');
assert.ok(company.signPath.includes(stored.token));
const companyText = pdfText(agreements.findById(prepared.id).companyPdfPath);
assert.match(companyText, /Petra Stepankova/);
assert.match(companyText, /Agent Signature:/);

assert.throws(
  () => agreements.companySign(prepared.id, {
    signer: 'David',
    fullName: 'David',
    date: '2026-03-30',
    signatureDataUrl: signatureDataUrl()
  }),
  /already signed/
);

const signedRow = agreements.cleanerSign(stored.token, {
  fullName: 'Alex Rivera',
  date: '2026-04-06',
  signatureDataUrl: signatureDataUrl()
});
assert.ok(signedRow.signedPdfPath && fs.existsSync(signedRow.signedPdfPath));
const signedText = pdfText(signedRow.signedPdfPath);
assert.match(signedText, /Printed Name: Alex Rivera/);
assert.match(signedText, /Employee Acceptance and Signature/);
assert.match(signedText, /Name: Petra Stepankova/);

assert.throws(
  () => agreements.cleanerSign(stored.token, {
    fullName: 'Alex Rivera',
    date: '2026-04-06',
    signatureDataUrl: signatureDataUrl()
  }),
  /already signed/
);

const listed = agreements.list();
assert.strictEqual(listed[0].status, 'signed');
assert.ok(listed[0].signedDocumentPath);

console.log('cleaner agreement tests passed');

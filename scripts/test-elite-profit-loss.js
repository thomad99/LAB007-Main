const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const {
  parseCsvStatement,
  parsePdfLines,
  parseUploadedStatement,
  autoClass,
  addStatement,
  reclassifyTransaction,
  presentLedger
} = require('../lib/elite-profit-loss');
const { readBankStatementPdf } = require('../lib/elite-bank-match');

function buildRawPdf(stream) {
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj\n',
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n`,
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n'
  ];
  let out = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj) => {
    offsets.push(Buffer.byteLength(out));
    out += obj;
  });
  const xrefPos = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n`;
  out += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(out);
}

function buildTextPdf(lines) {
  const commands = ['BT', '/F1 11 Tf', '48 760 Td'];
  lines.forEach((line, index) => {
    const safe = String(line).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    commands.push(index === 0 ? `(${safe}) Tj` : `0 -16 Td (${safe}) Tj`);
  });
  commands.push('ET');
  return buildRawPdf(commands.join('\n'));
}

async function main() {
  assert.strictEqual(autoClass('ACH Debit Descr:Payroll Staff', 'out', 'bank'), 'wages');
  assert.strictEqual(autoClass('ACH Debit DESCR:PAYROLL', 'out', 'bank'), 'wages');
  assert.strictEqual(autoClass('Gusto Payroll', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('ADP Payroll', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('Payroll Wages', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('ACH Debit Payment To Chase Card', 'out', 'bank'), 'credit_card');
  assert.strictEqual(autoClass('ACH Debit PAYMENT TO CHASE CARD', 'out', 'bank'), 'credit_card');
  assert.strictEqual(autoClass('Chase Credit Card Payment', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('Amex Epayment', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('Capital One Crcardpmt', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('Next Insur Premium', 'out', 'bank'), 'insurance');
  assert.strictEqual(autoClass('NEXT INSUR', 'out', 'bank'), 'insurance');
  assert.strictEqual(autoClass('Insurance Premium', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('TD Auto Finance', 'out', 'bank'), 'car');
  assert.strictEqual(autoClass('td auto finance payment', 'out', 'bank'), 'car');
  assert.strictEqual(autoClass('Car payment', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('Card Purchase HOME DEPOT', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('Zelle Payment From JANE DOE', 'in', 'bank'), 'income');
  assert.strictEqual(autoClass('Descr:Payroll refund', 'in', 'bank'), 'income');
  assert.strictEqual(autoClass('ACH Debit Descr:Tax IRS', 'out', 'bank'), 'tax');
  assert.strictEqual(autoClass('ACH Debit DESCR:TAX', 'out', 'bank'), 'tax');
  assert.strictEqual(autoClass('IRS Tax Payment', 'out', 'bank'), 'expense');
  assert.strictEqual(autoClass('Descr:Tax refund', 'in', 'bank'), 'income');

  const csv = [
    'Date,Description,Amount',
    '01/05/2026,Zelle Payment From Harbor Condo,2400.00',
    '01/08/2026,ACH Debit Descr:Payroll Staff,-1800.00',
    '01/12/2026,ACH Debit Payment To Chase Card,-640.00',
    '01/18/2026,Home Depot Supplies,-86.40',
    '01/22/2026,ACH Debit Descr:Tax IRS,-310.00',
    '01/23/2026,IRS Tax Payment,-25.00',
    '01/25/2026,Next Insur Premium,-180.00',
    '01/28/2026,TD Auto Finance,-420.00',
    '02/04/2026,ACH Credit Smith Properties,1500.00',
    '02/07/2026,ACH Debit Descr:Payroll Staff,-1800.00',
    '02/11/2026,ACH Debit payment to chase card,-520.00',
    '02/20/2026,Cleaning Supplies,-42.15'
  ].join('\n');
  const parsedCsv = parseCsvStatement(csv, 'sample.csv');
  assert.strictEqual(parsedCsv.transactions.length, 12);
  assert.strictEqual(parsedCsv.transactions[6].suggestedClass, 'insurance');
  assert.strictEqual(parsedCsv.transactions[7].suggestedClass, 'car');
  assert.strictEqual(parsedCsv.transactions[4].suggestedClass, 'tax');
  assert.strictEqual(parsedCsv.transactions[5].suggestedClass, 'expense');
  assert.strictEqual(parsedCsv.transactions[0].suggestedClass, 'income');
  assert.strictEqual(parsedCsv.transactions[1].suggestedClass, 'wages');
  assert.strictEqual(parsedCsv.transactions[2].suggestedClass, 'credit_card');

  const debitCredit = [
    'Posting Date,Payee,Debit,Credit',
    '03/03/2026,Deposit Jane Doe,,900.00',
    '03/06/2026,ACH Debit Descr:Payroll Staff,1800.00,'
  ].join('\n');
  const parsedSplit = parseCsvStatement(debitCredit, 'split.csv');
  assert.strictEqual(parsedSplit.transactions.length, 2);
  assert.strictEqual(parsedSplit.transactions[0].amount, 900);
  assert.strictEqual(parsedSplit.transactions[1].amount, -1800);
  assert.strictEqual(parsedSplit.transactions[1].suggestedClass, 'wages');

  const pdfLines = [
    'Statement Period: January 1, 2026 through February 28, 2026',
    'Beginning Balance 2,000.00',
    'DEPOSITS AND ADDITIONS',
    '01/06 ACH Credit SMITH PROPERTIES LLC 150.00 2,150.00',
    'ELECTRONIC WITHDRAWALS',
    '01/08 ACH Debit Descr:Payroll 200.00 1,950.00',
    '02/11 ACH Debit Payment To Chase Card 75.00 1,875.00'
  ];
  const parsedPdf = parsePdfLines(pdfLines, 'checking.pdf');
  assert.strictEqual(parsedPdf.transactions.length, 3, parsedPdf.transactions.map((row) => row.description).join(' | '));
  assert.strictEqual(parsedPdf.transactions[0].amount, 150);
  assert.strictEqual(parsedPdf.transactions[1].suggestedClass, 'wages');
  assert.strictEqual(parsedPdf.transactions[2].suggestedClass, 'credit_card');
  assert.strictEqual(parsedPdf.transactions[1].date, '2026-01-08');

  const chaseLines = [
    'January 01, 2026 through January 30, 2026',
    'DEPOSITS AND ADDITIONS',
    'DATE DESCRIPTION AMOUNT',
    '01/05 Orig CO Name:Turo Orig ID:123 Desc Date: CO Entry 100.00',
    'Descr:Turo Sec:CCD',
    'ELECTRONIC WITHDRAWALS',
    '01/08 Orig CO Name:Payroll Co Orig ID:123 Desc Date:0108 CO Entry 40.00',
    'Descr:Payroll Sec:PPD',
    '01/13 01/13 Payment To Chase Card Ending IN 9999 25.00',
    '01/14 Orig CO Name:TD Auto Finance Orig ID:123 Desc Date:0114 CO Entry 15.00',
    'Descr:Loan Pymt',
    'DAILY ENDING BALANCE',
    'DATE AMOUNT DATE AMOUNT DATE AMOUNT',
    '01/02 900.00 01/13 800.00 01/27 700.00',
    '01/05 850.00 01/15 750.00'
  ];
  const chaseParsed = parsePdfLines(chaseLines, 'chase.pdf');
  assert.strictEqual(chaseParsed.transactions.length, 4, chaseParsed.transactions.map((row) => row.description).join(' | '));
  assert.strictEqual(chaseParsed.transactions[0].amount, 100);
  assert.strictEqual(chaseParsed.transactions[1].suggestedClass, 'wages');
  assert.strictEqual(chaseParsed.transactions[2].suggestedClass, 'credit_card');
  assert.strictEqual(chaseParsed.transactions[2].description.includes('Payment To Chase Card'), true);
  assert.strictEqual(chaseParsed.transactions[3].suggestedClass, 'car');
  assert.strictEqual(chaseParsed.transactions.some((row) => !/[A-Za-z]{3}/.test(row.description)), false);

  const pdf = buildTextPdf(pdfLines);
  const extracted = await readBankStatementPdf(pdf);
  const fromUpload = await parseUploadedStatement({
    fileName: 'checking.pdf',
    buffer: pdf,
    mimeType: 'application/pdf'
  });
  assert.ok(extracted.lines.length >= 4);
  assert.strictEqual(fromUpload.transactions.length, 3, fromUpload.transactions.map((row) => row.description).join(' | '));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-pl-'));
  const added = await addStatement(dir, {
    fileName: 'sample.csv',
    buffer: Buffer.from(csv, 'utf8'),
    mimeType: 'text/csv'
  });
  assert.strictEqual(added.months.length, 2);
  assert.strictEqual(added.months[0].month, '2026-01');
  assert.strictEqual(added.months[0].income, 2400);
  assert.strictEqual(added.months[0].wages, 1800);
  assert.strictEqual(added.months[0].creditCard, 640);
  assert.strictEqual(added.months[0].tax, 310);
  assert.strictEqual(added.months[0].insurance, 180);
  assert.strictEqual(added.months[0].car, 420);
  assert.strictEqual(added.months[0].expenses, 3461.4);
  assert.strictEqual(added.months[0].profit, -1.4);
  assert.strictEqual(
    added.months[0].profit,
    roundish(added.months[0].income - added.months[0].expenses + added.months[0].creditCard + added.months[0].car)
  );
  assert.strictEqual(
    added.totals.profit,
    roundish(added.totals.income - added.totals.expenses + added.totals.creditCard + added.totals.car)
  );

  const wageLine = added.transactions.find((row) => row.class === 'wages' && row.date.startsWith('2026-01'));
  const moved = reclassifyTransaction(dir, wageLine.id, 'expense');
  assert.strictEqual(moved.months[0].wages, 0);
  assert.strictEqual(moved.months[0].expenses, 3461.4);
  const taxLine = moved.transactions.find((row) => row.class === 'tax' && row.date.startsWith('2026-01'));
  const taxMoved = reclassifyTransaction(dir, taxLine.id, 'expense');
  assert.strictEqual(taxMoved.months[0].tax, 0);
  assert.strictEqual(taxMoved.months[0].expenses, 3461.4);
  const again = await addStatement(dir, {
    fileName: 'sample-again.csv',
    buffer: Buffer.from(csv, 'utf8'),
    mimeType: 'text/csv'
  });
  const kept = again.transactions.find((row) => row.fingerprint === wageLine.fingerprint);
  assert.strictEqual(kept.class, 'expense');
  assert.strictEqual(kept.classSource, 'manual');

  const cardCsv = [
    'Date,Description,Amount',
    '01/10/2026,HOME DEPOT,-86.40',
    '01/20/2026,PAYMENT THANK YOU,640.00'
  ].join('\n');
  const cardDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-pl-card-'));
  await addStatement(cardDir, {
    fileName: 'checking.csv',
    buffer: Buffer.from([
      'Date,Description,Amount',
      '01/05/2026,Client Deposit,1000.00',
      '01/12/2026,ACH Debit Payment To Chase Card,-640.00'
    ].join('\n'), 'utf8'),
    mimeType: 'text/csv'
  });
  const cardParsed = parseCsvStatement(cardCsv, 'visa-credit-card.csv');
  assert.strictEqual(cardParsed.kind, 'credit_card');
  assert.strictEqual(cardParsed.transactions.length, 1);
  await addStatement(cardDir, {
    fileName: 'visa-credit-card.csv',
    buffer: Buffer.from(cardCsv, 'utf8'),
    mimeType: 'text/csv'
  });
  const combined = presentLedger(cardDir);
  assert.strictEqual(combined.months[0].creditCard, 640);
  assert.strictEqual(combined.months[0].expenses, 726.4);
  assert.strictEqual(combined.months[0].profit, 913.6);

  console.log('elite profit loss tests passed');
}

function roundish(value) {
  return Math.round(Number(value) * 100) / 100;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

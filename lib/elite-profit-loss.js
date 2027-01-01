const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readBankStatementPdf } = require('./elite-bank-match');

const CLASSES = ['income', 'expense', 'wages', 'credit_card', 'tax', 'insurance', 'car'];

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

const WAGE_HINT = /descr:payroll/i;
const TAX_HINT = /descr:tax/i;
const INSURANCE_HINT = /next insur/i;
const CAR_HINT = /td auto finance/i;
const CREDIT_CARD_HINT = /payment to chase card/i;
const CARD_PURCHASE_HINT = /\b(card\s+purchase|debit\s+card|pos\b|point\s+of\s+sale)\b/i;
const CARD_PAYMENT_RECEIVED = /\b(payment\s+thank\s+you|payment\s+received|autopay\s+payment|online\s+payment\s+thank)\b/i;
const DEPOSIT_HINT = /\b(deposit|credit|zelle|venmo|wire|ach\s+credit|transfer\s+from|payment\s+from|incoming|direct\s+dep)\b/i;
const DEBIT_HINT = /\b(withdrawal|debit|purchase|check|fee|payment\s+to|ach\s+debit|pos\b|atm|transfer\s+to|card\s+purchase)\b/i;

const DATE_HEADERS = ['date', 'transaction date', 'posted date', 'posting date', 'trans date', 'post date', 'value date'];
const DESC_HEADERS = ['description', 'memo', 'payee', 'narrative', 'details', 'name', 'transaction', 'particulars'];
const AMOUNT_HEADERS = ['amount', 'transaction amount', 'amt'];
const DEBIT_HEADERS = ['debit', 'withdrawal', 'withdrawals', 'money out', 'debit amount'];
const CREDIT_HEADERS = ['credit', 'deposit', 'deposits', 'money in', 'credit amount'];

function round2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function moneyCents(value) {
  return Math.round(round2(value) * 100);
}

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isoDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function displayDate(iso) {
  const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return String(iso || '');
  return `${match[2]}/${match[3]}/${match[1]}`;
}

function monthKey(iso) {
  const match = String(iso || '').match(/^(\d{4})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}` : '';
}

function monthLabel(key) {
  const match = String(key || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return key;
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = Number(match[2]);
  return `${names[month - 1] || match[2]} ${match[1]}`;
}

function parseAmountToken(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const creditMark = /CR$/i.test(text);
  const debitMark = /DR$/i.test(text);
  const neg = !creditMark && (text.includes('(') || /^-/.test(text.replace(/[$\s]/g, '')) || text.endsWith('-') || debitMark);
  const num = Number(text.replace(/CR|DR/ig, '').replace(/[$,()\s-]/g, ''));
  if (!Number.isFinite(num)) return null;
  return neg ? -round2(num) : round2(num);
}

function parseLooseDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return isoDate(parseInt(iso[1], 10), parseInt(iso[2], 10), parseInt(iso[3], 10));
  const numeric = raw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (numeric) {
    let year = parseInt(numeric[3], 10);
    if (year < 100) year += 2000;
    return isoDate(year, parseInt(numeric[1], 10), parseInt(numeric[2], 10));
  }
  const named = raw.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[1].toLowerCase()];
    if (!month) return null;
    return isoDate(parseInt(named[3], 10), month, parseInt(named[2], 10));
  }
  return null;
}

function resolveYear(month, explicitYear, period) {
  if (explicitYear) return explicitYear < 100 ? explicitYear + 2000 : explicitYear;
  if (period?.end) {
    const end = new Date(`${period.end}T12:00:00Z`);
    let year = end.getUTCFullYear();
    const endMonth = end.getUTCMonth() + 1;
    if (month > endMonth + 1) year -= 1;
    return year;
  }
  const yearText = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric'
  }).format(new Date());
  let year = Number(yearText);
  const candidate = Date.UTC(year, month - 1, 1);
  if (candidate > Date.now() + 20 * 86400000) year -= 1;
  return year;
}

function parseLeadingDate(line) {
  const numeric = String(line || '').match(/^(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?\b\s*(.*)$/);
  if (numeric) {
    return {
      month: parseInt(numeric[1], 10),
      day: parseInt(numeric[2], 10),
      year: numeric[3] ? parseInt(numeric[3], 10) : null,
      rest: numeric[4] || ''
    };
  }
  const named = String(line || '').match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?:,?\s+(\d{4}))?\b\s*(.*)$/);
  if (!named) return null;
  const month = MONTHS[named[1].toLowerCase()];
  if (!month) return null;
  return {
    month,
    day: parseInt(named[2], 10),
    year: named[3] ? parseInt(named[3], 10) : null,
    rest: named[4] || ''
  };
}

function extractAmounts(line) {
  const re = /\$?\(?-?\d{1,3}(?:,\d{3})*\.\d{2}\)?(?:\s*(?:CR|DR))?|-?\d{1,3}(?:,\d{3})*\.\d{2}-/gi;
  const found = [];
  let match;
  while ((match = re.exec(line))) {
    const raw = match[0];
    const signed = parseAmountToken(raw);
    if (signed == null) continue;
    found.push({
      raw,
      index: match.index,
      abs: Math.abs(signed),
      signed
    });
  }
  return found;
}

function parseStatementPeriod(text) {
  const source = String(text || '').replace(/\s+/g, ' ');
  const re = /([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})\s*(?:through|to|–|—|-)\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})/i;
  const match = source.match(re);
  if (!match) return null;
  const start = parseLooseDate(match[1]);
  const end = parseLooseDate(match[2]);
  if (!start || !end) return null;
  return { start, end };
}

function isNoiseLine(line) {
  return /page\s+\d+(\s+of\s+\d+)?/i.test(line)
    || /^\*(start|end)\*/i.test(line)
    || /^(continued|member fdic|equal housing|customer service|account number|routing number)\b/i.test(line)
    || (/^date\b/i.test(line) && /\b(description|amount|balance)\b/i.test(line))
    || /^date(\s+amount)+$/i.test(line);
}

function isDailyBalanceHeader(line) {
  return /daily ending balance/i.test(line);
}

function isStatementBoundary(line) {
  return isDailyBalanceHeader(line)
    || /\*start\*dailyending/i.test(line)
    || /\*start\*dreportrait/i.test(line)
    || /^in case of errors\b/i.test(line);
}

function descriptionHasWords(description) {
  return /[A-Za-z]{3}/.test(String(description || ''));
}

function isCreditHeader(line) {
  if (parseLeadingDate(line) || extractAmounts(line).length) return false;
  if (line.length > 90) return false;
  if (/\b(withdrawals?|debits?|fees?|checks?)\b/i.test(line)) return false;
  return /\b(deposits?|credits?|additions)\b/i.test(line);
}

function isDebitHeader(line) {
  if (parseLeadingDate(line) || extractAmounts(line).length) return false;
  if (line.length > 90) return false;
  return /\b(withdrawals?|debits?|checks?\s+paid|service fees?|purchases?|electronic withdrawals|payments?\s+and\s+other\s+debits|fees)\b/i.test(line);
}

function logicalLines(rawLines) {
  const out = [];
  (rawLines || []).forEach((original) => {
    const line = String(original || '').replace(/\s+/g, ' ').trim();
    if (!line || isNoiseLine(line)) return;
    const startNew = Boolean(parseLeadingDate(line))
      || isCreditHeader(line)
      || isDebitHeader(line)
      || isDailyBalanceHeader(line)
      || /beginning balance|previous balance|starting balance|balance forward|ending balance|^total\b/i.test(line);
    if (startNew || !out.length) {
      out.push(line);
      return;
    }
    if (parseLeadingDate(out[out.length - 1]) && !/^total\b/i.test(line) && !/^\*/.test(line)) {
      out[out.length - 1] += ` ${line}`;
    }
  });
  return out;
}

function classifyWithBalance(running, amountAbs, balanceAbs) {
  if (running == null || balanceAbs == null) return null;
  if (Math.abs(round2(running + amountAbs) - balanceAbs) < 0.02) return 'in';
  if (Math.abs(round2(running - amountAbs) - balanceAbs) < 0.02) return 'out';
  return null;
}

function detectStatementKind(text, fileName) {
  const source = `${fileName || ''} ${text || ''}`.toLowerCase();
  if (/\b(credit\s*card|cardmember|minimum payment due|credit limit|new balance|payment thank you)\b/.test(source)
    && !/\b(checking|savings|share account)\b/.test(source)) {
    return 'credit_card';
  }
  return 'bank';
}

function autoClass(description, direction, statementKind) {
  if (statementKind === 'credit_card' && direction === 'in' && CARD_PAYMENT_RECEIVED.test(description)) {
    return 'skip';
  }
  if (direction === 'in') return 'income';
  if (WAGE_HINT.test(description)) return 'wages';
  if (TAX_HINT.test(description)) return 'tax';
  if (INSURANCE_HINT.test(description)) return 'insurance';
  if (CAR_HINT.test(description)) return 'car';
  if (CREDIT_CARD_HINT.test(description)) return 'credit_card';
  return 'expense';
}

function fingerprintFor(date, amount, description, occurrence) {
  const base = `${date}|${moneyCents(amount)}|${normalizeText(description).slice(0, 120)}`;
  return occurrence > 1 ? `${base}|${occurrence}` : base;
}

function headerIndex(headers, aliases) {
  const normalized = headers.map((header) => normalizeText(header));
  for (let i = 0; i < normalized.length; i += 1) {
    if (aliases.includes(normalized[i])) return i;
  }
  for (let i = 0; i < normalized.length; i += 1) {
    if (aliases.some((alias) => normalized[i].includes(alias))) return i;
  }
  return -1;
}

function splitCsvLine(line, delimiter) {
  const cells = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === delimiter) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(sample) {
  const first = String(sample || '').split(/\r?\n/).find((line) => line.trim()) || '';
  const counts = [
    [',', (first.match(/,/g) || []).length],
    [';', (first.match(/;/g) || []).length],
    ['\t', (first.match(/\t/g) || []).length]
  ].sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

function parseCsvRows(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(clean);
  return clean.split(/\r?\n/).map((line) => splitCsvLine(line, delimiter)).filter((row) => row.some((cell) => cell));
}

function looksLikeHeader(row) {
  const joined = row.map((cell) => normalizeText(cell)).join(' ');
  return /\b(date|description|amount|debit|credit|memo|payee)\b/.test(joined);
}

function parseCsvStatement(text, fileName) {
  const rows = parseCsvRows(text);
  if (!rows.length) {
    const error = new Error('That CSV has no transactions.');
    error.status = 400;
    throw error;
  }
  let start = 0;
  let dateIdx = 0;
  let descIdx = 1;
  let amountIdx = 2;
  let debitIdx = -1;
  let creditIdx = -1;
  if (looksLikeHeader(rows[0])) {
    const headers = rows[0];
    dateIdx = headerIndex(headers, DATE_HEADERS);
    descIdx = headerIndex(headers, DESC_HEADERS);
    amountIdx = headerIndex(headers, AMOUNT_HEADERS);
    debitIdx = headerIndex(headers, DEBIT_HEADERS);
    creditIdx = headerIndex(headers, CREDIT_HEADERS);
    start = 1;
    if (dateIdx < 0 || descIdx < 0 || (amountIdx < 0 && debitIdx < 0 && creditIdx < 0)) {
      const error = new Error('CSV needs date, description, and amount columns.');
      error.status = 400;
      throw error;
    }
  }

  const kind = detectStatementKind(text, fileName);
  const transactions = [];
  rows.slice(start).forEach((row) => {
    const date = parseLooseDate(row[dateIdx]);
    const description = String(row[descIdx] || '').trim();
    if (!date || !description) return;
    let amount = null;
    if (amountIdx >= 0 && row[amountIdx]) amount = parseAmountToken(row[amountIdx]);
    if (amount == null && (debitIdx >= 0 || creditIdx >= 0)) {
      const debit = debitIdx >= 0 ? parseAmountToken(row[debitIdx]) : null;
      const credit = creditIdx >= 0 ? parseAmountToken(row[creditIdx]) : null;
      if (debit) amount = -Math.abs(debit);
      else if (credit) amount = Math.abs(credit);
    }
    if (amount == null || amount === 0) return;
    const direction = amount > 0 ? 'in' : 'out';
    const suggested = autoClass(description, direction, kind);
    if (suggested === 'skip') return;
    transactions.push({
      date,
      displayDate: displayDate(date),
      description: description.slice(0, 240),
      amount: round2(amount),
      direction,
      suggestedClass: suggested
    });
  });
  return { kind, period: null, transactions };
}

function parsePdfLines(rawLines, fileName) {
  const lines = logicalLines(rawLines);
  const joined = lines.join(' ');
  const kind = detectStatementKind(joined, fileName);
  const period = parseStatementPeriod(lines.slice(0, 40).join(' '));
  const transactions = [];
  let section = 'unknown';
  let running = null;
  let ignoreSection = false;

  lines.forEach((line) => {
    if (isStatementBoundary(line)) {
      ignoreSection = true;
      return;
    }
    if (ignoreSection) {
      if (isCreditHeader(line) || isDebitHeader(line)) ignoreSection = false;
      else return;
    }
    if (/^total\b/i.test(line)) return;
    if (isCreditHeader(line)) {
      section = 'credit';
      return;
    }
    if (isDebitHeader(line)) {
      section = 'debit';
      return;
    }
    if (/beginning balance|previous balance|starting balance|balance forward/i.test(line)) {
      const amounts = extractAmounts(line);
      if (amounts.length) running = amounts[amounts.length - 1].abs;
      return;
    }
    if (/ending balance/i.test(line)) {
      const amounts = extractAmounts(line);
      if (amounts.length) running = amounts[amounts.length - 1].abs;
      return;
    }

    const leading = parseLeadingDate(line);
    if (!leading) return;
    const amounts = extractAmounts(leading.rest);
    if (!amounts.length) return;
    let amountToken = amounts[0];
    let balanceAbs = null;
    if (amounts.length >= 2) {
      amountToken = amounts[amounts.length - 2];
      balanceAbs = amounts[amounts.length - 1].abs;
    }
    const description = leading.rest
      .replace(/\$?\(?-?\d{1,3}(?:,\d{3})*\.\d{2}\)?(?:\s*(?:CR|DR))?|-?\d{1,3}(?:,\d{3})*\.\d{2}-/gi, ' ')
      .replace(/^(?:\d{1,2}[\/\-.]\d{1,2}(?:[\/\-.]\d{2,4})?\s+)+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!description || /^total\b/i.test(description) || !descriptionHasWords(description)) return;
    const year = resolveYear(leading.month, leading.year, period);
    const date = isoDate(year, leading.month, leading.day);
    if (!date) return;

    let direction = null;
    if (balanceAbs != null && running != null) {
      direction = classifyWithBalance(running, amountToken.abs, balanceAbs);
      running = balanceAbs;
    } else if (balanceAbs != null) {
      running = balanceAbs;
    }
    if (!direction) {
      if (amountToken.signed < 0) direction = 'out';
      else if (section === 'credit') direction = 'in';
      else if (section === 'debit') direction = 'out';
      else if (kind === 'credit_card' && CARD_PAYMENT_RECEIVED.test(description)) direction = 'in';
      else if (DEPOSIT_HINT.test(description)) direction = 'in';
      else if (DEBIT_HINT.test(description)) direction = 'out';
      else if (kind === 'credit_card') direction = 'out';
    }
    if (!direction) return;
    const suggested = autoClass(description, direction, kind);
    if (suggested === 'skip') return;
    const signed = direction === 'in' ? amountToken.abs : -amountToken.abs;
    transactions.push({
      date,
      displayDate: displayDate(date),
      description: description.slice(0, 240),
      amount: round2(signed),
      direction,
      suggestedClass: suggested
    });
  });

  return { kind, period, transactions, previewLines: lines.slice(0, 25) };
}

async function parseUploadedStatement({ fileName, buffer, mimeType }) {
  const name = String(fileName || '').trim();
  const mime = String(mimeType || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(name);
  const isCsv = mime.includes('csv') || mime === 'text/plain' || /\.(csv|txt)$/i.test(name);
  if (isPdf) {
    let extracted;
    try {
      extracted = await readBankStatementPdf(buffer);
    } catch (err) {
      const error = new Error('Could not read that PDF.');
      error.status = 400;
      throw error;
    }
    const text = (extracted.lines || []).join('\n');
    if (!String(text).trim()) {
      const error = new Error('That PDF has no readable text.');
      error.status = 400;
      throw error;
    }
    const parsed = parsePdfLines(extracted.lines, name);
    if (!parsed.transactions.length) {
      const error = new Error('No transactions were found in that PDF.');
      error.status = 400;
      throw error;
    }
    return { ...parsed, pageCount: extracted.pageCount, fileName: name || 'statement.pdf' };
  }
  if (isCsv) {
    const parsed = parseCsvStatement(buffer.toString('utf8'), name);
    if (!parsed.transactions.length) {
      const error = new Error('No transactions were found in that CSV.');
      error.status = 400;
      throw error;
    }
    return { ...parsed, pageCount: 0, fileName: name || 'statement.csv' };
  }
  const error = new Error('Upload a CSV or a PDF bank statement.');
  error.status = 400;
  throw error;
}

function ledgerPath(dataDir) {
  return path.join(dataDir, 'profit-loss.json');
}

function emptyLedger() {
  return { statements: [], transactions: [], corrections: {} };
}

function readLedger(dataDir) {
  const filePath = ledgerPath(dataDir);
  if (!fs.existsSync(filePath)) return emptyLedger();
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      statements: Array.isArray(parsed.statements) ? parsed.statements : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      corrections: parsed.corrections && typeof parsed.corrections === 'object' ? parsed.corrections : {}
    };
  } catch (_) {
    return emptyLedger();
  }
}

function writeLedger(dataDir, ledger) {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const filePath = ledgerPath(dataDir);
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function applyCorrections(transactions, corrections) {
  return (transactions || []).map((row) => {
    const corrected = corrections[row.fingerprint];
    if (corrected && CLASSES.includes(corrected)) {
      return { ...row, class: corrected, classSource: 'manual' };
    }
    return { ...row, class: row.suggestedClass || row.class || 'expense', classSource: row.classSource || 'auto' };
  });
}

function isExpenseClass(cls) {
  return cls === 'expense' || cls === 'wages' || cls === 'credit_card' || cls === 'tax' || cls === 'insurance' || cls === 'car';
}

function summarizeLedger(ledger) {
  const transactions = applyCorrections(ledger.transactions, ledger.corrections);
  const months = new Map();

  function bucket(key) {
    if (!months.has(key)) {
      months.set(key, {
        month: key,
        label: monthLabel(key),
        income: 0,
        expenses: 0,
        wages: 0,
        creditCard: 0,
        tax: 0,
        insurance: 0,
        car: 0,
        profit: 0
      });
    }
    return months.get(key);
  }

  transactions.forEach((row) => {
    const key = monthKey(row.date);
    if (!key) return;
    const month = bucket(key);
    const abs = Math.abs(round2(row.amount));
    if (row.class === 'income') {
      month.income = round2(month.income + abs);
      return;
    }
    if (!isExpenseClass(row.class)) return;
    month.expenses = round2(month.expenses + abs);
    if (row.class === 'wages') month.wages = round2(month.wages + abs);
    if (row.class === 'credit_card') month.creditCard = round2(month.creditCard + abs);
    if (row.class === 'tax') month.tax = round2(month.tax + abs);
    if (row.class === 'insurance') month.insurance = round2(month.insurance + abs);
    if (row.class === 'car') month.car = round2(month.car + abs);
  });

  const monthRows = Array.from(months.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((row) => ({
      ...row,
      profit: round2(row.income - row.expenses + row.creditCard + row.car)
    }));

  const totals = monthRows.reduce((acc, row) => ({
    income: round2(acc.income + row.income),
    expenses: round2(acc.expenses + row.expenses),
    wages: round2(acc.wages + row.wages),
    creditCard: round2(acc.creditCard + row.creditCard),
    tax: round2(acc.tax + row.tax),
    insurance: round2(acc.insurance + row.insurance),
    car: round2(acc.car + row.car),
    profit: round2(acc.profit + row.profit)
  }), { income: 0, expenses: 0, wages: 0, creditCard: 0, tax: 0, insurance: 0, car: 0, profit: 0 });

  return {
    statements: ledger.statements || [],
    months: monthRows,
    totals,
    transactions: transactions
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.description).localeCompare(String(b.description)))
  };
}

function presentLedger(dataDir) {
  return summarizeLedger(readLedger(dataDir));
}

async function addStatement(dataDir, upload) {
  const parsed = await parseUploadedStatement(upload);
  const ledger = readLedger(dataDir);
  const statementId = crypto.randomBytes(8).toString('hex');
  const seen = new Map();
  const added = [];
  parsed.transactions.forEach((row) => {
    const base = `${row.date}|${moneyCents(row.amount)}|${normalizeText(row.description).slice(0, 120)}`;
    const occurrence = (seen.get(base) || 0) + 1;
    seen.set(base, occurrence);
    const fingerprint = fingerprintFor(row.date, row.amount, row.description, occurrence);
    if (ledger.transactions.some((existing) => existing.fingerprint === fingerprint)) return;
    const suggested = ledger.corrections[fingerprint] && CLASSES.includes(ledger.corrections[fingerprint])
      ? ledger.corrections[fingerprint]
      : row.suggestedClass;
    const tx = {
      id: crypto.createHash('sha1').update(fingerprint).digest('hex').slice(0, 16),
      fingerprint,
      statementId,
      date: row.date,
      displayDate: row.displayDate,
      description: row.description,
      amount: row.amount,
      direction: row.direction,
      suggestedClass: row.suggestedClass,
      class: suggested,
      classSource: ledger.corrections[fingerprint] ? 'manual' : 'auto'
    };
    ledger.transactions.push(tx);
    added.push(tx);
  });
  ledger.statements.push({
    id: statementId,
    fileName: parsed.fileName,
    kind: parsed.kind,
    uploadedAt: new Date().toISOString(),
    transactionCount: added.length,
    period: parsed.period || null
  });
  writeLedger(dataDir, ledger);
  return { ...presentLedger(dataDir), added: added.length, statementId };
}

function reclassifyTransaction(dataDir, id, nextClass) {
  const cls = String(nextClass || '').trim();
  if (!CLASSES.includes(cls)) {
    const error = new Error('Class must be Income, Expenses, Wages, Credit Card, Tax, Insurance, or Car payment.');
    error.status = 400;
    throw error;
  }
  const ledger = readLedger(dataDir);
  const row = ledger.transactions.find((item) => item.id === id || item.fingerprint === id);
  if (!row) {
    const error = new Error('That line was not found.');
    error.status = 404;
    throw error;
  }
  ledger.corrections[row.fingerprint] = cls;
  row.class = cls;
  row.classSource = 'manual';
  writeLedger(dataDir, ledger);
  return presentLedger(dataDir);
}

module.exports = {
  CLASSES,
  parseCsvStatement,
  parsePdfLines,
  parseUploadedStatement,
  autoClass,
  summarizeLedger,
  presentLedger,
  addStatement,
  reclassifyTransaction,
  readLedger,
  detectStatementKind
};

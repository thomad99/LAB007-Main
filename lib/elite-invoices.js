const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const LOGO_PATH = path.join(__dirname, '..', 'public', 'elite-cleaning-assets', 'elite-invoice-header-banner.png');
const LOGO_FALLBACK_PATH = path.join(__dirname, '..', 'public', 'elite-cleaning-assets', 'elite-invoice-logo-rectangle.png');
const FOOTER_BANNER_PATH = path.join(__dirname, '..', 'public', 'elite-cleaning-assets', 'elite-invoice-footer-banner.png');
const HEADER_BANNER_ASPECT = 118 / 1024;
const INVOICE_THANK_YOU_MESSAGE =
  'Thank you for choosing Elite Cleaning Services. We truly appreciate your business and the trust you place in us to care for your home. We look forward to providing you with a higher standard of clean every visit.';

function eliteInvoicesDataPath(dataDir) {
  return path.join(dataDir, 'clients.json');
}

function eliteInvoicesHistoryPath(dataDir) {
  return path.join(dataDir, 'invoices.json');
}

function eliteInvoicesPdfsDir(dataDir) {
  return path.join(dataDir, 'pdfs');
}

function eliteInvoicesSeedPath() {
  return path.join(__dirname, '..', 'data', 'elite-invoices-clients.json');
}

function clientPhotosMetaPath(dataDir) {
  return path.join(dataDir, 'client-photos.json');
}

function sanitizeClientPhotoKey(clientId) {
  const key = String(clientId || '')
    .trim()
    .replace(/[^a-zA-Z0-9._#-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 80);
  return key || 'unknown';
}

function clientPhotosDir(dataDir, clientId) {
  return path.join(dataDir, 'client-photos', sanitizeClientPhotoKey(clientId));
}

function normalizeClientPhoto(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  return {
    id,
    name: String(raw.name || id).trim().slice(0, 120) || id,
    fileName: String(raw.fileName || '').trim(),
    createdAt: String(raw.createdAt || '').trim() || new Date().toISOString()
  };
}

function loadClientPhotosIndex(dataDir) {
  const filePath = clientPhotosMetaPath(dataDir);
  if (!fs.existsSync(filePath)) return { byClientId: {} };
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const src = raw && typeof raw === 'object' ? raw.byClientId || raw : {};
    const byClientId = {};
    Object.keys(src).forEach((clientId) => {
      const list = Array.isArray(src[clientId])
        ? src[clientId].map(normalizeClientPhoto).filter(Boolean)
        : [];
      if (list.length) byClientId[String(clientId)] = list;
    });
    return { byClientId };
  } catch (_) {
    return { byClientId: {} };
  }
}

function saveClientPhotosIndex(dataDir, index) {
  const dir = path.dirname(clientPhotosMetaPath(dataDir));
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const byClientId = {};
  const src = index && index.byClientId && typeof index.byClientId === 'object' ? index.byClientId : {};
  Object.keys(src).forEach((clientId) => {
    const list = Array.isArray(src[clientId])
      ? src[clientId].map(normalizeClientPhoto).filter(Boolean)
      : [];
    if (list.length) byClientId[String(clientId)] = list;
  });
  fs.writeFileSync(clientPhotosMetaPath(dataDir), JSON.stringify({ byClientId }, null, 2), 'utf8');
  return { byClientId };
}

function clientPhotoUrl(clientId, photoId, version) {
  const v = version ? `?v=${encodeURIComponent(version)}` : '';
  return `/api/elite-invoices/client-full/${encodeURIComponent(clientId)}/photos/${encodeURIComponent(photoId)}${v}`;
}

function listClientPhotos(dataDir, clientId) {
  const id = String(clientId || '').trim();
  const index = loadClientPhotosIndex(dataDir);
  const items = Array.isArray(index.byClientId[id]) ? index.byClientId[id] : [];
  return items.map((item) => ({
    ...item,
    url: clientPhotoUrl(id, item.id, item.createdAt)
  }));
}

function clientPhotoCounts(dataDir) {
  const index = loadClientPhotosIndex(dataDir);
  const counts = {};
  Object.keys(index.byClientId || {}).forEach((clientId) => {
    counts[clientId] = (index.byClientId[clientId] || []).length;
  });
  return counts;
}

function saveClientPhoto(dataDir, clientId, dataUrl, originalName) {
  const idKey = String(clientId || '').trim();
  if (!idKey) {
    const err = new Error('Client ID is required.');
    err.status = 400;
    throw err;
  }
  const match = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    const err = new Error('Photo must be an image.');
    err.status = 400;
    throw err;
  }
  const mime = match[1].toLowerCase();
  const ext = mime.includes('png')
    ? 'png'
    : mime.includes('webp')
      ? 'webp'
      : mime.includes('gif')
        ? 'gif'
        : 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) {
    const err = new Error('Image must be under 8MB.');
    err.status = 400;
    throw err;
  }
  const photoId = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const dir = clientPhotosDir(dataDir, idKey);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const fileName = `${photoId}.${ext}`;
  fs.writeFileSync(path.join(dir, fileName), buf);
  const createdAt = new Date().toISOString();
  const item = {
    id: photoId,
    name: String(originalName || fileName).replace(/\.[^.]+$/, '').slice(0, 120) || photoId,
    fileName,
    createdAt
  };
  const index = loadClientPhotosIndex(dataDir);
  const list = Array.isArray(index.byClientId[idKey]) ? index.byClientId[idKey].slice() : [];
  list.push(item);
  index.byClientId[idKey] = list;
  saveClientPhotosIndex(dataDir, index);
  return {
    ...item,
    url: clientPhotoUrl(idKey, photoId, createdAt)
  };
}

function readClientPhoto(dataDir, clientId, photoId) {
  const idKey = String(clientId || '').trim();
  const id = String(photoId || '').trim();
  if (!idKey || !id) return null;
  const dir = clientPhotosDir(dataDir, idKey);
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => f.startsWith(`${id}.`));
  if (!files.length) return null;
  const file = path.join(dir, files[0]);
  const ext = path.extname(files[0]).toLowerCase();
  const type =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : ext === '.gif'
          ? 'image/gif'
          : 'image/jpeg';
  return { buffer: fs.readFileSync(file), type, fileName: files[0] };
}

function deleteClientPhoto(dataDir, clientId, photoId) {
  const idKey = String(clientId || '').trim();
  const id = String(photoId || '').trim();
  if (!idKey || !id) {
    const err = new Error('Client ID and photo id are required.');
    err.status = 400;
    throw err;
  }
  const dir = clientPhotosDir(dataDir, idKey);
  if (fs.existsSync(dir)) {
    fs.readdirSync(dir)
      .filter((f) => f.startsWith(`${id}.`))
      .forEach((f) => {
        try {
          fs.unlinkSync(path.join(dir, f));
        } catch (_) {
          /* ignore */
        }
      });
  }
  const index = loadClientPhotosIndex(dataDir);
  const list = Array.isArray(index.byClientId[idKey]) ? index.byClientId[idKey] : [];
  index.byClientId[idKey] = list.filter((item) => item.id !== id);
  if (!index.byClientId[idKey].length) delete index.byClientId[idKey];
  saveClientPhotosIndex(dataDir, index);
  return listClientPhotos(dataDir, idKey);
}

function normalizePrefix(value) {
  const cleaned = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned;
}

function isValidClientEmail(value) {
  const email = String(value || '').trim();
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

function normalizeLineItem(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const description = String(raw.description || '').trim().slice(0, 240);
  const qty = Math.max(0, Number(raw.qty) || 0);
  const amount = roundMoney(raw.amount);
  if (!description && qty <= 0 && amount <= 0) return null;
  return {
    description: description || `Line ${idx + 1}`,
    qty,
    amount
  };
}

function normalizeLineItems(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeLineItem).filter(Boolean).slice(0, 50);
}

function lineItemTotal(item) {
  return roundMoney(Number(item?.qty || 0) * Number(item?.amount || 0));
}

function sumLineItems(items) {
  return roundMoney(normalizeLineItems(items).reduce((sum, item) => sum + lineItemTotal(item), 0));
}

function normalizeClient(raw) {
  const billToLines = Array.isArray(raw.billToLines)
    ? raw.billToLines.map((line) => String(line || '').trim()).filter(Boolean)
    : [];
  const lineItems = normalizeLineItems(raw.lineItems);
  const defaultAmount = lineItems.length
    ? sumLineItems(lineItems)
    : roundMoney(raw.defaultAmount);
  return {
    id: String(raw.id || '').trim(),
    displayName: String(raw.displayName || raw.id || '').trim(),
    billToName: String(raw.billToName || raw.displayName || '').trim(),
    billToLines,
    email: String(raw.email || '').trim().toLowerCase(),
    depositName: String(raw.depositName || '').trim().slice(0, 120),
    defaultAmount,
    lineItems,
    invoicePrefix: normalizePrefix(raw.invoicePrefix),
    nextSequence: Math.max(0, Math.min(9999, parseInt(raw.nextSequence, 10) || 0)),
    propertyId: String(raw.propertyId || '').trim()
  };
}

function loadClients(dataPath, seedPath) {
  try {
    if (fs.existsSync(dataPath)) {
      const parsed = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
      if (Array.isArray(parsed) && parsed.length) {
        return parsed.map(normalizeClient);
      }
    }
  } catch (err) {
    console.error('[EliteInvoices] Failed to read clients file:', err.message);
  }
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  return seed.map(normalizeClient);
}

function saveClients(dataPath, clients) {
  const dir = path.dirname(dataPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dataPath, JSON.stringify(clients, null, 2), 'utf8');
}

function normalizeInvoice(raw) {
  const lineItems = normalizeLineItems(raw.lineItems);
  const amount = lineItems.length
    ? sumLineItems(lineItems)
    : roundMoney(raw.amount);
  return {
    id: String(raw.id || '').trim(),
    invoiceNumber: String(raw.invoiceNumber || '').trim(),
    sequence: Math.max(0, Math.min(9999, parseInt(raw.sequence, 10) || 0)),
    clientId: String(raw.clientId || '').trim(),
    clientDisplayName: String(raw.clientDisplayName || '').trim(),
    billToName: String(raw.billToName || '').trim(),
    billToLines: Array.isArray(raw.billToLines)
      ? raw.billToLines.map((line) => String(line || '').trim()).filter(Boolean)
      : [],
    amount,
    lineItems,
    date: String(raw.date || '').trim(),
    serviceDate: parseServiceDate(raw.serviceDate || raw.date),
    createdAt: String(raw.createdAt || new Date().toISOString()),
    paid: Boolean(raw.paid),
    paidAt: raw.paid ? (raw.paidAt ? String(raw.paidAt) : null) : null,
    paidSource: raw.paid ? String(raw.paidSource || '').trim().slice(0, 40) : '',
    paidNote: raw.paid ? String(raw.paidNote || '').trim().slice(0, 240) : '',
    bankDepositDate: raw.paid ? String(raw.bankDepositDate || '').trim().slice(0, 20) : '',
    bankStatementId: raw.paid ? String(raw.bankStatementId || '').trim().slice(0, 40) : ''
  };
}

function loadInvoices(historyPath) {
  try {
    if (!fs.existsSync(historyPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeInvoice).sort((a, b) => {
      const ta = Date.parse(a.createdAt) || 0;
      const tb = Date.parse(b.createdAt) || 0;
      return tb - ta;
    });
  } catch (err) {
    console.error('[EliteInvoices] Failed to read invoices file:', err.message);
    return [];
  }
}

function saveInvoices(historyPath, invoices) {
  const dir = path.dirname(historyPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(historyPath, JSON.stringify(invoices, null, 2), 'utf8');
}

function invoicePdfPath(pdfsDir, invoiceNumber) {
  const safe = String(invoiceNumber || '').replace(/[^A-Za-z0-9_-]/g, '');
  return path.join(pdfsDir, `${safe}.pdf`);
}

function invoiceToPdfPayload(invoice) {
  return {
    invoiceNumber: invoice.invoiceNumber,
    date: invoice.date,
    serviceDate: invoiceServiceDate(invoice),
    billToName: invoice.billToName,
    billToLines: invoice.billToLines,
    amount: invoice.amount,
    lineItems: normalizeLineItems(invoice.lineItems)
  };
}

function filterInvoices(invoices, query) {
  const q = String(query?.q || query?.search || '').trim().toLowerCase();
  const clientId = String(query?.clientId || '').trim();
  const paidFilter = String(query?.paid || 'all').trim().toLowerCase();

  return invoices.filter((invoice) => {
    if (clientId && invoice.clientId !== clientId) return false;
    if (paidFilter === 'paid' && !invoice.paid) return false;
    if (paidFilter === 'unpaid' && invoice.paid) return false;
    if (q) {
      const haystack = [
        invoice.invoiceNumber,
        invoice.clientDisplayName,
        invoice.billToName,
        invoice.date,
        invoice.serviceDate
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function formatInvoiceNumber(prefix, sequence) {
  const code = normalizePrefix(prefix) || 'INV';
  return `${code}-${String(sequence).padStart(4, '0')}`;
}

function formatMoney(amount) {
  return `$${roundMoney(amount).toFixed(2)}`;
}

const EASTERN_TIME_ZONE = 'America/New_York';

/** Calendar date in Eastern Time (EST/EDT), as a local Date at noon. */
function easternCalendarDate(instant = new Date()) {
  const when = instant instanceof Date && !Number.isNaN(instant.getTime()) ? instant : new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(when);
  const pick = (type) => Number(parts.find((part) => part.type === type).value);
  return new Date(pick('year'), pick('month') - 1, pick('day'), 12, 0, 0, 0);
}

function formatInvoiceDate(date = easternCalendarDate()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : easternCalendarDate();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `${mm}/${dd}/${yy}`;
}

function parseServiceDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return formatInvoiceDate();
  const match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!match) return formatInvoiceDate();
  const month = Math.max(1, Math.min(12, parseInt(match[1], 10)));
  const day = Math.max(1, Math.min(31, parseInt(match[2], 10)));
  let year = match[3];
  if (year.length === 4) year = year.slice(-2);
  return `${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}/${year}`;
}

function invoiceServiceDate(invoice) {
  return parseServiceDate(invoice.serviceDate || invoice.date);
}

function invoiceDescription(invoice) {
  return `Cleaning Services performed on ${invoiceServiceDate(invoice)}`;
}

function invoiceLineRows(invoice) {
  const items = normalizeLineItems(invoice.lineItems);
  if (items.length) {
    return items.map((item) => ({
      description: item.description,
      qty: item.qty,
      rate: item.amount,
      total: lineItemTotal(item)
    }));
  }
  return [
    {
      description: invoiceDescription(invoice),
      qty: 1,
      rate: Number(invoice.amount) || 0,
      total: Number(invoice.amount) || 0
    }
  ];
}

function parseInvoiceSortDate(invoice) {
  const service = String(invoice.serviceDate || '').trim();
  const match = service.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (match) {
    const year = 2000 + parseInt(match[3], 10);
    const month = parseInt(match[1], 10) - 1;
    const day = parseInt(match[2], 10);
    const d = new Date(year, month, day);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const created = Date.parse(invoice.createdAt || '');
  if (!Number.isNaN(created)) return easternCalendarDate(new Date(created));
  return null;
}

/** Monday 00:00 for the week containing `date`. "Today" is the Eastern calendar day. */
function startOfWeekMonday(date = easternCalendarDate()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 Sun .. 6 Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Billing weeks run Tuesday 00:00 through Monday 23:59 (Eastern calendar days);
 * cleans are invoiced Monday evening, so the week is named by its Monday.
 */
function startOfBillingWeek(date = easternCalendarDate()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = (d.getDay() - 2 + 7) % 7; // days since Tuesday
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfBillingWeek(tuesday) {
  const d = new Date(tuesday.getFullYear(), tuesday.getMonth(), tuesday.getDate() + 6);
  d.setHours(23, 59, 59, 999);
  return d;
}

/** Billing weeks whose invoicing Monday falls between rangeStart and rangeEnd (inclusive). */
function billingWeeksEndingIn(rangeStart, rangeEnd) {
  const weeks = [];
  let start = startOfBillingWeek(rangeStart);
  if (endOfBillingWeek(start) < rangeStart) start = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  while (true) {
    const end = endOfBillingWeek(start);
    const monday = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    if (monday > rangeEnd) break;
    weeks.push({ start, end });
    start = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  }
  return weeks;
}

function invoiceInWeek(invoice, tuesday) {
  const when = parseInvoiceSortDate(invoice);
  if (!when) return false;
  const start = startOfBillingWeek(tuesday);
  const end = endOfBillingWeek(start);
  return when >= start && when <= end;
}

function formatShortDate(d) {
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${String(d.getFullYear()).slice(-2)}`;
}

function sumInvoicesInRange(invoices, start, end) {
  let total = 0;
  let count = 0;
  (invoices || []).forEach((inv) => {
    const when = parseInvoiceSortDate(inv);
    if (!when || when < start || when > end) return;
    total += Number(inv.amount || 0);
    count += 1;
  });
  return { total, count };
}

function weeklyInvoiceStats(invoices, weekStartInput) {
  return invoiceDashboardStats(invoices, { mode: 'day', cursor: weekStartInput });
}

function formatLocalDateKey(date = easternCalendarDate()) {
  const d = date instanceof Date ? date : new Date(date);
  const safe = d instanceof Date && !Number.isNaN(d.getTime()) ? d : easternCalendarDate();
  return `${safe.getFullYear()}-${String(safe.getMonth() + 1).padStart(2, '0')}-${String(safe.getDate()).padStart(2, '0')}`;
}

function parseLocalDateKey(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? easternCalendarDate()
      : new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  if (!raw) return easternCalendarDate();
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? easternCalendarDate() : easternCalendarDate(parsed);
}

/**
 * mode:
 *  - day: bars = days in the selected billing week (Tue–Mon); navigate by week
 *  - week: bars = billing weeks invoiced (Monday) in the selected month; navigate by month
 *  - month: bars = billing months (weeks grouped by invoicing Monday) in the selected year; navigate by year
 */
function invoiceDashboardStats(invoices, options = {}) {
  const mode = ['day', 'week', 'month'].includes(options.mode) ? options.mode : 'day';
  const safeCursor = options.cursor ? parseLocalDateKey(options.cursor) : easternCalendarDate();

  if (mode === 'month') {
    const year = safeCursor.getFullYear();
    const bars = [];
    let start = null;
    let end = null;
    for (let m = 0; m < 12; m += 1) {
      const weeks = billingWeeksEndingIn(new Date(year, m, 1), new Date(year, m + 1, 0, 23, 59, 59, 999));
      const monthName = new Date(year, m, 1).toLocaleDateString('en-US', { month: 'short' });
      if (!weeks.length) {
        bars.push({ key: `${year}-${String(m + 1).padStart(2, '0')}`, label: monthName, dateLabel: '', total: 0 });
        continue;
      }
      const monthStart = weeks[0].start;
      const monthEnd = weeks[weeks.length - 1].end;
      if (!start) start = monthStart;
      end = monthEnd;
      const { total } = sumInvoicesInRange(invoices, monthStart, monthEnd);
      bars.push({
        key: `${year}-${String(m + 1).padStart(2, '0')}`,
        label: monthName,
        dateLabel: `${formatShortDate(monthStart)}–${formatShortDate(monthEnd)}`,
        total
      });
    }
    const range = sumInvoicesInRange(invoices, start, end);
    return {
      mode,
      cursor: `${year}-01-01`,
      periodStart: start.toISOString(),
      periodEnd: end.toISOString(),
      weekStart: start.toISOString(),
      weekEnd: end.toISOString(),
      label: `${year} (${formatShortDate(start)} – ${formatShortDate(end)})`,
      total: range.total,
      invoiceCount: range.count,
      days: bars,
      bars
    };
  }

  if (mode === 'week') {
    const calendarMonth = new Date(safeCursor.getFullYear(), safeCursor.getMonth(), 1);
    const weeks = billingWeeksEndingIn(
      calendarMonth,
      new Date(safeCursor.getFullYear(), safeCursor.getMonth() + 1, 0, 23, 59, 59, 999)
    );
    const monthStart = weeks[0].start;
    const monthEnd = weeks[weeks.length - 1].end;
    const bars = weeks.map((week, index) => ({
      key: formatLocalDateKey(week.start),
      label: `W${index + 1}`,
      dateLabel: `${formatShortDate(week.start)}–${formatShortDate(week.end)}`,
      total: sumInvoicesInRange(invoices, week.start, week.end).total
    }));
    const range = sumInvoicesInRange(invoices, monthStart, monthEnd);
    const monthName = calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const monthLabel = `${monthName} billing (${formatShortDate(monthStart)} – ${formatShortDate(monthEnd)})`;
    return {
      mode,
      cursor: formatLocalDateKey(calendarMonth),
      periodStart: monthStart.toISOString(),
      periodEnd: monthEnd.toISOString(),
      weekStart: monthStart.toISOString(),
      weekEnd: monthEnd.toISOString(),
      label: monthLabel,
      total: range.total,
      invoiceCount: range.count,
      days: bars,
      bars
    };
  }

  // day mode (default): one week, daily bars
  const tuesday = startOfBillingWeek(safeCursor);
  const monday = endOfBillingWeek(tuesday);
  const inWeek = (invoices || []).filter((inv) => invoiceInWeek(inv, tuesday));
  const bars = [];
  for (let i = 0; i < 7; i += 1) {
    const day = new Date(tuesday.getFullYear(), tuesday.getMonth(), tuesday.getDate() + i);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const dayTotal = inWeek.reduce((sum, inv) => {
      const when = parseInvoiceSortDate(inv);
      if (!when) return sum;
      if (
        when.getFullYear() === day.getFullYear() &&
        when.getMonth() === day.getMonth() &&
        when.getDate() === day.getDate()
      ) {
        return sum + Number(inv.amount || 0);
      }
      return sum;
    }, 0);
    bars.push({
      key,
      label: day.toLocaleDateString('en-US', { weekday: 'short' }),
      dateLabel: `${String(day.getMonth() + 1).padStart(2, '0')}/${String(day.getDate()).padStart(2, '0')}`,
      total: dayTotal
    });
  }
  const total = bars.reduce((sum, d) => sum + d.total, 0);
  return {
    mode: 'day',
    cursor: formatLocalDateKey(tuesday),
    periodStart: tuesday.toISOString(),
    periodEnd: monday.toISOString(),
    weekStart: tuesday.toISOString(),
    weekEnd: monday.toISOString(),
    label: `Tue ${formatShortDate(tuesday)} – Mon ${formatShortDate(monday)}`,
    total,
    invoiceCount: inWeek.length,
    days: bars,
    bars
  };
}

function pdfEscape(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function invoiceLogoDataUri() {
  const logoPath = fs.existsSync(LOGO_PATH) ? LOGO_PATH : LOGO_FALLBACK_PATH;
  if (!fs.existsSync(logoPath)) return '';
  return `data:image/png;base64,${fs.readFileSync(logoPath).toString('base64')}`;
}

function invoiceFooterDataUri() {
  if (!fs.existsSync(FOOTER_BANNER_PATH)) return '';
  return `data:image/png;base64,${fs.readFileSync(FOOTER_BANNER_PATH).toString('base64')}`;
}

function buildInvoiceHtml(invoice) {
  const logoDataUri = invoiceLogoDataUri();
  const footerDataUri = invoiceFooterDataUri();
  const lineRows = invoiceLineRows(invoice);
  const billToLines = [
    invoice.billToName,
    ...(invoice.billToLines || [])
  ].filter(Boolean);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <style>
    @page { size: letter; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
    }
    body {
      font-family: Arial, Helvetica, "Liberation Sans", sans-serif;
      color: #232323;
      background: #fff;
      font-size: 9.8pt;
      line-height: 1.35;
    }
    .header-bar {
      width: 100%;
      background: #000;
      text-align: center;
      padding: 0;
      line-height: 0;
    }
    .header-bar .logo {
      width: 100%;
      max-width: 100%;
      height: auto;
      display: block;
    }
    .content {
      padding: 22px 0.65in 0.95in;
    }
    .title-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      margin-bottom: 22px;
    }
    h1 {
      margin: 0;
      font-size: 25.5pt;
      letter-spacing: 0.02em;
      font-weight: 700;
      color: #232323;
    }
    .meta {
      font-size: 9.8pt;
      color: #232323;
      text-align: right;
    }
    .meta-row {
      display: flex;
      justify-content: flex-end;
      gap: 12px;
      margin: 3px 0;
    }
    .meta-row .label {
      font-weight: 700;
      color: #333;
      min-width: 62px;
      text-align: right;
    }
    .meta-row .value {
      min-width: 72px;
      text-align: right;
    }
    .columns {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 40px;
      margin-bottom: 24px;
    }
    .panel h2 {
      margin: 0 0 6px;
      font-size: 10.5pt;
      font-weight: 700;
      color: #232323;
    }
    .panel .rule {
      border: 0;
      border-top: 1px solid #bdbdbd;
      margin: 0 0 10px;
      width: 100%;
    }
    .panel p {
      margin: 0;
      line-height: 1.45;
    }
    table.items {
      width: 100%;
      border-collapse: collapse;
      margin-top: 4px;
      font-size: 9.8pt;
    }
    table.items thead th {
      background: #000;
      color: #fff;
      text-align: left;
      padding: 7px 8px;
      font-size: 9pt;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      border: 0;
    }
    table.items thead th.num {
      text-align: right;
    }
    table.items tbody td {
      padding: 10px 8px;
      border-bottom: 1px solid #d8d8d8;
      vertical-align: top;
    }
    table.items tbody tr:last-child td {
      border-bottom: 0;
    }
    .num { text-align: right; white-space: nowrap; }
    .totals {
      margin-top: 18px;
      border-top: 1px solid #bdbdbd;
      padding-top: 10px;
      display: flex;
      justify-content: flex-end;
      align-items: baseline;
      gap: 18px;
      font-size: 13.5pt;
      font-weight: 700;
      color: #232323;
    }
    .payment {
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px solid #bdbdbd;
    }
    .thank-you {
      margin-top: 28px;
      padding-top: 16px;
      border-top: 1px solid #bdbdbd;
      font-size: 9.8pt;
      line-height: 1.55;
      color: #333;
    }
    .thank-you p {
      margin: 0;
    }
    .payment h2 {
      margin: 0 0 12px;
      font-size: 12pt;
      font-weight: 700;
      color: #232323;
    }
    .payment-row {
      display: grid;
      grid-template-columns: 126px 1fr;
      gap: 8px;
      margin: 6px 0;
      font-size: 9.8pt;
    }
    .payment-row .label {
      font-weight: 700;
      color: #333;
    }
    .footer-banner {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      width: 100%;
      display: block;
      margin: 0;
      padding: 0;
      line-height: 0;
    }
    .footer-banner img {
      width: 100%;
      height: auto;
      display: block;
    }
  </style>
</head>
<body>
  <div class="header-bar">
    ${logoDataUri ? `<img class="logo" src="${logoDataUri}" alt="Elite Cleaning Services">` : ''}
  </div>

  <div class="content">
    <div class="title-row">
      <h1>INVOICE</h1>
      <div class="meta">
        <div class="meta-row">
          <span class="label">Invoice #</span>
          <span class="value">${escapeHtml(invoice.invoiceNumber)}</span>
        </div>
        <div class="meta-row">
          <span class="label">Invoice Date</span>
          <span class="value">${escapeHtml(invoice.date)}</span>
        </div>
        <div class="meta-row">
          <span class="label">Cleaning Date</span>
          <span class="value">${escapeHtml(invoiceServiceDate(invoice))}</span>
        </div>
      </div>
    </div>

    <div class="columns">
      <div class="panel">
        <h2>Bill To</h2>
        <hr class="rule">
        <p>${billToLines.map((line) => escapeHtml(line)).join('<br>')}</p>
      </div>
      <div class="panel">
        <h2>Bill From</h2>
        <hr class="rule">
        <p>Elite Cleaning Services</p>
      </div>
    </div>

    <table class="items">
      <thead>
        <tr>
          <th>Description</th>
          <th class="num">Qty</th>
          <th class="num">Rate</th>
          <th class="num">Total</th>
        </tr>
      </thead>
      <tbody>
        ${lineRows
          .map(
            (row) => `<tr>
          <td>${escapeHtml(row.description)}</td>
          <td class="num">${escapeHtml(String(row.qty))}</td>
          <td class="num">${formatMoney(row.rate)}</td>
          <td class="num">${formatMoney(row.total)}</td>
        </tr>`
          )
          .join('')}
      </tbody>
    </table>

    <div class="totals">
      <span>TOTAL</span>
      <span>${formatMoney(invoice.amount)}</span>
    </div>

    <div class="thank-you">
      <p>${escapeHtml(INVOICE_THANK_YOU_MESSAGE)}</p>
    </div>

    <div class="payment">
      <h2>Payment Options</h2>
      <div class="payment-row">
        <span class="label">Send Zelle to</span>
        <span>941 287 7237</span>
      </div>
      <div class="payment-row">
        <span class="label">Cheque payable to</span>
        <span>My Smart Life LLC</span>
      </div>
      <div class="payment-row">
        <span class="label">ACH Transfer</span>
        <span>Routing 267084131 · Account 588326671</span>
      </div>
    </div>
  </div>

  ${footerDataUri ? `<div class="footer-banner"><img src="${footerDataUri}" alt="Professional. Reliable. Elite."></div>` : ''}
</body>
</html>`;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PDF_MARGINS = { top: '0', right: '0', bottom: '0', left: '0' };
const BROWSER_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu'
];

function isLikelyPlainFallbackPdf(buffer) {
  return !buffer || buffer.length < 8000;
}

function resolveExistingPath(paths) {
  for (const candidate of paths) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function resolvePuppeteerExecutablePath(puppeteer) {
  if (process.env.PUPPETEER_EXECUTABLE_PATH && fs.existsSync(process.env.PUPPETEER_EXECUTABLE_PATH)) {
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }
  if (typeof puppeteer.executablePath !== 'function') return null;

  try {
    const reportedPath = puppeteer.executablePath();
    return resolveExistingPath([
      reportedPath,
      reportedPath + '/chrome',
      reportedPath.replace('/chrome-linux64/chrome', '/chrome-linux64/chrome-linux64/chrome'),
      reportedPath.replace('/chrome', '/chrome-linux64/chrome'),
      '/usr/bin/google-chrome',
      '/usr/bin/chromium-browser',
      '/usr/bin/chromium',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]);
  } catch (err) {
    console.warn('[EliteInvoices] puppeteer executablePath unavailable:', err.message);
    return null;
  }
}

function installPuppeteerChrome() {
  execSync('npx puppeteer browsers install chrome', {
    stdio: 'inherit',
    timeout: 300000,
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PUPPETEER_CACHE_DIR: process.env.PUPPETEER_CACHE_DIR || '/opt/render/.cache/puppeteer'
    }
  });
}

function installPlaywrightChromium() {
  execSync('npx playwright install chromium', {
    stdio: 'inherit',
    timeout: 300000,
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/render/.cache/ms-playwright'
    }
  });
}

async function renderInvoicePdfFromHtml(html) {
  const sparticuzPdf = await renderInvoicePdfWithSparticuz(html);
  if (sparticuzPdf && !isLikelyPlainFallbackPdf(sparticuzPdf)) {
    return sparticuzPdf;
  }

  const playwrightPdf = await renderInvoicePdfWithPlaywright(html);
  if (playwrightPdf && !isLikelyPlainFallbackPdf(playwrightPdf)) {
    return playwrightPdf;
  }

  const puppeteerPdf = await renderInvoicePdfWithPuppeteer(html);
  if (puppeteerPdf && !isLikelyPlainFallbackPdf(puppeteerPdf)) {
    return puppeteerPdf;
  }

  return null;
}

async function renderInvoicePdfWithSparticuz(html) {
  let browser;
  try {
    const chromium = require('@sparticuz/chromium');
    const puppeteer = require('puppeteer-core');
    chromium.setGraphicsMode = false;

    browser = await puppeteer.launch({
      args: [...chromium.args, ...BROWSER_ARGS],
      defaultViewport: chromium.defaultViewport,
      executablePath: await chromium.executablePath(),
      headless: chromium.headless ?? true
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdf = await page.pdf({
      format: 'Letter',
      printBackground: true,
      displayHeaderFooter: false,
      margin: PDF_MARGINS
    });
    return Buffer.from(pdf);
  } catch (err) {
    console.warn('[EliteInvoices] sparticuz PDF render failed:', err.message);
    return null;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch (_) {
        /* ignore */
      }
    }
  }
}

async function renderInvoicePdfWithPlaywright(html) {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch (err) {
    console.warn('[EliteInvoices] playwright not available:', err.message);
    return null;
  }

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: BROWSER_ARGS
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle' });
    const pdf = await page.pdf({
      format: 'Letter',
      printBackground: true,
      margin: PDF_MARGINS
    });
    return Buffer.from(pdf);
  } catch (err) {
    const missingBrowser = /Executable doesn't exist|browserType\.launch|chromium/i.test(err.message);
    if (missingBrowser) {
      try {
        console.warn('[EliteInvoices] Playwright Chromium missing, installing...');
        installPlaywrightChromium();
        browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
        const page = await browser.newPage();
        await page.setContent(html, { waitUntil: 'networkidle' });
        const pdf = await page.pdf({
          format: 'Letter',
          printBackground: true,
          margin: PDF_MARGINS
        });
        return Buffer.from(pdf);
      } catch (retryErr) {
        console.warn('[EliteInvoices] playwright PDF render failed:', retryErr.message);
        return null;
      }
    }
    console.warn('[EliteInvoices] playwright PDF render failed:', err.message);
    return null;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch (_) {
        /* ignore */
      }
    }
  }
}

async function renderInvoicePdfWithPuppeteer(html) {
  let puppeteer;
  try {
    puppeteer = require('puppeteer');
  } catch (err) {
    console.warn('[EliteInvoices] puppeteer not available:', err.message);
    return null;
  }

  let browser;
  try {
    const launchOptions = {
      headless: true,
      args: BROWSER_ARGS
    };
    const executablePath = resolvePuppeteerExecutablePath(puppeteer);
    if (executablePath) launchOptions.executablePath = executablePath;

    browser = await puppeteer.launch(launchOptions);
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdf = await page.pdf({
      format: 'Letter',
      printBackground: true,
      displayHeaderFooter: false,
      margin: PDF_MARGINS
    });
    return Buffer.from(pdf);
  } catch (err) {
    const missingBrowser = /Could not find Chrome|Browser was not found/i.test(err.message);
    if (missingBrowser) {
      try {
        console.warn('[EliteInvoices] Puppeteer Chrome missing, installing...');
        installPuppeteerChrome();
        const launchOptions = {
          headless: true,
          args: BROWSER_ARGS
        };
        const executablePath = resolvePuppeteerExecutablePath(puppeteer);
        if (executablePath) launchOptions.executablePath = executablePath;
        browser = await puppeteer.launch(launchOptions);
        const page = await browser.newPage();
        await page.setContent(html, { waitUntil: 'networkidle0' });
        const pdf = await page.pdf({
          format: 'Letter',
          printBackground: true,
          displayHeaderFooter: false,
          margin: PDF_MARGINS
        });
        return Buffer.from(pdf);
      } catch (retryErr) {
        console.warn('[EliteInvoices] puppeteer PDF render failed:', retryErr.message);
        return null;
      }
    }
    console.warn('[EliteInvoices] puppeteer PDF render failed:', err.message);
    return null;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch (_) {
        /* ignore */
      }
    }
  }
}

function buildInvoicePdfWithPdfKit(invoice) {
  const PDFDocument = require('pdfkit');
  const billToLines = [invoice.billToName, ...(invoice.billToLines || [])].filter(Boolean);
  const lineRows = invoiceLineRows(invoice);
  const logoPath = fs.existsSync(LOGO_PATH) ? LOGO_PATH : LOGO_FALLBACK_PATH;
  const hasFooter = fs.existsSync(FOOTER_BANNER_PATH);

  return new Promise((resolve, reject) => {
    const chunks = [];
    const doc = new PDFDocument({ size: 'LETTER', margin: 0 });
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const left = 42;
    const right = pageWidth - 42;
    const contentWidth = right - left;
    const colGap = 40;
    const colWidth = (contentWidth - colGap) / 2;
    const rightCol = left + colWidth + colGap;

    const headerH = Math.round(pageWidth * HEADER_BANNER_ASPECT);
    doc.rect(0, 0, pageWidth, headerH).fill('#000000');
    if (fs.existsSync(logoPath)) {
      doc.image(logoPath, 0, 0, { width: pageWidth, height: headerH });
    }

    const footerH = hasFooter ? Math.round(pageWidth * (48 / 1024)) : 0;

    let y = headerH + 24;
    doc.font('Helvetica-Bold').fontSize(25).fillColor('#232323')
      .text('INVOICE', left, y, { lineBreak: false });

    let metaY = y + 4;
    doc.font('Helvetica-Bold').fontSize(9.8).fillColor('#333333')
      .text('Invoice #', right - 180, metaY, { width: 90, align: 'right' });
    doc.font('Helvetica').fillColor('#232323')
      .text(invoice.invoiceNumber, right - 84, metaY, { width: 84, align: 'right' });

    metaY += 14;
    doc.font('Helvetica-Bold').fillColor('#333333')
      .text('Invoice Date', right - 180, metaY, { width: 90, align: 'right' });
    doc.font('Helvetica').fillColor('#232323')
      .text(invoice.date, right - 84, metaY, { width: 84, align: 'right' });

    metaY += 14;
    doc.font('Helvetica-Bold').fillColor('#333333')
      .text('Cleaning Date', right - 180, metaY, { width: 90, align: 'right' });
    doc.font('Helvetica').fillColor('#232323')
      .text(invoiceServiceDate(invoice), right - 84, metaY, { width: 84, align: 'right' });

    y += 62;
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#232323')
      .text('Bill To', left, y)
      .text('Bill From', rightCol, y);
    y += 14;
    doc.moveTo(left, y).lineTo(left + colWidth, y).strokeColor('#bdbdbd').lineWidth(0.75).stroke();
    doc.moveTo(rightCol, y).lineTo(rightCol + colWidth, y).stroke();
    y += 10;

    doc.font('Helvetica').fontSize(9.8).fillColor('#232323');
    billToLines.forEach((line, index) => {
      doc.text(line, left, y + index * 13, { width: colWidth, lineBreak: false });
    });
    doc.text('Elite Cleaning Services', rightCol, y, { width: colWidth, lineBreak: false });

    y += Math.max(billToLines.length, 1) * 13 + 24;

    const colDesc = contentWidth * 0.52;
    const colQty = contentWidth * 0.10;
    const colRate = contentWidth * 0.19;
    const colTotal = contentWidth * 0.19;
    const headerRowH = 22;

    doc.rect(left, y, contentWidth, headerRowH).fill('#000000');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
    doc.text('DESCRIPTION', left + 8, y + 7, { width: colDesc - 8, lineBreak: false });
    doc.text('QTY', left + colDesc, y + 7, { width: colQty, align: 'center', lineBreak: false });
    doc.text('RATE', left + colDesc + colQty, y + 7, { width: colRate, align: 'center', lineBreak: false });
    doc.text('TOTAL', left + colDesc + colQty + colRate, y + 7, { width: colTotal - 8, align: 'right', lineBreak: false });

    y += headerRowH;
    doc.fillColor('#232323').font('Helvetica').fontSize(9.8);
    lineRows.forEach((row) => {
      doc.text(String(row.description || ''), left + 8, y + 8, { width: colDesc - 8, lineBreak: false });
      doc.text(String(row.qty), left + colDesc, y + 8, { width: colQty, align: 'center', lineBreak: false });
      doc.text(formatMoney(row.rate), left + colDesc + colQty, y + 8, {
        width: colRate,
        align: 'center',
        lineBreak: false
      });
      doc.text(formatMoney(row.total), left + colDesc + colQty + colRate, y + 8, {
        width: colTotal - 8,
        align: 'right',
        lineBreak: false
      });
      y += 22;
    });

    y += 12;
    doc.moveTo(left, y).lineTo(right, y).strokeColor('#d8d8d8').lineWidth(0.75).stroke();
    y += 14;
    doc.moveTo(left + colDesc + colQty, y).lineTo(right, y).strokeColor('#bdbdbd').stroke();
    y += 8;
    doc.font('Helvetica-Bold').fontSize(13.5).fillColor('#232323');
    doc.text('TOTAL', left + colDesc + colQty, y, { width: colRate, align: 'right', lineBreak: false });
    doc.text(formatMoney(invoice.amount), left + colDesc + colQty + colRate, y, { width: colTotal - 8, align: 'right', lineBreak: false });

    y += 42;
    doc.moveTo(left, y).lineTo(right, y).strokeColor('#bdbdbd').stroke();
    y += 16;
    doc.font('Helvetica').fontSize(9.8).fillColor('#333333');
    const thankYouHeight = doc.heightOfString(INVOICE_THANK_YOU_MESSAGE, {
      width: contentWidth,
      lineGap: 2
    });
    doc.text(INVOICE_THANK_YOU_MESSAGE, left, y, { width: contentWidth, lineGap: 2 });
    y += thankYouHeight + 20;
    doc.moveTo(left, y).lineTo(right, y).strokeColor('#bdbdbd').stroke();
    y += 16;
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#232323')
      .text('Payment Options', left, y, { lineBreak: false });
    y += 20;
    doc.font('Helvetica-Bold').fontSize(9.8).fillColor('#333333')
      .text('Send Zelle to', left, y, { width: 126, lineBreak: false });
    doc.font('Helvetica').fillColor('#232323')
      .text('941 287 7237', left + 134, y, { lineBreak: false });
    y += 16;
    doc.font('Helvetica-Bold').fillColor('#333333')
      .text('Cheque payable to', left, y, { width: 126, lineBreak: false });
    doc.font('Helvetica').fillColor('#232323')
      .text('My Smart Life LLC', left + 134, y, { lineBreak: false });
    y += 16;
    doc.font('Helvetica-Bold').fillColor('#333333')
      .text('ACH Transfer', left, y, { width: 126, lineBreak: false });
    doc.font('Helvetica').fillColor('#232323')
      .text('Routing 267084131 · Account 588326671', left + 134, y, { lineBreak: false });

    if (hasFooter) {
      doc.image(FOOTER_BANNER_PATH, 0, pageHeight - footerH, {
        width: pageWidth,
        height: footerH
      });
    }

    doc.end();
  });
}

function buildInvoicePdfFallback(invoice) {
  const billToLines = [invoice.billToName, ...(invoice.billToLines || [])].filter(Boolean);
  const lineRows = invoiceLineRows(invoice);
  const lines = [];
  lines.push('INVOICE');
  lines.push(`Invoice #: ${invoice.invoiceNumber}`);
  lines.push(`Invoice Date: ${invoice.date}`);
  lines.push(`Cleaning Date: ${invoiceServiceDate(invoice)}`);
  lines.push('');
  lines.push('Bill To');
  billToLines.forEach((line) => lines.push(line));
  lines.push('');
  lines.push('Bill From');
  lines.push('Elite Cleaning Services');
  lines.push('');
  lines.push('DESCRIPTION                              QTY   RATE     TOTAL');
  lineRows.forEach((row) => {
    lines.push(
      `${String(row.description).padEnd(40)} ${String(row.qty).padStart(1)}   ${formatMoney(row.rate).padStart(6)}   ${formatMoney(row.total).padStart(6)}`
    );
  });
  lines.push('');
  lines.push(`TOTAL ${formatMoney(invoice.amount)}`);
  lines.push('');
  lines.push(INVOICE_THANK_YOU_MESSAGE);
  lines.push('');
  lines.push('Payment Options');
  lines.push('Send Zelle to 941 287 7237');
  lines.push('Cheque payable to My Smart Life LLC');
  lines.push('ACH Transfer: Routing 267084131, Account 588326671');

  const streamRows = ['BT', '/F1 11 Tf', '48 740 Td', '14 TL'];
  lines.forEach((line, idx) => {
    const cmd = `(${pdfEscape(line)}) Tj`;
    if (idx === 0) streamRows.push(cmd);
    else streamRows.push(`T* ${cmd}`);
  });
  streamRows.push('ET');
  const stream = streamRows.join('\n');

  const objects = [];
  const addObj = (body) => objects.push(body);
  addObj('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  addObj('2 0 obj\n<< /Type /Pages /Count 1 /Kids [4 0 R] >>\nendobj\n');
  addObj('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  addObj('4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>\nendobj\n');
  addObj(`5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`);

  let out = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj) => {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += obj;
  });
  const xrefPos = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${objects.length + 1}\n`;
  out += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(out, 'utf8');
}

async function buildInvoicePdf(invoice) {
  const html = buildInvoiceHtml(invoice);
  const rendered = await renderInvoicePdfFromHtml(html);
  if (rendered && !isLikelyPlainFallbackPdf(rendered)) return rendered;

  console.warn('[EliteInvoices] Browser PDF render unavailable, using PDFKit branded fallback.');
  const branded = await buildInvoicePdfWithPdfKit(invoice);
  if (branded && branded.length > 0) return branded;

  if (process.env.NODE_ENV !== 'production') {
    return buildInvoicePdfFallback(invoice);
  }

  throw new Error('Invoice PDF generation failed.');
}

module.exports = {
  eliteInvoicesDataPath,
  eliteInvoicesHistoryPath,
  eliteInvoicesPdfsDir,
  eliteInvoicesSeedPath,
  normalizeClient,
  normalizeInvoice,
  normalizeLineItems,
  sumLineItems,
  lineItemTotal,
  normalizePrefix,
  loadClients,
  saveClients,
  loadInvoices,
  saveInvoices,
  invoicePdfPath,
  invoiceToPdfPayload,
  filterInvoices,
  formatInvoiceNumber,
  formatInvoiceDate,
  easternCalendarDate,
  parseServiceDate,
  buildInvoiceHtml,
  buildInvoicePdf,
  isValidClientEmail,
  startOfWeekMonday,
  startOfBillingWeek,
  endOfBillingWeek,
  weeklyInvoiceStats,
  invoiceDashboardStats,
  listClientPhotos,
  saveClientPhoto,
  readClientPhoto,
  deleteClientPhoto,
  clientPhotoCounts,
  roundMoney
};

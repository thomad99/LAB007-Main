'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SEED_STAFF = ['Petra', 'Sarah', 'Jill', 'Kylie'];
const COLORS = ['#0f6e56', '#1d4ed8', '#b45309', '#7c3aed', '#be123c', '#0369a1', '#3f6212'];
const AVATARS = ['bubbles', 'cat', 'fox', 'bear', 'panda', 'frog', 'owl', 'bunny', 'robot', 'sunny', 'star', 'alien'];
const STAFF_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const RECURRENCE_DAYS = { once: 0, weekly: 7, biweekly: 14, every3: 21, every4: 28 };
const MAX_OCCURRENCES = 60;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  throw err;
}

function writeDurable(filePath, data) {
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
  const fd = fs.openSync(filePath, 'w');
  try {
    let offset = 0;
    while (offset < buffer.length) {
      const wrote = fs.writeSync(fd, buffer, offset, buffer.length - offset);
      if (wrote <= 0) throw new Error('Could not save that file.');
      offset += wrote;
    }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function fsyncDirectory(dirPath) {
  let fd;
  try {
    fd = fs.openSync(dirPath, 'r');
    fs.fsyncSync(fd);
  } catch (_) {
    return;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

function resolveDataDir() {
  const explicit = String(process.env.ELITE_TASKS_DATA_DIR || '').trim();
  if (explicit) return path.resolve(explicit);
  const diskRoot = String(process.env.LAB007_DATA_DIR || process.env.LAB007_DISK_ROOT || '').trim();
  if (diskRoot) return path.join(path.resolve(diskRoot), 'elite-tasks');
  return path.join(__dirname, '..', 'data', 'elite-tasks');
}

function normalizeSecret(raw, fallback) {
  if (raw == null || String(raw).trim() === '') return fallback;
  let pass = String(raw).trim();
  if (
    (pass.startsWith('"') && pass.endsWith('"')) ||
    (pass.startsWith("'") && pass.endsWith("'"))
  ) {
    pass = pass.slice(1, -1).trim();
  }
  return pass || fallback;
}

function expectedPassword() {
  const specific = normalizeSecret(process.env.ELITE_TASKS_PASSWORD, '');
  if (specific) return specific;
  return normalizeSecret(process.env.ELITE_INVOICES_AUTH_PASS, '');
}

function passwordsMatch(given, expected) {
  if (!given || !expected) return false;
  const a = crypto.createHash('sha256').update(String(given), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(expected), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function newToken() {
  return crypto.randomBytes(18).toString('hex');
}

function newStaffCode(used) {
  const taken = used || new Set();
  let code = '';
  do {
    code = crypto.randomBytes(4).toString('hex');
  } while (taken.has(code));
  return code;
}

function ensureStaffCodes(staff) {
  const used = new Set();
  let changed = false;
  staff.forEach((person) => {
    const current = String(person.token || '').toLowerCase();
    if (/^[a-f0-9]{8}$/.test(current) && !used.has(current)) {
      person.token = current;
      used.add(current);
      return;
    }
    const code = newStaffCode(used);
    person.token = code;
    used.add(code);
    changed = true;
  });
  return changed;
}

function slug(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function cleanText(value, max) {
  return String(value || '')
    .replace(/\r/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, max);
}

function cleanName(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!/^[\p{L}][\p{L} .'-]{0,39}$/u.test(text)) {
    fail(400, 'Enter a name using letters.');
  }
  return text;
}

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const [y, m, d] = String(value).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function assertDate(value, label) {
  if (!isIsoDate(value)) fail(400, `${label} must be a real date.`);
  return String(value);
}

function addDays(iso, days) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function sundayOf(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - dt.getUTCDay());
  return dt.toISOString().slice(0, 10);
}

function mondayOf(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = dt.getUTCDay();
  const delta = weekday === 0 ? -6 : 1 - weekday;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function invoiceMonday(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = dt.getUTCDay();
  const add = weekday === 1 ? 0 : (8 - weekday) % 7;
  dt.setUTCDate(dt.getUTCDate() + add);
  return dt.toISOString().slice(0, 10);
}

function prettyDate(iso) {
  const [, m, d] = String(iso).split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

function isTime(value) {
  if (!/^\d{2}:\d{2}$/.test(String(value || ''))) return false;
  const [h, m] = String(value).split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

function assertStartTime(value) {
  if (!isTime(value)) fail(400, 'Choose a start time.');
  return String(value).slice(0, 5);
}

function timeToMinutes(value) {
  const [h, m] = String(value).split(':').map(Number);
  return h * 60 + m;
}

function rangesOverlap(aStart, aDur, bStart, bDur) {
  const as = timeToMinutes(aStart);
  const bs = timeToMinutes(bStart);
  return as < bs + bDur && bs < as + aDur;
}

function occurrenceDates(start, recurrence, weeksAhead) {
  const step = RECURRENCE_DAYS[recurrence];
  if (!step) return [start];
  const span = Math.min(52, Math.max(1, Number(weeksAhead) || 26)) * 7;
  const endExclusive = addDays(start, span);
  const dates = [];
  for (let date = start; date < endExclusive && dates.length < MAX_OCCURRENCES; date = addDays(date, step)) {
    dates.push(date);
  }
  return dates;
}

function field(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (Object.prototype.hasOwnProperty.call(row, name)) return row[name];
  const key = Object.keys(row).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

function columnKey(columns, name) {
  const found = (columns || []).find((item) => String(item).toLowerCase() === name.toLowerCase());
  if (found) return found;
  columns.push(name);
  return name;
}

function buildProperties(data) {
  const source = data && typeof data === 'object' ? data : {};
  const rows = Array.isArray(source.rows) ? source.rows : [];
  const bases = rows.map((row, index) => {
    const clientId = slug(field(row, 'Client ID'));
    return clientId || slug(`${field(row, 'Name')}-${field(row, 'Address')}`) || `row-${index + 1}`;
  });
  const counts = new Map();
  bases.forEach((base) => counts.set(base, (counts.get(base) || 0) + 1));
  const used = new Map();
  const properties = rows.map((row, index) => {
    let id = bases[index];
    if (counts.get(id) > 1) {
      const n = (used.get(id) || 0) + 1;
      used.set(id, n);
      id = `${id}-${n}`;
    }
    const clientId = cleanText(field(row, 'Client ID'), 80);
    const name = cleanText(field(row, 'Name'), 160);
    const address = cleanText(field(row, 'Address'), 240);
    return {
      id,
      index,
      clientId,
      name,
      address,
      phone: cleanText(field(row, 'Phone number'), 80),
      doorCode: cleanText(field(row, 'Access Code'), 80),
      notes: cleanText(field(row, 'Notes'), 4000),
      frequency: cleanText(field(row, 'Frequency'), 80),
      cleaner: cleanText(field(row, 'Cleaner'), 80),
      label: clientId || address || `Property ${index + 1}`
    };
  }).filter((item) => item.clientId || item.name || item.address);
  properties.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
  return properties;
}

function patchClientProperty(data, propertyId, fields) {
  const source = data && typeof data === 'object' ? data : { columns: [], rows: [] };
  if (!Array.isArray(source.columns)) source.columns = [];
  if (!Array.isArray(source.rows)) source.rows = [];
  const props = buildProperties(source);
  const prop = props.find((item) => item.id === propertyId);
  if (!prop) fail(404, 'Property not found on the Elite Management client list.');
  const doorKey = columnKey(source.columns, 'Access Code');
  const notesKey = columnKey(source.columns, 'Notes');
  const row = source.rows[prop.index];
  if (!row || typeof row !== 'object') fail(404, 'Property not found on the Elite Management client list.');
  if (Object.prototype.hasOwnProperty.call(fields, 'doorCode')) {
    row[doorKey] = cleanText(fields.doorCode, 80);
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'notes')) {
    row[notesKey] = cleanText(fields.notes, 4000);
  }
  return source;
}

function suggestRecurrence(frequency) {
  const text = String(frequency || '').toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.includes('bi')) return 'biweekly';
  if (text.includes('3')) return 'every3';
  if (text.includes('month') || text.includes('4 week')) return 'every4';
  if (text.includes('week')) return 'weekly';
  return 'once';
}

function seedStaff() {
  const used = new Set();
  return SEED_STAFF.map((name, index) => {
    const token = newStaffCode(used);
    used.add(token);
    return normalizeStaff({
      id: slug(name),
      name,
      email: '',
      emailAlerts: false,
      calendarSync: true,
      token,
      color: COLORS[index % COLORS.length],
      active: true,
      createdAt: new Date().toISOString()
    });
  });
}

function ensurePetra(staff) {
  if (staff.some((person) => person.name.toLowerCase() === 'petra')) return false;
  let id = 'petra';
  let n = 2;
  while (staff.some((person) => person.id === id)) id = `petra-${n++}`;
  staff.push(normalizeStaff({
    id,
    name: 'Petra',
    email: '',
    emailAlerts: false,
    calendarSync: true,
    token: newStaffCode(new Set(staff.map((person) => String(person.token || '').toLowerCase()))),
    color: COLORS[staff.length % COLORS.length],
    active: true,
    createdAt: new Date().toISOString()
  }));
  return true;
}

const PERSONAL_NAME = 'Personal';

function sortCustomers(customers) {
  customers.sort((a, b) => String(a.propertyName || a.name).localeCompare(String(b.propertyName || b.name), undefined, { numeric: true, sensitivity: 'base' }));
}

function ensurePersonal(customers) {
  if (!Array.isArray(customers)) return false;
  const found = customers.find((item) => item.personal === true);
  if (found) return false;
  let id = 'personal';
  let n = 2;
  while (customers.some((item) => item.id === id)) id = `personal-${n++}`;
  customers.push(normalizeCustomer({ id, name: PERSONAL_NAME, propertyName: PERSONAL_NAME, address: '', personal: true }));
  sortCustomers(customers);
  return true;
}

function personalMinutes(startTime, endTime) {
  if (!isTime(endTime)) fail(400, 'Choose an end time.');
  const minutes = timeToMinutes(endTime) - timeToMinutes(startTime);
  if (minutes < 15) fail(400, 'End time must be at least 15 minutes after the start time.');
  return minutes;
}

function daysBetween(fromIso, toIso) {
  const [ys, ms, ds] = String(fromIso).split('-').map(Number);
  const [ye, me, de] = String(toIso).split('-').map(Number);
  return Math.round((Date.UTC(ye, me - 1, de) - Date.UTC(ys, ms - 1, ds)) / 86400000);
}

function alertPlan(cleanDate, input) {
  const alertDate = String((input && input.alertDate) || '').trim();
  const alertTime = String((input && input.alertTime) || '').trim();
  if (!alertDate && !alertTime) return null;
  if (!isIsoDate(alertDate)) fail(400, 'Choose an alert date.');
  if (!isTime(alertTime)) fail(400, 'Choose an alert time.');
  const offset = daysBetween(cleanDate, alertDate);
  if (offset < -14 || offset > 14) fail(400, 'Set the alert within 14 days of the clean.');
  return { offset, alertTime };
}

function normalizeState(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const listed = Array.isArray(data.staff) ? data.staff.map(normalizeStaff).filter(Boolean) : [];
  const staff = listed.length ? listed : seedStaff();
  fillAvatars(staff);
  const owners = Array.isArray(data.owners) ? data.owners.map(normalizeOwner).filter(Boolean) : [];
  fillAvatars(owners);
  return {
    version: 1,
    staff,
    owners,
    customers: Array.isArray(data.customers) ? normalizeCustomers(data.customers) : null,
    jobs: Array.isArray(data.jobs) ? data.jobs.map(normalizeJob).filter(Boolean) : [],
    checkIns: Array.isArray(data.checkIns) ? data.checkIns.map(normalizeCheckIn).filter(Boolean) : [],
    blocks: Array.isArray(data.blocks) ? data.blocks.map(normalizeBlock).filter(Boolean) : [],
    calendarToken: /^[a-f0-9]{32,}$/i.test(String(data.calendarToken || '')) ? String(data.calendarToken) : '',
    calendarSync: data.calendarSync !== false,
    customersSource: data.customersSource === 'management-clients' ? 'management-clients' : '',
    extraProperties: data.extraProperties === 'siesta-rentals' ? 'siesta-rentals' : ''
  };
}

const EXTRA_PROPERTIES = [
  ['1010A Point of Rocks', '1010A Point of Rocks'],
  ['1010 Point of Rocks', '1010 Point of Rocks'],
  ['1012 Point of Rocks', '1012 Point of Rocks'],
  ['1010 - 1012', '1010 - 1012 Point of Rocks'],
  ['1386 Moonmist', '1386 Moonmist'],
  ['Alameda', '2400 Alameda Ave'],
  ['Banyan', '4171 Roberts Point Rd'],
  ['Bay Shore Cottage', '4522 Bayshore Rd Front Cottage'],
  ['Bay Shore House', '4523 Bayshore Rd Back House'],
  ['Bohemian', '2432 Alameda Ave'],
  ['Coastal Chic', '2448 Valencia Dr.'],
  ['Coralline', '1143 N Moonmist Crt'],
  ['Dreamview', '564 Beach Rd #3'],
  ['Garden Villa', '1149 N Moonmist Crt'],
  ['Gulf and Bay Paradise', '5770 Midnight Pass Rd #110C'],
  ['Jamaica Royale #203', '5831 Midnight Pass Rd #203'],
  ['Jamaica Royale #806', '5830 Midnight Pass Rd #806'],
  ['Jamaica Royale #T22', '5831 Midnight Pass Rd T22'],
  ['Laughing Gull', '1272 Moonmist Circle'],
  ["Lil' Nauti", '1211 Moonmist Circle'],
  ['Paradise Palms', '1204 Moonmist Circle'],
  ['Patterson', '844 Patterson Rd'],
  ['Serenity', '564 Beach Rd #2'],
  ['Southgate Breeze', '2509 Allison Dr'],
  ['Southside Suite', '2003 S Osprey'],
  ['Surfside', '564 Beach Rd #1'],
  ['Terrace', '5400 Ocean Blvd 10-2'],
  ['The Beach House', '564 Beach Rd (All 3 Units)'],
  ['Villa Krystal', '1370 Moonmist Dr']
];

function ensureCalendarToken(state) {
  if (state.calendarToken) return false;
  state.calendarToken = newToken();
  return true;
}

function normalizeCustomers(list) {
  const used = new Set();
  const customers = [];
  list.forEach((raw) => {
    const item = normalizeCustomer(raw);
    if (!item) return;
    let id = item.id;
    let n = 2;
    while (used.has(id)) id = `${item.id}-${n++}`;
    item.id = id;
    used.add(id);
    customers.push(item);
  });
  return customers;
}

const MANAGEMENT_PROPERTY_FIELDS = ['billToName', 'email', 'depositName', 'invoiceCode', 'nextInv', 'billingTotal'];

function normalizeManagementFields(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    billToName: cleanText(source.billToName, 160),
    email: cleanText(source.email, 120).toLowerCase(),
    depositName: cleanText(source.depositName, 120),
    invoiceCode: cleanText(source.invoiceCode, 40),
    nextInv: Math.max(0, Math.min(9999, parseInt(source.nextInv, 10) || 0)),
    billingTotal: cleanText(source.billingTotal, 40)
  };
}

function omitManagementFields(customer) {
  if (!customer || typeof customer !== 'object') return customer;
  const copy = { ...customer };
  MANAGEMENT_PROPERTY_FIELDS.forEach((key) => {
    delete copy[key];
  });
  return copy;
}

function presentManagementProperty(customer, owners) {
  if (!customer || customer.personal) return null;
  const fields = normalizeManagementFields(customer);
  const ownerId = customer.ownerId || '';
  const owner = (owners || []).find((item) => item && item.id === ownerId);
  return {
    id: customer.id,
    name: customer.name || '',
    propertyName: customer.propertyName || customer.name || '',
    address: customer.address || '',
    phone: customer.phone || '',
    doorCode: customer.doorCode || '',
    cleanerPay: customer.cleanerPay || '',
    invoice: customer.invoice === true,
    notes: customer.notes || '',
    frequency: customer.frequency || '',
    cleaner: customer.cleaner || '',
    ownerId,
    ownerName: owner ? (owner.name || '') : '',
    createdAt: customer.createdAt || '',
    billToName: fields.billToName,
    email: fields.email,
    depositName: fields.depositName,
    invoiceCode: fields.invoiceCode,
    nextInv: fields.nextInv,
    billingTotal: fields.billingTotal
  };
}

function normalizeCustomer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, 160);
  const propertyName = cleanText(raw.propertyName != null ? raw.propertyName : (raw.clientId || ''), 160);
  const address = cleanText(raw.address, 1000);
  const id = slug(raw.id || propertyName || name || address);
  if (!id || (!name && !propertyName)) return null;
  if (raw.personal === true) {
    return {
      id,
      name: PERSONAL_NAME,
      propertyName: PERSONAL_NAME,
      address: '',
      phone: '',
      doorCode: '',
      cleanerPay: '',
      invoice: false,
      notes: '',
      frequency: '',
      cleaner: '',
      personal: true,
      createdAt: cleanText(raw.createdAt, 40) || new Date().toISOString()
    };
  }
  return {
    id,
    name: name || propertyName,
    propertyName,
    address,
    phone: cleanText(raw.phone, 80),
    doorCode: cleanText(raw.doorCode, 80),
    cleanerPay: cleanText(raw.cleanerPay, 40),
    invoice: raw.invoice === true,
    notes: cleanText(raw.notes, 4000),
    frequency: cleanText(raw.frequency, 80),
    cleaner: cleanText(raw.cleaner, 80),
    ownerId: /^o_[a-f0-9]{12}$/.test(String(raw.ownerId || '')) ? String(raw.ownerId) : '',
    createdAt: cleanText(raw.createdAt, 40) || new Date().toISOString(),
    ...normalizeManagementFields(raw)
  };
}

function buildManagementCustomers(clients) {
  return (Array.isArray(clients) ? clients : []).map((client) => {
    const lines = Array.isArray(client && client.billToLines)
      ? client.billToLines
      : String((client && client.address) || '').split('\n');
    return {
      id: slug((client && (client.id || client.displayName)) || ''),
      client: cleanText((client && (client.displayName || client.id)) || '', 160),
      address: lines.map((line) => cleanText(line, 200)).filter(Boolean).join('\n').slice(0, 1000)
    };
  }).filter((item) => item.id && item.client);
}

function customerFromImport(item) {
  return normalizeCustomer({
    id: item.id,
    name: item.name || item.clientId || item.address,
    propertyName: item.clientId || item.label || '',
    address: item.address,
    phone: item.phone,
    doorCode: item.doorCode,
    notes: item.notes,
    frequency: item.frequency,
    cleaner: item.cleaner
  });
}

function storedEmail(value) {
  const text = String(value || '').trim().toLowerCase().slice(0, 120);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? text : '';
}

function storedPhone(value) {
  const text = String(value || '').replace(/[^0-9+()\-. ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
  return /\d{3}/.test(text.replace(/\D/g, '')) ? text : '';
}

function freeAvatar(staff, index) {
  const used = new Set((staff || []).map((person) => person && person.avatar).filter(Boolean));
  return AVATARS.find((key) => !used.has(key)) || AVATARS[(index || 0) % AVATARS.length];
}

function fillAvatars(staff) {
  let changed = false;
  staff.forEach((person, index) => {
    if (person.avatar) return;
    person.avatar = freeAvatar(staff, index);
    changed = true;
  });
  return changed;
}

function normalizeStaffPhoto(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').toLowerCase();
  if (!/^[a-f0-9]{16}$/.test(id) || !STAFF_PHOTO_TYPES.includes(raw.mime)) return null;
  return { id, mime: raw.mime };
}

function newOwnerToken(used) {
  let token = '';
  do {
    token = crypto.randomBytes(16).toString('hex');
  } while (used && used.has(token));
  return token;
}

function normalizeCheckIn(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '');
  if (!/^ci_[a-f0-9]{12}$/.test(id) || !isIsoDate(raw.date)) return null;
  const propertyId = cleanText(raw.propertyId, 120);
  if (!propertyId) return null;
  return {
    id,
    propertyId,
    date: String(raw.date),
    time: isTime(raw.time) ? String(raw.time).slice(0, 5) : '',
    ownerId: /^o_[a-f0-9]{12}$/.test(String(raw.ownerId || '')) ? String(raw.ownerId) : '',
    createdAt: cleanText(raw.createdAt, 40) || new Date().toISOString()
  };
}

function checkInKey(checkIn) {
  return `${checkIn.date} ${checkIn.time || '23:59'}`;
}

// Each check-in belongs to the latest clean on that property that starts before it, so adding,
// moving or removing a clean re-points check-ins without stored links going stale. A clean shows
// the earliest check-in that belongs to it.
function planCheckIns(jobs, checkIns) {
  const cleans = new Map();
  (jobs || []).forEach((job) => {
    if (job.personal || !job.propertyId) return;
    const list = cleans.get(job.propertyId) || [];
    list.push(job);
    cleans.set(job.propertyId, list);
  });
  const byJob = new Map();
  const byCheckIn = new Map();
  (checkIns || []).forEach((checkIn) => {
    const key = checkInKey(checkIn);
    let owner = null;
    (cleans.get(checkIn.propertyId) || []).forEach((job) => {
      const jobKey = `${job.date} ${job.startTime}`;
      if (jobKey >= key) return;
      if (!owner || jobKey > `${owner.date} ${owner.startTime}`) owner = job;
    });
    byCheckIn.set(checkIn.id, owner);
    if (!owner) return;
    const current = byJob.get(owner.id);
    if (!current || key < checkInKey(current)) byJob.set(owner.id, checkIn);
  });
  return { byJob, byCheckIn };
}

// Owners don't choose a length; this holds the slot for overlap checks until the manager sets it.
const OWNER_PLACEHOLDER_MINUTES = 120;

function normalizeOwner(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, 80);
  const id = cleanText(raw.id, 40);
  if (!name || !/^o_[a-f0-9]{12}$/.test(id)) return null;
  const token = String(raw.token || '').toLowerCase();
  return {
    id,
    name,
    email: storedEmail(raw.email),
    phone: storedPhone(raw.phone),
    avatar: AVATARS.includes(raw.avatar) ? raw.avatar : '',
    photo: normalizeStaffPhoto(raw.photo),
    token: /^[a-f0-9]{32}$/.test(token) ? token : newOwnerToken(),
    createdAt: cleanText(raw.createdAt, 40) || new Date().toISOString()
  };
}

function normalizeStaff(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, 40);
  const id = slug(raw.id || name);
  if (!id || !name) return null;
  const email = storedEmail(raw.email);
  const createdAt = cleanText(raw.createdAt, 40) || new Date().toISOString();
  return {
    id,
    name,
    email,
    emailAlerts: email && raw.emailAlerts === true,
    phone: storedPhone(raw.phone),
    startDate: isIsoDate(raw.startDate) ? String(raw.startDate) : (isIsoDate(createdAt.slice(0, 10)) ? createdAt.slice(0, 10) : ''),
    avatar: AVATARS.includes(raw.avatar) ? raw.avatar : '',
    photo: normalizeStaffPhoto(raw.photo),
    calendarSync: raw.calendarSync !== false,
    token: cleanText(raw.token, 80).toLowerCase(),
    color: /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : COLORS[0],
    active: raw.active !== false,
    createdAt
  };
}

function assignedIds(raw) {
  const ids = [];
  const list = Array.isArray(raw && raw.staffIds) ? raw.staffIds : [];
  list.forEach((id) => {
    const clean = cleanText(id, 80);
    if (clean && !ids.includes(clean)) ids.push(clean);
  });
  const single = cleanText(raw && raw.staffId, 80);
  if (single && !ids.includes(single)) ids.unshift(single);
  return ids.slice(0, 8);
}

function normalizeJob(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanText(raw.id, 40);
  const date = String(raw.date || '');
  const startTime = String(raw.startTime || '');
  if (!id || !isIsoDate(date) || !isTime(startTime)) return null;
  const personal = raw.personal === true;
  const recurrence = !personal && RECURRENCE_DAYS[raw.recurrence] != null ? raw.recurrence : 'once';
  const status = !personal && ['scheduled', 'acknowledged', 'completed'].includes(raw.status) ? raw.status : 'scheduled';
  const duration = Math.max(15, Math.min(personal ? 1440 : 480, parseInt(raw.durationMinutes, 10) || 120));
  const staffIds = assignedIds(raw);
  if (personal) {
    return {
      id,
      seriesId: '',
      recurrence,
      propertyId: cleanText(raw.propertyId, 80),
      propertyName: PERSONAL_NAME,
      clientCode: '',
      address: '',
      date,
      startTime,
      durationMinutes: duration,
      deepClean: false,
      staffId: staffIds[0] || '',
      staffIds,
      formerStaff: [],
      status,
      acknowledgedAt: null,
      completedAt: null,
      visitNote: '',
      alertDate: '',
      alertTime: '',
      payment: '',
      invoicedAt: null,
      paidAt: null,
      photos: [],
      personal: true,
      description: cleanText(raw.description, 500),
      createdAt: cleanText(raw.createdAt, 40) || new Date().toISOString()
    };
  }
  return {
    id,
    seriesId: cleanText(raw.seriesId, 40),
    recurrence,
    propertyId: cleanText(raw.propertyId, 80),
    propertyName: cleanText(raw.propertyName, 160),
    clientCode: cleanText(raw.clientCode, 80),
    address: cleanText(raw.address, 240),
    date,
    startTime,
    durationMinutes: duration,
    deepClean: raw.deepClean === true,
    staffId: staffIds[0] || '',
    staffIds,
    formerStaff: normalizeFormerStaff(raw.formerStaff),
    bookedByOwner: /^o_[a-f0-9]{12}$/.test(String(raw.bookedByOwner || '')) ? String(raw.bookedByOwner) : '',
    lengthPending: raw.lengthPending === true,
    status,
    acknowledgedAt: status === 'scheduled' ? null : (cleanText(raw.acknowledgedAt, 40) || null),
    completedAt: status === 'completed' ? (cleanText(raw.completedAt, 40) || null) : null,
    visitNote: cleanText(raw.visitNote, 500),
    alertDate: isIsoDate(raw.alertDate) ? String(raw.alertDate) : '',
    alertTime: isTime(raw.alertTime) ? String(raw.alertTime) : '',
    payment: raw.payment === 'paid' || raw.payment === 'invoiced' ? raw.payment : '',
    invoicedAt: raw.payment === 'paid' || raw.payment === 'invoiced' ? (cleanText(raw.invoicedAt, 40) || null) : null,
    paidAt: raw.payment === 'paid' ? (cleanText(raw.paidAt, 40) || null) : null,
    photos: normalizePhotos(raw.photos),
    createdAt: cleanText(raw.createdAt, 40) || new Date().toISOString()
  };
}

function normalizeFormerStaff(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  return raw.map((item) => {
    if (!item || typeof item !== 'object') return null;
    const id = cleanText(item.id, 80);
    const name = cleanText(item.name, 40);
    if (!id || !name || seen.has(id)) return null;
    seen.add(id);
    return { id, name };
  }).filter(Boolean).slice(0, 8);
}

function crewNames(job, staff) {
  const current = assignedIds(job)
    .map((id) => (staff || []).find((person) => person.id === id))
    .filter(Boolean)
    .map((person) => person.name);
  const former = (Array.isArray(job && job.formerStaff) ? job.formerStaff : []).map((item) => `${item.name} (removed)`);
  return current.concat(former);
}

function normalizePhotos(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    if (!item || typeof item !== 'object') return null;
    const id = String(item.id || '').toLowerCase();
    const mime = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(item.mime) ? item.mime : '';
    if (!/^[a-f0-9]{16}$/.test(id) || !mime) return null;
    return {
      id,
      name: cleanText(item.name, 120) || 'photo',
      mime,
      createdAt: cleanText(item.createdAt, 40) || new Date().toISOString()
    };
  }).filter(Boolean).slice(0, 12);
}

function photoExtension(mime) {
  if (mime === 'image/png') return '.png';
  if (mime === 'image/webp') return '.webp';
  if (mime === 'image/gif') return '.gif';
  if (mime === 'image/jpeg') return '.jpg';
  return '';
}

function cleanedTotals(jobs) {
  const totals = {};
  (jobs || []).forEach((job) => {
    if (!job.personal && job.status === 'completed' && job.propertyId) totals[job.propertyId] = (totals[job.propertyId] || 0) + 1;
  });
  return totals;
}

function buildPropertyCounts(jobs, customers) {
  const rows = new Map();
  (customers || []).forEach((customer) => {
    if (customer.personal) return;
    rows.set(customer.id, propertyCountRow(customer.id, customer.propertyName || customer.name));
  });
  (jobs || []).forEach((job) => {
    if (job.personal) return;
    const key = job.propertyId || `name:${job.propertyName || 'Property'}`;
    const row = rows.get(key) || propertyCountRow(job.propertyId || '', job.propertyName);
    rows.set(key, row);
    const week = invoiceWindowStart(job.date);
    const month = String(job.date).slice(0, 7);
    row.totalWeeks[week] = (row.totalWeeks[week] || 0) + 1;
    row.totalMonths[month] = (row.totalMonths[month] || 0) + 1;
    if (job.status !== 'completed') {
      row.booked += 1;
      return;
    }
    row.cleaned += 1;
    row.weeks[week] = (row.weeks[week] || 0) + 1;
    row.months[month] = (row.months[month] || 0) + 1;
  });
  return [...rows.values()].sort((a, b) => b.cleaned - a.cleaned || b.booked - a.booked || a.name.localeCompare(b.name));
}

function propertyCountRow(propertyId, name) {
  return { propertyId, name: name || 'Property', cleaned: 0, booked: 0, weeks: {}, months: {}, totalWeeks: {}, totalMonths: {} };
}

function buildReport(allJobs, staff, today, customers) {
  const jobs = (allJobs || []).filter((job) => !job.personal);
  const people = new Map((staff || []).map((person) => [person.id, person.name]));
  const months = new Map();
  const days = new Map();
  jobs.forEach((job) => {
    const crew = assignedIds(job).concat((job.formerStaff || []).map((item) => {
      people.set(`former:${item.id}`, `${item.name} (removed)`);
      return `former:${item.id}`;
    }));
    const day = days.get(job.date) || { date: job.date, total: 0, cleaners: {} };
    day.total += 1;
    crew.forEach((id) => { day.cleaners[id] = (day.cleaners[id] || 0) + 1; });
    days.set(job.date, day);
    const monthKey = String(job.date).slice(0, 7);
    const month = months.get(monthKey) || { month: monthKey, total: 0, completed: 0 };
    month.total += 1;
    if (job.status === 'completed') month.completed += 1;
    months.set(monthKey, month);
  });
  return {
    months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)),
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    people: Object.fromEntries(people),
    totalCleans: jobs.length,
    properties: buildPropertyCounts(jobs, customers)
  };
}

const INVOICE_OVERDUE_LOOKBACK_DAYS = 28;
const BUSINESS_TIME_ZONE = 'America/New_York';

function businessToday(now) {
  const parts = {};
  new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now || new Date())
    .forEach((part) => { parts[part.type] = part.value; });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function invoiceWindowStart(today) {
  const [y, m, d] = String(today).split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(today, -((weekday - 2 + 7) % 7));
}

function buildInvoiceQueue(jobs, staff, customers, today) {
  const end = isIsoDate(today) ? String(today) : businessToday();
  const start = invoiceWindowStart(end);
  const overdueFrom = addDays(start, -INVOICE_OVERDUE_LOOKBACK_DAYS);
  const props = new Map((customers || []).filter((item) => item.invoice === true).map((item) => [item.id, item]));
  const items = [];
  (jobs || []).forEach((job) => {
    const property = props.get(job.propertyId);
    if (job.personal || !property || job.status !== 'completed' || !isIsoDate(job.date) || job.date > end || job.date < overdueFrom) return;
    const invoiced = job.payment === 'invoiced' || job.payment === 'paid';
    items.push({
      id: job.id,
      date: job.date,
      startTime: job.startTime,
      week: invoiceWindowStart(job.date),
      propertyId: property.id,
      propertyName: property.propertyName || property.name || job.propertyName || 'Property',
      staffName: crewNames(job, staff).join(', ') || 'Unassigned',
      price: property.cleanerPay || '',
      invoiced,
      paid: job.payment === 'paid',
      invoicedAt: invoiced ? (job.invoicedAt || null) : null,
      overdue: !invoiced && job.date < start
    });
  });
  items.sort((a, b) => a.date.localeCompare(b.date) || String(a.startTime).localeCompare(String(b.startTime)) || a.propertyName.localeCompare(b.propertyName));
  return {
    start,
    end,
    weekEnd: addDays(start, 6),
    overdueFrom,
    toSend: items.filter((item) => !item.invoiced && item.week === start).length,
    overdue: items.filter((item) => item.overdue).length,
    invoicedThisWeek: items.filter((item) => item.invoiced && item.week === start).length,
    items
  };
}

function normalizeBlock(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanText(raw.id, 40);
  const startDate = String(raw.startDate || '');
  const endDate = String(raw.endDate || startDate);
  if (!id || !isIsoDate(startDate) || !isIsoDate(endDate) || endDate < startDate) return null;
  return {
    id,
    staffId: cleanText(raw.staffId, 80),
    startDate,
    endDate,
    note: cleanText(raw.note, 200),
    createdAt: cleanText(raw.createdAt, 40) || new Date().toISOString()
  };
}

function createStore(dataDir) {
  const dir = dataDir || resolveDataDir();
  const file = path.join(dir, 'tasks.json');
  let cache = null;
  let queue = Promise.resolve();

  function enqueue(fn) {
    const run = queue.then(fn, fn);
    queue = run.then(() => {}, () => {});
    return run;
  }

  function readFromDisk() {
    if (!fs.existsSync(file)) {
      const fresh = normalizeState({});
      ensureCalendarToken(fresh);
      writeFile(fresh);
      return fresh;
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const state = normalizeState(parsed);
    const addedPetra = ensurePetra(state.staff);
    fillAvatars(state.staff);
    const shortened = ensureStaffCodes(state.staff);
    const addedCalendar = ensureCalendarToken(state);
    const addedPersonal = ensurePersonal(state.customers);
    if (!Array.isArray(parsed.staff) || !parsed.staff.length || addedPetra || shortened || addedCalendar || addedPersonal) writeFile(state);
    return state;
  }

  function writeFile(state) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeDurable(tmp, JSON.stringify(state, null, 2));
    try {
      fs.renameSync(tmp, file);
    } catch (err) {
      if (err.code !== 'EPERM' && err.code !== 'EEXIST') throw err;
      fs.rmSync(file, { force: true });
      fs.renameSync(tmp, file);
    }
    fsyncDirectory(dir);
    cache = state;
  }

  function read() {
    if (!cache) cache = readFromDisk();
    return cache;
  }

  function mutate(fn) {
    return enqueue(() => {
      const copy = JSON.parse(JSON.stringify(read()));
      const result = fn(copy);
      ensurePersonal(copy.customers);
      writeFile(copy);
      return result;
    });
  }

  function view(fn) {
    return enqueue(() => fn(read()));
  }

  function staffById(state, id) {
    return state.staff.find((person) => person.id === id) || null;
  }

  // Personal time is manager-only: cleaners never see, acknowledge or upload to it.
  function findJob(state, id, staffId) {
    return state.jobs.find((item) =>
      item.id === id && (!staffId || (!item.personal && assignedIds(item).includes(staffId)))
    ) || null;
  }

  // Personal time always blocks Petra's calendar, whatever staff the request names.
  function personalStaff(state) {
    const petra = state.staff.find((person) => person.name.toLowerCase() === 'petra');
    return petra ? [petra.id] : [];
  }

  function updatePersonal(state, job, patch, property) {
    if (property && !property.personal) fail(400, 'Personal time cannot be moved to a property. Delete it and book a clean.');
    if (patch.status) fail(400, 'Personal time has no acknowledgement or completion.');
    const date = patch.date ? assertDate(patch.date, 'Date') : job.date;
    const startTime = patch.startTime ? assertStartTime(patch.startTime) : job.startTime;
    const duration = patch.endTime ? personalMinutes(startTime, patch.endTime) : job.durationMinutes;
    const staffIds = personalStaff(state);
    const draft = { staffIds, date, startTime, durationMinutes: duration };
    const warnings = issuesFor(state, [draft], [job.id]);
    if (warnings.length && patch.allowClash !== true) fail(409, warnings.join(' '));
    job.date = date;
    job.startTime = startTime;
    job.durationMinutes = duration;
    job.staffIds = staffIds.slice();
    job.staffId = staffIds[0] || '';
    if (Object.prototype.hasOwnProperty.call(patch, 'description')) job.description = cleanText(patch.description, 500);
    return { count: 1, warnings, assignments: [] };
  }

  function staffPhotoFolder(staffId, kind) {
    const root = path.resolve(dir, 'photos', kind === 'owners' ? 'owners' : 'staff');
    const folder = path.resolve(root, String(staffId || ''));
    const rel = path.relative(root, folder);
    if (!staffId || !rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
    return folder;
  }

  function staffPhotoFile(staffId, photo, kind) {
    const folder = staffPhotoFolder(staffId, kind);
    const ext = photoExtension(photo && photo.mime);
    if (!folder || !ext || !/^[a-f0-9]{16}$/.test(String(photo.id || ''))) return '';
    return path.join(folder, `${photo.id}${ext}`);
  }

  function removeStaffPhoto(person, kind) {
    if (!person.photo) return;
    const dest = staffPhotoFile(person.id, person.photo, kind);
    if (dest) fs.rmSync(dest, { force: true });
    person.photo = null;
  }

  function savePhoto(person, file, kind) {
    const mime = file && file.mime;
    if (!STAFF_PHOTO_TYPES.includes(mime) || !Buffer.isBuffer(file.buffer) || !file.buffer.length) fail(400, 'Use a JPEG, PNG, or WebP photo.');
    if (file.buffer.length > 5 * 1024 * 1024) fail(400, 'The photo must be 5 MB or smaller.');
    const photo = { id: crypto.randomBytes(8).toString('hex'), mime };
    const dest = staffPhotoFile(person.id, photo, kind);
    if (!dest) fail(400, 'Could not save that photo.');
    const folder = path.dirname(dest);
    fs.mkdirSync(folder, { recursive: true });
    writeDurable(dest, file.buffer);
    fsyncDirectory(folder);
    removeStaffPhoto(person, kind);
    person.photo = photo;
    return { photoId: photo.id };
  }

  function readPhoto(person, kind) {
    const photo = person && person.photo;
    const dest = photo ? staffPhotoFile(person.id, photo, kind) : '';
    if (!dest || !fs.existsSync(dest)) fail(404, 'Photo not found.');
    return { mime: photo.mime, buffer: fs.readFileSync(dest) };
  }

  function ownerById(state, id) {
    return (state.owners || []).find((owner) => owner.id === id) || null;
  }

  function ownedProperty(state, ownerId, propertyId) {
    const property = (state.customers || []).find((item) => item.id === propertyId);
    if (!property || property.personal || !ownerId || property.ownerId !== ownerId) return null;
    return property;
  }

  function photoFile(jobId, photo) {
    const ext = photoExtension(photo && photo.mime);
    const root = path.resolve(dir, 'photos');
    const file = path.resolve(root, String(jobId || ''), `${photo && photo.id}${ext}`);
    const rel = path.relative(root, file);
    if (!ext || !photo || !/^[a-f0-9]{16}$/.test(photo.id) || rel.startsWith('..') || path.isAbsolute(rel)) return '';
    return file;
  }

  function requireActiveStaff(state, staffId) {
    const person = staffById(state, staffId);
    if (!person || !person.active) fail(400, 'Choose an active cleaner.');
    return person;
  }

  function assignProperty(job, property) {
    job.propertyId = property.id;
    job.propertyName = cleanText(property.propertyName || property.clientId || property.name || property.address, 160);
    job.clientCode = cleanText(property.clientId, 80);
    job.address = cleanText(property.address, 240);
  }

  function issuesFor(state, drafts, ignoreIds) {
    const skip = new Set(ignoreIds || []);
    const byName = new Map();
    drafts.forEach((draft) => {
      assignedIds(draft).forEach((staffId) => {
        const person = staffById(state, staffId);
        const name = person ? person.name : 'Cleaner';
        const row = byName.get(name) || { overlaps: 0, overlapOn: '' };
        const overlap = state.jobs.find((job) =>
          !skip.has(job.id) &&
          assignedIds(job).includes(staffId) &&
          job.date === draft.date &&
          rangesOverlap(job.startTime, job.durationMinutes, draft.startTime, draft.durationMinutes)
        );
        if (overlap) {
          row.overlaps += 1;
          if (!row.overlapOn) row.overlapOn = prettyDate(draft.date);
        }
        byName.set(name, row);
      });
    });
    const warnings = [];
    byName.forEach((row, name) => {
      if (row.overlaps) {
        const when = row.overlaps === 1 ? row.overlapOn : `${row.overlaps} days, first ${row.overlapOn}`;
        warnings.push(`${name} is already booked on ${when}.`);
      }
    });
    return warnings;
  }

  function isBlocked(state, staffId, date) {
    return state.blocks.some((item) =>
      item.staffId === staffId &&
      item.startDate <= date &&
      date <= item.endDate
    );
  }

  function assertBookable(state, drafts) {
    const hits = [];
    drafts.forEach((draft) => {
      assignedIds(draft).forEach((staffId) => {
        if (isBlocked(state, staffId, draft.date)) hits.push({ staffId, date: draft.date });
      });
    });
    if (!hits.length) return;
    hits.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.staffId).localeCompare(String(b.staffId)));
    const person = staffById(state, hits[0].staffId);
    const name = person ? person.name : 'This cleaner';
    const same = hits.filter((hit) => hit.staffId === hits[0].staffId);
    const first = prettyDate(same[0].date);
    const more = same.length > 1 ? ` and ${same.length - 1} other day${same.length === 2 ? '' : 's'}` : '';
    const others = [...new Set(hits.map((hit) => hit.staffId))].filter((id) => id !== hits[0].staffId);
    const also = others.length
      ? ` ${others.map((id) => (staffById(state, id) || {}).name || 'Another cleaner').join(' and ')} also blocked a selected day.`
      : '';
    fail(400, `${name} blocked ${first}${more}.${also} Choose another day or cleaner.`);
  }

  function collectStaff(state, input) {
    const ids = assignedIds(input);
    if (!ids.length) fail(400, 'Choose a cleaner.');
    ids.forEach((id) => requireActiveStaff(state, id));
    return ids;
  }

  function sameCrew(a, b) {
    const left = assignedIds(a).slice().sort();
    const right = assignedIds(b).slice().sort();
    return left.length === right.length && left.every((id, index) => id === right[index]);
  }

  function acknowledgeSeries(state, job) {
    const targets = job.seriesId
      ? state.jobs.filter((item) => item.seriesId === job.seriesId && sameCrew(item, job))
      : [job];
    targets.forEach((item) => applyStatus(item, 'acknowledged'));
    return targets.length;
  }

  function applyStatus(job, status) {
    const now = new Date().toISOString();
    if (status === 'scheduled') {
      job.status = 'scheduled';
      job.acknowledgedAt = null;
      job.completedAt = null;
      return;
    }
    if (status === 'acknowledged') {
      if (job.status === 'completed') return;
      job.status = 'acknowledged';
      job.acknowledgedAt = job.acknowledgedAt || now;
      return;
    }
    if (status === 'completed') {
      job.status = 'completed';
      job.acknowledgedAt = job.acknowledgedAt || now;
      job.completedAt = job.completedAt || now;
      return;
    }
    fail(400, 'Unknown status.');
  }

  return {
    file,
    view,
    createPersonal(input) {
      return mutate((state) => {
        if (!input.property || input.property.personal !== true) fail(400, 'Choose Personal.');
        const date = assertDate(input.date, 'Date');
        const startTime = assertStartTime(input.startTime);
        const duration = personalMinutes(startTime, input.endTime);
        const staffIds = personalStaff(state);
        const job = normalizeJob({
          id: newId('j'),
          personal: true,
          propertyId: input.property.id,
          date,
          startTime,
          durationMinutes: duration,
          staffIds,
          description: input.description,
          createdAt: new Date().toISOString()
        });
        const warnings = issuesFor(state, [job]);
        if (warnings.length && input.allowClash !== true) fail(409, warnings.join(' '));
        state.jobs.push(job);
        return { count: 1, firstDate: date, lastDate: date, seriesId: '', warnings, assignments: [] };
      });
    },
    createJobs(input) {
      return mutate((state) => {
        const date = assertDate(input.date, 'Date');
        const startTime = assertStartTime(input.startTime);
        const duration = parseInt(input.durationMinutes, 10);
        if (!Number.isInteger(duration) || duration < 15 || duration > 480) {
          fail(400, 'Duration must be between 15 minutes and 8 hours.');
        }
        const recurrence = String(input.recurrence || 'once');
        if (RECURRENCE_DAYS[recurrence] == null) fail(400, 'Choose how often this clean repeats.');
        const weeksAhead = Math.min(52, Math.max(1, parseInt(input.weeksAhead, 10) || 26));
        const staffIds = collectStaff(state, input);
        if (!input.property || !input.property.id) fail(400, 'Choose a property.');
        if (input.property.personal) fail(400, 'Use the personal time form for Personal.');
        const dates = occurrenceDates(date, recurrence, weeksAhead);
        const seriesId = dates.length > 1 ? newId('s') : '';
        const now = new Date().toISOString();
        const plan = alertPlan(date, input);
        const jobs = dates.map((day) => {
          const job = {
            id: newId('j'),
            seriesId,
            recurrence,
            propertyId: '',
            propertyName: '',
            clientCode: '',
            address: '',
            date: day,
            startTime,
            durationMinutes: duration,
            deepClean: input.deepClean === true,
            staffId: staffIds[0],
            staffIds: staffIds.slice(),
            status: 'scheduled',
            acknowledgedAt: null,
            completedAt: null,
            visitNote: cleanText(input.visitNote, 500),
            alertDate: plan ? addDays(day, plan.offset) : '',
            alertTime: plan ? plan.alertTime : '',
            payment: '',
            invoicedAt: null,
            paidAt: null,
            photos: [],
            createdAt: now
          };
          assignProperty(job, input.property);
          return job;
        });
        assertBookable(state, jobs);
        const warnings = issuesFor(state, jobs);
        if (warnings.length && input.allowClash !== true) fail(409, warnings.join(' '));
        state.jobs.push(...jobs);
        return {
          count: jobs.length,
          firstDate: jobs[0].date,
          lastDate: jobs[jobs.length - 1].date,
          seriesId,
          warnings,
          assignments: staffIds.map((staffId) => ({ staffId, jobs }))
        };
      });
    },
    updateJob(id, patch, property) {
      return mutate((state) => {
        const job = state.jobs.find((item) => item.id === id);
        if (!job) fail(404, 'Clean not found.');
        if (job.personal) return updatePersonal(state, job, patch, property);
        if (property && property.personal) fail(400, 'Book personal time as a new entry.');
        const nextStaff = Array.isArray(patch.staffIds) || patch.staffId ? collectStaff(state, patch) : null;
        if (patch.startTime) patch.startTime = assertStartTime(patch.startTime);
        if (patch.durationMinutes != null) {
          const duration = parseInt(patch.durationMinutes, 10);
          if (!Number.isInteger(duration) || duration < 15 || duration > 480) {
            fail(400, 'Duration must be between 15 minutes and 8 hours.');
          }
          patch.durationMinutes = duration;
        }
        if (patch.date) assertDate(patch.date, 'Date');
        const hasAlert = Object.prototype.hasOwnProperty.call(patch, 'alertDate') || Object.prototype.hasOwnProperty.call(patch, 'alertTime');
        const anchorDate = patch.date || job.date;
        const plan = hasAlert ? alertPlan(anchorDate, patch) : null;
        const future = patch.applyTo === 'future' && job.seriesId;
        const targets = future
          ? state.jobs.filter((item) => item.seriesId === job.seriesId && item.date >= job.date)
          : [job];
        // Moving "this and future" shifts every later visit by the same number of days to keep the cadence.
        const shift = patch.date && patch.date !== job.date ? daysBetween(job.date, patch.date) : 0;
        const nextDate = new Map(targets.map((item) => [item.id, shift ? addDays(item.date, shift) : item.date]));
        const previousCrew = new Map(targets.map((item) => [item.id, assignedIds(item).slice()]));
        const scheduleChange = Boolean(nextStaff || shift || patch.startTime || patch.durationMinutes != null);
        if (nextStaff || shift) {
          assertBookable(state, targets.map((item) => ({
            staffIds: nextStaff || assignedIds(item),
            date: nextDate.get(item.id)
          })));
        }
        if (scheduleChange) {
          const drafts = targets.map((item) => ({
            staffIds: nextStaff || assignedIds(item),
            date: nextDate.get(item.id),
            startTime: patch.startTime || item.startTime,
            durationMinutes: patch.durationMinutes != null ? patch.durationMinutes : item.durationMinutes
          }));
          const warnings = issuesFor(state, drafts, targets.map((item) => item.id));
          if (warnings.length && patch.allowClash !== true) fail(409, warnings.join(' '));
        }
        if (patch.status === 'acknowledged' && job.status === 'completed') {
          job.status = 'acknowledged';
          job.acknowledgedAt = job.acknowledgedAt || new Date().toISOString();
          job.completedAt = null;
        } else if (patch.status === 'acknowledged') acknowledgeSeries(state, job);
        else if (patch.status) applyStatus(job, patch.status);
        targets.forEach((item) => {
          let material = false;
          if (patch.startTime && item.startTime !== patch.startTime) {
            item.startTime = patch.startTime;
            material = true;
          }
          if (patch.durationMinutes && item.lengthPending) {
            item.lengthPending = false;
            material = true;
          }
          if (patch.durationMinutes && item.durationMinutes !== patch.durationMinutes) {
            item.durationMinutes = patch.durationMinutes;
            material = true;
          }
          if (typeof patch.deepClean === 'boolean' && Boolean(item.deepClean) !== patch.deepClean) {
            item.deepClean = patch.deepClean;
            material = true;
          }
          if (nextStaff && assignedIds(item).join('\n') !== nextStaff.join('\n')) {
            item.staffIds = nextStaff.slice();
            item.staffId = nextStaff[0];
            material = true;
          }
          if (property && item.propertyId !== property.id) {
            assignProperty(item, property);
            material = true;
          }
          if (Object.prototype.hasOwnProperty.call(patch, 'visitNote')) {
            item.visitNote = cleanText(patch.visitNote, 500);
          }
          const movedTo = nextDate.get(item.id);
          if (hasAlert) {
            item.alertDate = plan ? addDays(movedTo, plan.offset) : '';
            item.alertTime = plan ? plan.alertTime : '';
          } else if (movedTo !== item.date && item.alertDate) {
            item.alertDate = addDays(item.alertDate, daysBetween(item.date, movedTo));
          }
          if (movedTo !== item.date) {
            item.date = movedTo;
            material = true;
          }
          if (material && item.status !== 'completed') {
            item.status = 'scheduled';
            item.acknowledgedAt = null;
            item.completedAt = null;
          }
        });
        const warnings = issuesFor(state, targets, targets.map((item) => item.id));
        const added = new Map();
        targets.forEach((item) => {
          const prior = previousCrew.get(item.id) || [];
          assignedIds(item).forEach((staffId) => {
            if (prior.includes(staffId)) return;
            const list = added.get(staffId) || [];
            list.push(item);
            added.set(staffId, list);
          });
        });
        return {
          count: targets.length,
          warnings,
          assignments: [...added.entries()].map(([staffId, jobs]) => ({ staffId, jobs }))
        };
      });
    },
    deleteJobs(id, scope) {
      return mutate((state) => {
        const job = state.jobs.find((item) => item.id === id);
        if (!job) fail(404, 'Clean not found.');
        const before = state.jobs.length;
        const removed = scope === 'future' && job.seriesId
          ? state.jobs.filter((item) => item.seriesId === job.seriesId && item.date >= job.date)
          : state.jobs.filter((item) => item.id === id);
        const removedIds = new Set(removed.map((item) => item.id));
        state.jobs = state.jobs.filter((item) => !removedIds.has(item.id));
        removed.forEach((item) => {
          fs.rmSync(path.join(dir, 'photos', item.id), { recursive: true, force: true });
        });
        return { removed: before - state.jobs.length };
      });
    },
    extendSeries(id, weeks) {
      return mutate((state) => {
        const job = state.jobs.find((item) => item.id === id);
        if (!job) fail(404, 'Clean not found.');
        if (!job.seriesId || !RECURRENCE_DAYS[job.recurrence]) fail(400, 'This clean does not repeat.');
        const step = RECURRENCE_DAYS[job.recurrence];
        const series = state.jobs.filter((item) => item.seriesId === job.seriesId).sort((a, b) => a.date.localeCompare(b.date));
        const span = Math.min(52, Math.max(1, parseInt(weeks, 10) || 12));
        if (series.length >= 80) fail(400, 'This repeat is already scheduled far ahead.');
        const last = series[series.length - 1];
        const endExclusive = addDays(last.date, span * 7 + 1);
        const alertOffset = last.alertDate && last.alertTime ? daysBetween(last.date, last.alertDate) : null;
        const created = [];
        for (let date = addDays(last.date, step); date < endExclusive && series.length + created.length < 80 && created.length < MAX_OCCURRENCES; date = addDays(date, step)) {
          if (assignedIds(last).some((id) => isBlocked(state, id, date))) continue;
          created.push({
            ...last,
            id: newId('j'),
            date,
            alertDate: alertOffset == null ? '' : addDays(date, alertOffset),
            alertTime: alertOffset == null ? '' : last.alertTime,
            status: 'scheduled',
            acknowledgedAt: null,
            completedAt: null,
            payment: '',
            invoicedAt: null,
            paidAt: null,
            photos: [],
            createdAt: new Date().toISOString()
          });
        }
        if (!created.length) fail(400, 'Nothing new to add.');
        state.jobs.push(...created);
        return {
          added: created.length,
          lastDate: created[created.length - 1].date,
          assignments: assignedIds(last).map((staffId) => ({ staffId, jobs: created }))
        };
      });
    },
    setStatus(id, status, staffId) {
      return mutate((state) => {
        const job = findJob(state, id, staffId);
        if (!job) fail(404, 'Clean not found.');
        const count = status === 'acknowledged' ? acknowledgeSeries(state, job) : (applyStatus(job, status), 1);
        return { id: job.id, status: job.status, acknowledgedAt: job.acknowledgedAt, completedAt: job.completedAt, count };
      });
    },
    addJobPhotos(id, staffId, files) {
      return mutate((state) => {
        const job = findJob(state, id, staffId);
        if (!job) fail(404, 'Clean not found.');
        const incoming = Array.isArray(files) ? files : [];
        if (!incoming.length) fail(400, 'Choose a photo to upload.');
        if (!Array.isArray(job.photos)) job.photos = [];
        if (job.photos.length + incoming.length > 12) fail(400, 'This clean can hold 12 photos.');
        const written = [];
        try {
          incoming.forEach((file) => {
            const mime = file && file.mime;
            if (!photoExtension(mime) || !Buffer.isBuffer(file.buffer) || !file.buffer.length) fail(400, 'Use a JPEG, PNG, or WebP photo.');
            if (file.buffer.length > 8 * 1024 * 1024) fail(400, 'Each photo must be 8 MB or smaller.');
            const photo = {
              id: crypto.randomBytes(8).toString('hex'),
              name: cleanText(file.name, 120) || 'photo',
              mime,
              createdAt: new Date().toISOString()
            };
            const dest = photoFile(job.id, photo);
            if (!dest) fail(400, 'Could not save that photo.');
            const folder = path.dirname(dest);
            fs.mkdirSync(folder, { recursive: true });
            written.push(dest);
            writeDurable(dest, file.buffer);
            fsyncDirectory(folder);
            job.photos.push(photo);
          });
        } catch (err) {
          written.forEach((dest) => fs.rmSync(dest, { force: true }));
          throw err;
        }
        return { photos: job.photos.map((photo) => ({ id: photo.id, name: photo.name, mime: photo.mime })) };
      });
    },
    readJobPhoto(id, photoId, staffId) {
      return view((state) => {
        const job = findJob(state, id, staffId);
        if (!job) fail(404, 'Photo not found.');
        const photo = (job.photos || []).find((item) => item.id === String(photoId || '').toLowerCase());
        if (!photo) fail(404, 'Photo not found.');
        const dest = photoFile(job.id, photo);
        if (!dest || !fs.existsSync(dest)) fail(404, 'Photo not found.');
        return { mime: photo.mime, buffer: fs.readFileSync(dest) };
      });
    },
    setPayment(id, payment) {
      return mutate((state) => {
        const job = state.jobs.find((item) => item.id === id);
        if (!job) fail(404, 'Clean not found.');
        if (job.personal) fail(400, 'Personal time is not billed.');
        const now = new Date().toISOString();
        if (payment === 'none') {
          job.payment = '';
          job.invoicedAt = null;
          job.paidAt = null;
        } else if (payment === 'invoiced') {
          job.payment = 'invoiced';
          job.invoicedAt = job.invoicedAt || now;
          job.paidAt = null;
        } else if (payment === 'paid') {
          job.payment = 'paid';
          job.invoicedAt = job.invoicedAt || now;
          job.paidAt = job.paidAt || now;
        } else {
          fail(400, 'Choose invoice sent or paid.');
        }
        return { id: job.id, payment: job.payment || '', invoicedAt: job.invoicedAt, paidAt: job.paidAt };
      });
    },
    report(today) {
      return view((state) => buildReport(state.jobs, state.staff, today, state.customers));
    },
    cleanedTotals() {
      return view((state) => cleanedTotals(state.jobs));
    },
    bookedTotals() {
      return view((state) => {
        const totals = {};
        (state.jobs || []).forEach((job) => {
          if (!job.personal && job.status !== 'completed' && job.propertyId) totals[job.propertyId] = (totals[job.propertyId] || 0) + 1;
        });
        return totals;
      });
    },
    invoiceQueue(today) {
      return view((state) => buildInvoiceQueue(state.jobs, state.staff, state.customers, today));
    },
    setCalendarSync(on, staffId) {
      return mutate((state) => {
        if (!staffId) {
          state.calendarSync = on === true;
          return { calendarSync: state.calendarSync };
        }
        const person = staffById(state, staffId);
        if (!person) fail(404, 'Cleaner not found.');
        person.calendarSync = on === true;
        return { calendarSync: person.calendarSync };
      });
    },
    unacknowledge(id, staffId) {
      return mutate((state) => {
        const job = findJob(state, id, staffId);
        if (!job) fail(404, 'Clean not found.');
        if (job.status !== 'acknowledged') fail(400, 'This clean is not acknowledged.');
        applyStatus(job, 'scheduled');
        return { id: job.id, status: job.status, acknowledgedAt: job.acknowledgedAt, completedAt: job.completedAt };
      });
    },
    addBlock(input) {
      return mutate((state) => {
        const person = requireActiveStaff(state, input.staffId);
        const startDate = assertDate(input.startDate, 'Start date');
        const endDate = assertDate(input.endDate || startDate, 'End date');
        if (endDate < startDate) fail(400, 'The end date is before the start date.');
        const [ys, ms, ds] = startDate.split('-').map(Number);
        const [ye, me, de] = endDate.split('-').map(Number);
        const span = Math.round((Date.UTC(ye, me - 1, de) - Date.UTC(ys, ms - 1, ds)) / 86400000);
        if (span > 120) fail(400, 'Block 120 days or fewer at a time.');
        const covered = state.blocks.some((block) =>
          block.staffId === person.id && block.startDate <= startDate && endDate <= block.endDate
        );
        if (covered) fail(400, 'Those dates are already blocked.');
        const block = {
          id: newId('b'),
          staffId: person.id,
          startDate,
          endDate,
          note: cleanText(input.note, 200),
          createdAt: new Date().toISOString()
        };
        state.blocks.push(block);
        return block;
      });
    },
    deleteBlock(id, staffId) {
      return mutate((state) => {
        const block = state.blocks.find((item) => item.id === id && (!staffId || item.staffId === staffId));
        if (!block) fail(404, 'Blocked dates not found.');
        state.blocks = state.blocks.filter((item) => item.id !== id);
        return { removed: 1 };
      });
    },
    addStaff(name) {
      return mutate((state) => {
        const clean = cleanName(name);
        if (state.staff.some((person) => person.name.toLowerCase() === clean.toLowerCase())) {
          fail(400, `${clean} is already on the team.`);
        }
        const person = {
          id: slug(clean) || 'staff',
          name: clean,
          email: '',
          emailAlerts: false,
          token: newStaffCode(new Set(state.staff.map((item) => String(item.token || '').toLowerCase()))),
          color: COLORS[state.staff.length % COLORS.length],
          phone: '',
          startDate: new Date().toISOString().slice(0, 10),
          avatar: freeAvatar(state.staff, state.staff.length),
          photo: null,
          active: true,
          createdAt: new Date().toISOString()
        };
        const base = person.id;
        let n = 2;
        while (state.staff.some((item) => item.id === person.id)) {
          person.id = `${base}-${n++}`;
        }
        state.staff.push(person);
        return person;
      });
    },
    updateStaff(id, patch) {
      return mutate((state) => {
        const person = staffById(state, id);
        if (!person) fail(404, 'Cleaner not found.');
        if (patch.name) {
          const clean = cleanName(patch.name);
          if (state.staff.some((item) => item.id !== id && item.name.toLowerCase() === clean.toLowerCase())) {
            fail(400, `${clean} is already on the team.`);
          }
          person.name = clean;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'email')) {
          const raw = String(patch.email || '').trim();
          if (raw && !storedEmail(raw)) fail(400, 'Enter a valid email address.');
          person.email = storedEmail(raw);
          if (!person.email) person.emailAlerts = false;
        }
        if (typeof patch.emailAlerts === 'boolean') {
          if (patch.emailAlerts && !person.email) fail(400, 'Add an email address before turning alerts on.');
          person.emailAlerts = patch.emailAlerts;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'phone')) {
          const raw = String(patch.phone || '').trim();
          if (raw && !storedPhone(raw)) fail(400, 'Enter a valid phone number.');
          person.phone = storedPhone(raw);
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'startDate')) {
          if (patch.startDate && !isIsoDate(patch.startDate)) fail(400, 'Enter a valid start date.');
          person.startDate = patch.startDate ? String(patch.startDate) : '';
        }
        if (patch.avatar) {
          if (!AVATARS.includes(patch.avatar)) fail(400, 'Choose one of the characters.');
          person.avatar = patch.avatar;
          removeStaffPhoto(person);
        }
        if (typeof patch.active === 'boolean') person.active = patch.active;
        if (patch.rotateToken) person.token = newStaffCode(new Set(state.staff.map((item) => String(item.token || '').toLowerCase())));
        return person;
      });
    },
    deleteStaff(id, today) {
      return mutate((state) => {
        const person = staffById(state, id);
        if (!person) fail(404, 'Cleaner not found.');
        if (person.name.toLowerCase() === 'petra') fail(400, 'Petra is the admin and cannot be deleted.');
        const anchor = isIsoDate(today) ? String(today) : new Date().toISOString().slice(0, 10);
        let kept = 0;
        let unassigned = 0;
        let leftEmpty = 0;
        state.jobs.forEach((job) => {
          const ids = assignedIds(job);
          if (!ids.includes(id)) return;
          const rest = ids.filter((item) => item !== id);
          job.staffIds = rest;
          job.staffId = rest[0] || '';
          if (job.personal) return;
          if (job.status === 'completed' || job.date < anchor) {
            const former = Array.isArray(job.formerStaff) ? job.formerStaff : [];
            job.formerStaff = former.filter((item) => item.id !== id).concat({ id, name: person.name });
            kept += 1;
            return;
          }
          unassigned += 1;
          if (!rest.length) {
            leftEmpty += 1;
            job.status = 'scheduled';
            job.acknowledgedAt = null;
          }
        });
        const blocksBefore = state.blocks.length;
        state.blocks = state.blocks.filter((block) => block.staffId !== id);
        state.staff = state.staff.filter((item) => item.id !== id);
        const folder = staffPhotoFolder(id);
        if (folder) fs.rmSync(folder, { recursive: true, force: true });
        return {
          removed: 1,
          name: person.name,
          pastKept: kept,
          futureUnassigned: unassigned,
          futureNowEmpty: leftEmpty,
          blocksRemoved: blocksBefore - state.blocks.length
        };
      });
    },
    setStaffPhoto(id, file) {
      return mutate((state) => {
        const person = staffById(state, id);
        if (!person) fail(404, 'Cleaner not found.');
        return savePhoto(person, file, 'staff');
      });
    },
    clearStaffPhoto(id) {
      return mutate((state) => {
        const person = staffById(state, id);
        if (!person) fail(404, 'Cleaner not found.');
        removeStaffPhoto(person);
        return { photoId: '' };
      });
    },
    readStaffPhoto(id) {
      return view((state) => readPhoto(staffById(state, id), 'staff'));
    },
    listOwners() {
      return view((state) => state.owners || []);
    },
    addOwner(input) {
      return mutate((state) => {
        if (!Array.isArray(state.owners)) state.owners = [];
        const name = cleanText(input && input.name, 80);
        if (!name) fail(400, 'Enter the owner name.');
        if (state.owners.some((owner) => owner.name.toLowerCase() === name.toLowerCase())) fail(400, `${name} is already an owner.`);
        const rawEmail = String((input && input.email) || '').trim();
        if (rawEmail && !storedEmail(rawEmail)) fail(400, 'Enter a valid email address.');
        const rawPhone = String((input && input.phone) || '').trim();
        if (rawPhone && !storedPhone(rawPhone)) fail(400, 'Enter a valid phone number.');
        const owner = {
          id: `o_${crypto.randomBytes(6).toString('hex')}`,
          name,
          email: storedEmail(rawEmail),
          phone: storedPhone(rawPhone),
          avatar: freeAvatar(state.owners, state.owners.length),
          photo: null,
          token: newOwnerToken(new Set(state.owners.map((item) => item.token))),
          createdAt: new Date().toISOString()
        };
        state.owners.push(owner);
        return owner;
      });
    },
    updateOwner(id, patch) {
      return mutate((state) => {
        const owner = ownerById(state, id);
        if (!owner) fail(404, 'Owner not found.');
        if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
          const name = cleanText(patch.name, 80);
          if (!name) fail(400, 'Enter the owner name.');
          if (state.owners.some((item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) fail(400, `${name} is already an owner.`);
          owner.name = name;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'email')) {
          const raw = String(patch.email || '').trim();
          if (raw && !storedEmail(raw)) fail(400, 'Enter a valid email address.');
          owner.email = storedEmail(raw);
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'phone')) {
          const raw = String(patch.phone || '').trim();
          if (raw && !storedPhone(raw)) fail(400, 'Enter a valid phone number.');
          owner.phone = storedPhone(raw);
        }
        if (patch.avatar) {
          if (!AVATARS.includes(patch.avatar)) fail(400, 'Choose one of the characters.');
          owner.avatar = patch.avatar;
          removeStaffPhoto(owner, 'owners');
        }
        if (patch.rotateToken) owner.token = newOwnerToken(new Set(state.owners.map((item) => item.token)));
        return owner;
      });
    },
    deleteOwner(id) {
      return mutate((state) => {
        const owner = ownerById(state, id);
        if (!owner) fail(404, 'Owner not found.');
        let released = 0;
        (state.customers || []).forEach((customer) => {
          if (customer.ownerId !== id) return;
          customer.ownerId = '';
          released += 1;
        });
        state.owners = state.owners.filter((item) => item.id !== id);
        const folder = staffPhotoFolder(id, 'owners');
        if (folder) fs.rmSync(folder, { recursive: true, force: true });
        return { removed: 1, name: owner.name, propertiesReleased: released };
      });
    },
    setOwnerPhoto(id, file) {
      return mutate((state) => {
        const owner = ownerById(state, id);
        if (!owner) fail(404, 'Owner not found.');
        return savePhoto(owner, file, 'owners');
      });
    },
    clearOwnerPhoto(id) {
      return mutate((state) => {
        const owner = ownerById(state, id);
        if (!owner) fail(404, 'Owner not found.');
        removeStaffPhoto(owner, 'owners');
        return { photoId: '' };
      });
    },
    readOwnerPhoto(id) {
      return view((state) => readPhoto(ownerById(state, id), 'owners'));
    },
    findOwnerByToken(token) {
      return view((state) => {
        const clean = String(token || '').toLowerCase();
        if (!/^[a-f0-9]{32}$/.test(clean)) return null;
        return (state.owners || []).find((owner) => passwordsMatch(clean, owner.token)) || null;
      });
    },
    checkInPlan() {
      return view((state) => {
        const plan = planCheckIns(state.jobs, state.checkIns);
        const byJob = {};
        plan.byJob.forEach((checkIn, jobId) => {
          byJob[jobId] = { id: checkIn.id, date: checkIn.date, time: checkIn.time };
        });
        return byJob;
      });
    },
    ownerCheckIns(ownerId, range) {
      return view((state) => {
        const from = assertDate(range.from, 'From');
        const to = assertDate(range.to, 'To');
        const ids = new Set((state.customers || []).filter((item) => !item.personal && item.ownerId === ownerId).map((item) => item.id));
        const plan = planCheckIns(state.jobs, state.checkIns);
        return (state.checkIns || [])
          .filter((item) => ids.has(item.propertyId) && item.date >= from && item.date <= to)
          .map((item) => {
            const clean = plan.byCheckIn.get(item.id);
            const shown = clean && plan.byJob.get(clean.id);
            return {
              ...item,
              cleanId: clean ? clean.id : '',
              cleanDate: clean ? clean.date : '',
              cleanStartTime: clean ? clean.startTime : '',
              superseded: Boolean(clean && shown && shown.id !== item.id)
            };
          });
      });
    },
    addOwnerCheckIn(ownerId, input, today) {
      return mutate((state) => {
        if (!ownerById(state, ownerId)) fail(401, 'This link is not valid.');
        const property = ownedProperty(state, ownerId, String(input.propertyId || ''));
        if (!property) fail(404, 'Choose one of your properties.');
        const date = assertDate(input.date, 'Date');
        if (date < today) fail(400, 'Pick today or a later date.');
        const rawTime = String(input.time || '');
        if (rawTime && !isTime(rawTime)) fail(400, 'Choose a check-in time, or leave it blank.');
        const checkIn = normalizeCheckIn({
          id: newId('ci'),
          propertyId: property.id,
          date,
          time: rawTime,
          ownerId,
          createdAt: new Date().toISOString()
        });
        const label = property.propertyName || property.name || 'this property';
        if ((state.checkIns || []).some((item) => item.propertyId === property.id && item.date === date)) {
          fail(400, `${label} already has a check-in on that day.`);
        }
        const plan = planCheckIns(state.jobs, [...(state.checkIns || []), checkIn]);
        const clean = plan.byCheckIn.get(checkIn.id);
        if (!clean) fail(400, `Add the CHECK OUT clean for ${label} before this check-in first.`);
        const sibling = (state.checkIns || []).find((item) => plan.byCheckIn.get(item.id) === clean);
        if (sibling) {
          fail(400, `The ${label} clean on ${clean.date} already has a check-in on ${sibling.date}. Remove that one first, or add a CHECK OUT between them.`);
        }
        state.checkIns = [...(state.checkIns || []), checkIn];
        return { checkIn, cleanId: clean.id };
      });
    },
    deleteOwnerCheckIn(ownerId, id, today) {
      return mutate((state) => {
        const checkIn = (state.checkIns || []).find((item) => item.id === id);
        if (!checkIn || !ownedProperty(state, ownerId, checkIn.propertyId)) fail(404, 'Check-in not found.');
        if (checkIn.date < today) fail(400, 'Past check-ins cannot be removed.');
        state.checkIns = state.checkIns.filter((item) => item.id !== id);
        return { removed: 1 };
      });
    },
    ownerView(ownerId, range) {
      return view((state) => {
        const from = assertDate(range.from, 'From');
        const to = assertDate(range.to, 'To');
        if (to < from) fail(400, 'The date range is backwards.');
        const properties = (state.customers || []).filter((item) => !item.personal && item.ownerId === ownerId);
        const ids = new Set(properties.map((item) => item.id));
        const jobs = state.jobs
          .filter((job) => !job.personal && ids.has(job.propertyId) && job.date >= from && job.date <= to)
          .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
        return { properties, jobs };
      });
    },
    createOwnerJob(ownerId, input, today) {
      return mutate((state) => {
        const owner = ownerById(state, ownerId);
        if (!owner) fail(401, 'This link is not valid.');
        const property = ownedProperty(state, ownerId, String(input.propertyId || ''));
        if (!property) fail(404, 'Choose one of your properties.');
        const date = assertDate(input.date, 'Date');
        if (date < today) fail(400, 'Pick today or a later date.');
        const startTime = assertStartTime(input.startTime);
        const job = normalizeJob({
          id: newId('j'),
          recurrence: 'once',
          date,
          startTime,
          durationMinutes: OWNER_PLACEHOLDER_MINUTES,
          lengthPending: true,
          staffIds: [],
          status: 'scheduled',
          bookedByOwner: owner.id,
          createdAt: new Date().toISOString()
        });
        assignProperty(job, property);
        state.jobs.push(job);
        return { job };
      });
    },
    deleteOwnerJob(ownerId, jobId, today) {
      return mutate((state) => {
        const job = state.jobs.find((item) => item.id === jobId);
        if (!job || job.personal || !ownedProperty(state, ownerId, job.propertyId)) fail(404, 'Clean not found.');
        if (job.status === 'completed') fail(400, 'This clean is already completed.');
        if (job.date < today) fail(400, 'Past cleans cannot be removed.');
        state.jobs = state.jobs.filter((item) => item.id !== jobId);
        fs.rmSync(path.join(dir, 'photos', job.id), { recursive: true, force: true });
        return { removed: 1, date: job.date, propertyName: job.propertyName, staffIds: assignedIds(job) };
      });
    },
    listCustomers() {
      return view((state) => state.customers || []);
    },
    listJobs() {
      return view((state) => state.jobs || []);
    },
    seedCustomers(incoming) {
      return mutate((state) => {
        if (Array.isArray(state.customers)) return { seeded: false, count: state.customers.length };
        const seeded = normalizeCustomers((incoming || []).map(customerFromImport).filter(Boolean));
        state.customers = seeded;
        return { seeded: true, count: seeded.length };
      });
    },
    adoptManagementClients(incoming) {
      return mutate((state) => {
        if (state.customersSource === 'management-clients') {
          return { synced: false, count: (state.customers || []).length };
        }
        const list = Array.isArray(incoming) ? incoming.filter((item) => item && item.client) : [];
        if (!list.length) return { synced: false, count: (state.customers || []).length };
        const existing = Array.isArray(state.customers) ? state.customers : [];
        const byId = new Map(existing.map((customer) => [customer.id, customer]));
        const byLabel = new Map();
        existing.forEach((customer) => {
          [customer.id, customer.propertyName, customer.name].forEach((key) => {
            const label = String(key || '').trim().toLowerCase();
            if (label && !byLabel.has(label)) byLabel.set(label, customer);
          });
        });
        const next = list.map((item) => {
          const match = byId.get(item.id) || byLabel.get(String(item.client).trim().toLowerCase()) || null;
          return {
            id: match ? match.id : item.id,
            name: item.client,
            propertyName: item.client,
            address: item.address,
            phone: match ? match.phone : '',
            doorCode: match ? match.doorCode : '',
            cleanerPay: match ? match.cleanerPay : '',
            invoice: match ? match.invoice === true : false,
            notes: match ? match.notes : '',
            frequency: match ? match.frequency : '',
            cleaner: match ? match.cleaner : '',
            ownerId: match ? match.ownerId : '',
            createdAt: match ? match.createdAt : '',
            ...(match ? normalizeManagementFields(match) : {})
          };
        });
        state.customers = normalizeCustomers(next);
        state.customersSource = 'management-clients';
        return { synced: true, count: state.customers.length };
      });
    },
    mergeExtraProperties() {
      return mutate((state) => {
        if (state.extraProperties === 'siesta-rentals') {
          return { added: 0, total: EXTRA_PROPERTIES.length };
        }
        if (!Array.isArray(state.customers)) state.customers = [];
        const names = new Set();
        state.customers.forEach((customer) => {
          [customer.propertyName, customer.name].forEach((value) => {
            const key = String(value || '').trim().toLowerCase();
            if (key) names.add(key);
          });
        });
        let added = 0;
        EXTRA_PROPERTIES.forEach(([propertyName, address]) => {
          if (names.has(propertyName.toLowerCase())) return;
          const customer = normalizeCustomer({
            id: slug(propertyName),
            name: propertyName,
            propertyName,
            address
          });
          let n = 2;
          while (state.customers.some((item) => item.id === customer.id)) customer.id = `${slug(propertyName)}-${n++}`;
          state.customers.push(customer);
          names.add(propertyName.toLowerCase());
          added += 1;
        });
        state.customers.sort((a, b) => String(a.propertyName || a.name).localeCompare(String(b.propertyName || b.name), undefined, { numeric: true, sensitivity: 'base' }));
        state.extraProperties = 'siesta-rentals';
        return { added, total: EXTRA_PROPERTIES.length };
      });
    },
    backfillPropertyNames(catalog) {
      return enqueue(() => {
        const state = read();
        if (!Array.isArray(state.customers)) return { updated: 0 };
        const byId = new Map();
        (catalog || []).forEach((item) => {
          if (item && item.id) byId.set(item.id, item);
        });
        let updated = 0;
        state.customers.forEach((customer) => {
          if (customer.propertyName) return;
          const source = byId.get(customer.id);
          const label = cleanText(source && (source.clientId || source.label), 160);
          const owner = cleanText(source && source.name, 160);
          if (owner && customer.name && customer.name.toLowerCase() !== owner.toLowerCase()) {
            customer.propertyName = customer.name;
            updated += 1;
            return;
          }
          if (!label) return;
          customer.propertyName = label;
          updated += 1;
        });
        state.jobs.forEach((job) => {
          const customer = state.customers.find((item) => item.id === job.propertyId);
          const label = customer && customer.propertyName;
          if (label && job.propertyName !== label) {
            job.propertyName = label;
            updated += 1;
          }
        });
        if (updated) writeFile(state);
        return { updated };
      });
    },
    addCustomer(input) {
      return mutate((state) => {
        const name = cleanText(input && input.name, 160);
        const address = cleanText(input && input.address, 1000);
        if (!name) fail(400, 'Enter the customer name.');
        if (!address) fail(400, 'Enter the address.');
        if (!Array.isArray(state.customers)) state.customers = [];
        if (state.customers.some((item) => item.name.toLowerCase() === name.toLowerCase() && item.address.toLowerCase() === address.toLowerCase())) {
          fail(400, 'That customer is already on the list.');
        }
        const customer = normalizeCustomer({
          id: slug(name),
          name,
          propertyName: name,
          address,
          doorCode: input.doorCode,
          cleanerPay: input.cleanerPay,
          invoice: input.invoice === true,
          notes: input.notes
        });
        const ownerId = String((input && input.ownerId) || '');
        if (ownerId && !ownerById(state, ownerId)) fail(400, 'Choose an owner from the list.');
        customer.ownerId = ownerId;
        let n = 2;
        while (state.customers.some((item) => item.id === customer.id)) customer.id = `${slug(name)}-${n++}`;
        state.customers.push(customer);
        state.customers.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        return customer;
      });
    },
    updateCustomer(id, patch) {
      return mutate((state) => {
        const customers = state.customers || [];
        const customer = customers.find((item) => item.id === id);
        if (!customer) fail(404, 'Customer not found.');
        if (customer.personal) fail(400, 'Personal is built in and cannot be edited.');
        const name = Object.prototype.hasOwnProperty.call(patch, 'name') ? cleanText(patch.name, 160) : customer.name;
        const address = Object.prototype.hasOwnProperty.call(patch, 'address') ? cleanText(patch.address, 1000) : customer.address;
        if (!name && !Object.prototype.hasOwnProperty.call(patch, 'propertyName')) fail(400, 'Enter the client.');
        if (customers.some((item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase() && item.address.toLowerCase() === address.toLowerCase())) {
          fail(400, 'That customer is already on the list.');
        }
        customer.name = name;
        if (Object.prototype.hasOwnProperty.call(patch, 'propertyName')) {
          const label = cleanText(patch.propertyName, 160);
          if (!label) fail(400, 'Enter the client.');
          customer.propertyName = label;
          customer.name = label;
        }
        customer.address = address;
        if (customer.propertyName) {
          state.jobs.forEach((job) => {
            if (job.propertyId === customer.id) job.propertyName = customer.propertyName;
          });
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'doorCode')) customer.doorCode = cleanText(patch.doorCode, 80);
        if (Object.prototype.hasOwnProperty.call(patch, 'cleanerPay')) customer.cleanerPay = cleanText(patch.cleanerPay, 40);
        if (typeof patch.invoice === 'boolean') customer.invoice = patch.invoice;
        if (Object.prototype.hasOwnProperty.call(patch, 'notes')) customer.notes = cleanText(patch.notes, 4000);
        if (Object.prototype.hasOwnProperty.call(patch, 'ownerId')) {
          const ownerId = String(patch.ownerId || '');
          if (ownerId && !ownerById(state, ownerId)) fail(400, 'Choose an owner from the list.');
          customer.ownerId = ownerId;
        }
        return customer;
      });
    },
    updateCustomerManagement(id, patch) {
      return mutate((state) => {
        const customers = state.customers || [];
        const customer = customers.find((item) => item.id === id);
        if (!customer || customer.personal) fail(404, 'Property not found.');
        const body = patch && typeof patch === 'object' ? patch : {};
        if (Object.prototype.hasOwnProperty.call(body, 'billToName')) customer.billToName = cleanText(body.billToName, 160);
        if (Object.prototype.hasOwnProperty.call(body, 'email')) customer.email = cleanText(body.email, 120).toLowerCase();
        if (Object.prototype.hasOwnProperty.call(body, 'depositName')) customer.depositName = cleanText(body.depositName, 120);
        if (Object.prototype.hasOwnProperty.call(body, 'invoiceCode')) customer.invoiceCode = cleanText(body.invoiceCode, 40);
        if (Object.prototype.hasOwnProperty.call(body, 'nextInv')) {
          customer.nextInv = Math.max(0, Math.min(9999, parseInt(body.nextInv, 10) || 0));
        }
        if (Object.prototype.hasOwnProperty.call(body, 'billingTotal')) customer.billingTotal = cleanText(body.billingTotal, 40);
        Object.assign(customer, normalizeManagementFields(customer));
        return presentManagementProperty(customer, state.owners || []);
      });
    },
    advanceCustomerNextInv(id) {
      return mutate((state) => {
        const customers = state.customers || [];
        const customer = customers.find((item) => item.id === id);
        if (!customer || customer.personal) fail(404, 'Property not found.');
        const current = Math.max(0, Math.min(9999, parseInt(customer.nextInv, 10) || 0));
        customer.nextInv = Math.min(9999, current + 1);
        Object.assign(customer, normalizeManagementFields(customer));
        return presentManagementProperty(customer, state.owners || []);
      });
    },
    deleteCustomer(id) {
      return mutate((state) => {
        const customers = state.customers || [];
        const customer = customers.find((item) => item.id === id);
        if (!customer) fail(404, 'Customer not found.');
        if (customer.personal) fail(400, 'Personal is built in and cannot be deleted.');
        state.customers = customers.filter((item) => item.id !== id);
        return { removed: 1 };
      });
    },
    findByToken(token) {
      return view((state) => {
        if (!token) return null;
        return state.staff.find((person) => person.active && passwordsMatch(token, person.token)) || null;
      });
    },
    getJob(id, staffId) {
      return view((state) => {
        const job = findJob(state, id, staffId);
        if (!job) fail(404, 'Clean not found.');
        return { job, staff: state.staff };
      });
    },
    snapshot(range) {
      return view((state) => {
        const from = assertDate(range.from, 'From');
        const to = assertDate(range.to, 'To');
        if (to < from) fail(400, 'The week range is backwards.');
        const blockFrom = range.blockFrom ? assertDate(range.blockFrom, 'Block from') : from;
        const blockTo = range.blockTo ? assertDate(range.blockTo, 'Block to') : to;
        const jobs = state.jobs
          .filter((job) => job.date >= from && job.date <= to)
          .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
        const blocks = state.blocks
          .filter((block) => block.startDate <= blockTo && block.endDate >= blockFrom)
          .sort((a, b) => a.startDate.localeCompare(b.startDate));
        const stats = {};
        const today = isIsoDate(range.today) ? String(range.today) : new Date().toISOString().slice(0, 10);
        const weekStart = sundayOf(today);
        const weekEnd = addDays(weekStart, 6);
        const month = today.slice(0, 7);
        state.jobs.forEach((job) => {
          if (job.personal) return;
          assignedIds(job).forEach((id) => {
            const row = stats[id] || (stats[id] = { completed: 0, acknowledged: 0, outstanding: 0, week: 0, month: 0, all: 0 });
            if (job.status === 'completed') row.completed += 1;
            else if (job.status === 'acknowledged') row.acknowledged += 1;
            else row.outstanding += 1;
            row.all += 1;
            if (job.date >= weekStart && job.date <= weekEnd) row.week += 1;
            if (String(job.date).slice(0, 7) === month) row.month += 1;
          });
        });
        return { staff: state.staff, jobs, blocks, stats, calendarToken: state.calendarToken || '', calendarSync: state.calendarSync !== false };
      });
    }
  };
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatUtc(date) {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;
}

function zoneOffsetMs(date, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const map = {};
  fmt.formatToParts(date).forEach((part) => {
    if (part.type !== 'literal') map[part.type] = part.value;
  });
  const asUtc = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), Number(map.hour) % 24, Number(map.minute), Number(map.second));
  return asUtc - date.getTime();
}

function zonedToUtc(isoDate, time, timeZone) {
  const [year, month, day] = String(isoDate).split('-').map(Number);
  const [hour, minute] = String(time).split(':').map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const first = new Date(guess - zoneOffsetMs(new Date(guess), timeZone));
  const second = zoneOffsetMs(first, timeZone);
  return new Date(guess - second);
}

function icsEscape(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\n|\r/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function foldIcs(line) {
  const out = [];
  let rest = String(line || '');
  out.push(rest.slice(0, 73));
  rest = rest.slice(73);
  while (rest) {
    out.push(` ${rest.slice(0, 72)}`);
    rest = rest.slice(72);
  }
  return out.join('\r\n');
}

function buildCalendar(events, options) {
  const name = (options && options.name) || 'Elite cleans';
  const timeZone = (options && options.timeZone) || 'America/New_York';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Elite Cleaning Services//Task Manager//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(name)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H'
  ];
  (events || []).forEach((event) => {
    const start = zonedToUtc(event.date, event.startTime, timeZone);
    const end = new Date(start.getTime() + (Number(event.durationMinutes) || 60) * 60000);
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${icsEscape(event.id)}@elite-taskmgmt`);
    lines.push(`DTSTAMP:${event.stamp || formatUtc(new Date())}`);
    lines.push(`DTSTART:${formatUtc(start)}`);
    lines.push(`DTEND:${formatUtc(end)}`);
    lines.push(`SUMMARY:${icsEscape(event.summary || 'Clean')}`);
    if (event.location) lines.push(`LOCATION:${icsEscape(event.location)}`);
    if (event.description) lines.push(`DESCRIPTION:${icsEscape(event.description)}`);
    lines.push('STATUS:CONFIRMED');
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcs).join('\r\n')}\r\n`;
}

module.exports = {
  planCheckIns,
  SEED_STAFF,
  RECURRENCE_DAYS,
  resolveDataDir,
  expectedPassword,
  passwordsMatch,
  addDays,
  sundayOf,
  mondayOf,
  invoiceMonday,
  invoiceWindowStart,
  businessToday,
  buildInvoiceQueue,
  buildReport,
  buildPropertyCounts,
  occurrenceDates,
  buildProperties,
  buildManagementCustomers,
  assignedIds,
  crewNames,
  AVATARS,
  patchClientProperty,
  suggestRecurrence,
  createStore,
  omitManagementFields,
  presentManagementProperty,
  isIsoDate,
  prettyDate,
  buildCalendar,
  formatUtc
};

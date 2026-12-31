'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const COMPANY_SIGNERS = {
  David: 'David',
  Petra: 'Petra Stepankova'
};

function createCleanerAgreements(opts) {
  const dataDir = path.resolve(opts.dataDir);
  const templatePdf = path.resolve(opts.templatePdf);
  const libDir = opts.libDir || __dirname;
  const signPagePath = String(opts.signPagePath || '/Elite-Management/sign').replace(/\/+$/, '');
  const apiPrefix = String(opts.apiPrefix || '/api/elite-invoices').replace(/\/+$/, '');
  const getEmailTransporter = typeof opts.getEmailTransporter === 'function' ? opts.getEmailTransporter : () => null;
  const getFromEmail = typeof opts.getFromEmail === 'function' ? opts.getFromEmail : () => 'noreply@lab007.ai';
  const publicBaseUrl = typeof opts.publicBaseUrl === 'function' ? opts.publicBaseUrl : () => '';

  const storePath = path.join(dataDir, 'agreements.json');
  const filesDir = path.join(dataDir, 'files');
  const signedDir = path.join(dataDir, 'signed');
  fs.mkdirSync(filesDir, { recursive: true });
  fs.mkdirSync(signedDir, { recursive: true });

  function readStore() {
    try {
      if (!fs.existsSync(storePath)) return { agreements: [] };
      const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
      if (!parsed || !Array.isArray(parsed.agreements)) return { agreements: [] };
      return parsed;
    } catch (error) {
      console.error('[EliteManagement] cleaner agreements read failed:', error.message);
      return { agreements: [] };
    }
  }

  function writeStore(data) {
    const tmp = `${storePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, storePath);
  }

  function cleanName(value) {
    return String(value || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
  }

  function validDate(value) {
    const raw = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
    const [y, m, d] = raw.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
    return raw;
  }

  function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
  }

  function validSignatureDataUrl(value) {
    return /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=\s]+$/.test(String(value || '').trim());
  }

  function parseSignature(dataUrl) {
    const match = String(dataUrl || '').match(/^data:(image\/(?:png|jpeg));base64,(.+)$/);
    if (!match) return null;
    return { mime: match[1], buffer: Buffer.from(match[2].replace(/\s+/g, ''), 'base64') };
  }

  function pythonBin() {
    const candidates = [process.env.PYTHON_BIN, process.env.PYTHON, 'python3', 'python'].filter(Boolean);
    return candidates.find((bin) => spawnSync(bin, ['-V'], { encoding: 'utf8' }).status === 0) || 'python3';
  }

  function runPython(args) {
    const py = spawnSync(pythonBin(), args, { encoding: 'utf8' });
    if (py.status !== 0) {
      const detail = String(py.stderr || py.stdout || 'PDF step failed').trim();
      const err = new Error(detail.slice(0, 400));
      err.status = 500;
      throw err;
    }
  }

  function displayDate(isoDay) {
    const match = String(isoDay || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return isoDay || '';
    return `${Number(match[2])}/${Number(match[3])}/${match[1]}`;
  }

  function statusOf(row) {
    if (row.cleanerSignedAt) return 'signed';
    if (row.companySignedAt) return 'awaiting_cleaner';
    return 'awaiting_company';
  }

  function view(row, { includeToken = false } = {}) {
    const status = statusOf(row);
    const out = {
      id: row.id,
      cleanerName: row.cleanerName,
      startDate: row.startDate,
      cleanerEmail: row.cleanerEmail || '',
      status,
      createdAt: row.createdAt,
      companySigner: row.companySigner || '',
      companyName: row.companyName || '',
      companySignDate: row.companySignDate || '',
      companySignedAt: row.companySignedAt || null,
      cleanerSignerName: row.cleanerSignerName || '',
      cleanerSignDate: row.cleanerSignDate || '',
      cleanerSignedAt: row.cleanerSignedAt || null,
      documentPath: `${apiPrefix}/cleaner-agreements/${row.id}/document`,
      signedDocumentPath: status === 'signed' ? `${apiPrefix}/cleaner-agreements/${row.id}/signed-document` : '',
      signPath: status === 'awaiting_company' ? '' : `${signPagePath}/${row.token}`
    };
    if (includeToken && status !== 'awaiting_company') out.token = row.token;
    return out;
  }

  function findById(id) {
    return readStore().agreements.find((row) => row.id === id) || null;
  }

  function findByToken(token) {
    const clean = String(token || '').trim();
    if (!clean) return null;
    return readStore().agreements.find((row) => row.token === clean) || null;
  }

  function currentPdf(row) {
    if (row.signedPdfPath && fs.existsSync(row.signedPdfPath)) return row.signedPdfPath;
    if (row.companyPdfPath && fs.existsSync(row.companyPdfPath)) return row.companyPdfPath;
    if (row.preparedPdfPath && fs.existsSync(row.preparedPdfPath)) return row.preparedPdfPath;
    return '';
  }

  function prepare({ cleanerName, startDate, cleanerEmail }) {
    const name = cleanName(cleanerName);
    const start = validDate(startDate);
    const email = String(cleanerEmail || '').trim();
    if (!name) {
      const err = new Error('Cleaner name is required.');
      err.status = 400;
      throw err;
    }
    if (!start) {
      const err = new Error('Start date is required.');
      err.status = 400;
      throw err;
    }
    if (email && !validEmail(email)) {
      const err = new Error('Enter a valid cleaner email, or leave it blank.');
      err.status = 400;
      throw err;
    }
    if (!fs.existsSync(templatePdf)) {
      const err = new Error('The cleaner agreement template PDF is missing.');
      err.status = 500;
      throw err;
    }

    const id = `ca_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const preparedPdfPath = path.join(filesDir, `${id}-prepared.pdf`);
    runPython([
      path.join(libDir, 'pdf_prepare_cleaner_agreement.py'),
      '--input',
      templatePdf,
      '--output',
      preparedPdfPath,
      '--cleaner',
      name,
      '--start',
      displayDate(start)
    ]);

    const row = {
      id,
      token: crypto.randomBytes(24).toString('hex'),
      cleanerName: name,
      startDate: start,
      cleanerEmail: email,
      createdAt: new Date().toISOString(),
      preparedPdfPath,
      companyPdfPath: '',
      signedPdfPath: '',
      companySigner: '',
      companyName: '',
      companySignDate: '',
      companySignedAt: null,
      companySignatureDataUrl: '',
      cleanerSignerName: '',
      cleanerSignDate: '',
      cleanerSignedAt: null,
      cleanerSignatureDataUrl: ''
    };
    const data = readStore();
    data.agreements.unshift(row);
    writeStore(data);
    return view(row);
  }

  function companySign(id, body) {
    const signerKey = String(body?.signer || '').trim();
    if (!COMPANY_SIGNERS[signerKey]) {
      const err = new Error('Choose David or Petra to sign for the company.');
      err.status = 400;
      throw err;
    }
    const printed = cleanName(body?.fullName) || COMPANY_SIGNERS[signerKey];
    const signDate = validDate(body?.date);
    const signatureDataUrl = String(body?.signatureDataUrl || '').trim();
    if (!signDate) {
      const err = new Error('Company signature date is required.');
      err.status = 400;
      throw err;
    }
    if (!validSignatureDataUrl(signatureDataUrl)) {
      const err = new Error('Company signature is required.');
      err.status = 400;
      throw err;
    }

    const data = readStore();
    const row = data.agreements.find((item) => item.id === id);
    if (!row) {
      const err = new Error('Agreement not found.');
      err.status = 404;
      throw err;
    }
    if (row.companySignedAt) {
      const err = new Error('The company has already signed this agreement.');
      err.status = 409;
      throw err;
    }
    if (!row.preparedPdfPath || !fs.existsSync(row.preparedPdfPath)) {
      const err = new Error('Prepared agreement file is missing.');
      err.status = 500;
      throw err;
    }

    const parsed = parseSignature(signatureDataUrl);
    const sigPath = path.join(filesDir, `${row.id}-company.${parsed.mime === 'image/jpeg' ? 'jpg' : 'png'}`);
    fs.writeFileSync(sigPath, parsed.buffer);
    const companyPdfPath = path.join(filesDir, `${row.id}-company.pdf`);
    try {
      runPython([
        path.join(libDir, 'pdf_stamp_agent.py'),
        '--input',
        row.preparedPdfPath,
        '--output',
        companyPdfPath,
        '--signature',
        sigPath,
        '--date',
        displayDate(signDate),
        '--identity',
        'Elite Cleaning (Owner)',
        '--name',
        printed
      ]);
    } finally {
      try { fs.unlinkSync(sigPath); } catch {}
    }

    row.companySigner = signerKey;
    row.companyName = printed;
    row.companySignDate = signDate;
    row.companySignedAt = new Date().toISOString();
    row.companySignatureDataUrl = signatureDataUrl;
    row.companyPdfPath = companyPdfPath;
    writeStore(data);
    return view(row, { includeToken: true });
  }

  function cleanerSign(token, body) {
    const fullName = cleanName(body?.fullName);
    const signDate = validDate(body?.date);
    const signatureDataUrl = String(body?.signatureDataUrl || '').trim();
    if (!fullName) {
      const err = new Error('Full name is required.');
      err.status = 400;
      throw err;
    }
    if (!signDate) {
      const err = new Error('Date is required.');
      err.status = 400;
      throw err;
    }
    if (!validSignatureDataUrl(signatureDataUrl)) {
      const err = new Error('Signature is required.');
      err.status = 400;
      throw err;
    }

    const data = readStore();
    const row = data.agreements.find((item) => item.token === String(token || '').trim());
    if (!row) {
      const err = new Error('Agreement not found.');
      err.status = 404;
      throw err;
    }
    if (!row.companySignedAt) {
      const err = new Error('The company has not signed this agreement yet.');
      err.status = 409;
      throw err;
    }
    if (row.cleanerSignedAt) {
      const err = new Error('Agreement already signed.');
      err.status = 409;
      throw err;
    }
    if (!row.companyPdfPath || !fs.existsSync(row.companyPdfPath)) {
      const err = new Error('Company-signed agreement file is missing.');
      err.status = 500;
      throw err;
    }

    const parsed = parseSignature(signatureDataUrl);
    const sigPath = path.join(signedDir, `${row.id}-cleaner.${parsed.mime === 'image/jpeg' ? 'jpg' : 'png'}`);
    fs.writeFileSync(sigPath, parsed.buffer);
    const signedPdfPath = path.join(signedDir, `${row.id}-signed.pdf`);
    try {
      runPython([
        path.join(libDir, 'pdf_stamp_cleaner.py'),
        '--input',
        row.companyPdfPath,
        '--output',
        signedPdfPath,
        '--signature',
        sigPath,
        '--name',
        fullName,
        '--date',
        displayDate(signDate)
      ]);
    } finally {
      try { fs.unlinkSync(sigPath); } catch {}
    }

    row.cleanerSignerName = fullName;
    row.cleanerSignDate = signDate;
    row.cleanerSignedAt = new Date().toISOString();
    row.cleanerSignatureDataUrl = signatureDataUrl;
    row.signedPdfPath = signedPdfPath;
    writeStore(data);
    return row;
  }

  function signView(row) {
    const status = statusOf(row);
    return {
      title: `Cleaner Employment Agreement — ${row.cleanerName}`,
      body: '',
      bodyHtml: '',
      status: status === 'signed' ? 'signed' : 'pending',
      agreementStatus: status,
      customerName: row.cleanerName,
      signerName: row.cleanerSignerName || '',
      signerRole: 'employee',
      signerRoleLabel: 'Employee',
      signDate: row.cleanerSignDate || '',
      signedAt: row.cleanerSignedAt || null,
      signatureDataUrl: status === 'signed' ? row.cleanerSignatureDataUrl || '' : '',
      hasDocument: Boolean(currentPdf(row)),
      documentName: 'Elite_Cleaning_Cleaner_Agreement.pdf',
      documentPath: `${apiPrefix}/cleaner-agreements/sign/${row.token}/document`,
      signedDocumentPath: status === 'signed' ? `${apiPrefix}/cleaner-agreements/sign/${row.token}/document` : '',
      startDate: row.startDate,
      companySigned: Boolean(row.companySignedAt)
    };
  }

  async function sendLink(id, email, req) {
    const row = findById(id);
    if (!row) {
      const err = new Error('Agreement not found.');
      err.status = 404;
      throw err;
    }
    if (!row.companySignedAt) {
      const err = new Error('Sign the company side before sending the cleaner link.');
      err.status = 409;
      throw err;
    }
    const to = String(email || row.cleanerEmail || '').trim();
    if (!validEmail(to)) {
      const err = new Error('Enter a valid email address to send the signing link.');
      err.status = 400;
      throw err;
    }
    const transporter = getEmailTransporter();
    if (!transporter) {
      const err = new Error('Email is not configured. Copy the signing link instead.');
      err.status = 503;
      throw err;
    }
    const base = String(publicBaseUrl(req) || '').replace(/\/+$/, '');
    const link = `${base}${signPagePath}/${row.token}`;
    await transporter.sendMail({
      from: getFromEmail(),
      to,
      subject: 'Elite Cleaning Services cleaner agreement',
      text:
        `Please review and sign your Elite Cleaning Services cleaner agreement.\n\n` +
        `Cleaner: ${row.cleanerName}\n` +
        `Start date: ${displayDate(row.startDate)}\n\n` +
        `${link}\n`
    });
    if (!row.cleanerEmail) {
      const data = readStore();
      const stored = data.agreements.find((item) => item.id === id);
      if (stored) {
        stored.cleanerEmail = to;
        writeStore(data);
      }
    }
    return { ok: true, email: to };
  }

  function list() {
    return readStore().agreements.map((row) => view(row, { includeToken: true }));
  }

  return {
    list,
    prepare,
    companySign,
    cleanerSign,
    sendLink,
    findById,
    findByToken,
    currentPdf,
    signView,
    view,
    statusOf
  };
}

module.exports = { createCleanerAgreements, COMPANY_SIGNERS };

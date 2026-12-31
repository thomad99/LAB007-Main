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
  const readFallbackSignature = typeof opts.readFallbackSignature === 'function' ? opts.readFallbackSignature : () => null;

  const storePath = path.join(dataDir, 'agreements.json');
  const signaturePath = path.join(dataDir, 'company-signature.json');
  const filesDir = path.join(dataDir, 'files');
  const signedDir = path.join(dataDir, 'signed');
  const pyenvDir = path.join(dataDir, 'pyenv');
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

  function pythonCanImportFitz(bin) {
    const check = spawnSync(bin, ['-c', 'import fitz'], { encoding: 'utf8' });
    return check.status === 0;
  }

  function effectivePython() {
    const candidates = [
      process.env.MARKETING_MANAGER_PYTHON_BIN,
      process.env.PYTHON_BIN,
      process.env.PYTHON,
      'python3',
      'python'
    ].filter(Boolean);
    const pyBin =
      candidates.find((bin) => spawnSync(bin, ['-V'], { encoding: 'utf8' }).status === 0) || 'python3';
    if (pythonCanImportFitz(pyBin)) return pyBin;

    spawnSync(pyBin, ['-m', 'pip', 'install', '--user', 'pymupdf'], { encoding: 'utf8' });
    if (pythonCanImportFitz(pyBin)) return pyBin;

    const venvPy =
      process.platform === 'win32'
        ? path.join(pyenvDir, 'Scripts', 'python.exe')
        : path.join(pyenvDir, 'bin', 'python');
    if (!fs.existsSync(venvPy)) {
      spawnSync(pyBin, ['-m', 'venv', pyenvDir], { encoding: 'utf8' });
    }
    if (fs.existsSync(venvPy)) {
      spawnSync(venvPy, ['-m', 'pip', 'install', 'pymupdf'], { encoding: 'utf8' });
      if (pythonCanImportFitz(venvPy)) return venvPy;
    }
    return pyBin;
  }

  function runPython(args) {
    const py = spawnSync(effectivePython(), args, { encoding: 'utf8' });
    if (py.status !== 0) {
      const detail = String(py.stderr || py.stdout || 'PDF step failed').trim();
      const err = new Error(detail.slice(0, 500) || 'Could not update the agreement PDF.');
      err.status = 500;
      throw err;
    }
  }

  function displayDate(isoDay) {
    const match = String(isoDay || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return isoDay || '';
    return `${Number(match[2])}/${Number(match[3])}/${match[1]}`;
  }

  function readCompanySignature() {
    try {
      if (fs.existsSync(signaturePath)) {
        const saved = JSON.parse(fs.readFileSync(signaturePath, 'utf8'));
        if (saved?.signatureDataUrl && validSignatureDataUrl(saved.signatureDataUrl)) {
          return {
            signer: saved.signer || '',
            fullName: saved.fullName || '',
            date: saved.date || '',
            signatureDataUrl: saved.signatureDataUrl,
            signedAt: saved.signedAt || null
          };
        }
      }
    } catch (error) {
      console.error('[EliteManagement] company signature read failed:', error.message);
    }
    const fallback = readFallbackSignature();
    if (fallback?.signatureDataUrl && validSignatureDataUrl(fallback.signatureDataUrl)) {
      return {
        signer: '',
        fullName: fallback.agentName || 'Elite Cleaning (Owner)',
        date: '',
        signatureDataUrl: fallback.signatureDataUrl,
        signedAt: fallback.updatedAt || null
      };
    }
    return null;
  }

  function saveCompanySignature(body) {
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
    const saved = {
      signer: signerKey,
      fullName: printed,
      date: signDate,
      signatureDataUrl,
      signedAt: new Date().toISOString()
    };
    fs.writeFileSync(signaturePath, JSON.stringify(saved, null, 2));
    return companyView(saved);
  }

  function companyView(saved) {
    if (!saved) {
      return { signed: false, signer: '', fullName: '', date: '', signedAt: null, signatureDataUrl: '' };
    }
    return {
      signed: true,
      signer: saved.signer || '',
      fullName: saved.fullName || '',
      date: saved.date || '',
      signedAt: saved.signedAt || null,
      signatureDataUrl: saved.signatureDataUrl || ''
    };
  }

  function statusOf(row) {
    return row.cleanerSignedAt ? 'signed' : 'awaiting_cleaner';
  }

  function view(row) {
    const status = statusOf(row);
    return {
      id: row.id,
      cleanerName: row.cleanerName || '',
      status,
      createdAt: row.createdAt,
      companyName: row.companyName || '',
      companySignDate: row.companySignDate || '',
      cleanerSignerName: row.cleanerSignerName || '',
      cleanerSignedAt: row.cleanerSignedAt || null,
      documentPath: `${apiPrefix}/cleaner-agreements/${row.id}/document`,
      signedDocumentPath: status === 'signed' ? `${apiPrefix}/cleaner-agreements/${row.id}/signed-document` : '',
      signPath: `${signPagePath}/${row.token}`
    };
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
    return '';
  }

  function masterPdfPath() {
    if (!fs.existsSync(templatePdf)) {
      const err = new Error('The cleaner agreement PDF is missing.');
      err.status = 500;
      throw err;
    }
    return templatePdf;
  }

  function createSigningLink(body) {
    const cleanerName = cleanName(body?.cleanerName);
    if (!cleanerName) {
      const err = new Error('Cleaner name is required.');
      err.status = 400;
      throw err;
    }
    const company = readCompanySignature();
    if (!company) {
      const err = new Error('The company must sign the agreement before a cleaner signing link can be created.');
      err.status = 409;
      throw err;
    }
    const source = masterPdfPath();
    const parsed = parseSignature(company.signatureDataUrl);
    if (!parsed?.buffer?.length) {
      const err = new Error('The saved company signature is invalid. Sign the agreement again.');
      err.status = 400;
      throw err;
    }

    const id = `ca_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const copiedPath = path.join(filesDir, `${id}-master.pdf`);
    fs.copyFileSync(source, copiedPath);
    const sigPath = path.join(filesDir, `${id}-company.${parsed.mime === 'image/jpeg' ? 'jpg' : 'png'}`);
    fs.writeFileSync(sigPath, parsed.buffer);
    const companyPdfPath = path.join(filesDir, `${id}-company.pdf`);
    const signDate = company.date || new Date().toISOString().slice(0, 10);
    try {
      runPython([
        path.join(libDir, 'pdf_stamp_agent.py'),
        '--input',
        copiedPath,
        '--output',
        companyPdfPath,
        '--signature',
        sigPath,
        '--date',
        displayDate(signDate),
        '--identity',
        'Elite Cleaning (Owner)',
        '--name',
        company.fullName || 'Elite Cleaning (Owner)',
        '--replace-existing-agent'
      ]);
    } catch (error) {
      try { fs.unlinkSync(copiedPath); } catch {}
      throw error;
    } finally {
      try { fs.unlinkSync(sigPath); } catch {}
      try { fs.unlinkSync(copiedPath); } catch {}
    }

    const row = {
      id,
      token: crypto.randomBytes(24).toString('hex'),
      cleanerName,
      createdAt: new Date().toISOString(),
      companyPdfPath,
      signedPdfPath: '',
      companyName: company.fullName || '',
      companySignDate: signDate,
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

  function deleteAgreement(id) {
    const data = readStore();
    const index = data.agreements.findIndex((row) => row.id === id);
    if (index < 0) {
      const err = new Error('Agreement not found.');
      err.status = 404;
      throw err;
    }
    const row = data.agreements[index];
    [row.companyPdfPath, row.signedPdfPath].forEach((filePath) => {
      if (!filePath) return;
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch (error) {
        console.warn('[EliteManagement] Could not delete agreement file:', filePath, error.message);
      }
    });
    data.agreements.splice(index, 1);
    writeStore(data);
    return { ok: true, id };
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

    if (!row.cleanerName) row.cleanerName = fullName;
    row.cleanerSignerName = fullName;
    row.cleanerSignDate = signDate;
    row.cleanerSignedAt = new Date().toISOString();
    row.cleanerSignatureDataUrl = signatureDataUrl;
    row.signedPdfPath = signedPdfPath;
    writeStore(data);
    return row;
  }

  function signView(row) {
    const signed = Boolean(row.cleanerSignedAt);
    return {
      title: `Elite Cleaning Cleaner Agreement — ${row.cleanerName || 'Cleaner'}`,
      body: '',
      bodyHtml: '',
      status: signed ? 'signed' : 'pending',
      documentKind: 'cleaner_agreement',
      cleanerName: row.cleanerName || '',
      customerName: row.cleanerName || 'Cleaner',
      signerName: row.cleanerSignerName || '',
      signerRole: 'employee',
      signerRoleLabel: 'Employee',
      signDate: row.cleanerSignDate || '',
      signedAt: row.cleanerSignedAt || null,
      signatureDataUrl: signed ? row.cleanerSignatureDataUrl || '' : '',
      hasDocument: Boolean(currentPdf(row)),
      documentName: 'Elite_Cleaning_Cleaner_Agreement.pdf',
      documentPath: `${apiPrefix}/cleaner-agreements/sign/${row.token}/document`,
      signedDocumentPath: signed ? `${apiPrefix}/cleaner-agreements/sign/${row.token}/document` : ''
    };
  }

  async function sendLink(id, email, req) {
    const row = findById(id);
    if (!row) {
      const err = new Error('Agreement not found.');
      err.status = 404;
      throw err;
    }
    const to = String(email || '').trim();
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
      text: `Please review and sign your Elite Cleaning Services cleaner agreement.\n\n${link}\n`
    });
    return { ok: true, email: to };
  }

  function list() {
    return readStore().agreements.map((row) => view(row));
  }

  return {
    list,
    createSigningLink,
    deleteAgreement,
    saveCompanySignature,
    readCompanySignature,
    companyView,
    cleanerSign,
    sendLink,
    findById,
    findByToken,
    currentPdf,
    masterPdfPath,
    signView,
    view
  };
}

module.exports = { createCleanerAgreements, COMPANY_SIGNERS };

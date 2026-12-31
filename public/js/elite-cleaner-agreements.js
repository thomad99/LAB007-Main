/**
 * Elite Management — Cleaner Agreements tab.
 * One static agreement PDF: company signs, then a cleaner signing link is created.
 */
(function (global) {
  function initEliteCleanerAgreements(deps) {
    const apiFetch = deps.apiFetch;
    const setStatus = deps.setStatus || function () {};
    const escapeHtml = deps.escapeHtml;
    const onAuthFail = deps.onAuthFail || function () {};
    const root = document.getElementById('agreementsPanel');
    if (!root) return { load() {} };

    const state = { agreements: [], company: { signed: false } };

    function fmtDate(value) {
      const s = String(value || '').trim();
      const dayOnly = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (dayOnly) return `${Number(dayOnly[2])}/${Number(dayOnly[3])}/${dayOnly[1]}`;
      if (!s) return '';
      const d = new Date(s);
      if (Number.isNaN(d.getTime())) return s.slice(0, 10);
      return new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric'
      }).format(d);
    }

    async function api(path, options) {
      const opts = options || {};
      const headers = Object.assign({}, opts.headers || {});
      if (opts.body && !(opts.body instanceof FormData) && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
      const res = await apiFetch(path, Object.assign({}, opts, { headers }));
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onAuthFail();
        throw new Error('Session expired. Enter password again.');
      }
      if (!res.ok) throw new Error(data.error || res.statusText || 'Request failed');
      return data;
    }

    async function openAuthedFile(url) {
      const res = await apiFetch(url);
      if (res.status === 401) {
        onAuthFail();
        throw new Error('Session expired. Enter password again.');
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not open document');
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const popup = window.open(objectUrl, '_blank', 'noopener,noreferrer');
      if (!popup) {
        URL.revokeObjectURL(objectUrl);
        throw new Error('Pop-up blocked. Allow pop-ups to view the document.');
      }
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 120000);
    }

    function bindSigPad(canvas) {
      const ctx = canvas.getContext('2d');
      let drawing = false;
      let ink = false;
      function fillWhite() {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      function pos(ev) {
        const r = canvas.getBoundingClientRect();
        const src = ev.touches ? ev.touches[0] : ev;
        return {
          x: (src.clientX - r.left) * (canvas.width / r.width),
          y: (src.clientY - r.top) * (canvas.height / r.height)
        };
      }
      function start(ev) {
        ev.preventDefault();
        drawing = true;
        const p = pos(ev);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
      }
      function move(ev) {
        if (!drawing) return;
        ev.preventDefault();
        const p = pos(ev);
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#111111';
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ink = true;
      }
      function end() { drawing = false; }
      canvas.addEventListener('mousedown', start);
      canvas.addEventListener('mousemove', move);
      window.addEventListener('mouseup', end);
      canvas.addEventListener('touchstart', start, { passive: false });
      canvas.addEventListener('touchmove', move, { passive: false });
      canvas.addEventListener('touchend', end);
      fillWhite();
      return {
        clear() { fillWhite(); ink = false; },
        hasInk() { return ink; },
        toDataUrl() { return canvas.toDataURL('image/jpeg', 0.92); },
        drawImageUrl(url) {
          return new Promise((resolve) => {
            if (!url) return resolve(false);
            const img = new Image();
            img.onload = () => {
              fillWhite();
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              ink = true;
              resolve(true);
            };
            img.onerror = () => resolve(false);
            img.src = url;
          });
        }
      };
    }

    function todayEastern() {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());
    }

    function render() {
      const company = state.company || { signed: false };
      const list = state.agreements;
      root.innerHTML = `
        <div class="em-contract-work">
          <div class="em-work-head">
            <h2>Cleaner agreement</h2>
            <p class="em-muted">Open the Elite Cleaning Cleaner Agreement, have the company sign it, then create a signing link for the cleaner. Signed copies stay here.</p>
          </div>
          <div class="em-inline-actions">
            <button type="button" class="btn" id="ca-open-pdf">Open agreement PDF</button>
          </div>
        </div>

        <div class="em-contract-browser">
          <div class="em-work-head">
            <h2>Company signature</h2>
            <p class="em-muted">${company.signed
              ? `Signed by ${escapeHtml(company.fullName || 'the company')}${company.date ? ` on ${escapeHtml(fmtDate(company.date))}` : ''}.`
              : 'David or Petra signs for the company before a cleaner link can be created.'}</p>
          </div>
          <label class="em-label" for="ca-company-signer">Who is signing for the company?</label>
          <select id="ca-company-signer" class="em-select">
            <option value="David"${company.signer === 'Petra' ? '' : ' selected'}>David</option>
            <option value="Petra"${company.signer === 'Petra' ? ' selected' : ''}>Petra</option>
          </select>
          <label class="em-label" for="ca-company-name">Printed name</label>
          <input type="text" id="ca-company-name" class="em-input" maxlength="120" value="${escapeHtml(company.fullName || 'David')}">
          <label class="em-label" for="ca-company-date">Date</label>
          <input type="date" id="ca-company-date" class="em-input" value="${escapeHtml(company.date || todayEastern())}">
          <label class="em-label">Signature</label>
          <div class="em-sig-frame">
            <div class="em-sig-frame-inner">
              <canvas id="ca-company-canvas" width="520" height="140" class="em-agent-sig-canvas"></canvas>
            </div>
          </div>
          <div class="em-inline-actions">
            <button type="button" class="btn-secondary" id="ca-company-clear">Clear</button>
            <button type="button" class="btn" id="ca-company-save">Sign company side</button>
          </div>
        </div>

        <div class="em-contract-browser">
          <div class="em-work-head">
            <h2>Cleaner signing link</h2>
            <p class="em-muted">Creates a copy of the signed agreement and a private link for the cleaner.</p>
          </div>
          <label class="em-label" for="ca-cleaner-name">Cleaner name</label>
          <input type="text" id="ca-cleaner-name" class="em-input" maxlength="120" placeholder="Cleaner full name" autocomplete="name">
          <div class="em-inline-actions">
            <button type="button" class="btn" id="ca-create-link"${company.signed ? '' : ' disabled'}>Create signing link</button>
          </div>
        </div>

        <div class="em-contract-browser">
          <div class="em-browser-head">
            <h3>Signing copies</h3>
            <span class="em-pill">${list.length} total</span>
          </div>
          <div class="em-contract-list" id="ca-list">
            ${list.length ? list.map(rowHtml).join('') : '<p class="em-muted">No cleaner signing links yet.</p>'}
          </div>
        </div>
      `;
      bind();
    }

    function rowHtml(row) {
      const signed = row.status === 'signed';
      const link = `${location.origin}${row.signPath}`;
      const who = signed
        ? `Signed by ${escapeHtml(row.cleanerSignerName || 'cleaner')}`
        : 'Waiting for the cleaner to sign';
      return `
        <div class="em-contract-row" data-id="${escapeHtml(row.id)}">
          <div class="em-contract-main">
            <div class="em-contract-title">${escapeHtml(row.cleanerName || 'Cleaner agreement')}</div>
            <div class="em-small">${who}${row.companyName ? ` · Company: ${escapeHtml(row.companyName)}` : ''}</div>
            <div class="em-small ca-link">${escapeHtml(link)}</div>
          </div>
          <div class="em-contract-actions">
            <span class="em-status-badge ${signed ? 'em-st-done' : 'em-st-pending'}">${signed ? 'Signed' : 'Awaiting signature'}</span>
            <button type="button" class="btn-secondary btn-small" data-ca-view>View</button>
            ${signed ? '' : '<button type="button" class="btn-secondary btn-small" data-ca-copy>Copy link</button>'}
            ${signed ? '' : '<button type="button" class="btn-secondary btn-small" data-ca-send>Send link</button>'}
            ${signed ? '<button type="button" class="btn-secondary btn-small" data-ca-signed>Signed copy</button>' : ''}
            <button type="button" class="btn-danger btn-small" data-ca-delete>Delete</button>
          </div>
        </div>
      `;
    }

    function bind() {
      const canvas = document.getElementById('ca-company-canvas');
      const pad = canvas ? bindSigPad(canvas) : null;
      if (pad && state.company?.signatureDataUrl) pad.drawImageUrl(state.company.signatureDataUrl);

      const signerEl = document.getElementById('ca-company-signer');
      const nameEl = document.getElementById('ca-company-name');
      signerEl?.addEventListener('change', () => {
        if (!nameEl) return;
        if (signerEl.value === 'Petra' && (!nameEl.value || nameEl.value === 'David')) nameEl.value = 'Petra Stepankova';
        if (signerEl.value === 'David' && (!nameEl.value || nameEl.value === 'Petra Stepankova')) nameEl.value = 'David';
      });

      document.getElementById('ca-open-pdf')?.addEventListener('click', () => {
        openAuthedFile('/api/elite-invoices/cleaner-agreements/master').catch((err) => setStatus(err.message, true));
      });
      document.getElementById('ca-company-clear')?.addEventListener('click', () => pad?.clear());
      document.getElementById('ca-company-save')?.addEventListener('click', async () => {
        if (!pad?.hasInk()) {
          setStatus('Draw the company signature first.', true);
          return;
        }
        try {
          const data = await api('/api/elite-invoices/cleaner-agreements/company-sign', {
            method: 'POST',
            body: JSON.stringify({
              signer: signerEl.value,
              fullName: nameEl.value,
              date: document.getElementById('ca-company-date').value,
              signatureDataUrl: pad.toDataUrl()
            })
          });
          state.company = data.company;
          setStatus('Company signature saved. You can create a cleaner signing link.');
          render();
        } catch (err) {
          setStatus(err.message, true);
        }
      });
      document.getElementById('ca-create-link')?.addEventListener('click', async () => {
        const cleanerName = String(document.getElementById('ca-cleaner-name')?.value || '').trim();
        if (!cleanerName) {
          setStatus('Cleaner name is required.', true);
          return;
        }
        try {
          const data = await api('/api/elite-invoices/cleaner-agreements', {
            method: 'POST',
            body: JSON.stringify({ cleanerName })
          });
          const link = `${location.origin}${data.agreement.signPath}`;
          let copied = false;
          try {
            if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(link);
              copied = true;
            }
          } catch (_) {}
          setStatus(copied ? 'Signing link created and copied.' : 'Signing link created. Use Copy link.');
          await load();
        } catch (err) {
          setStatus(err.message, true);
        }
      });

      root.querySelectorAll('.em-contract-row').forEach((rowEl) => {
        const id = rowEl.getAttribute('data-id');
        const row = state.agreements.find((item) => item.id === id);
        rowEl.querySelector('[data-ca-view]')?.addEventListener('click', () => {
          openAuthedFile(row.documentPath).catch((err) => setStatus(err.message, true));
        });
        rowEl.querySelector('[data-ca-signed]')?.addEventListener('click', () => {
          openAuthedFile(row.signedDocumentPath).catch((err) => setStatus(err.message, true));
        });
        rowEl.querySelector('[data-ca-copy]')?.addEventListener('click', async () => {
          const link = `${location.origin}${row.signPath}`;
          try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(link);
            setStatus('Cleaner signing link copied.');
          } catch (_) {
            setStatus(link);
          }
        });
        rowEl.querySelector('[data-ca-delete]')?.addEventListener('click', async () => {
          const name = row.cleanerName || 'this cleaner';
          if (!window.confirm(`Delete the signing copy for ${name}? The signing link will stop working.`)) return;
          try {
            await api(`/api/elite-invoices/cleaner-agreements/${encodeURIComponent(id)}`, { method: 'DELETE' });
            setStatus(`Deleted the signing copy for ${name}.`);
            await load();
          } catch (err) {
            setStatus(err.message, true);
          }
        });
        rowEl.querySelector('[data-ca-send]')?.addEventListener('click', async () => {
          const email = window.prompt('Cleaner email for the signing link:', '') || '';
          try {
            const data = await api(`/api/elite-invoices/cleaner-agreements/${encodeURIComponent(id)}/send`, {
              method: 'POST',
              body: JSON.stringify({ email })
            });
            setStatus(`Signing link sent to ${data.email}.`);
          } catch (err) {
            setStatus(err.message, true);
          }
        });
      });
    }

    async function load() {
      const data = await api('/api/elite-invoices/cleaner-agreements');
      state.agreements = data.agreements || [];
      state.company = data.company || { signed: false };
      render();
    }

    return { load };
  }

  global.initEliteCleanerAgreements = initEliteCleanerAgreements;
})(window);

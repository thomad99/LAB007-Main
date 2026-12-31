/**
 * Elite Management — Cleaner Agreements tab
 */
(function (global) {
  function initEliteCleanerAgreements(deps) {
    const apiFetch = deps.apiFetch;
    const setStatus = deps.setStatus || function () {};
    const escapeHtml = deps.escapeHtml;
    const onAuthFail = deps.onAuthFail || function () {};
    const root = document.getElementById('agreementsPanel');
    if (!root) return { load() {} };

    const state = { agreements: [], signingId: '' };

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

    function statusLabel(status) {
      if (status === 'signed') return 'Signed';
      if (status === 'awaiting_cleaner') return 'Waiting for cleaner';
      return 'Needs company signature';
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
        toDataUrl() { return canvas.toDataURL('image/jpeg', 0.92); }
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
      const list = state.agreements;
      const signing = list.find((row) => row.id === state.signingId) || null;
      root.innerHTML = `
        <div class="em-contract-work" id="ca-prepare">
          <div class="em-work-head">
            <h2>Prepare a cleaner agreement</h2>
            <p class="em-muted">Uses the current Elite Cleaning Cleaner Agreement. Enter the cleaner and start date, then David or Petra signs for the company before the cleaner link is available.</p>
          </div>
          <label class="em-label" for="ca-cleaner-name">Cleaner</label>
          <input type="text" id="ca-cleaner-name" class="em-input" maxlength="120" placeholder="Cleaner full name" autocomplete="name">
          <label class="em-label" for="ca-start-date">Start date</label>
          <input type="date" id="ca-start-date" class="em-input">
          <label class="em-label" for="ca-cleaner-email">Cleaner email (optional, for sending the link)</label>
          <input type="email" id="ca-cleaner-email" class="em-input" maxlength="160" placeholder="cleaner@example.com" autocomplete="email">
          <div class="em-inline-actions">
            <button type="button" class="btn" id="ca-prepare-btn">Prepare agreement</button>
          </div>
        </div>

        <div class="em-contract-browser" id="ca-company-sign" ${signing ? '' : 'hidden'}>
          ${signing ? companySignHtml(signing) : ''}
        </div>

        <div class="em-contract-browser">
          <div class="em-browser-head">
            <h3>Prepared agreements</h3>
            <span class="em-pill">${list.length} total</span>
          </div>
          <div class="em-contract-list" id="ca-list">
            ${list.length ? list.map(rowHtml).join('') : '<p class="em-muted">No cleaner agreements prepared yet.</p>'}
          </div>
        </div>
      `;
      bind();
      if (signing) bindCompanyPad();
    }

    function companySignHtml(row) {
      return `
        <div class="em-work-head">
          <h2>Company signature</h2>
          <p class="em-muted">${escapeHtml(row.cleanerName)} · start ${escapeHtml(fmtDate(row.startDate))}</p>
        </div>
        <label class="em-label" for="ca-company-signer">Who is signing for the company?</label>
        <select id="ca-company-signer" class="em-select">
          <option value="David">David</option>
          <option value="Petra">Petra</option>
        </select>
        <label class="em-label" for="ca-company-name">Printed name</label>
        <input type="text" id="ca-company-name" class="em-input" maxlength="120" value="David">
        <label class="em-label" for="ca-company-date">Date</label>
        <input type="date" id="ca-company-date" class="em-input" value="${todayEastern()}">
        <label class="em-label">Signature</label>
        <div class="em-sig-frame">
          <div class="em-sig-frame-inner">
            <canvas id="ca-company-canvas" width="520" height="140" class="em-agent-sig-canvas"></canvas>
          </div>
        </div>
        <div class="em-inline-actions">
          <button type="button" class="btn-secondary" id="ca-company-clear">Clear</button>
          <button type="button" class="btn" id="ca-company-save">Sign company side</button>
          <button type="button" class="btn-secondary" id="ca-company-cancel">Cancel</button>
        </div>
      `;
    }

    function rowHtml(row) {
      const badgeClass = row.status === 'signed' ? 'em-st-done' : 'em-st-pending';
      const link = row.signPath ? `${location.origin}${row.signPath}` : '';
      return `
        <div class="em-contract-row" data-id="${escapeHtml(row.id)}">
          <div class="em-contract-main">
            <div class="em-contract-title">${escapeHtml(row.cleanerName)}</div>
            <div class="em-small">Start ${escapeHtml(fmtDate(row.startDate))}${row.companyName ? ` · Company: ${escapeHtml(row.companyName)}` : ''}${row.cleanerSignerName ? ` · Cleaner: ${escapeHtml(row.cleanerSignerName)}` : ''}</div>
            ${link ? `<div class="em-small ca-link">${escapeHtml(link)}</div>` : '<div class="em-small">Cleaner link appears after the company signs.</div>'}
          </div>
          <div class="em-contract-actions">
            <span class="em-status-badge ${badgeClass}">${escapeHtml(statusLabel(row.status))}</span>
            <button type="button" class="btn-secondary btn-small" data-ca-view>View</button>
            ${row.status === 'awaiting_company' ? '<button type="button" class="btn btn-small" data-ca-sign>Company sign</button>' : ''}
            ${row.status !== 'awaiting_company' ? '<button type="button" class="btn-secondary btn-small" data-ca-copy>Copy link</button>' : ''}
            ${row.status === 'awaiting_cleaner' ? '<button type="button" class="btn-secondary btn-small" data-ca-send>Send link</button>' : ''}
            ${row.status === 'signed' ? '<button type="button" class="btn-secondary btn-small" data-ca-signed>Signed copy</button>' : ''}
          </div>
        </div>
      `;
    }

    let companyPad = null;
    function bindCompanyPad() {
      const canvas = document.getElementById('ca-company-canvas');
      if (!canvas) return;
      companyPad = bindSigPad(canvas);
      const signerEl = document.getElementById('ca-company-signer');
      const nameEl = document.getElementById('ca-company-name');
      signerEl?.addEventListener('change', () => {
        if (!nameEl) return;
        nameEl.value = signerEl.value === 'Petra' ? 'Petra Stepankova' : 'David';
      });
      document.getElementById('ca-company-clear')?.addEventListener('click', () => companyPad.clear());
      document.getElementById('ca-company-cancel')?.addEventListener('click', () => {
        state.signingId = '';
        render();
      });
      document.getElementById('ca-company-save')?.addEventListener('click', async () => {
        if (!companyPad?.hasInk()) {
          setStatus('Draw the company signature first.', true);
          return;
        }
        try {
          await api(`/api/elite-invoices/cleaner-agreements/${encodeURIComponent(state.signingId)}/company-sign`, {
            method: 'POST',
            body: JSON.stringify({
              signer: signerEl.value,
              fullName: nameEl.value,
              date: document.getElementById('ca-company-date').value,
              signatureDataUrl: companyPad.toDataUrl()
            })
          });
          state.signingId = '';
          setStatus('Company signature saved. The cleaner signing link is ready.');
          await load();
        } catch (err) {
          setStatus(err.message, true);
        }
      });
    }

    function bind() {
      document.getElementById('ca-prepare-btn')?.addEventListener('click', async () => {
        const cleanerName = document.getElementById('ca-cleaner-name').value;
        const startDate = document.getElementById('ca-start-date').value;
        const cleanerEmail = document.getElementById('ca-cleaner-email').value;
        try {
          const data = await api('/api/elite-invoices/cleaner-agreements', {
            method: 'POST',
            body: JSON.stringify({ cleanerName, startDate, cleanerEmail })
          });
          state.signingId = data.agreement.id;
          setStatus('Agreement prepared. Sign the company side next.');
          await load();
          document.getElementById('ca-company-sign')?.scrollIntoView({ block: 'start' });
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
        rowEl.querySelector('[data-ca-sign]')?.addEventListener('click', () => {
          state.signingId = id;
          render();
          document.getElementById('ca-company-sign')?.scrollIntoView({ block: 'start' });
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
        rowEl.querySelector('[data-ca-send]')?.addEventListener('click', async () => {
          const email = row.cleanerEmail || window.prompt('Cleaner email for the signing link:', '') || '';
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
      render();
    }

    return { load };
  }

  global.initEliteCleanerAgreements = initEliteCleanerAgreements;
})(window);

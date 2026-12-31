(() => {
  const OWNER_MATCH = location.pathname.match(/\/Elite-TaskMgmt\/o\/([a-f0-9]{32})\/?$/i);
  const OWNER_TOKEN = OWNER_MATCH ? OWNER_MATCH[1].toLowerCase() : '';
  const TOKEN_MATCH = OWNER_TOKEN ? null : location.pathname.match(/\/Elite-TaskMgmt\/(?:(?:c|[a-z0-9-]+)\/)?([a-f0-9]{8})\/?$/i);
  const TOKEN = TOKEN_MATCH ? decodeURIComponent(TOKEN_MATCH[1]) : '';
  const MODE = OWNER_TOKEN ? 'owner' : TOKEN ? 'cleaner' : 'manager';
  const PASS_KEY = 'eliteTasksPassword';
  const REC = {
    once: 'One time',
    weekly: 'Weekly',
    biweekly: 'Every 2 weeks',
    every3: 'Every 3 weeks',
    every4: 'Every 4 weeks'
  };
  const TIMES = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'];
  const REPEAT_CHOICES = [['once', 'One Time'], ['weekly', 'Weekly'], ['biweekly', '2 Weeks']];
  const HOUR_CHOICES = [1, 2, 3, 4, 5, 6, 7].map((hours) => [String(hours * 60), `${hours}h`]);
  const CHECKIN_TIMES = ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00'];

  const openedVisit = linkedVisit();
  const state = {
    password: localStorage.getItem(PASS_KEY) || '',
    weekStart: sundayOf(openedVisit.date || todayISO()),
    focusDate: openedVisit.date || todayISO(),
    visibleWeek: '',
    rangeFrom: '',
    rangeTo: '',
    openedOn: openedVisit.date,
    openedAt: openedVisit.time,
    screen: 'week',
    filter: 'all',
    filtersOpen: false,
    allowExtend: false,
    extending: false,
    propertyQuery: '',
    data: null,
    saving: false,
    staffPicked: false,
    recurrencePicked: false,
    report: null,
    reportLoading: false,
    propertyPeriod: { kind: 'all', key: '' },
    propertySort: { key: 'total', dir: 'desc' },
    reportPropertyQuery: '',
    staffPeriod: { kind: 'week', key: tuesdayOf(todayISO()) },
    drill: null
  };

  const gate = document.getElementById('gate');
  const shell = document.getElementById('shell');
  const view = document.getElementById('view');
  const toolbar = document.getElementById('toolbar');
  const tabs = document.getElementById('tabs');
  const bottomNav = document.getElementById('bottomNav');
  document.body.classList.add(MODE === 'cleaner' ? 'mode-cleaner' : MODE === 'owner' ? 'mode-owner' : 'mode-manager');

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function linkedVisit() {
    const params = new URLSearchParams(location.search);
    const date = params.get('date') || '';
    const time = params.get('time') || '';
    return {
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
      time: /^\d{2}:\d{2}$/.test(time) ? time : ''
    };
  }

  function todayISO() {
    const now = new Date();
    return isoFromParts(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }

  function isoFromParts(year, month, day) {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function dateParts(iso) {
    const [year, month, day] = String(iso).split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function addDays(iso, days) {
    const [year, month, day] = String(iso).split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  function sundayOf(iso) {
    const [year, month, day] = String(iso).split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    date.setUTCDate(date.getUTCDate() - date.getUTCDay());
    return date.toISOString().slice(0, 10);
  }

  function tuesdayOf(iso) {
    return addDays(iso, -((weekdayIndex(iso) + 5) % 7));
  }

  function weekdayIndex(iso) {
    const [year, month, day] = String(iso).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  }

  function minutesOf(value) {
    const [hour, minute] = String(value || '00:00').split(':').map(Number);
    return (hour || 0) * 60 + (minute || 0);
  }

  function prettyDate(iso) {
    return dateParts(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function formatTime(value) {
    const [hour, minute] = String(value || '00:00').split(':').map(Number);
    const suffix = hour >= 12 ? 'PM' : 'AM';
    const h12 = hour % 12 || 12;
    return minute ? `${h12}:${String(minute).padStart(2, '0')} ${suffix}` : `${h12} ${suffix}`;
  }

  function formatDuration(minutes) {
    const n = Number(minutes) || 0;
    if (n % 30 === 0 && n >= 60) {
      const hours = n / 60;
      return `${hours} hr`;
    }
    return `${n} min`;
  }

  function formatRange(start, minutes) {
    const [hour, minute] = String(start).split(':').map(Number);
    const total = hour * 60 + minute + Number(minutes || 0);
    const end = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    return `${formatTime(start)} – ${formatTime(end)}`;
  }

  function formatStamp(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function statusLabel(status) {
    if (status === 'acknowledged') return 'Acknowledged';
    if (status === 'completed') return 'Completed';
    return 'Not acknowledged';
  }

  function safeColor(value) {
    return /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? value : '#0f6e56';
  }

  function suggestRecurrence(frequency) {
    const text = String(frequency || '').toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.includes('bi') || text.includes('2 week') || text.includes('two week')) return 'biweekly';
    if (text.includes('week')) return 'weekly';
    return 'once';
  }

  function suggestStaffId(cleanerField, staff) {
    const aliases = { petr: 'petr', petra: 'petra', maya: 'maya', maja: 'maya', sarah: 'sarah', jill: 'jill', kylie: 'kylie' };
    const hits = [];
    String(cleanerField || '').toLowerCase().split(/[^a-z]+/).forEach((part) => {
      const name = aliases[part];
      if (!name) return;
      const person = staff.find((item) => item.active && item.name.toLowerCase() === name);
      if (person && !hits.includes(person.id)) hits.push(person.id);
    });
    return hits.length === 1 ? hits[0] : '';
  }

  let toastTimer;
  function toast(message) {
    const sheet = document.getElementById('sheet');
    const form = sheet && !sheet.hidden ? sheet.querySelector('form') : null;
    const actions = form && Array.from(form.children).find((node) => node.classList && node.classList.contains('stack'));
    if (form && actions) {
      let alert = form.querySelector('.form-alert');
      if (!alert) {
        alert = document.createElement('p');
        alert.className = 'form-alert';
        alert.setAttribute('role', 'alert');
        actions.before(alert);
      }
      alert.textContent = message;
      alert.hidden = false;
      const fixed = document.getElementById('toast');
      if (fixed) fixed.hidden = true;
      actions.scrollIntoView({ block: 'end' });
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { alert.hidden = true; }, 4600);
      return;
    }
    const el = document.getElementById('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 4600);
  }

  function hideBoot() {
    const boot = document.getElementById('boot');
    if (boot) boot.hidden = true;
  }

  const kioskQuery = window.matchMedia('(max-width: 899px), (hover: none) and (pointer: coarse)');
  function mobileKiosk() {
    return kioskQuery.matches;
  }

  let kioskEntered = false;
  function enterKiosk() {
    if (!mobileKiosk()) return;
    const root = document.documentElement;
    if (document.fullscreenElement || typeof root.requestFullscreen !== 'function') return;
    try {
      const pending = root.requestFullscreen({ navigationUI: 'hide' });
      kioskEntered = true;
      if (pending && typeof pending.catch === 'function') pending.catch(() => { kioskEntered = false; });
    } catch {
      try { root.requestFullscreen(); kioskEntered = true; } catch { /* the page still fills the window */ }
    }
  }

  let kioskArmed = false;
  function armKiosk() {
    if (!mobileKiosk() || kioskArmed) return;
    kioskArmed = true;
    document.addEventListener('pointerdown', () => enterKiosk(), { once: true });
  }

  function applyKiosk() {
    const on = mobileKiosk();
    document.body.classList.toggle('kiosk', on);
    if (on) {
      armKiosk();
      return;
    }
    if (kioskEntered && document.fullscreenElement && document.exitFullscreen) {
      kioskEntered = false;
      const pending = document.exitFullscreen();
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    }
  }

  if (typeof kioskQuery.addEventListener === 'function') {
    kioskQuery.addEventListener('change', () => {
      if (shell.hidden) return;
      applyKiosk();
    });
  }

  function showLogin(message) {
    if (MODE === 'cleaner' || MODE === 'owner') return showCleanerError(message || 'This link is not valid.');
    hideBoot();
    document.body.classList.remove('kiosk');
    document.body.classList.add('login');
    gate.hidden = false;
    shell.hidden = true;
    const err = document.getElementById('loginError');
    if (!err) return;
    err.hidden = !message;
    err.textContent = message || '';
  }

  function showCleanerError(message) {
    hideBoot();
    document.body.classList.remove('kiosk');
    document.body.classList.add('login');
    gate.hidden = false;
    shell.hidden = true;
    gate.innerHTML = `<div class="login-card"><p class="eyebrow">Elite Cleaning Services</p><h1>Link not valid</h1><p>${esc(message || (MODE === 'owner' ? 'Ask Elite Cleaning for a new owner link.' : 'Ask for a new cleaner link.'))}</p></div>`;
  }

  function showShell() {
    hideBoot();
    document.body.classList.remove('login');
    gate.hidden = true;
    shell.hidden = false;
    applyKiosk();
  }

  async function api(url, options) {
    const headers = { ...(options && options.headers) };
    if (options && options.body) headers['Content-Type'] = 'application/json';
    if (MODE === 'manager' && state.password) headers['x-elite-tasks-password'] = state.password;
    if (MODE === 'cleaner') headers['x-elite-tasks-token'] = TOKEN;
    if (MODE === 'owner') headers['x-elite-owner-token'] = OWNER_TOKEN;
    let response;
    try {
      response = await fetch(url, { ...options, headers, cache: 'no-store' });
    } catch {
      const err = new Error('Can’t reach the server.');
      err.status = 0;
      throw err;
    }
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      if (MODE === 'manager') {
        localStorage.removeItem(PASS_KEY);
        state.password = '';
        showLogin(data.error || 'Sign in again.');
      }
      const err = new Error(data.error || 'Not signed in');
      err.status = 401;
      throw err;
    }
    if (!response.ok) {
      const err = new Error(data.error || 'Something went wrong.');
      err.status = response.status;
      throw err;
    }
    return data;
  }

  async function guard(fn) {
    if (state.saving) return;
    state.saving = true;
    try {
      await fn();
    } catch (err) {
      if (err.status !== 401) toast(err.message || 'Something went wrong.');
    } finally {
      state.saving = false;
    }
  }

  function ensureRange() {
    if (state.rangeFrom && state.rangeTo) return;
    const anchor = sundayOf(state.focusDate || state.weekStart || todayISO());
    state.rangeFrom = addDays(anchor, -7 * 16);
    state.rangeTo = addDays(anchor, 7 * 24 + 6);
  }

  function includeDates(from, to) {
    const start = from || todayISO();
    const end = to && to > start ? to : start;
    ensureRange();
    const anchor = sundayOf(todayISO());
    const minFrom = addDays(anchor, -7 * 104);
    const maxTo = addDays(anchor, 7 * 78 + 6);
    const first = sundayOf(start);
    const last = addDays(sundayOf(end), 6);
    if (first < state.rangeFrom) state.rangeFrom = first < minFrom ? minFrom : first;
    if (last > state.rangeTo) state.rangeTo = last > maxTo ? maxTo : last;
  }

  function showBooked(from, to) {
    const start = from || todayISO();
    state.focusDate = start;
    state.weekStart = sundayOf(start);
    state.visibleWeek = '';
    includeDates(start, to);
  }

  function weekQuery() {
    ensureRange();
    const today = todayISO();
    const params = new URLSearchParams({ from: state.rangeFrom, to: state.rangeTo, today });
    if (MODE === 'cleaner') {
      params.set('blockFrom', today);
      params.set('blockTo', addDays(today, 120));
    }
    return params.toString();
  }

  function scrollAnchor(scroller, el) {
    return el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }

  function captureCalendarScroll() {
    if (state.savedScroll !== undefined) return;
    const previous = document.getElementById('gcal');
    if (!previous) return;
    const weekId = visibleWeekId(previous);
    const el = weekId && previous.querySelector(`.gcal-week[data-week="${weekId}"]`);
    if (!el) return;
    state.savedScroll = { week: weekId, delta: scrollAnchor(previous, el) };
  }

  async function loadWeek(options) {
    const opts = options || {};
    const y = window.scrollY;
    const path = MODE === 'cleaner' ? '/api/elite-tasks/me' : MODE === 'owner' ? '/api/elite-tasks/owner' : '/api/elite-tasks/week';
    state.data = await api(`${path}?${weekQuery()}`);
    const previous = document.getElementById('gcal');
    if (opts.preserveEdge && previous) {
      const weeks = [...previous.querySelectorAll('.gcal-week')];
      const marker = opts.preserveEdge === 'end' ? weeks[weeks.length - 1] : weeks[0];
      state.savedScroll = marker
        ? { week: marker.dataset.week, delta: scrollAnchor(previous, marker) }
        : { top: previous.scrollTop };
    } else if (opts.keepScroll && previous) {
      const weekId = visibleWeekId(previous);
      const el = weekId && previous.querySelector(`.gcal-week[data-week="${weekId}"]`);
      state.savedScroll = el
        ? { week: weekId, delta: scrollAnchor(previous, el) }
        : { top: previous.scrollTop };
    } else if (!opts.keepScroll) {
      state.savedScroll = null;
    }
    showShell();
    render();
    window.scrollTo(0, opts.keepScroll || opts.preserveEdge ? y : 0);
  }

  function jobStaffIds(job) {
    const ids = Array.isArray(job && job.staffIds) ? job.staffIds.filter(Boolean) : [];
    if (job && job.staffId && !ids.includes(job.staffId)) ids.unshift(job.staffId);
    return ids;
  }

  function people() {
    const staff = state.data && state.data.staff;
    const list = Array.isArray(staff) ? staff.slice() : (staff && staff.id ? [staff] : []);
    return list.sort((a, b) => {
      const rank = (person) => firstName(person && person.name).toLowerCase() === 'petra' ? 0 : 1;
      return rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || ''));
    });
  }

  function activePeople() {
    const list = people();
    return Array.isArray(list) ? list.filter((person) => person.active) : [];
  }

  function ownerCheckInItems() {
    const props = new Map(((state.data && state.data.properties) || []).map((item) => [item.id, item]));
    return ((state.data && state.data.checkIns) || []).map((item) => ({
      ...item,
      checkInItem: true,
      startTime: item.time || '23:59',
      propertyName: (props.get(item.propertyId) || {}).name || 'Property'
    }));
  }

  function visibleJobs() {
    const jobs = (state.data && state.data.jobs) || [];
    if (MODE === 'owner') return jobs.concat(ownerCheckInItems());
    return jobs.filter((job) => {
      if (state.filter === 'needs') return !job.personal && job.status === 'scheduled';
      if (state.filter !== 'all') return jobStaffIds(job).includes(state.filter);
      return true;
    });
  }

  function render() {
    captureCalendarScroll();
    document.body.classList.toggle('week-screen', state.screen === 'week');
    const who = document.getElementById('who');
    if (MODE === 'cleaner') {
      const me = state.data && state.data.staff;
      const name = me ? me.name : 'Cleaner';
      who.innerHTML = `${me ? avatarMarkup(me, 28, 'who-avatar') : ''}<span>${esc(name)} · your cleans</span>`;
      hydrateStaffPhotos(who);
      who.hidden = false;
    } else if (MODE === 'owner') {
      const me = state.data && state.data.owner;
      who.innerHTML = `${me ? avatarMarkup(me, 28, 'who-avatar', 'owners') : ''}<span>${esc(me ? me.name : 'Owner')} · your properties</span>`;
      hydrateStaffPhotos(who);
      who.hidden = false;
    } else {
      who.textContent = '';
      who.hidden = true;
    }
    renderNav();
    renderToolbar();
    const addBtn = document.querySelector('header.top [data-action="add"]');
    if (addBtn) {
      const onProperties = MODE === 'manager' && state.screen === 'properties';
      addBtn.setAttribute('aria-label', onProperties ? 'Add a property' : MODE === 'owner' ? 'Add a check out or check in' : 'Add a clean');
      addBtn.hidden = MODE === 'owner' && !(state.data && (state.data.properties || []).length);
    }
    view.classList.toggle('fill', state.screen === 'week');
    if (state.screen === 'properties' && MODE === 'manager') renderProperties();
    else if (state.screen === 'staff' && MODE === 'manager') renderStaff();
    else if (state.screen === 'owners' && MODE === 'manager') renderOwners();
    else if (state.screen === 'reports' && MODE === 'manager') renderReports();
    else if (state.screen === 'invoices' && MODE === 'manager') renderInvoices();
    else if (state.screen === 'documents' && MODE === 'manager') renderDocuments();
    else renderWeek();
  }

  let menuOpen = false;

  function renderNav() {
    if (MODE !== 'manager') {
      tabs.innerHTML = '';
      bottomNav.hidden = true;
      menuOpen = false;
      return;
    }
    const main = [['week', 'Tasks'], ['properties', 'Properties'], ['staff', 'Staff'], ['owners', 'Owners'], ['reports', 'Reports'], ['invoices', 'Invoices'], ['documents', 'Documents']];
    const button = ([id, label]) => `<button type="button" data-action="screen" data-screen="${id}" class="${state.screen === id ? 'on' : ''}">${label}</button>`;
    tabs.innerHTML = main.map(button).join('');
    const handle = `<button type="button" class="bottom-handle" data-action="toggle-menu" aria-expanded="${menuOpen ? 'true' : 'false'}" aria-label="${menuOpen ? 'Close menu' : 'Open menu'}"><span></span></button>`;
    bottomNav.classList.toggle('open', menuOpen);
    bottomNav.innerHTML = menuOpen
      ? `<button type="button" class="bottom-backdrop" data-action="close-menu" aria-label="Close menu"></button><div class="bottom-panel">${handle}<div class="bottom-sheet">${main.map(button).join('')}</div></div>`
      : handle;
    bottomNav.hidden = false;
  }

  const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function checkInText(checkIn) {
    if (!checkIn || !checkIn.date) return '';
    const day = dateParts(checkIn.date);
    const date = `${SHORT_DAYS[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]}`;
    return checkIn.time ? `${date}, ${formatTime(checkIn.time)}` : date;
  }

  function checkInRow(job) {
    if (!job || !job.nextCheckIn) return '';
    return `<div class="visit-row checkin-row">${visitIcon('key')}<div class="grow"><span class="tile-label">Next check-in</span><strong>${esc(checkInText(job.nextCheckIn))}</strong></div></div>`;
  }

  function jobWhen(job) {
    return job.lengthPending ? `${formatTime(job.startTime)} · Length to be set` : formatRange(job.startTime, job.durationMinutes);
  }

  function placeLabel(job) {
    return job.propertyName || 'Property';
  }

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function renderToolbar() {
    if (state.screen !== 'week') {
      toolbar.innerHTML = '';
      return;
    }
    const filters = MODE === 'manager' ? renderFilters() : '';
    const sliderIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path><circle cx="15" cy="7" r="2.3" fill="currentColor"></circle><circle cx="9" cy="12" r="2.3" fill="currentColor"></circle><circle cx="14" cy="17" r="2.3" fill="currentColor"></circle></svg>';
    toolbar.innerHTML = `
      <div class="weekbar">
        <div class="week-nav">
          <button type="button" class="btn ghost" data-action="this-week">Today</button>
          ${MODE === 'owner' ? '' : `<button type="button" class="btn ghost icon-btn" data-action="open-settings" aria-label="Settings">${sliderIcon}</button>`}
        </div>
      </div>
      ${filters}`;
  }

  function filterChoices() {
    const list = people().filter((person) => person.active || (state.data.jobs || []).some((job) => jobStaffIds(job).includes(person.id)));
    const waiting = (state.data.jobs || []).filter((job) => !job.personal && job.status === 'scheduled').length;
    return [
      ['all', 'All'],
      ['needs', waiting ? `Waiting Ack (${waiting})` : 'Waiting Ack'],
      ...list.map((person) => [person.id, person.name])
    ];
  }

  function activeFilterLabel(chips) {
    const found = chips.find(([id]) => id === state.filter);
    if (!found || found[0] === 'all') return 'All staff';
    return found[1];
  }

  function renderFilters() {
    const chips = filterChoices();
    const label = activeFilterLabel(chips);
    const open = state.filtersOpen;
    const icon = open
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14.5L12 8.5l6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5L12 15.5l6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path></svg>';
    const row = open
      ? `<div class="filters">${chips.map(([id, name]) =>
        `<button type="button" class="chip ${state.filter === id ? 'on' : ''}" data-action="filter" data-filter="${esc(id)}">${esc(name)}</button>`
      ).join('')}</div>`
      : '';
    return `<div class="filter-dock">
      <button type="button" class="filter-bar" data-action="toggle-filters" aria-expanded="${open ? 'true' : 'false'}">
        <span>Staff · ${esc(label)}</span>
        ${icon}
      </button>
      ${row}
    </div>`;
  }

  function weekStarts() {
    ensureRange();
    const start = sundayOf(state.rangeFrom);
    const end = sundayOf(state.rangeTo);
    const weeks = [];
    for (let cursor = start; cursor <= end; cursor = addDays(cursor, 7)) weeks.push(cursor);
    return weeks;
  }

  function visibleWeekId(scroller) {
    const weeks = [...scroller.querySelectorAll('.gcal-week')];
    if (!weeks.length) return '';
    const limit = scroller.getBoundingClientRect().top + 2;
    let current = weeks[0];
    weeks.forEach((week) => {
      if (week.getBoundingClientRect().top <= limit) current = week;
    });
    return current.dataset.week || '';
  }

  function scrollWeekIntoView(scroller, sunday) {
    const el = scroller.querySelector(`.gcal-week[data-week="${sunday}"]`);
    if (!el) return false;
    scroller.scrollTop += scrollAnchor(scroller, el);
    return true;
  }

  function dateHeads(start) {
    const today = todayISO();
    return Array.from({ length: 7 }, (_, index) => addDays(start, index)).map((date) => {
      const parts = dateParts(date);
      const showMonth = parts.getDate() === 1;
      return `<div class="gcal-dayhead ${date === today ? 'today' : ''}" data-date="${date}">
        <span class="gcal-mon">${showMonth ? MONTHS[parts.getMonth()] : ''}</span>
        <span class="gcal-dom ${date === today ? 'today' : ''}">${parts.getDate()}</span>
      </div>`;
    }).join('');
  }

  function updateVisibleWeek(scroller) {
    const id = visibleWeekId(scroller);
    if (!id || id === state.visibleWeek) return;
    state.visibleWeek = id;
    state.weekStart = id;
  }

  function scrollToLinkedVisit(scroller) {
    if (!state.openedOn || !state.openedAt) return false;
    const col = scroller.querySelector(`.gcal-col[data-date="${state.openedOn}"]`);
    if (!col) return false;
    const event = [...col.querySelectorAll('.gcal-event')].find((button) => button.dataset.time === state.openedAt);
    if (!event) return false;
    const top = event.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTop = Math.max(0, top - 8);
    state.openedOn = '';
    state.openedAt = '';
    return true;
  }

  function renderWeek() {
    const jobs = visibleJobs();
    const today = todayISO();
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const byDate = new Map();
    jobs.forEach((job) => {
      const list = byDate.get(job.date) || [];
      list.push(job);
      byDate.set(job.date, list);
    });
    byDate.forEach((list) => {
      list.sort((a, b) =>
        minutesOf(a.startTime) - minutesOf(b.startTime) ||
        String(a.staffName || '').localeCompare(String(b.staffName || '')) ||
        String(a.id).localeCompare(String(b.id))
      );
    });
    const weeks = weekStarts().map((start) => {
      const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
      return `<section class="gcal-week" data-week="${start}">
        <div class="gcal-dates">${dateHeads(start)}</div>
        <div class="gcal-body">
          ${days.map((date) => {
            const dayJobs = byDate.get(date) || [];
            const canAdd = MODE === 'manager' || (MODE === 'owner' && date >= today);
            return `<div class="gcal-col ${date === today ? 'today' : ''}" data-date="${date}"${canAdd ? ' data-action="add"' : ''}>
              ${dayJobs.map((job) => renderEvent(job)).join('')}
              ${canAdd ? `<button type="button" class="gcal-add-slot" data-action="add" data-date="${date}" aria-label="Add clean on ${esc(date)}"></button>` : ''}
            </div>`;
          }).join('')}
        </div>
      </section>`;
    }).join('');
    view.innerHTML = `<div class="gcal-frame" id="gcalFrame">
      <div class="gcal-dowbar">${names.map((name) => `<span>${name}</span>`).join('')}</div>
      <div class="gcal" id="gcal">${weeks}</div>
    </div>`;
    const scroller = document.getElementById('gcal');
    if (!scroller) return;
    layoutCalendar();
    restoreCalendarScroll(scroller);
    updateVisibleWeek(scroller);
    scroller.addEventListener('scroll', onCalendarScroll, { passive: true });
  }

  function restoreCalendarScroll(scroller) {
    state.allowExtend = false;
    const saved = state.savedScroll;
    state.savedScroll = undefined;
    if (saved && saved.week) {
      const el = scroller.querySelector(`.gcal-week[data-week="${saved.week}"]`);
      if (el && Number.isFinite(saved.delta)) scroller.scrollTop += scrollAnchor(scroller, el) - saved.delta;
    } else if (saved && Number.isFinite(saved.top)) {
      scroller.scrollTop = saved.top;
    } else {
      const jumpToFocus = !state.visibleWeek;
      const focus = state.visibleWeek || sundayOf(state.focusDate || state.weekStart || todayISO());
      scrollWeekIntoView(scroller, focus);
      if (jumpToFocus) scrollToLinkedVisit(scroller);
    }
    requestAnimationFrame(() => {
      state.allowExtend = true;
      onCalendarScroll();
    });
  }

  function onCalendarScroll() {
    const scroller = document.getElementById('gcal');
    if (!scroller) return;
    updateVisibleWeek(scroller);
    if (!state.allowExtend || state.extending || state.saving || !scroller.clientHeight) return;
    const edge = Math.max(280, scroller.clientHeight * 0.85);
    if (scroller.scrollTop < edge) extendCalendar(-1);
    else if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < edge) extendCalendar(1);
  }

  function extendCalendar(direction) {
    if (state.extending || state.saving) return;
    ensureRange();
    const anchor = sundayOf(todayISO());
    const minFrom = addDays(anchor, -7 * 104);
    const maxTo = addDays(anchor, 7 * 78 + 6);
    if (direction < 0 && state.rangeFrom <= minFrom) return;
    if (direction > 0 && state.rangeTo >= maxTo) return;
    const scroller = document.getElementById('gcal');
    if (!scroller) return;
    const weeks = [...scroller.querySelectorAll('.gcal-week')];
    const marker = direction < 0 ? weeks[0] : weeks[weeks.length - 1];
    if (!marker) return;
    state.extending = true;
    state.saving = true;
    state.allowExtend = false;
    if (direction < 0) state.rangeFrom = addDays(state.rangeFrom, -7 * 8);
    else state.rangeTo = addDays(state.rangeTo, 7 * 8);
    if (state.rangeFrom < minFrom) state.rangeFrom = minFrom;
    if (state.rangeTo > maxTo) state.rangeTo = maxTo;
    loadWeek({ preserveEdge: direction < 0 ? 'start' : 'end' }).catch((err) => {
      if (err.status !== 401) toast(err.message || 'Something went wrong.');
    }).finally(() => {
      state.extending = false;
      state.saving = false;
    });
  }

  function layoutCalendar() {
    const frame = document.getElementById('gcalFrame');
    if (!frame) return;
    frame.classList.toggle('gcal-narrow', frame.clientWidth / 7 < 104);
  }

  window.addEventListener('resize', () => {
    if (state.screen === 'reports') {
      renderReports();
      return;
    }
    if (state.screen === 'invoices') {
      renderInvoices();
      return;
    }
    layoutCalendar();
    const scroller = document.getElementById('gcal');
    if (scroller && state.screen === 'week') updateVisibleWeek(scroller);
  });

  function firstName(name) {
    return String(name || '').trim().split(/\s+/)[0];
  }

  function cleanerFirstNames(job) {
    const ids = jobStaffIds(job);
    const fromPeople = ids.map((id) => {
      const person = people().find((item) => item.id === id);
      return firstName(person && person.name);
    }).filter(Boolean);
    if (fromPeople.length) return fromPeople.join(', ');
    return String(job.staffName || '').split(',').map((name) => firstName(name)).filter(Boolean).join(', ');
  }

  function personalText(job) {
    return String(job.description || '').trim() || 'Personal time';
  }

  function renderPersonalEvent(job) {
    const text = personalText(job);
    const label = `Personal: ${text}`;
    return `<button type="button" class="gcal-event personal" data-action="open-job" data-id="${esc(job.id)}" data-time="${esc(job.startTime)}" title="${esc(label)}" aria-label="${esc(label)}">
      <span class="wrap2">${esc(text)}</span>
    </button>`;
  }

  function ownerStatus(job) {
    if (job.status === 'completed') return 'Completed';
    if (!job.assigned) return 'Awaiting cleaner';
    return job.status === 'acknowledged' ? 'Confirmed' : 'Cleaner assigned';
  }

  function renderOwnerEvent(job) {
    if (job.checkInItem) {
      const label = `Check-in ${placeLabel(job)}, ${checkInText(job)}`;
      return `<button type="button" class="gcal-event checkin" data-action="open-job" data-id="${esc(job.id)}" data-time="${esc(job.startTime)}" title="${esc(label)}" aria-label="${esc(label)}">
      <i class="io-tag" aria-hidden="true">IN</i>
      <span>Check-in</span>
      <span>${esc(placeLabel(job))}</span>
    </button>`;
    }
    const tone = !job.assigned && job.status !== 'completed' ? 'unassigned' : (job.status === 'acknowledged' || job.status === 'completed' ? job.status : 'scheduled');
    const place = placeLabel(job);
    const label = `${place}, ${ownerStatus(job)}${job.nextCheckIn ? `, next check-in ${checkInText(job.nextCheckIn)}` : ''}`;
    return `<button type="button" class="gcal-event ${tone}" data-action="open-job" data-id="${esc(job.id)}" data-time="${esc(job.startTime)}" title="${esc(label)}" aria-label="${esc(label)}">
      <i class="io-tag" aria-hidden="true">OUT</i>
      <span>${esc(place)}</span>
      <span>${esc(ownerStatus(job))}</span>
    </button>`;
  }

  function renderEvent(job) {
    if (job.personal) return renderPersonalEvent(job);
    if (MODE === 'owner') return renderOwnerEvent(job);
    const place = placeLabel(job);
    if (!jobStaffIds(job).length && job.status !== 'completed') {
      const label = `${place}, cleaner N/A${job.nextCheckIn ? `, next check-in ${checkInText(job.nextCheckIn)}` : ''}`;
      return `<button type="button" class="gcal-event unassigned${job.lengthPending ? ' length-pending' : ''}" data-action="open-job" data-id="${esc(job.id)}" data-time="${esc(job.startTime)}" title="${esc(label)}" aria-label="${esc(label)}">
      <span>${esc(place)}</span>
      <span>N/A</span>
    </button>`;
    }
    const tone = job.status === 'acknowledged' || job.status === 'completed' ? job.status : 'scheduled';
    const who = cleanerFirstNames(job);
    const label = `${who ? `${place}, ${who}` : place}${job.nextCheckIn ? `, next check-in ${checkInText(job.nextCheckIn)}` : ''}`;
    return `<button type="button" class="gcal-event ${tone}${job.lengthPending && MODE === 'manager' ? ' length-pending' : ''}" data-action="open-job" data-id="${esc(job.id)}" data-time="${esc(job.startTime)}" title="${esc(label)}" aria-label="${esc(label)}">
      <span>${esc(place)}</span>
      ${who ? `<span>${esc(who)}</span>` : ''}
    </button>`;
  }

  function renderProperties() {
    const query = state.propertyQuery;
    view.innerHTML = `
      <p class="hint">Property name and address are stored here. Door code, payment, and notes show when a booking is opened, and stay off the calendar.</p>
      <label>Find a property
        <input id="propFilter" type="search" placeholder="Property or address" value="${esc(query)}">
      </label>
      <div id="propertyList" class="stack"></div>
      <form id="addPropertyForm" class="panel" style="margin-top:12px">
        <h2>Add a property</h2>
        <label>Property name<input name="name" type="text" maxlength="160" required placeholder="Property name"></label>
        <label>Address<textarea name="address" maxlength="1000" rows="3" required placeholder="Street, city, postal code"></textarea></label>
        <label>Door code<input name="doorCode" type="text" maxlength="80" autocomplete="off" placeholder="Optional"></label>
        <label>Payment<input name="cleanerPay" type="text" maxlength="40" inputmode="decimal" autocomplete="off" placeholder="Amount paid to the cleaner"></label>
        ${invoiceField(false)}
        <label>Notes<textarea name="notes" maxlength="4000" rows="3" placeholder="Optional"></textarea></label>
        <button class="btn primary block" type="submit">Add property</button>
      </form>`;
    renderPropertyList();
  }

  function renderPropertyList() {
    const box = document.getElementById('propertyList');
    if (!box) return;
    const q = state.propertyQuery.trim().toLowerCase();
    const list = ((state.data && state.data.properties) || []).filter((property) => {
      if (!q) return true;
      return `${property.propertyName || ''} ${property.name || ''} ${property.label || ''} ${property.address || ''} ${property.doorCode || ''} ${property.notes || ''}`.toLowerCase().includes(q);
    });
    if (!list.length) {
      box.innerHTML = '<p class="hint">No properties yet. Add one below.</p>';
      return;
    }
    box.innerHTML = list.map((property) => property.personal ? `<article class="prop-card personal">
      <h3>Personal <span class="pill personal">Built in</span></h3>
      <p class="hint">Pick Personal in Add a clean to block time that is not a clean. Personal time has no address, payment or invoice, and is left out of clean counts, billing, invoices and cleaner alerts.</p>
    </article>` : `<article class="prop-card">
      <h3>${esc(property.propertyName || property.label || property.name || 'Property')}</h3>
      <div class="detail-grid">
        <div class="detail-tile wide"><span class="tile-label">Address</span><strong class="pre">${property.address ? esc(property.address) : 'No address'}</strong></div>
        <div class="detail-tile code"><span class="tile-label">Door code</span><strong>${property.doorCode ? esc(property.doorCode) : 'Not set'}</strong></div>
        <div class="detail-tile"><span class="tile-label">Payment</span><strong>${property.cleanerPay ? esc(property.cleanerPay) : 'Not set'}</strong></div>
        <div class="detail-tile"><span class="tile-label">Invoice</span><strong>${property.invoice === true ? 'Enabled' : 'Disabled'}</strong></div>
        <div class="detail-tile"><span class="tile-label">Owner</span><strong>${esc(ownerName(property.ownerId) || 'None')}</strong></div>
        <div class="detail-tile"><span class="tile-label">Times cleaned</span><strong>${Number(property.cleanedTotal) || 0}</strong>${Number(property.bookedTotal) ? `<span class="hint">${Number(property.bookedTotal)} booked, not completed yet</span>` : ''}</div>
        <div class="detail-tile"><span class="tile-label">Notes</span><strong class="pre">${property.notes ? esc(property.notes) : 'None'}</strong></div>
      </div>
      <div class="row-actions">
        <button type="button" class="btn primary" data-action="edit-property" data-id="${esc(property.id)}">Edit</button>
        <button type="button" class="btn danger" data-action="delete-property" data-id="${esc(property.id)}" data-name="${esc(property.propertyName || property.name || 'this property')}">Delete</button>
      </div>
    </article>`).join('');
  }

  function staffUrl(person) {
    return `${location.origin}/Elite-TaskMgmt/${person.token}`;
  }

  function calendarHttps(token) {
    return `${location.origin}/Elite-TaskMgmt/calendar/${token}.ics`;
  }

  function calendarSyncOn() {
    return !state.data || state.data.calendarSync !== false;
  }

  function openSettings() {
    const syncOn = calendarSyncOn();
    const token = MODE === 'cleaner' ? TOKEN : (state.data && state.data.calendarToken);
    const https = token ? calendarHttps(token) : '';
    const webcal = https.replace(/^https?:/i, 'webcal:');
    const syncBody = !syncOn
      ? '<p class="hint">Calendar sync is off. A phone that already subscribed drops these cleans the next time it refreshes.</p>'
      : !https
        ? '<p class="hint">The calendar link is not ready yet.</p>'
        : `<p class="hint">${MODE === 'cleaner' ? 'Your accepted cleans.' : 'Every accepted clean.'} A clean shows on the phone after it is acknowledged, and leaves the phone calendar if it is un-acknowledged. The phone refreshes about once an hour.</p>
          <a class="btn primary block" href="${esc(webcal)}">Subscribe on this phone</a>
          <label>Google Calendar link<input type="text" readonly value="${esc(https)}"></label>
          <button type="button" class="btn ghost block" data-action="copy-text" data-text="${esc(https)}">Copy link</button>`;
    openSheet(`<div>
      ${sheetHead('Settings')}
      <label>Calendar sync</label>
      ${choiceButtons('calendarSync', [['1', 'On'], ['0', 'Off']], syncOn ? '1' : '0')}
      <div id="syncBox">${syncBody}</div>
    </div>`);
  }

  const FACE_EYES = '<circle cx="25" cy="32" r="3.2" fill="#1c1917"/><circle cx="39" cy="32" r="3.2" fill="#1c1917"/><circle cx="26" cy="31" r="1" fill="#fff"/><circle cx="40" cy="31" r="1" fill="#fff"/>';
  const FACE_SMILE = '<path d="M26 40 Q32 46 38 40" fill="none" stroke="#1c1917" stroke-width="2.4" stroke-linecap="round"/>';
  const FACE_CHEEKS = '<circle cx="19" cy="39" r="3" fill="#fb7185" opacity=".45"/><circle cx="45" cy="39" r="3" fill="#fb7185" opacity=".45"/>';
  const FACE = FACE_EYES + FACE_SMILE + FACE_CHEEKS;
  const SUN_RAYS = Array.from({ length: 8 }, (_, i) => {
    const a = (Math.PI / 4) * i;
    const x1 = (32 + Math.cos(a) * 20).toFixed(1);
    const y1 = (35 + Math.sin(a) * 20).toFixed(1);
    const x2 = (32 + Math.cos(a) * 27).toFixed(1);
    const y2 = (35 + Math.sin(a) * 27).toFixed(1);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#f59e0b" stroke-width="4" stroke-linecap="round"/>`;
  }).join('');
  const AVATARS = {
    bubbles: { label: 'Bubbles', bg: '#e0f2fe', art: `<circle cx="32" cy="35" r="20" fill="#7dd3fc" stroke="#0ea5e9" stroke-width="2"/><ellipse cx="24" cy="25" rx="5" ry="3" fill="#fff" opacity=".8" transform="rotate(-30 24 25)"/><circle cx="50" cy="15" r="5" fill="#bae6fd" stroke="#38bdf8" stroke-width="1.5"/><circle cx="56" cy="26" r="3" fill="#bae6fd" stroke="#38bdf8" stroke-width="1.2"/>${FACE}` },
    cat: { label: 'Cat', bg: '#ffedd5', art: `<polygon points="14,28 17,8 31,19" fill="#fb923c"/><polygon points="50,28 47,8 33,19" fill="#fb923c"/><polygon points="18,24 19,13 26,19" fill="#fda4af"/><polygon points="46,24 45,13 38,19" fill="#fda4af"/><circle cx="32" cy="36" r="19" fill="#fb923c"/>${FACE_EYES}<polygon points="30,37 34,37 32,39.5" fill="#be185d"/><path d="M28 42 Q32 45 36 42" fill="none" stroke="#1c1917" stroke-width="2" stroke-linecap="round"/><path d="M12 36 L22 38 M12 42 L22 41 M52 36 L42 38 M52 42 L42 41" stroke="#7c2d12" stroke-width="1.4" stroke-linecap="round"/>` },
    fox: { label: 'Fox', bg: '#fef3c7', art: `<polygon points="12,30 15,7 30,20" fill="#ea580c"/><polygon points="52,30 49,7 34,20" fill="#ea580c"/><polygon points="17,25 18,13 25,20" fill="#fff7ed"/><polygon points="47,25 46,13 39,20" fill="#fff7ed"/><path d="M12 30 Q32 12 52 30 Q50 50 32 54 Q14 50 12 30 Z" fill="#ea580c"/><path d="M20 40 Q32 34 44 40 Q40 53 32 54 Q24 53 20 40 Z" fill="#fff7ed"/>${FACE_EYES}<circle cx="32" cy="42" r="2.6" fill="#1c1917"/><path d="M28 47 Q32 50 36 47" fill="none" stroke="#1c1917" stroke-width="2" stroke-linecap="round"/>` },
    bear: { label: 'Bear', bg: '#fef9c3', art: `<circle cx="15" cy="19" r="8" fill="#a16207"/><circle cx="49" cy="19" r="8" fill="#a16207"/><circle cx="15" cy="19" r="4" fill="#fcd34d"/><circle cx="49" cy="19" r="4" fill="#fcd34d"/><circle cx="32" cy="36" r="20" fill="#a16207"/><ellipse cx="32" cy="43" rx="10" ry="8" fill="#fde68a"/>${FACE_EYES}<ellipse cx="32" cy="40" rx="3.4" ry="2.4" fill="#1c1917"/><path d="M28 45 Q32 48 36 45" fill="none" stroke="#1c1917" stroke-width="2" stroke-linecap="round"/>` },
    panda: { label: 'Panda', bg: '#dcfce7', art: `<circle cx="15" cy="18" r="8" fill="#1c1917"/><circle cx="49" cy="18" r="8" fill="#1c1917"/><circle cx="32" cy="36" r="20" fill="#fff" stroke="#d6d3d1" stroke-width="1.5"/><ellipse cx="24" cy="33" rx="5.5" ry="7" fill="#1c1917" transform="rotate(25 24 33)"/><ellipse cx="40" cy="33" rx="5.5" ry="7" fill="#1c1917" transform="rotate(-25 40 33)"/><circle cx="25" cy="32" r="2" fill="#fff"/><circle cx="39" cy="32" r="2" fill="#fff"/><ellipse cx="32" cy="41" rx="3" ry="2" fill="#1c1917"/>${FACE_SMILE.replace('M26 40 Q32 46 38 40', 'M28 45 Q32 48 36 45')}${FACE_CHEEKS}` },
    frog: { label: 'Frog', bg: '#ecfccb', art: `<circle cx="21" cy="24" r="9" fill="#4ade80"/><circle cx="43" cy="24" r="9" fill="#4ade80"/><ellipse cx="32" cy="40" rx="23" ry="16" fill="#4ade80"/><circle cx="21" cy="23" r="5.5" fill="#fff"/><circle cx="43" cy="23" r="5.5" fill="#fff"/><circle cx="22" cy="24" r="3" fill="#1c1917"/><circle cx="44" cy="24" r="3" fill="#1c1917"/><path d="M18 40 Q32 52 46 40" fill="none" stroke="#14532d" stroke-width="2.6" stroke-linecap="round"/>${FACE_CHEEKS}` },
    owl: { label: 'Owl', bg: '#ede9fe', art: `<polygon points="13,20 18,8 25,18" fill="#7c3aed"/><polygon points="51,20 46,8 39,18" fill="#7c3aed"/><ellipse cx="32" cy="36" rx="21" ry="20" fill="#a78bfa"/><ellipse cx="32" cy="45" rx="12" ry="9" fill="#ddd6fe"/><circle cx="23" cy="31" r="8" fill="#fff"/><circle cx="41" cy="31" r="8" fill="#fff"/><circle cx="23" cy="31" r="4" fill="#1c1917"/><circle cx="41" cy="31" r="4" fill="#1c1917"/><circle cx="24.4" cy="29.6" r="1.3" fill="#fff"/><circle cx="42.4" cy="29.6" r="1.3" fill="#fff"/><polygon points="29,38 35,38 32,43" fill="#f59e0b"/>` },
    bunny: { label: 'Bunny', bg: '#fce7f3', art: `<ellipse cx="23" cy="14" rx="5.5" ry="13" fill="#fff" stroke="#e7e5e4" stroke-width="1.5"/><ellipse cx="41" cy="14" rx="5.5" ry="13" fill="#fff" stroke="#e7e5e4" stroke-width="1.5"/><ellipse cx="23" cy="15" rx="2.6" ry="9" fill="#f9a8d4"/><ellipse cx="41" cy="15" rx="2.6" ry="9" fill="#f9a8d4"/><circle cx="32" cy="38" r="18" fill="#fff" stroke="#e7e5e4" stroke-width="1.5"/>${FACE_EYES.replace(/cy="32"/g, 'cy="35"').replace(/cy="31"/g, 'cy="34"')}<ellipse cx="32" cy="41" rx="2.6" ry="1.8" fill="#ec4899"/><path d="M28 45 Q32 48 36 45" fill="none" stroke="#1c1917" stroke-width="2" stroke-linecap="round"/>${FACE_CHEEKS.replace(/cy="39"/g, 'cy="42"')}` },
    robot: { label: 'Robot', bg: '#e5e7eb', art: `<line x1="32" y1="10" x2="32" y2="20" stroke="#475569" stroke-width="3"/><circle cx="32" cy="9" r="4" fill="#ef4444"/><rect x="13" y="20" width="38" height="32" rx="9" fill="#94a3b8"/><rect x="8" y="30" width="5" height="12" rx="2" fill="#64748b"/><rect x="51" y="30" width="5" height="12" rx="2" fill="#64748b"/><rect x="20" y="27" width="9" height="9" rx="2" fill="#67e8f9"/><rect x="35" y="27" width="9" height="9" rx="2" fill="#67e8f9"/><rect x="22" y="29" width="3" height="3" fill="#0e7490"/><rect x="37" y="29" width="3" height="3" fill="#0e7490"/><rect x="22" y="41" width="20" height="6" rx="3" fill="#f8fafc"/><path d="M27 41 V47 M32 41 V47 M37 41 V47" stroke="#94a3b8" stroke-width="1.5"/>` },
    sunny: { label: 'Sunny', bg: '#fef9c3', art: `${SUN_RAYS}<circle cx="32" cy="35" r="17" fill="#facc15"/>${FACE_EYES.replace(/cy="32"/g, 'cy="33"').replace(/cy="31"/g, 'cy="32"')}${FACE_SMILE}${FACE_CHEEKS}` },
    star: { label: 'Star', bg: '#fae8ff', art: `<polygon points="32.0,10.0 38.6,26.3 55.0,27.5 42.5,38.4 46.3,55.0 32.0,46.0 17.7,55.0 21.5,38.4 9.0,27.5 25.4,26.3" fill="#fbbf24" stroke="#f59e0b" stroke-width="2" stroke-linejoin="round"/><circle cx="27" cy="34" r="2.6" fill="#1c1917"/><circle cx="37" cy="34" r="2.6" fill="#1c1917"/><path d="M28 40 Q32 44 36 40" fill="none" stroke="#1c1917" stroke-width="2.2" stroke-linecap="round"/><circle cx="23" cy="39" r="2.4" fill="#fb7185" opacity=".5"/><circle cx="41" cy="39" r="2.4" fill="#fb7185" opacity=".5"/>` },
    alien: { label: 'Alien', bg: '#ccfbf1', art: `<line x1="24" y1="18" x2="19" y2="8" stroke="#059669" stroke-width="2.5"/><line x1="40" y1="18" x2="45" y2="8" stroke="#059669" stroke-width="2.5"/><circle cx="19" cy="7" r="3.5" fill="#f472b6"/><circle cx="45" cy="7" r="3.5" fill="#f472b6"/><ellipse cx="32" cy="36" rx="20" ry="19" fill="#34d399"/><ellipse cx="24" cy="33" rx="5.5" ry="7.5" fill="#1c1917" transform="rotate(-15 24 33)"/><ellipse cx="40" cy="33" rx="5.5" ry="7.5" fill="#1c1917" transform="rotate(15 40 33)"/><circle cx="25.5" cy="30" r="1.6" fill="#fff"/><circle cx="41.5" cy="30" r="1.6" fill="#fff"/><path d="M27 45 Q32 49 37 45" fill="none" stroke="#065f46" stroke-width="2.2" stroke-linecap="round"/>` }
  };
  const AVATAR_KEYS = Object.keys(AVATARS);

  function avatarSvg(key) {
    const avatar = AVATARS[key] || AVATARS[AVATAR_KEYS[0]];
    return `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle cx="32" cy="32" r="32" fill="${avatar.bg}"/>${avatar.art}</svg>`;
  }

  function avatarMarkup(person, size, extra, kind) {
    const photo = person && person.photoId
      ? ` data-photo-staff="${esc(person.id)}" data-photo-id="${esc(person.photoId)}" data-photo-kind="${kind === 'owners' ? 'owners' : 'staff'}"`
      : '';
    return `<span class="avatar ${extra || ''}" style="--avatar-size:${size}px"${photo}>${avatarSvg(person && person.avatar)}</span>`;
  }

  const staffPhotoCache = new Map();

  function hydrateStaffPhotos(root) {
    (root || document).querySelectorAll('[data-photo-staff]').forEach((el) => {
      const kind = el.dataset.photoKind === 'owners' ? 'owners' : 'staff';
      const key = `${kind}:${el.dataset.photoStaff}:${el.dataset.photoId}`;
      const show = (url) => {
        if (!el.isConnected) return;
        el.innerHTML = `<img src="${url}" alt="">`;
        el.classList.add('has-photo');
      };
      const cached = staffPhotoCache.get(key);
      if (cached) {
        if (typeof cached === 'string') show(cached);
        else cached.then((url) => url && show(url));
        return;
      }
      const headers = {};
      if (MODE === 'manager' && state.password) headers['x-elite-tasks-password'] = state.password;
      if (MODE === 'cleaner') headers['x-elite-tasks-token'] = TOKEN;
      if (MODE === 'owner') headers['x-elite-owner-token'] = OWNER_TOKEN;
      const pending = fetch(`/api/elite-tasks/${kind}/${encodeURIComponent(el.dataset.photoStaff)}/photo`, { headers, cache: 'no-store' })
        .then((response) => (response.ok ? response.blob() : null))
        .then((blob) => {
          const url = blob ? URL.createObjectURL(blob) : '';
          staffPhotoCache.set(key, url);
          return url;
        })
        .catch(() => '');
      staffPhotoCache.set(key, pending);
      pending.then((url) => url && show(url));
    });
  }

  async function shrinkPhoto(file, max) {
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      URL.revokeObjectURL(url);
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      return blob || file;
    } catch {
      return file;
    }
  }

  function passportDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return '—';
    return dateParts(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function renderStaffDashboard(list) {
    const today = todayISO();
    const weekStart = sundayOf(today);
    const monthName = dateParts(today).toLocaleDateString(undefined, { month: 'short' });
    const sum = (field) => list.reduce((total, person) => total + (person[field] || 0), 0);
    const tile = (label, person, week, month, all) => `<div class="dash-tile"${person ? ` style="--accent:${safeColor(person.color)}"` : ''}>
        <div class="dash-who">${person ? avatarMarkup(person, 36) : '<span class="avatar team" style="--avatar-size:36px">★</span>'}<strong>${esc(label)}</strong></div>
        <div class="dash-nums">
          <span><strong>${week}</strong>Week</span>
          <span><strong>${month}</strong>${esc(monthName)}</span>
          <span><strong>${all}</strong>All</span>
        </div>
      </div>`;
    return `<section class="staff-dash" aria-label="Cleans per staff member">
      <div class="dash-head"><h2>Cleans by staff</h2><span class="hint">Week from ${esc(prettyDate(weekStart))} · personal time not counted</span></div>
      <div class="dash-grid">
        ${tile('Team', null, sum('week'), sum('month'), sum('all'))}
        ${list.map((person) => tile(person.name, person, person.week || 0, person.month || 0, person.all || 0)).join('')}
      </div>
    </section>`;
  }

  function renderPassport(person) {
    const url = staffUrl(person);
    const field = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
    return `<article class="passport" style="--accent:${safeColor(person.color)}">
      <div class="pp-band"><span>Elite Cleaning Services</span><span>Staff passport</span></div>
      <div class="pp-body">
        <div class="pp-photo">
          ${avatarMarkup(person, 104, 'pp-avatar')}
          <button type="button" class="pp-change" data-action="edit-staff" data-id="${esc(person.id)}">Change</button>
        </div>
        <dl class="pp-fields">
          ${field('Name', `<strong>${esc(person.name)}</strong>`)}
          ${field('Role', esc(person.role || 'Cleaner'))}
          ${field('Since', esc(passportDate(person.startDate)))}
          ${field('Status', person.active ? '<span class="pp-ok">Active</span>' : '<span class="pp-off">Inactive</span>')}
          ${field('Phone', person.phone ? `<a href="tel:${esc(person.phone.replace(/[^0-9+]/g, ''))}">${esc(person.phone)}</a>` : '—')}
          ${field('Email', person.email ? esc(person.email) : '—')}
        </dl>
      </div>
      <div class="totals">
        <span class="completed">Completed<strong>${person.completed || 0}</strong></span>
        <span class="acknowledged">Acknowledged<strong>${person.acknowledged || 0}</strong></span>
        <span class="outstanding">Outstanding<strong>${person.outstanding || 0}</strong></span>
      </div>
      <p class="hint pp-alerts">Email alerts ${person.emailAlerts ? 'on' : 'off'}</p>
      <div class="row-actions">
        <button type="button" class="btn primary" data-action="edit-staff" data-id="${esc(person.id)}">Edit</button>
        <button type="button" class="btn ghost" data-action="copy-link" data-id="${esc(person.id)}" data-url="${esc(url)}">Copy link</button>
        <button type="button" class="btn ghost" data-action="toggle-staff" data-id="${esc(person.id)}" data-name="${esc(person.name)}" data-next="${person.active ? 'false' : 'true'}">${person.active ? 'Deactivate' : 'Activate'}</button>
        ${person.name === 'Petra' ? '' : `<button type="button" class="btn danger" data-action="delete-staff" data-id="${esc(person.id)}" data-name="${esc(person.name)}">Delete</button>`}
      </div>
    </article>`;
  }

  function renderStaff() {
    const list = people();
    view.innerHTML = `${renderStaffDashboard(list)}
      <p class="hint">Copy a private link and text it to that cleaner. The link is their sign-in. These pages are hidden from Google.</p>
      <div class="staff-grid">${list.map(renderPassport).join('')}</div>
      <form id="addStaffForm" class="panel" style="margin-top:12px">
        <h2>Add a cleaner</h2>
        <label>Name<input name="name" type="text" maxlength="40" required placeholder="Name"></label>
        <button class="btn primary block" type="submit">Add cleaner</button>
      </form>`;
    hydrateStaffPhotos(view);
  }

  function owners() {
    const list = (state.data && Array.isArray(state.data.owners)) ? state.data.owners.slice() : [];
    return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }

  function ownerName(id) {
    const owner = id ? owners().find((item) => item.id === id) : null;
    return owner ? owner.name : '';
  }

  function ownerUrl(owner) {
    return `${location.origin}/Elite-TaskMgmt/o/${owner.token}`;
  }

  function ownerField(selected) {
    const list = owners();
    return `<label>Owner
      <select name="ownerId">
        <option value="">No owner</option>
        ${list.map((owner) => `<option value="${esc(owner.id)}"${owner.id === selected ? ' selected' : ''}>${esc(owner.name)}</option>`).join('')}
      </select>
    </label>
    <p class="hint">${list.length ? 'The owner can see and book cleans for this property from their owner link.' : 'Add owners on the Owners tab to link them to properties.'}</p>`;
  }

  function propertyLabelById(id) {
    const property = ((state.data && state.data.properties) || []).find((item) => item.id === id);
    return property ? (property.propertyName || property.label || property.name || 'Property') : '';
  }

  function renderOwnerCard(owner) {
    const props = (owner.properties || []).map(propertyLabelById).filter(Boolean);
    return `<article class="owner-card">
      <div class="owner-head">
        ${avatarMarkup(owner, 64, 'owner-avatar', 'owners')}
        <div class="grow">
          <h3>${esc(owner.name)}</h3>
          <p class="hint">${owner.email ? esc(owner.email) : 'No email'} · ${owner.phone ? `<a href="tel:${esc(owner.phone.replace(/[^0-9+]/g, ''))}">${esc(owner.phone)}</a>` : 'No phone'}</p>
        </div>
      </div>
      <div class="owner-props">
        <span class="tile-label">Properties (${props.length})</span>
        ${props.length ? `<div class="owner-chips">${props.map((name) => `<span class="owner-chip">${esc(name)}</span>`).join('')}</div>` : '<p class="hint">None yet. Set the Owner field on a property.</p>'}
      </div>
      <div class="row-actions">
        <button type="button" class="btn primary" data-action="edit-owner" data-id="${esc(owner.id)}">Edit</button>
        <button type="button" class="btn ghost" data-action="copy-link" data-url="${esc(ownerUrl(owner))}">Copy link</button>
        <button type="button" class="btn ghost" data-action="rotate-owner" data-id="${esc(owner.id)}" data-name="${esc(owner.name)}">New link</button>
        <button type="button" class="btn danger" data-action="delete-owner" data-id="${esc(owner.id)}" data-name="${esc(owner.name)}">Delete</button>
      </div>
    </article>`;
  }

  function renderOwners() {
    const list = owners();
    view.innerHTML = `<p class="hint">Each owner gets a private link. Through it they see a calendar of their own properties only, and can book or cancel upcoming cleans there. Cleans they book arrive unassigned (dark red) until a cleaner is assigned. "New link" stops the old one working.</p>
      <div class="staff-grid">${list.length ? list.map(renderOwnerCard).join('') : '<p class="hint">No owners yet. Add one below.</p>'}</div>
      <form id="addOwnerForm" class="panel" style="margin-top:12px">
        <h2>Add an owner</h2>
        <label>Name<input name="name" type="text" maxlength="80" required placeholder="Owner name"></label>
        <label>Email<input name="email" type="email" maxlength="120" placeholder="Optional"></label>
        <label>Phone<input name="phone" type="tel" maxlength="30" placeholder="Optional"></label>
        <button class="btn primary block" type="submit">Add owner</button>
      </form>`;
    hydrateStaffPhotos(view);
  }

  function openOwnerEditor(id) {
    const owner = owners().find((item) => item.id === id);
    if (!owner) return;
    openSheet(`<form id="ownerForm" data-id="${esc(owner.id)}">
      ${sheetHead('Edit owner')}
      <div class="avatar-editor">
        <div class="avatar-current">${avatarMarkup(owner, 88, '', 'owners')}</div>
        <div class="avatar-photo-actions">
          <label class="btn ghost small photo-pick">${owner.photoId ? 'Replace photo' : 'Upload photo'}<input type="file" accept="image/*" data-staff-photo="${esc(owner.id)}" data-photo-kind="owners" hidden></label>
          ${owner.photoId ? `<button type="button" class="btn ghost small" data-action="remove-staff-photo" data-kind="owners" data-id="${esc(owner.id)}">Remove photo</button>` : ''}
        </div>
      </div>
      <input type="hidden" name="avatar" value="${esc(owner.avatar || '')}">
      <label>Character${owner.photoId ? ' <span class="hint">(picking one replaces the photo)</span>' : ''}</label>
      <div class="avatar-picker">${AVATAR_KEYS.map((key) => `<button type="button" class="avatar-choice" data-action="pick-avatar" data-value="${key}" aria-label="${esc(AVATARS[key].label)}" aria-pressed="${!owner.photoId && key === owner.avatar ? 'true' : 'false'}">${avatarSvg(key)}</button>`).join('')}</div>
      <label>Name<input name="name" type="text" maxlength="80" required value="${esc(owner.name || '')}"></label>
      <label>Email<input name="email" type="email" maxlength="120" value="${esc(owner.email || '')}" placeholder="name@email.com"></label>
      <label>Phone<input name="phone" type="tel" maxlength="30" value="${esc(owner.phone || '')}" placeholder="941 555 0100"></label>
      <p class="hint">Email and phone are only shown to managers.</p>
      <button class="btn primary block" type="submit" style="margin-top:14px">Save</button>
    </form>`);
    hydrateStaffPhotos(document.getElementById('sheetBody'));
  }

  function ownerProperties() {
    return (state.data && Array.isArray(state.data.properties)) ? state.data.properties : [];
  }

  function ownerToday() {
    return (state.data && state.data.today) || todayISO();
  }

  function openOwnerAdd(date) {
    const props = ownerProperties();
    if (!props.length) {
      toast('No properties are linked to you yet. Ask Elite Cleaning to add them.');
      return;
    }
    const today = ownerToday();
    const day = date && date >= today ? date : today;
    openSheet(`<form id="ownerJobForm">
      ${sheetHead('Add to calendar')}
      <label>Type</label>
      <input type="hidden" name="kind" value="out">
      ${choiceButtons('kind', [['out', 'CHECK OUT'], ['in', 'CHECK IN']], 'out')}
      <label>Property
        <select name="propertyId" required>
          ${props.map((item, index) => `<option value="${esc(item.id)}"${index === 0 ? ' selected' : ''}>${esc(item.name)}</option>`).join('')}
        </select>
      </label>
      <label>Date<input name="date" type="date" required min="${esc(today)}" value="${esc(day)}"></label>
      <div data-kind-part="out">
        <label>Clean start time</label>
        <input type="hidden" name="startTime" value="10:00">
        ${choiceButtons('startTime', TIMES.map((time) => [time, formatTime(time)]), '10:00')}
        <p class="hint">CHECK OUT books the clean after your guests leave. Elite Cleaning sets how long it takes and assigns a cleaner.</p>
      </div>
      <div data-kind-part="in" hidden>
        <label>Check-in time <span class="hint">(optional)</span></label>
        <input type="hidden" name="checkInTime" value="">
        ${choiceButtons('checkInTime', [['', 'No time']].concat(CHECKIN_TIMES.map((time) => [time, formatTime(time)])), '')}
        <p class="hint">CHECK IN tells the cleaner when the next guests arrive. It goes with the latest clean on this property before it.</p>
      </div>
      <button class="btn primary block" type="submit" style="margin-top:14px">Book clean</button>
    </form>`);
  }

  function openOwnerCheckIn(id) {
    const item = ((state.data && state.data.checkIns) || []).find((entry) => entry.id === id);
    if (!item) return;
    const props = new Map(ownerProperties().map((entry) => [entry.id, entry]));
    const place = (props.get(item.propertyId) || {}).name || 'Property';
    const when = checkInText(item);
    const clean = item.cleanId ? `${visitDate(item.cleanDate)}, ${formatTime(item.cleanStartTime)}` : '';
    openSheet(`<div class="visit" data-visit="${esc(item.id)}">
      <div class="visit-top">
        <div>
          <p class="visit-date">${esc(visitDate(item.date))}</p>
          <h2 id="sheetTitle" tabindex="-1">${esc(place)}</h2>
        </div>
        <div class="visit-tools">
          <button type="button" class="visit-close" data-action="close-sheet" aria-label="Close">×</button>
        </div>
      </div>
      <div class="visit-when">
        <p class="visit-time">${visitIcon('clock')}<span>${esc(when)}</span></p>
        <span class="pill checkin">Check-in</span>
      </div>
      ${clean
        ? `<p class="hint">Goes with the clean on ${esc(clean)}.${item.superseded ? ' An earlier check-in is the one shown on that clean.' : ''}</p>`
        : '<p class="hint owner-booked">The clean this went with was removed, so no cleaner sees it now. Remove it, or add a CHECK OUT before it.</p>'}
      ${item.canRemove
        ? `<button type="button" class="btn danger block" data-action="owner-remove-checkin" data-id="${esc(item.id)}" data-name="${esc(place)}" data-when="${esc(when)}" style="margin-top:14px">Remove this check-in</button>`
        : '<p class="hint">Past check-ins cannot be removed.</p>'}
    </div>`, 'visit');
  }

  function openOwnerJob(id) {
    if (String(id || '').startsWith('ci_')) return openOwnerCheckIn(id);
    const job = ((state.data && state.data.jobs) || []).find((item) => item.id === id);
    if (!job) return;
    const place = placeLabel(job);
    const when = `${visitDate(job.date)}, ${jobWhen(job)}`;
    openSheet(`<div class="visit" data-visit="${esc(job.id)}">
      <div class="visit-top">
        <div>
          <p class="visit-date">${esc(visitDate(job.date))}</p>
          <h2 id="sheetTitle" tabindex="-1">${esc(place)}</h2>
        </div>
        <div class="visit-tools">
          <button type="button" class="visit-close" data-action="close-sheet" aria-label="Close">×</button>
        </div>
      </div>
      <div class="visit-when">
        <p class="visit-time">${visitIcon('clock')}<span>${esc(jobWhen(job))}</span></p>
        <span class="pill ${job.assigned || job.status === 'completed' ? esc(job.status) : 'unassigned'}">${esc(ownerStatus(job))}</span>
      </div>
      ${job.address && job.address.toLowerCase() !== place.toLowerCase() ? `<div class="visit-row">${visitIcon('pin')}<div class="grow"><span class="tile-label">Address</span><strong class="pre">${esc(job.address)}</strong></div></div>` : ''}
      ${checkInRow(job)}
      ${job.bookedByYou ? '<p class="hint">You booked this clean.</p>' : ''}
      ${job.canRemove
        ? `<button type="button" class="btn danger block" data-action="owner-remove-job" data-id="${esc(job.id)}" data-name="${esc(place)}" data-when="${esc(when)}" style="margin-top:14px">Remove this clean</button>`
        : `<p class="hint">${job.status === 'completed' ? 'Completed cleans cannot be removed.' : 'Past cleans cannot be removed.'}</p>`}
    </div>`, 'visit');
  }

  function mailNote(result) {
    if (result && Array.isArray(result.emailed) && result.emailed.length) return ` Emailed ${result.emailed.join(', ')}.`;
    if (result && result.emailPending) return ' Email alerts are on, but outgoing email is not configured yet.';
    return '';
  }

  function openStaffEditor(id) {
    const person = people().find((item) => item.id === id);
    if (!person) return;
    openSheet(`<form id="staffForm" data-id="${esc(person.id)}" data-avatar="${esc(person.avatar || '')}">
      ${sheetHead('Edit cleaner')}
      <div class="avatar-editor">
        <div class="avatar-current">${avatarMarkup(person, 88)}</div>
        <div class="avatar-photo-actions">
          <label class="btn ghost small photo-pick">${person.photoId ? 'Replace photo' : 'Upload photo'}<input type="file" accept="image/*" data-staff-photo="${esc(person.id)}" hidden></label>
          ${person.photoId ? `<button type="button" class="btn ghost small" data-action="remove-staff-photo" data-id="${esc(person.id)}">Remove photo</button>` : ''}
        </div>
      </div>
      <input type="hidden" name="avatar" value="${esc(person.avatar || '')}">
      <label>Character${person.photoId ? ' <span class="hint">(picking one replaces the photo)</span>' : ''}</label>
      <div class="avatar-picker">${AVATAR_KEYS.map((key) => `<button type="button" class="avatar-choice" data-action="pick-avatar" data-value="${key}" aria-label="${esc(AVATARS[key].label)}" aria-pressed="${!person.photoId && key === person.avatar ? 'true' : 'false'}">${avatarSvg(key)}</button>`).join('')}</div>
      <label>Name<input name="name" type="text" maxlength="40" required value="${esc(person.name || '')}"></label>
      <label>Phone<input name="phone" type="tel" maxlength="30" value="${esc(person.phone || '')}" placeholder="941 555 0100"></label>
      <label>Start date<input name="startDate" type="date" value="${esc(person.startDate || '')}"></label>
      <label>Email<input name="email" type="email" maxlength="120" value="${esc(person.email || '')}" placeholder="name@email.com"></label>
      <label>Email alerts</label>
      <input type="hidden" name="emailAlerts" value="${person.emailAlerts ? '1' : '0'}">
      ${choiceButtons('emailAlerts', [['1', 'On'], ['0', 'Off']], person.emailAlerts ? '1' : '0')}
      <p class="hint">When alerts are on, assigning a clean emails the property, address, time, and door code.</p>
      <p class="hint">Phone, email and start date are only shown to managers.</p>
      <button class="btn primary block" type="submit" style="margin-top:14px">Save</button>
    </form>`);
    hydrateStaffPhotos(document.getElementById('sheetBody'));
  }

  function openSheet(html, kind) {
    document.querySelector('.sheet-card').classList.toggle('visit-card', kind === 'visit');
    document.getElementById('sheetBody').innerHTML = html;
    document.getElementById('sheet').hidden = false;
    const title = document.getElementById('sheetTitle');
    if (title) title.focus();
  }

  function closeSheet() {
    photoUrls.splice(0).forEach((url) => URL.revokeObjectURL(url));
    const lightbox = document.getElementById('photoLightbox');
    if (lightbox) lightbox.hidden = true;
    document.querySelector('.sheet-card').classList.remove('visit-card');
    document.getElementById('sheet').hidden = true;
    document.getElementById('sheetBody').innerHTML = '';
  }

  function sheetHead(title) {
    return `<div class="sheet-head"><h2 id="sheetTitle" tabindex="-1">${title}</h2><button type="button" class="btn ghost small" data-action="close-sheet">Close</button></div>`;
  }

  function staffButtons(selected) {
    const on = new Set(selected);
    const list = activePeople();
    people().forEach((person) => {
      if (on.has(person.id) && !list.some((item) => item.id === person.id)) list.push(person);
    });
    if (!list.length) return '<p class="hint">Add a cleaner on the Staff tab first.</p>';
    return `<div class="choices">${list.map((person) =>
      `<button type="button" class="choice" data-action="toggle-cleaner" data-value="${esc(person.id)}" aria-pressed="${on.has(person.id) ? 'true' : 'false'}">${esc(person.name)}</button>`
    ).join('')}</div>`;
  }

  function selectedStaff(form) {
    return String(form.elements.namedItem('staffIds').value || '').split(',').map((id) => id.trim()).filter(Boolean);
  }

  function setStaff(form, ids) {
    const unique = [];
    ids.forEach((id) => {
      if (id && !unique.includes(id)) unique.push(id);
    });
    form.elements.namedItem('staffIds').value = unique.join(',');
    form.querySelectorAll('[data-action="toggle-cleaner"]').forEach((button) => {
      button.setAttribute('aria-pressed', unique.includes(button.dataset.value) ? 'true' : 'false');
    });
  }

  function invoiceField(on) {
    return `<label>Invoice</label>
      <input type="hidden" name="invoice" value="${on ? '1' : '0'}">
      ${choiceButtons('invoice', [['1', 'On'], ['0', 'Off']], on ? '1' : '0')}`;
  }

  function choiceButtons(group, options, selected) {
    return `<div class="choices">${options.map(([value, label]) =>
      `<button type="button" class="choice" data-action="pick-choice" data-group="${group}" data-value="${esc(value)}" aria-pressed="${value === selected ? 'true' : 'false'}">${esc(label)}</button>`
    ).join('')}</div>`;
  }

  function openAdd(date) {
    const preset = state.filter !== 'all' && state.filter !== 'needs' ? state.filter : '';
    state.staffPicked = Boolean(preset);
    state.recurrencePicked = false;
    openSheet(jobForm({
      mode: 'create',
      date,
      staffIds: preset ? [preset] : [],
      startTime: '10:00',
      durationMinutes: 120,
      recurrence: 'once',
      weeksAhead: 26,
      visitNote: ''
    }));
    prepareJobForm();
  }

  function openEdit(job) {
    state.staffPicked = true;
    state.recurrencePicked = true;
    openSheet(jobForm({ mode: 'edit', ...job }));
    prepareJobForm();
    if (job.personal) {
      const own = personalProperty();
      if (own) pickProperty(own.id);
    } else if (job.propertyId) pickProperty(job.propertyId);
  }

  function personalProperty() {
    return ((state.data && state.data.properties) || []).find((item) => item.personal) || null;
  }

  function clockAfter(start, minutes) {
    const total = Math.min(23 * 60 + 59, minutesOf(start) + Number(minutes || 0));
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function formSection(tone, title, body, only, personal) {
    if (!only) return `<section class="form-section ${tone}"><h3>${esc(title)}</h3>${body}</section>`;
    const hidden = only === 'personal' ? !personal : personal;
    return `<section class="form-section ${tone}" data-only="${only}"${hidden ? ' hidden' : ''}><h3>${esc(title)}</h3>${body}</section>`;
  }

  function setPersonalMode(form, on) {
    form.dataset.personal = on ? '1' : '0';
    form.querySelectorAll('[data-only]').forEach((section) => {
      section.hidden = section.dataset.only === 'personal' ? !on : on;
    });
    const editing = form.dataset.mode === 'edit';
    const title = document.getElementById('sheetTitle');
    if (title) title.textContent = on ? (editing ? 'Edit personal time' : 'Add personal time') : (editing ? 'Edit clean' : 'Add a clean');
    const submit = form.querySelector('button[type="submit"][data-apply="one"]');
    if (submit) submit.textContent = on ? 'Save personal time' : (editing ? 'Save this visit' : 'Book cleans');
    const quick = form.querySelector('#personalQuick');
    if (quick) quick.hidden = editing || on || form.dataset.propertyMode === 'locked';
    if (on) keepEndAfterStart(form);
  }

  function keepEndAfterStart(form) {
    const start = form.elements.namedItem('startTime').value;
    const end = form.elements.namedItem('endTime');
    if (!start || !end) return;
    if (!end.value || minutesOf(end.value) < minutesOf(start) + 15) end.value = clockAfter(start, 60);
    updatePersonalLength(form);
  }

  function updatePersonalLength(form) {
    const hint = form.querySelector('#personalLength');
    if (!hint) return;
    const start = form.elements.namedItem('startTime').value;
    const end = form.elements.namedItem('endTime').value;
    const length = start && end ? minutesOf(end) - minutesOf(start) : 0;
    hint.textContent = length >= 15 ? `${formatRange(start, length)} · ${formatDuration(length)}` : 'End time must be after the start time.';
  }

  function repeatChoices(current) {
    const choices = REPEAT_CHOICES.slice();
    if (current && !choices.some(([value]) => value === current)) choices.push([current, REC[current] || current]);
    return choices;
  }

  function wheelColumn(kind, max, selected) {
    const caption = kind === 'hours' ? 'Hours' : 'Minutes';
    const items = Array.from({ length: max + 1 }, (_, n) =>
      `<button type="button" class="wheel-item${n === selected ? ' on' : ''}" data-action="pick-wheel" data-wheel="${kind}" data-value="${n}">${n}</button>`
    ).join('');
    return `<div class="wheel"><span class="wheel-caption">${caption}</span><div class="wheel-frame"><div class="wheel-col" data-wheel="${kind}"><div class="wheel-pad"></div>${items}<div class="wheel-pad"></div></div><div class="wheel-lens"></div></div></div>`;
  }

  function jobForm(job) {
    const editing = job.mode === 'edit';
    const personal = job.personal === true;
    const own = personalProperty();
    const endTime = personal ? clockAfter(job.startTime || '10:00', job.durationMinutes) : clockAfter(job.startTime || '10:00', 60);
    const chosen = jobStaffIds(job);
    const minutes = job.lengthPending ? 0 : Math.max(0, Number(job.durationMinutes) || 120);
    const hoursPart = Math.min(8, Math.floor(minutes / 60));
    const minutePart = hoursPart >= 8 ? 0 : minutes % 60;
    const matchedHour = minutePart === 0 && hoursPart >= 1 && hoursPart <= 7 ? String(hoursPart * 60) : '';
    const repeat = editing
      ? `<p>${esc(REC[job.recurrence] || 'One Time')}</p>`
      : `${choiceButtons('recurrence', repeatChoices(job.recurrence), job.recurrence || 'once')}
        <div id="aheadBox" ${job.recurrence && job.recurrence !== 'once' ? '' : 'hidden'}>
          <label>Schedule ahead
            <select name="weeksAhead">
              <option value="8">8 weeks</option>
              <option value="12">12 weeks</option>
              <option value="26" selected>6 months</option>
              <option value="52">1 year</option>
            </select>
          </label>
          <p class="hint">Acknowledging one visit covers every visit on this schedule with the same cleaner. A swapped cleaner acknowledges their own visits.</p>
        </div>`;
    const quick = own && !editing
      ? `<div id="personalQuick"><button type="button" class="pick personal-pick" data-action="pick-property" data-id="${esc(own.id)}"><strong>Personal time</strong><span>Block time that is not a clean</span></button></div>`
      : '';
    const title = personal ? (editing ? 'Edit personal time' : 'Add personal time') : (editing ? 'Edit clean' : 'Add a clean');
    return `<form id="jobForm" data-mode="${editing ? 'edit' : 'create'}" data-personal="${personal ? '1' : '0'}" data-id="${esc(job.id || '')}" data-original-minutes="${minutes}" data-original-deep="${job.deepClean ? '1' : '0'}">
      ${sheetHead(title)}
      <input type="hidden" name="propertyId" value="${esc(job.propertyId || '')}">
      <input type="hidden" name="staffIds" value="${esc(chosen.join(','))}">
      <input type="hidden" name="recurrence" value="${esc(job.recurrence || 'once')}">
      <input type="hidden" name="durationMinutes" value="${minutes}">
      <input type="hidden" name="deepClean" value="${job.deepClean ? '1' : '0'}">
      <div class="form-sections">
        ${formSection('tone-property', 'Property', `
          <label id="propertySearchLabel">Find a property
            <input id="propertySearch" type="search" placeholder="Search customers" autocomplete="off">
          </label>
          <div id="propertyChosen"><p class="hint">Search an existing customer.</p></div>
          <div id="propertyResults"></div>
          ${quick}`)}
        ${formSection('tone-date', 'Date', `<input name="date" type="date" required aria-label="Date" value="${esc(job.date || '')}">`)}
        ${formSection('tone-start', 'Start time', `
          ${choiceButtons('time', TIMES.map((time) => [time, formatTime(time)]), job.startTime || '10:00')}
          <input name="startTime" type="time" required value="${esc(job.startTime || '10:00')}" style="margin-top:8px">`)}
        ${formSection('tone-expected', 'Expected clean time', `
          ${job.lengthPending ? '<p class="hint owner-booked">Length to be set. The owner booked this without a length.</p>' : ''}
          ${choiceButtons('duration', HOUR_CHOICES, matchedHour)}
          <div class="wheel-pair">${wheelColumn('hours', 8, hoursPart)}${wheelColumn('minutes', 59, minutePart)}</div>`, 'clean', personal)}
        ${formSection('tone-expected', 'End time', `
          <input name="endTime" type="time" aria-label="End time" value="${esc(endTime)}">
          <p id="personalLength" class="hint" style="margin:8px 0 0"></p>`, 'personal', personal)}
        ${formSection('tone-cleaners', 'Cleaners', `
          <p class="hint">Select each cleaner on this clean.</p>
          ${staffButtons(chosen)}`, 'clean', personal)}
        ${formSection('tone-repeat', 'Repeat', repeat, 'clean', personal)}
        ${formSection('tone-note', 'Note', `<label>Note for this visit<textarea name="visitNote" maxlength="500">${esc(job.visitNote || '')}</textarea></label>
          ${editing ? '<p class="hint">Changing the time, cleaner, or property asks them to acknowledge again.</p>' : ''}`, 'clean', personal)}
        ${formSection('tone-note', 'Description', `<label>What is this time for?<textarea name="description" maxlength="500" placeholder="Dentist, school pickup, day off…">${esc(job.description || '')}</textarea></label>
          <p class="hint">Shown on the calendar tile and blocks Petra's time. Personal time is not counted, billed or sent to cleaners.</p>`, 'personal', personal)}
      </div>
      <div class="stack" style="margin-top:14px">
        <button class="btn primary" type="submit" data-apply="one">${personal ? 'Save personal time' : (editing ? 'Save this visit' : 'Book cleans')}</button>
        ${editing && job.seriesId && !personal ? '<button class="btn ghost" type="submit" data-apply="future">Save this and future visits</button>' : ''}
      </div>
    </form>`;
  }

  let wheelLock = false;

  function prepareJobForm() {
    const form = document.getElementById('jobForm');
    if (!form) return;
    form.querySelectorAll('.wheel-col').forEach((col) => {
      let timer;
      col.addEventListener('scroll', () => {
        if (wheelLock) return;
        clearTimeout(timer);
        timer = setTimeout(() => settleWheel(form, col), 80);
      }, { passive: true });
    });
    alignWheels(form);
    if (form.dataset.personal === '1') updatePersonalLength(form);
  }

  function alignWheels(form) {
    wheelLock = true;
    form.querySelectorAll('.wheel-col').forEach((col) => {
      const selected = col.querySelector('.wheel-item.on');
      const pad = col.querySelector('.wheel-pad');
      if (selected) col.scrollTop = selected.offsetTop - (pad ? pad.offsetHeight : 0);
    });
    requestAnimationFrame(() => { wheelLock = false; });
  }

  function settleWheel(form, col) {
    const mid = col.scrollTop + col.clientHeight / 2;
    let best = null;
    let bestDist = Infinity;
    col.querySelectorAll('.wheel-item').forEach((item) => {
      const center = item.offsetTop + item.offsetHeight / 2;
      const dist = Math.abs(center - mid);
      if (dist < bestDist) {
        best = item;
        bestDist = dist;
      }
    });
    if (!best || best.classList.contains('on')) return;
    col.querySelectorAll('.wheel-item').forEach((item) => item.classList.toggle('on', item === best));
    if (col.dataset.wheel === 'hours' && best.dataset.value === '8') markWheelValue(form, 'minutes', 0);
    applyWheel(form);
  }

  function markWheelValue(form, kind, value) {
    const col = form.querySelector(`.wheel-col[data-wheel="${kind}"]`);
    if (!col) return;
    col.querySelectorAll('.wheel-item').forEach((item) => item.classList.toggle('on', Number(item.dataset.value) === value));
  }

  function markWheel(form, total) {
    const capped = Math.max(0, Math.min(480, Number(total) || 0));
    const hours = Math.min(8, Math.floor(capped / 60));
    const minutes = hours >= 8 ? 0 : capped % 60;
    markWheelValue(form, 'hours', hours);
    markWheelValue(form, 'minutes', minutes);
    alignWheels(form);
  }

  function syncDeep(form) {
    const total = Number(form.elements.namedItem('durationMinutes').value);
    const original = Number(form.dataset.originalMinutes || 0);
    form.elements.namedItem('deepClean').value = form.dataset.originalDeep === '1' && total === original ? '1' : '0';
  }

  function applyWheel(form) {
    const hourItem = form.querySelector('.wheel-col[data-wheel="hours"] .wheel-item.on');
    const minuteItem = form.querySelector('.wheel-col[data-wheel="minutes"] .wheel-item.on');
    let hours = hourItem ? Number(hourItem.dataset.value) : 0;
    let minutes = minuteItem ? Number(minuteItem.dataset.value) : 0;
    if (hours >= 8) {
      hours = 8;
      minutes = 0;
      markWheelValue(form, 'minutes', 0);
    }
    const total = hours * 60 + minutes;
    form.elements.namedItem('durationMinutes').value = String(total);
    setChoice(form, 'duration', hours >= 1 && hours <= 7 && minutes === 0 ? String(total) : '');
    syncDeep(form);
  }

  let openVisit = 0;

  function photoIds(job) {
    return (Array.isArray(job && job.photos) ? job.photos : []).map((photo) => photo.id).join(',');
  }

  function openJob(id) {
    const job = ((state.data && state.data.jobs) || []).find((item) => item.id === id);
    if (!job) return;
    const token = ++openVisit;
    openSheet(visitSheet(job), 'visit');
    hydratePhotos();
    refreshVisit(id, token).catch(() => {});
  }

  async function refreshVisit(id, token) {
    const data = await api(`/api/elite-tasks/jobs/${encodeURIComponent(id)}`);
    if (token !== openVisit) return;
    const fresh = data && data.job;
    const showing = document.querySelector('#sheetBody [data-visit]');
    if (!fresh || fresh.id !== id || !showing || showing.dataset.visit !== id) return;
    const jobs = (state.data && state.data.jobs) || [];
    const index = jobs.findIndex((item) => item.id === id);
    const previous = index >= 0 ? jobs[index] : null;
    const unchanged = previous
      && photoIds(previous) === photoIds(fresh)
      && previous.status === fresh.status
      && (previous.staffName || '') === (fresh.staffName || '')
      && (previous.payment || '') === (fresh.payment || '');
    if (index >= 0) jobs[index] = fresh;
    if (unchanged || token !== openVisit) return;
    openSheet(visitSheet(fresh), 'visit');
    hydratePhotos();
  }

  function visitIcon(name) {
    const paths = {
      clock: '<circle cx="12" cy="12" r="8"></circle><path d="M12 8v5l3 2"></path>',
      pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"></path><circle cx="12" cy="10" r="2.2"></circle>',
      key: '<circle cx="8" cy="14" r="3"></circle><path d="M11 14h10l-2 2 2 2"></path>',
      pay: '<rect x="3" y="6" width="18" height="12" rx="2"></rect><circle cx="12" cy="12" r="2.4"></circle><path d="M7 12h.01M17 12h.01"></path>',
      phone: '<path d="M8 5h3l1 4-2 1a12 12 0 0 0 5 5l1-2 4 1v3c0 1-1 2-2 2A15 15 0 0 1 5 7c0-1 1-2 2-2z"></path>',
      check: '<path d="M5 12l5 5L20 7"></path>',
      doc: '<path d="M7 3h7l5 5v13H7z"></path><path d="M14 3v5h5"></path>'
    };
    return `<svg class="visit-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
  }

  function visitDate(iso) {
    const [year, month, day] = String(iso).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC'
    }).toUpperCase();
  }

  function initials(name) {
    const letters = String(name || '').split(',').map((part) => part.trim()[0]).filter(Boolean).join('').slice(0, 2);
    return letters.toUpperCase() || '?';
  }

  function personalSheet(job) {
    const menu = MODE === 'manager'
      ? `<details class="visit-menu"><summary aria-label="More actions">···</summary><div class="visit-menu-list">
        <button type="button" class="btn ghost" data-action="edit-job" data-id="${esc(job.id)}">Edit</button>
        <button type="button" class="btn danger" data-action="delete-job" data-id="${esc(job.id)}" data-scope="one" data-personal="1">Delete personal time</button>
      </div></details>`
      : '';
    return `<div class="visit personal" data-visit="${esc(job.id)}">
      <div class="visit-top">
        <div>
          <p class="visit-date">${esc(visitDate(job.date))}</p>
          <h2 id="sheetTitle" tabindex="-1">${esc(personalText(job))}</h2>
        </div>
        <div class="visit-tools">
          ${menu}
          <button type="button" class="visit-close" data-action="close-sheet" aria-label="Close">×</button>
        </div>
      </div>
      <div class="visit-when">
        <p class="visit-time">${visitIcon('clock')}<span>${esc(formatRange(job.startTime, job.durationMinutes))}</span></p>
        <span class="pill personal">Personal</span>
      </div>
      <div class="visit-cleaner">
        <span class="visit-avatar">${esc(job.staffName ? initials(job.staffName) : '—')}</span>
        <div class="grow"><span class="tile-label">Time blocked for</span><strong>${esc(job.staffName || 'None')}</strong></div>
      </div>
      <p class="hint">Personal time is not a clean. It is not counted, billed, invoiced, or sent to cleaners.</p>
      ${MODE === 'manager' ? `<button type="button" class="visit-done" data-action="edit-job" data-id="${esc(job.id)}">Edit personal time</button>` : ''}
    </div>`;
  }

  function visitSheet(job) {
    if (job.personal) return personalSheet(job);
    const place = placeLabel(job);
    const address = String(job.address || '').trim();
    const showAddress = address && address.toLowerCase() !== place.toLowerCase();
    const mapQuery = encodeURIComponent(address || place);
    const acked = job.status === 'acknowledged' || job.status === 'completed';
    const done = job.status === 'completed';
    const more = [];
    if (MODE === 'manager') {
      more.push(`<button type="button" class="btn ghost" data-action="edit-job" data-id="${esc(job.id)}">Edit</button>`);
      if (job.status !== 'scheduled') more.push(`<button type="button" class="btn ghost" data-action="manager-status" data-id="${esc(job.id)}" data-status="scheduled">Mark not acknowledged</button>`);
      if (job.seriesId) more.push(`<button type="button" class="btn ghost" data-action="extend-job" data-id="${esc(job.id)}">Add 12 more weeks</button>`);
      more.push(`<button type="button" class="btn danger" data-action="delete-job" data-id="${esc(job.id)}" data-scope="one">Delete this visit</button>`);
      if (job.seriesId) more.push(`<button type="button" class="btn danger" data-action="delete-job" data-id="${esc(job.id)}" data-scope="future">Delete this and future visits</button>`);
    } else if (job.status === 'acknowledged') {
      more.push(`<button type="button" class="btn ghost" data-action="unack" data-id="${esc(job.id)}">Un-acknowledge</button>`);
    }
    const menu = more.length
      ? `<details class="visit-menu"><summary aria-label="More actions">···</summary><div class="visit-menu-list">${more.join('')}</div></details>`
      : '';
    return `<div class="visit" data-visit="${esc(job.id)}">
      <div class="visit-top">
        <div>
          <p class="visit-date">${esc(visitDate(job.date))}</p>
          <h2 id="sheetTitle" tabindex="-1">${esc(place)}</h2>
        </div>
        <div class="visit-tools">
          ${menu}
          <button type="button" class="visit-close" data-action="close-sheet" aria-label="Close">×</button>
        </div>
      </div>
      <div class="visit-when">
        <p class="visit-time">${visitIcon('clock')}<span>${esc(jobWhen(job))}${job.deepClean ? ' · Deep clean' : ''}</span></p>
        <span class="pill ${esc(job.status)}">${esc(statusLabel(job.status))}</span>
      </div>
      ${job.seriesId ? `<p class="hint">${esc(REC[job.recurrence] || 'Repeating')}</p>` : ''}
      <div class="visit-cleaner">
        <span class="visit-avatar">${esc(initials(job.staffName))}</span>
        <div class="grow"><span class="tile-label">Assigned cleaner</span><strong>${esc(job.staffName || 'Unassigned')}</strong></div>
      </div>
      ${checkInRow(job)}
      <div class="visit-row">
        ${visitIcon('pin')}
        <div class="grow"><span class="tile-label">Property / address</span><strong>${esc(place)}</strong>${showAddress ? `<span class="pre">${esc(address)}</span>` : ''}</div>
        <a class="visit-chip" href="https://www.google.com/maps/search/?api=1&query=${mapQuery}" target="_blank" rel="noopener">Map</a>
      </div>
      <div class="visit-row">
        ${visitIcon('key')}
        <div class="grow"><span class="tile-label">Door code</span><strong>${job.doorCode ? esc(job.doorCode) : 'None on file'}</strong></div>
        ${job.doorCode ? `<button type="button" class="visit-chip" data-action="copy-text" data-text="${esc(job.doorCode)}">Copy</button>` : ''}
      </div>
      <div class="visit-row">
        ${visitIcon('pay')}
        <div class="grow"><span class="tile-label">Payment</span><strong>${job.cleanerPay ? esc(job.cleanerPay) : 'Not set'}</strong></div>
      </div>
      ${job.propertyNotes ? `<div class="visit-row"><div class="grow"><span class="tile-label">Property notes</span><strong class="pre">${esc(job.propertyNotes)}</strong></div></div>` : ''}
      ${job.visitNote ? `<div class="visit-row"><div class="grow"><span class="tile-label">This visit</span><strong class="pre">${esc(job.visitNote)}</strong></div></div>` : ''}
      ${photoGallery(job)}
      ${MODE === 'cleaner' ? staffActions(job) : `${assignCleaners(job)}
      <h3 class="visit-section">Visit progress</h3>
      <div class="visit-bill">
        ${tickBox('Acknowledged', acked, `data-action="manager-status" data-id="${esc(job.id)}" data-status="${acked && !done ? 'scheduled' : 'acknowledged'}"${done ? ' disabled' : ''}`)}
        ${tickBox('Completed', done, `data-action="manager-status" data-id="${esc(job.id)}" data-status="${done ? 'acknowledged' : 'completed'}"`)}
      </div>
      ${job.seriesId && job.status === 'scheduled' ? '<p class="hint">Acknowledging covers every visit on this schedule with the same cleaner.</p>' : ''}
      ${billingCards(job)}`}
    </div>`;
  }

  function staffActions(job) {
    const acked = job.status === 'acknowledged' || job.status === 'completed';
    const done = job.status === 'completed';
    return `<div class="visit-actions">
      <button type="button" class="visit-done" data-action="ack" data-id="${esc(job.id)}" ${acked ? 'disabled' : ''}>${visitIcon('check')} ${acked ? 'Acknowledged' : 'Acknowledge'}</button>
      <button type="button" class="visit-done" data-action="complete" data-id="${esc(job.id)}" ${done ? 'disabled' : ''}>${visitIcon('check')} ${done ? 'Completed' : 'Mark completed'}</button>
      <button type="button" class="visit-done visit-upload" data-action="pick-photos" data-id="${esc(job.id)}">Upload photos</button>
      <input id="visitPhotoInput" type="file" accept="image/*" multiple hidden>
    </div>
    ${job.seriesId && job.status === 'scheduled' ? '<p class="hint">Acknowledging covers every visit on this schedule with the same cleaner.</p>' : ''}`;
  }

  function photoGallery(job) {
    const photos = Array.isArray(job.photos) ? job.photos : [];
    if (!photos.length) return '';
    return `<h3 class="visit-section">Photos</h3><div class="visit-photos">${photos.map((photo) => `<button type="button" data-action="view-photo" data-id="${esc(job.id)}" data-photo="${esc(photo.id)}" data-name="${esc(photo.name || 'Photo')}"><img alt="${esc(photo.name || 'Photo')}" data-photo-src="${esc(job.id)}:${esc(photo.id)}"></button>`).join('')}</div>`;
  }

  const photoUrls = [];
  function trackPhotoUrl(url) {
    photoUrls.push(url);
    return url;
  }

  async function photoBlob(jobId, photoId) {
    const headers = {};
    if (MODE === 'manager' && state.password) headers['x-elite-tasks-password'] = state.password;
    if (MODE === 'cleaner') headers['x-elite-tasks-token'] = TOKEN;
    const response = await fetch(`/api/elite-tasks/jobs/${encodeURIComponent(jobId)}/photos/${encodeURIComponent(photoId)}`, { headers, cache: 'no-store' });
    if (!response.ok) throw new Error('Photo unavailable');
    return response.blob();
  }

  function hydratePhotos() {
    document.querySelectorAll('#sheetBody img[data-photo-src]').forEach((img) => {
      const [jobId, photoId] = String(img.dataset.photoSrc || '').split(':');
      if (!jobId || !photoId) return;
      photoBlob(jobId, photoId).then((blob) => {
        img.src = trackPhotoUrl(URL.createObjectURL(blob));
      }).catch(() => {
        img.alt = 'Photo unavailable';
      });
    });
  }

  function preparePhoto(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read that photo.'));
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const max = 1800;
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob((blob) => {
            if (!blob) {
              reject(new Error('Could not prepare that photo.'));
              return;
            }
            resolve(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
          }, 'image/jpeg', 0.82);
        };
        img.onerror = () => reject(new Error('Use a JPEG or PNG photo.'));
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function uploadVisitPhotos(jobId, files) {
    const body = new FormData();
    for (const file of [...files].slice(0, 8)) body.append('photos', await preparePhoto(file), 'photo.jpg');
    const headers = {};
    if (MODE === 'cleaner') headers['x-elite-tasks-token'] = TOKEN;
    const response = await fetch(`/api/elite-tasks/me/jobs/${encodeURIComponent(jobId)}/photos`, { method: 'POST', headers, body });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error || 'Could not upload the photos.');
      err.status = response.status;
      throw err;
    }
    toast(files.length === 1 ? 'Photo added' : 'Photos added');
    await loadWeek({ keepScroll: true });
    openJob(jobId);
  }

  function showPhoto(url, name) {
    let box = document.getElementById('photoLightbox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'photoLightbox';
      box.className = 'photo-lightbox';
      box.hidden = true;
      box.innerHTML = '<button type="button" data-action="close-photo" aria-label="Close photo">×</button><img alt="">';
      document.body.appendChild(box);
    }
    const image = box.querySelector('img');
    image.src = url;
    image.alt = name || 'Photo';
    box.hidden = false;
  }

  function assignCleaners(job) {
    const selected = new Set(jobStaffIds(job));
    const chips = activePeople().map((person) => {
      const on = selected.has(person.id);
      const label = firstName(person.name) || person.name;
      return `<button type="button" class="choice" data-action="assign-staff" data-id="${esc(job.id)}" data-staff="${esc(person.id)}" aria-pressed="${on ? 'true' : 'false'}">${esc(label)}</button>`;
    }).join('');
    if (!chips) return '';
    return `<h3 class="visit-section">Assign cleaner</h3><div class="choices">${chips}</div>`;
  }

  function billingCards(job) {
    if (MODE !== 'manager') return '';
    const invoiced = job.payment === 'invoiced' || job.payment === 'paid';
    const paid = job.payment === 'paid';
    const invoicePayment = invoiced ? 'none' : 'invoiced';
    const paidPayment = paid ? 'invoiced' : 'paid';
    return `<h3 class="visit-section">Billing</h3>
      <div class="visit-bill">
        ${tickBox('Invoiced', invoiced, `data-action="payment" data-id="${esc(job.id)}" data-payment="${invoicePayment}"${paid ? ' disabled' : ''}`)}
        ${tickBox('Paid', paid, `data-action="payment" data-id="${esc(job.id)}" data-payment="${paidPayment}"`)}
      </div>`;
  }

  function tickBox(label, on, attrs) {
    return `<button type="button" class="visit-tick ${on ? 'on' : ''}" aria-pressed="${on ? 'true' : 'false'}" ${attrs}><span class="box" aria-hidden="true"></span><span>${label}</span></button>`;
  }

  function weekdayName(iso) {
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekdayIndex(iso)];
  }

  function weekLabel(start, end) {
    const startYear = String(start).slice(0, 4);
    const endYear = String(end).slice(0, 4);
    if (startYear === endYear) return `${prettyDate(start)} – ${prettyDate(end)}, ${startYear}`;
    return `${prettyDate(start)}, ${startYear} – ${prettyDate(end)}, ${endYear}`;
  }

  function addMonths(key, months) {
    const [year, month] = String(key).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 7);
  }

  function monthLabel(key) {
    const [year, month] = String(key).split('-').map(Number);
    return `${MONTHS[month - 1]} ${year}`;
  }

  function selectedPropertyPeriod() {
    const period = state.propertyPeriod;
    if (period.kind === 'week' || period.kind === 'month') {
      const done = period.kind === 'week' ? 'weeks' : 'months';
      const total = period.kind === 'week' ? 'totalWeeks' : 'totalMonths';
      return {
        label: period.kind === 'week' ? weekLabel(period.key, addDays(period.key, 6)) : monthLabel(period.key),
        done: (row) => (row[done] || {})[period.key] || 0,
        total: (row) => (row[total] || {})[period.key] || 0
      };
    }
    return { label: 'All time', done: (row) => row.cleaned || 0, total: (row) => (row.cleaned || 0) + (row.booked || 0) };
  }

  function propertyCountRows() {
    const period = selectedPropertyPeriod();
    const query = state.reportPropertyQuery.trim().toLowerCase();
    const rows = ((state.report && state.report.properties) || []).map((row) => {
      const done = period.done(row);
      const total = Math.max(done, period.total(row));
      return { name: row.name || 'Property', done, open: total - done, total };
    }).filter((row) => !query || row.name.toLowerCase().includes(query));
    const sort = state.propertySort;
    const dir = sort.dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const diff = sort.key === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a[sort.key] - b[sort.key];
      return diff * dir || b.total - a.total || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    return rows;
  }

  function propertyCountBody(rows) {
    if (!rows.length) {
      return `<tr><td colspan="4">${state.reportPropertyQuery.trim() ? 'No property matches that search' : 'No properties yet'}</td></tr>`;
    }
    return rows.map((row) => `<tr><td>${esc(row.name)}</td><td><strong>${row.done}</strong></td><td>${row.open}</td><td>${row.total}</td></tr>`).join('');
  }

  function propertyCountSummary(rows) {
    const done = rows.reduce((sum, row) => sum + row.done, 0);
    const total = rows.reduce((sum, row) => sum + row.total, 0);
    return `<strong>${esc(selectedPropertyPeriod().label)}:</strong> ${total} booked clean${total === 1 ? '' : 's'}, ${done} completed.`;
  }

  function refreshPropertyCounts() {
    const rows = propertyCountRows();
    const body = document.getElementById('propCountBody');
    const summary = document.getElementById('propCountSummary');
    if (body) body.innerHTML = propertyCountBody(rows);
    if (summary) summary.innerHTML = propertyCountSummary(rows);
  }

  function renderPropertyCounts() {
    const today = todayISO();
    const thisWeek = tuesdayOf(today);
    const thisMonth = today.slice(0, 7);
    const picked = state.propertyPeriod;
    const chips = [
      ['all', '', 'All time'],
      ['week', thisWeek, 'This week'],
      ['week', addDays(thisWeek, -7), 'Past week'],
      ['month', thisMonth, 'This month'],
      ['month', addMonths(thisMonth, -1), 'Past month']
    ].map(([kind, key, label]) => `<button type="button" class="chip${picked.kind === kind && picked.key === key ? ' on' : ''}" data-action="count-period" data-kind="${kind}" data-key="${esc(key)}">${label}</button>`).join('');
    const rows = propertyCountRows();
    const sort = state.propertySort;
    const columns = [['name', 'Property'], ['done', 'Done'], ['open', 'Not done'], ['total', 'Total']];
    const head = columns.map(([key, label]) => {
      const on = key === sort.key;
      const arrow = on ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
      return `<th aria-sort="${on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" data-action="property-sort" data-key="${key}">${label}${arrow}</button></th>`;
    }).join('');
    return `<section class="clean-stats">
      <h2>Properties</h2>
      <p class="hint">Done means marked Completed. Not done is booked on the calendar but not marked Completed yet. Total is both. Pick a period, search, or tap a column to sort.</p>
      <div class="filters">${chips}</div>
      <label class="prop-count-search">Find a property<input id="propCountSearch" type="search" autocomplete="off" placeholder="Property name" value="${esc(state.reportPropertyQuery)}"></label>
      <p id="propCountSummary" class="hint">${propertyCountSummary(rows)}</p>
      <div class="table-scroll"><table class="report-table prop-counts"><thead><tr>${head}</tr></thead><tbody id="propCountBody">${propertyCountBody(rows)}</tbody></table></div>
    </section>`;
  }

  const WEEK_ZOOMS = [[1, '1 week'], [2, '2 weeks'], [4, '4 weeks'], [13, 'Quarter']];
  const MONTH_ZOOMS = [[1, '1 month'], [3, 'Quarter'], [12, 'Year']];

  function monthEnd(key) {
    return addDays(`${addMonths(key, 1)}-01`, -1);
  }

  function periodRange(kind, key) {
    return kind === 'week'
      ? { from: key, to: addDays(key, 6), label: weekLabel(key, addDays(key, 6)) }
      : { from: `${key}-01`, to: monthEnd(key), label: monthLabel(key) };
  }

  function cleanSum(from, to) {
    const sum = { total: 0, cleaners: {} };
    ((state.report && state.report.daily) || []).forEach((day) => {
      if (day.date < from || day.date > to) return;
      sum.total += day.total;
      Object.entries(day.cleaners || {}).forEach(([id, count]) => {
        sum.cleaners[id] = (sum.cleaners[id] || 0) + count;
      });
    });
    return sum;
  }

  function staffCounts(sum) {
    const staff = people();
    const ids = new Set(Object.keys(sum.cleaners));
    activePeople().forEach((person) => ids.add(person.id));
    return [...ids].map((id) => {
      const person = staff.find((item) => item.id === id);
      return {
        id,
        name: (person && person.name) || ((state.report && state.report.people) || {})[id] || 'Cleaner',
        color: safeColor(person && person.color),
        count: sum.cleaners[id] || 0
      };
    }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  function drillBounds(kind) {
    const daily = (state.report && state.report.daily) || [];
    const today = todayISO();
    const first = daily.length && daily[0].date < today ? daily[0].date : today;
    const last = daily.length && daily[daily.length - 1].date > today ? daily[daily.length - 1].date : today;
    return kind === 'week'
      ? { min: tuesdayOf(first), max: tuesdayOf(last) }
      : { min: first.slice(0, 7), max: last.slice(0, 7) };
  }

  function drillKeys(drill) {
    const keys = [];
    for (let i = drill.span - 1; i >= 0; i -= 1) keys.push(drill.kind === 'week' ? addDays(drill.key, -7 * i) : addMonths(drill.key, -i));
    return keys;
  }

  function drillBars(drill, keys) {
    const today = todayISO();
    if (drill.span === 1) {
      const range = periodRange(drill.kind, drill.key);
      const bars = [];
      for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
        const sum = cleanSum(day, day);
        const dom = Number(day.slice(8));
        bars.push({ ...sum, label: drill.kind === 'week' ? `${weekdayName(day).slice(0, 3)} ${dom}` : String(dom), title: `${weekdayName(day)}, ${prettyDate(day)}`, now: day === today });
      }
      return bars;
    }
    return keys.map((key) => {
      const range = periodRange(drill.kind, key);
      const sum = cleanSum(range.from, range.to);
      const label = drill.kind === 'week' ? prettyDate(key) : MONTHS[Number(key.slice(5)) - 1];
      return { ...sum, label, title: range.label, now: today >= range.from && today <= range.to };
    });
  }

  function barChart(bars, caption) {
    const width = Math.max(280, Math.min(1000, Math.floor((view.clientWidth || 640) - 26)));
    const height = width < 500 ? 190 : 230;
    const top = 20;
    const bottom = 26;
    const side = 4;
    const plot = height - top - bottom;
    const max = Math.max(1, ...bars.map((bar) => bar.total));
    const slot = (width - side * 2) / Math.max(1, bars.length);
    const barWidth = Math.max(3, Math.min(64, slot * 0.68));
    const every = Math.max(1, Math.ceil(46 / slot));
    const showValues = slot >= 16;
    const marks = bars.map((bar, i) => {
      const x = side + slot * i + (slot - barWidth) / 2;
      const mid = (x + barWidth / 2).toFixed(1);
      const tall = (bar.total / max) * plot;
      return `<g class="${bar.now ? 'now' : ''}"><title>${esc(bar.title)}: ${bar.total} booked clean${bar.total === 1 ? '' : 's'}</title>
        <rect class="bar-booked" x="${x.toFixed(1)}" y="${(top + plot - tall).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${tall.toFixed(1)}" rx="3"></rect>
        ${showValues && bar.total ? `<text class="bar-value" x="${mid}" y="${(top + plot - tall - 5).toFixed(1)}" text-anchor="middle">${bar.total}</text>` : ''}
        ${i % every === 0 ? `<text class="bar-label" x="${mid}" y="${height - 8}" text-anchor="middle">${esc(bar.label)}</text>` : ''}
      </g>`;
    }).join('');
    return `<figure class="chart-box">
      <svg class="chart" width="100%" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(caption)}">
        <line class="chart-base" x1="0" x2="${width}" y1="${top + plot + 0.5}" y2="${top + plot + 0.5}"></line>${marks}
      </svg>
      <figcaption class="chart-legend"><span><i class="booked"></i>Booked cleans</span><span><i class="now"></i>Current</span></figcaption>
    </figure>`;
  }

  function staffList(sum) {
    const rows = staffCounts(sum);
    const max = Math.max(1, ...rows.map((row) => row.count));
    if (!rows.length) return '<p class="hint">No staff yet.</p>';
    return `<ol class="staff-counts">${rows.map((row) => `<li>
      <span class="person"><span class="dot" style="background:${row.color}"></span>${esc(row.name)}</span>
      <span class="count-bar" aria-hidden="true"><i style="width:${Math.round((row.count / max) * 100)}%"></i></span>
      <strong>${row.count}</strong>
    </li>`).join('')}</ol>`;
  }

  function renderDrill() {
    const drill = state.drill;
    const week = drill.kind === 'week';
    const zooms = week ? WEEK_ZOOMS : MONTH_ZOOMS;
    const keys = drillKeys(drill);
    const first = periodRange(drill.kind, keys[0]);
    const last = periodRange(drill.kind, drill.key);
    const sum = cleanSum(first.from, last.to);
    const bounds = drillBounds(drill.kind);
    const label = drill.span === 1 ? last.label : week ? weekLabel(first.from, last.to) : `${monthLabel(keys[0])} – ${monthLabel(drill.key)}`;
    const unit = week ? 'week' : 'month';
    const caption = drill.span === 1 ? 'Cleans per day' : `Cleans per ${unit}`;
    const average = drill.span > 1 ? `<div class="report-kpi"><span>Average per ${unit}</span><strong>${Math.round((sum.total / drill.span) * 10) / 10}</strong></div>` : '';
    return `<section class="drill">
      <button type="button" class="btn ghost small" data-action="close-drill">‹ Back to Reports</button>
      <h2>${week ? 'Weekly' : 'Monthly'} report</h2>
      <div class="filters" role="group" aria-label="Zoom">${zooms.map(([span, text]) => `<button type="button" class="chip${drill.span === span ? ' on' : ''}" data-action="drill-zoom" data-span="${span}" aria-pressed="${drill.span === span ? 'true' : 'false'}">${text}</button>`).join('')}</div>
      <div class="week-nav">
        <button type="button" class="btn ghost week-arrow" data-action="drill-step" data-step="-1" aria-label="Previous ${unit}" ${drill.key <= bounds.min ? 'disabled' : ''}>‹</button>
        <strong>${esc(label)}</strong>
        <button type="button" class="btn ghost week-arrow" data-action="drill-step" data-step="1" aria-label="Next ${unit}" ${drill.key >= bounds.max ? 'disabled' : ''}>›</button>
      </div>
      <div class="drill-kpis">
        <div class="report-kpi"><span>Booked cleans</span><strong>${sum.total}</strong></div>
        ${average}
      </div>
      <h3>${caption}</h3>
      ${barChart(drillBars(drill, keys), `${caption}, ${label}`)}
      <h3>Cleans per staff member</h3>
      ${staffList(sum)}
    </section>`;
  }

  function renderCleanStats() {
    const report = state.report || {};
    const today = todayISO();
    const thisWeek = tuesdayOf(today);
    const thisMonth = today.slice(0, 7);
    const tile = (label, kind, key) => {
      const range = periodRange(kind, key);
      const sum = cleanSum(range.from, range.to);
      return `<button type="button" class="report-kpi tile-link" data-action="open-drill" data-kind="${kind}" data-key="${esc(key)}">
        <span>${label}</span><strong>${sum.total}</strong><small>${esc(range.label)}</small><small>Booked cleans</small>
        <em>${kind === 'week' ? 'Weekly' : 'Monthly'} report ›</em>
      </button>`;
    };
    const staffChoices = [
      ['week', thisWeek, 'This week'],
      ['week', addDays(thisWeek, -7), 'Past week'],
      ['month', thisMonth, 'This month'],
      ['month', addMonths(thisMonth, -1), 'Past month']
    ];
    const picked = state.staffPeriod;
    const pickedName = (staffChoices.find(([kind, key]) => kind === picked.kind && key === picked.key) || staffChoices[0])[2];
    const staffRange = periodRange(picked.kind, picked.key);
    const staffTiles = staffCounts(cleanSum(staffRange.from, staffRange.to)).map((person) => `<button type="button" class="report-kpi tile-link staff-kpi" style="border-top:4px solid ${person.color}" data-action="open-drill" data-kind="${picked.kind}" data-key="${esc(picked.key)}">
        <span>${esc(person.name)}</span><strong>${person.count}</strong><small>${esc(pickedName)}</small>
      </button>`).join('');
    return `<section class="clean-stats">
      <h2>Clean counts</h2>
      <div class="count-grid">
        ${tile('This week', 'week', thisWeek)}
        ${tile('Past week', 'week', addDays(thisWeek, -7))}
        ${tile('This month', 'month', thisMonth)}
        ${tile('Past month', 'month', addMonths(thisMonth, -1))}
        <div class="report-kpi"><span>In the calendar</span><strong>${Number(report.totalCleans) || 0}</strong><small>All cleans, past and booked</small></div>
      </div>
      <h3>Cleans per staff member · ${esc(pickedName)} <span class="hint">(${esc(staffRange.label)})</span></h3>
      <div class="filters" role="group" aria-label="Staff period">${staffChoices.map(([kind, key, text]) => `<button type="button" class="chip${kind === picked.kind && key === picked.key ? ' on' : ''}" data-action="staff-period" data-kind="${kind}" data-key="${esc(key)}">${text}</button>`).join('')}</div>
      <div class="staff-tiles">${staffTiles || '<p class="hint">No staff yet.</p>'}</div>
    </section>${renderPropertyCounts()}`;
  }

  async function loadReport() {
    state.report = await api(`/api/elite-tasks/report?today=${encodeURIComponent(todayISO())}`);
    renderReports();
  }


  async function downloadCsv(path, filename) {
    const headers = {};
    if (state.password) headers['x-elite-tasks-password'] = state.password;
    let response;
    try {
      response = await fetch(path, { headers, cache: 'no-store' });
    } catch {
      const err = new Error('Can’t reach the server.');
      err.status = 0;
      throw err;
    }
    if (response.status === 401) {
      localStorage.removeItem(PASS_KEY);
      state.password = '';
      const data = await response.json().catch(() => ({}));
      showLogin(data.error || 'Sign in again.');
      const err = new Error(data.error || 'Not signed in');
      err.status = 401;
      throw err;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const err = new Error(data.error || 'Could not export.');
      err.status = response.status;
      throw err;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function renderDocuments() {
    view.innerHTML = `<div class="doc-downloads">
      <button type="button" class="btn primary" data-action="download-insurance">Insurance</button>
      <button type="button" class="btn primary" data-action="download-bond">Bond</button>
    </div>`;
  }

  async function downloadDocument(url, filename) {
    const headers = {};
    if (state.password) headers['x-elite-tasks-password'] = state.password;
    let response;
    try {
      response = await fetch(url, { headers, cache: 'no-store' });
    } catch {
      const err = new Error('Can’t reach the server.');
      err.status = 0;
      throw err;
    }
    if (response.status === 401) {
      localStorage.removeItem(PASS_KEY);
      state.password = '';
      const data = await response.json().catch(() => ({}));
      showLogin(data.error || 'Sign in again.');
      const err = new Error(data.error || 'Not signed in');
      err.status = 401;
      throw err;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const err = new Error(data.error || 'Could not download the document.');
      err.status = response.status;
      throw err;
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  }

  function renderReports() {
    if (!state.report) {
      view.innerHTML = '<p class="hint">Loading report…</p>';
      if (!state.reportLoading) {
        state.reportLoading = true;
        Promise.resolve(guard(() => loadReport())).finally(() => { state.reportLoading = false; });
      }
      return;
    }
    if (state.drill) {
      view.innerHTML = renderDrill();
      return;
    }
    if (window.matchMedia('(max-width: 799px)').matches) {
      view.innerHTML = `${renderCleanStats()}<p class="hint">Exports are on a larger screen.</p>`;
      return;
    }
    view.innerHTML = `<div class="report-export">
      <button type="button" class="btn ghost" data-action="export-properties">Export properties CSV</button>
      <button type="button" class="btn ghost" data-action="export-calendar">Export calendar CSV</button>
    </div>${renderCleanStats()}`;
  }

  async function loadInvoices() {
    state.invoices = await api(`/api/elite-tasks/invoices?today=${encodeURIComponent(todayISO())}`);
    if (state.screen === 'invoices') renderInvoices();
  }

  function invoiceQueueRow(item) {
    const label = item.paid ? 'Paid' : (item.invoiced ? 'Invoiced' : 'Mark invoiced');
    const title = item.paid ? 'Paid. Untick Paid in the booking first.' : (item.invoiced ? 'Click to undo' : 'Mark this invoice as sent');
    return `<li class="inv-row${item.invoiced ? ' done' : ''}${item.overdue ? ' overdue' : ''}">
      <span class="inv-date">${esc(weekdayName(item.date).slice(0, 3))}, ${esc(prettyDate(item.date))}${item.overdue ? '<span class="pill overdue">Overdue</span>' : ''}</span>
      <strong class="inv-prop">${esc(item.propertyName)}</strong>
      <span class="inv-who">${esc(item.staffName || 'Unassigned')}</span>
      <span class="inv-pay"><span class="inv-pay-label">Payment </span>${item.price ? esc(item.price) : '—'}</span>
      <button type="button" class="invoice-tag" data-action="payment" data-id="${esc(item.id)}" data-payment="${item.invoiced ? 'none' : 'invoiced'}" aria-pressed="${item.invoiced ? 'true' : 'false'}" title="${esc(title)}"${item.paid ? ' disabled' : ''}><span class="box" aria-hidden="true"></span>${label}</button>
    </li>`;
  }

  function invoiceWeeks(items, current) {
    const weeks = new Map();
    if (current) weeks.set(current, { start: current, end: addDays(current, 6), items: [] });
    items.forEach((item) => {
      const start = item.week || item.date;
      const week = weeks.get(start) || { start, end: addDays(start, 6), items: [] };
      week.items.push(item);
      weeks.set(start, week);
    });
    return [...weeks.values()].sort((a, b) => b.start.localeCompare(a.start));
  }

  function invoiceWeekOpen(start) {
    const open = state.invoiceWeeksOpen || {};
    if (Object.prototype.hasOwnProperty.call(open, start)) return open[start];
    return Boolean(state.invoices) && start === state.invoices.start;
  }

  function invoiceWeekSection(week) {
    const toInvoice = week.items.filter((item) => !item.invoiced).length;
    const overdue = week.items.filter((item) => item.overdue && !item.invoiced).length;
    const open = invoiceWeekOpen(week.start);
    const badges = [
      overdue ? `<span class="pill overdue">${overdue} overdue</span>` : '',
      toInvoice > overdue ? `<span class="pill to-invoice">${toInvoice} to invoice</span>` : '',
      toInvoice || !week.items.length ? '' : '<span class="pill all-done">All invoiced</span>'
    ].join('');
    return `<section class="inv-week${open ? ' open' : ''}">
      <button type="button" class="inv-week-head" data-action="invoice-week" data-start="${esc(week.start)}" aria-expanded="${open ? 'true' : 'false'}">
        <span class="inv-chevron" aria-hidden="true">›</span>
        <span class="inv-week-title"><strong>${esc(weekLabel(week.start, week.end))}</strong><small>${week.items.length} clean${week.items.length === 1 ? '' : 's'}</small></span>
        <span class="inv-badges">${badges}</span>
      </button>
      ${open ? (week.items.length ? `<ul class="inv-list">${week.items.map(invoiceQueueRow).join('')}</ul>` : '<p class="hint inv-empty">No completed cleans yet this week.</p>') : ''}
    </section>`;
  }

  function renderInvoices() {
    if (!state.invoices) {
      view.innerHTML = '<p class="hint">Loading invoices…</p>';
      if (!state.invoicesLoading) {
        state.invoicesLoading = true;
        Promise.resolve(guard(() => loadInvoices())).finally(() => { state.invoicesLoading = false; });
      }
      return;
    }
    const queue = state.invoices;
    const items = queue.items || [];
    const weeks = invoiceWeeks(items, queue.start);
    const body = items.length
      ? `<div class="inv-cols" aria-hidden="true"><span>Date</span><span>Property</span><span>Cleaner</span><span>Payment</span><span>Invoice</span></div>${weeks.map(invoiceWeekSection).join('')}`
      : '<p class="hint">No cleans to invoice. Turn on Invoice for a property on the Properties tab.</p>';
    view.innerHTML = `<div class="report invoice-queue">
      <h2>Invoices to send</h2>
      <div class="report-grid invoice-kpis">
        <div class="report-kpi"><span>To send this week</span><strong>${Number(queue.toSend) || 0}</strong></div>
        <div class="report-kpi"><span>Invoiced this week</span><strong>${Number(queue.invoicedThisWeek) || 0}</strong></div>
        <div class="report-kpi"><span>Overdue, earlier weeks</span><strong>${Number(queue.overdue) || 0}</strong></div>
      </div>
      ${body}
    </div>`;
  }

  function openBlock(date) {
    const staffChoices = MODE === 'manager' ? `<label>Cleaner</label>${choiceButtons('staffId', activePeople().map((person) => [person.id, person.name]), state.filter !== 'all' && state.filter !== 'needs' ? state.filter : '')}` : '';
    openSheet(`<form id="blockForm">
      ${sheetHead(MODE === 'cleaner' ? 'Block dates' : 'Mark unavailable')}
      <input type="hidden" name="staffId" value="${MODE === 'cleaner' ? esc(state.data.staff.id) : esc(state.filter !== 'all' && state.filter !== 'needs' ? state.filter : '')}">
      ${staffChoices}
      <label>From<input name="startDate" type="date" required value="${esc(date || todayISO())}"></label>
      <label>Through<input name="endDate" type="date" required value="${esc(date || todayISO())}"></label>
      <label>Note<input name="note" type="text" maxlength="200" placeholder="Vacation, sick day..."></label>
      <button class="btn primary block" type="submit" style="margin-top:14px">Save unavailable dates</button>
    </form>`);
  }

  function openNewProperty() {
    openSheet(`<form id="addPropertyForm">
      ${sheetHead('Add a property')}
      <label>Property name<input name="name" type="text" maxlength="160" required placeholder="Property name"></label>
      <label>Address<textarea name="address" maxlength="1000" rows="3" required placeholder="Street, city, postal code"></textarea></label>
      <label>Door code<input name="doorCode" type="text" maxlength="80" autocomplete="off" placeholder="Optional"></label>
      <label>Payment<input name="cleanerPay" type="text" maxlength="40" inputmode="decimal" autocomplete="off" placeholder="Amount paid to the cleaner"></label>
      ${invoiceField(false)}
      ${ownerField('')}
      <label>Notes<textarea name="notes" maxlength="4000" rows="3" placeholder="Optional"></textarea></label>
      <button class="btn primary block" type="submit">Add property</button>
    </form>`);
    document.querySelector('#addPropertyForm input[name="name"]')?.focus();
  }

  function openProperty(id) {
    const property = ((state.data && state.data.properties) || []).find((item) => item.id === id);
    if (!property) return;
    openSheet(`<form id="propertyForm" data-id="${esc(property.id)}">
      ${sheetHead('Edit property')}
      <p class="hint">Cleaned ${Number(property.cleanedTotal) || 0} time${Number(property.cleanedTotal) === 1 ? '' : 's'} (completed cleans)${Number(property.bookedTotal) ? `, plus ${Number(property.bookedTotal)} booked and not completed yet` : ''}.</p>
      <label>Property name<input name="propertyName" type="text" maxlength="160" required value="${esc(property.propertyName || property.label || property.name || '')}"></label>
      <label>Address<textarea name="address" maxlength="1000" rows="4">${esc(property.address || '')}</textarea></label>
      <label>Door code<input name="doorCode" type="text" maxlength="80" autocomplete="off" value="${esc(property.doorCode || '')}"></label>
      <label>Payment<input name="cleanerPay" type="text" maxlength="40" inputmode="decimal" autocomplete="off" placeholder="Amount paid to the cleaner" value="${esc(property.cleanerPay || '')}"></label>
      ${invoiceField(property.invoice === true)}
      ${ownerField(property.ownerId || '')}
      <label>Notes<textarea name="notes" maxlength="4000" rows="4">${esc(property.notes || '')}</textarea></label>
      <p class="hint">Saved only on this schedule. Cleaners see the payment when they open a booking. Invoice is visible to managers only.</p>
      <button class="btn primary block" type="submit">Save property</button>
    </form>`);
  }

  function setChoice(form, group, value) {
    const hidden = form.elements.namedItem(group);
    if (hidden) hidden.value = value;
    form.querySelectorAll(`[data-group="${group}"]`).forEach((button) => {
      button.setAttribute('aria-pressed', button.dataset.value === value ? 'true' : 'false');
    });
  }

  function propertyTitle(property) {
    return property.propertyName || property.label || property.name || 'Property';
  }

  function renderPropertyResults(query) {
    const box = document.getElementById('propertyResults');
    const form = document.getElementById('jobForm');
    if (!box || !form || form.dataset.propertyMode === 'locked') return;
    const raw = String(query || '').trim();
    const q = raw.toLowerCase();
    if (!q) {
      box.innerHTML = '';
      return;
    }
    const props = ((state.data && state.data.properties) || []).filter((property) => !(property.personal && form.dataset.mode === 'edit'));
    const list = props.filter((property) => `${property.propertyName || ''} ${property.name || ''} ${property.label || ''} ${property.address || ''}`.toLowerCase().includes(q)).slice(0, 12);
    const matches = list.map((property) => `<button type="button" class="pick${property.personal ? ' personal-pick' : ''}" data-action="pick-property" data-id="${esc(property.id)}">
      <strong>${esc(property.personal ? 'Personal time' : propertyTitle(property))}</strong><span>${esc(property.personal ? 'Block time that is not a clean' : (property.address || 'No address'))}</span>
    </button>`).join('');
    const add = '<button type="button" class="pick add" data-action="show-add-customer">+ Add customer</button>';
    box.innerHTML = `${matches || '<p class="hint">No matching customer.</p>'}${add}`;
  }

  function showAddCustomer() {
    const form = document.getElementById('jobForm');
    const box = document.getElementById('propertyResults');
    if (!form || !box) return;
    form.dataset.propertyMode = 'add';
    const raw = String(document.getElementById('propertySearch')?.value || '').trim();
    box.innerHTML = `<div class="pick">
      <strong>New customer</strong>
      <label>Name<input id="newPropertyName" type="text" maxlength="160" value="${esc(raw)}"></label>
      <label>Address lines<textarea id="newPropertyAddress" maxlength="1000" rows="3" placeholder="Street, city, postal code"></textarea></label>
      <button type="button" class="btn primary" data-action="add-booking-property">Add customer</button>
    </div>`;
    document.getElementById('newPropertyName')?.focus();
  }

  async function addBookingProperty() {
    const name = String(document.getElementById('newPropertyName')?.value || '').trim();
    const address = document.getElementById('newPropertyAddress')?.value || '';
    if (!name) return toast('Type the customer name.');
    if (!String(address).trim()) return toast('Enter the address.');
    const created = await api('/api/elite-tasks/properties', {
      method: 'POST',
      body: JSON.stringify({ name, address })
    });
    const property = { ...created.property, label: created.property.name };
    if (!state.data.properties) state.data.properties = [];
    state.data.properties.push(property);
    state.data.properties.sort((a, b) => String(a.propertyName || a.name || a.label).localeCompare(String(b.propertyName || b.name || b.label), undefined, { numeric: true, sensitivity: 'base' }));
    pickProperty(property.id);
    toast('Customer added');
  }

  function clearProperty() {
    const form = document.getElementById('jobForm');
    if (!form) return;
    form.elements.namedItem('propertyId').value = '';
    form.dataset.propertyMode = 'search';
    setPersonalMode(form, false);
    const searchLabel = document.getElementById('propertySearchLabel');
    if (searchLabel) searchLabel.hidden = false;
    const chosen = document.getElementById('propertyChosen');
    if (chosen) chosen.innerHTML = '<p class="hint">Search an existing customer.</p>';
    const results = document.getElementById('propertyResults');
    if (results) results.innerHTML = '';
    const search = document.getElementById('propertySearch');
    if (search) {
      search.value = '';
      search.focus();
    }
  }

  function pickProperty(id) {
    const form = document.getElementById('jobForm');
    if (!form) return;
    const property = ((state.data && state.data.properties) || []).find((item) => item.id === id);
    const editing = form.dataset.mode === 'edit';
    if (property && property.personal && editing && form.dataset.personal !== '1') return toast('Book personal time as a new entry.');
    form.elements.namedItem('propertyId').value = id;
    form.dataset.propertyMode = 'locked';
    const searchLabel = document.getElementById('propertySearchLabel');
    if (searchLabel) searchLabel.hidden = true;
    const search = document.getElementById('propertySearch');
    if (search) search.value = '';
    const results = document.getElementById('propertyResults');
    if (results) results.innerHTML = '';
    const chosen = document.getElementById('propertyChosen');
    if (property && property.personal) {
      if (chosen) {
        chosen.innerHTML = `<div class="pick on personal-pick"><strong>Personal time</strong><span>Not a clean. No address, payment or invoice.</span></div>
          ${editing ? '' : '<button type="button" class="btn ghost small" data-action="clear-property">Change</button>'}`;
      }
      if (!editing && form.dataset.personal !== '1') {
        setStaff(form, []);
        state.staffPicked = false;
      }
      setPersonalMode(form, true);
      return;
    }
    setPersonalMode(form, false);
    if (property && chosen) {
      chosen.innerHTML = `<div class="pick on">
        <strong>${esc(propertyTitle(property))}</strong>
        <span>${esc(property.address || 'No address')}</span>
      </div>
      <button type="button" class="btn ghost small" data-action="clear-property">Change</button>`;
    }
    if (property && !state.staffPicked) {
      const suggested = suggestStaffId(property.cleaner, people());
      if (suggested) setStaff(form, [suggested]);
    }
    if (property && !state.recurrencePicked && form.dataset.mode !== 'edit') {
      setChoice(form, 'recurrence', suggestRecurrence(property.frequency));
      const ahead = document.getElementById('aheadBox');
      if (ahead) ahead.hidden = form.elements.namedItem('recurrence').value === 'once';
    }
  }

  async function submitPersonal(form) {
    const body = {
      propertyId: form.elements.namedItem('propertyId').value,
      date: form.elements.namedItem('date').value,
      startTime: form.elements.namedItem('startTime').value,
      endTime: form.elements.namedItem('endTime').value,
      description: form.elements.namedItem('description').value,
      allowClash: form.dataset.allowClash === '1'
    };
    if (!body.date || !body.startTime) return toast('Choose a date and start time.');
    if (!body.endTime || minutesOf(body.endTime) < minutesOf(body.startTime) + 15) {
      return toast('End time must be at least 15 minutes after the start time.');
    }
    const editing = form.dataset.mode === 'edit';
    try {
      if (editing) {
        await api(`/api/elite-tasks/jobs/${encodeURIComponent(form.dataset.id)}`, { method: 'PATCH', body: JSON.stringify(body) });
      } else {
        await api('/api/elite-tasks/jobs', { method: 'POST', body: JSON.stringify(body) });
      }
    } catch (err) {
      if (err.status === 409) {
        showClash(form, err.message, 'one');
        return;
      }
      throw err;
    }
    closeSheet();
    toast(editing ? 'Personal time updated.' : 'Personal time saved.');
    if (editing) includeDates(body.date, body.date);
    else showBooked(body.date, body.date);
    await loadWeek(editing ? { keepScroll: true } : {});
  }

  async function submitJob(form, applyTo) {
    if (form.dataset.personal === '1') return submitPersonal(form);
    const body = {
      propertyId: form.elements.namedItem('propertyId').value,
      staffIds: selectedStaff(form),
      date: form.elements.namedItem('date').value,
      startTime: form.elements.namedItem('startTime').value,
      durationMinutes: Number(form.elements.namedItem('durationMinutes').value),
      deepClean: form.elements.namedItem('deepClean').value === '1',
      visitNote: form.elements.namedItem('visitNote').value,
      allowClash: form.dataset.allowClash === '1',
      applyTo
    };
    if (!body.propertyId) return toast('Choose a property.');
    if (!body.staffIds.length) return toast('Choose a cleaner.');
    if (!body.date || !body.startTime) return toast('Choose a date and start time.');
    if (!Number.isInteger(body.durationMinutes) || body.durationMinutes < 15 || body.durationMinutes > 480) {
      return toast('Choose an expected time from 15 minutes to 8 hours.');
    }
    let created = null;
    let note = '';
    try {
      if (form.dataset.mode === 'edit') {
        const result = await api(`/api/elite-tasks/jobs/${encodeURIComponent(form.dataset.id)}`, { method: 'PATCH', body: JSON.stringify(body) });
        note = `${applyTo === 'future' ? 'Updated this visit and the future visits.' : 'Visit updated.'}${mailNote(result)}`;
        includeDates(body.date, body.date);
      } else {
        body.recurrence = form.elements.namedItem('recurrence').value || 'once';
        body.weeksAhead = Number((form.elements.namedItem('weeksAhead') || {}).value || 26);
        const result = await api('/api/elite-tasks/jobs', { method: 'POST', body: JSON.stringify(body) });
        const noun = result.count === 1 ? 'clean' : 'cleans';
        note = `Booked ${result.count} ${noun} through ${prettyDate(result.lastDate)}.${mailNote(result)}`;
        created = { from: result.firstDate || body.date, to: result.lastDate || body.date };
      }
    } catch (err) {
      if (err.status === 409) {
        showClash(form, err.message, applyTo);
        return;
      }
      throw err;
    }
    closeSheet();
    if (note) toast(note);
    if (created) showBooked(created.from, created.to);
    await loadWeek(created ? {} : { keepScroll: true });
  }

  function showClash(form, message, applyTo) {
    let box = form.querySelector('#clashBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'clashBox';
      box.className = 'clash';
      const actions = form.querySelector('.stack');
      form.insertBefore(box, actions || null);
    }
    box.hidden = false;
    box.dataset.apply = applyTo || 'one';
    box.innerHTML = `<p><strong>Already booked</strong></p><p>${esc(message)}</p>
      <div class="stack">
        <button type="button" class="btn primary" data-action="clash-continue">Continue anyway</button>
        <button type="button" class="btn ghost" data-action="clash-change">${form.dataset.personal === '1' ? 'Change time' : 'Change cleaner'}</button>
      </div>`;
    box.scrollIntoView({ block: 'nearest' });
  }

  document.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'close-sheet') return closeSheet();
    if (action === 'toggle-menu') {
      menuOpen = !menuOpen;
      renderNav();
      return;
    }
    if (action === 'close-menu') {
      menuOpen = false;
      renderNav();
      return;
    }
    if (action === 'screen') {
      menuOpen = false;
      state.screen = target.dataset.screen;
      state.drill = null;
      render();
      if (state.screen === 'reports' && state.report && !state.reportLoading) {
        state.reportLoading = true;
        Promise.resolve(guard(() => loadReport())).finally(() => { state.reportLoading = false; });
      }
      if (state.screen === 'invoices' && state.invoices && !state.invoicesLoading) {
        state.invoicesLoading = true;
        Promise.resolve(guard(() => loadInvoices())).finally(() => { state.invoicesLoading = false; });
      }
      return;
    }
    if (action === 'invoice-week') {
      const start = target.dataset.start;
      state.invoiceWeeksOpen = { ...(state.invoiceWeeksOpen || {}), [start]: !invoiceWeekOpen(start) };
      renderInvoices();
      return;
    }
    if (action === 'toggle-filters') {
      state.filtersOpen = !state.filtersOpen;
      render();
      return;
    }
    if (action === 'filter') {
      state.filter = target.dataset.filter;
      state.filtersOpen = false;
      render();
      return;
    }
    if (action === 'this-week') {
      const today = todayISO();
      state.weekStart = sundayOf(today);
      state.focusDate = today;
      state.visibleWeek = '';
      state.savedScroll = null;
      guard(() => loadWeek());
      return;
    }
    if (action === 'add') {
      if (MODE === 'owner') return openOwnerAdd(target.dataset.date || todayISO());
      if (MODE === 'manager' && state.screen === 'properties') return openNewProperty();
      if (MODE === 'manager' && state.screen === 'owners') return document.querySelector('#addOwnerForm input[name="name"]')?.focus();
      return openAdd(target.dataset.date || todayISO());
    }
    if (action === 'open-job') return MODE === 'owner' ? openOwnerJob(target.dataset.id) : openJob(target.dataset.id);
    if (action === 'edit-job') {
      const job = ((state.data && state.data.jobs) || []).find((item) => item.id === target.dataset.id);
      if (job) openEdit(job);
      return;
    }
    if (action === 'edit-property') return openProperty(target.dataset.id);
    if (action === 'delete-property') {
      if (!window.confirm(`Delete ${target.dataset.name}? Cleans already booked stay on the calendar.`)) return;
      guard(async () => {
        await api(`/api/elite-tasks/properties/${encodeURIComponent(target.dataset.id)}`, { method: 'DELETE' });
        toast('Customer deleted');
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'block-range') return openBlock(todayISO());
    if (action === 'toggle-cleaner') {
      const form = target.closest('#jobForm');
      if (!form) return;
      state.staffPicked = true;
      form.dataset.allowClash = '';
      const clash = form.querySelector('#clashBox');
      if (clash) clash.remove();
      const current = selectedStaff(form);
      const id = target.dataset.value;
      setStaff(form, current.includes(id) ? current.filter((item) => item !== id) : current.concat(id));
      return;
    }
    if (action === 'clash-continue') {
      const form = target.closest('#jobForm');
      if (!form) return;
      form.dataset.allowClash = '1';
      guard(() => submitJob(form, target.closest('#clashBox').dataset.apply || 'one'));
      return;
    }
    if (action === 'clash-change') {
      const form = target.closest('#jobForm');
      const box = target.closest('#clashBox');
      if (form) form.dataset.allowClash = '';
      if (box) box.remove();
      const next = form && form.querySelector(form.dataset.personal === '1' ? 'input[name="startTime"]' : '[data-action="toggle-cleaner"]');
      if (next) next.focus();
      return;
    }
    if (action === 'open-settings') {
      openSettings();
      return;
    }
    if (action === 'pick-choice' && target.dataset.group === 'calendarSync') {
      guard(async () => {
        const on = target.dataset.value === '1';
        const path = MODE === 'cleaner' ? '/api/elite-tasks/me/settings' : '/api/elite-tasks/settings';
        await api(path, { method: 'POST', body: JSON.stringify({ calendarSync: on }) });
        if (state.data) state.data.calendarSync = on;
        toast(on ? 'Calendar sync on' : 'Calendar sync off');
        openSettings();
      });
      return;
    }
    if (action === 'pick-choice') {
      const form = target.closest('form');
      if (!form) return;
      setChoice(form, target.dataset.group, target.dataset.value);
      if (target.dataset.group === 'staffId') state.staffPicked = true;
      if (target.dataset.group === 'kind' && form.id === 'ownerJobForm') {
        const checkIn = target.dataset.value === 'in';
        form.querySelectorAll('[data-kind-part]').forEach((part) => { part.hidden = (part.dataset.kindPart === 'in') !== checkIn; });
        form.querySelector('button[type="submit"]').textContent = checkIn ? 'Add check-in' : 'Book clean';
      }
      if (target.dataset.group === 'recurrence') {
        state.recurrencePicked = true;
        const ahead = document.getElementById('aheadBox');
        if (ahead) ahead.hidden = target.dataset.value === 'once';
      }
      if (target.dataset.group === 'time') {
        form.elements.namedItem('startTime').value = target.dataset.value;
        if (form.dataset.personal === '1') keepEndAfterStart(form);
      }
      if (target.dataset.group === 'duration') {
        const total = Number(target.dataset.value);
        form.elements.namedItem('durationMinutes').value = String(total);
        markWheel(form, total);
        syncDeep(form);
      }
      return;
    }
    if (action === 'pick-wheel') {
      const form = target.closest('#jobForm');
      const col = target.closest('.wheel-col');
      if (!form || !col) return;
      col.querySelectorAll('.wheel-item').forEach((item) => item.classList.toggle('on', item === target));
      const pad = col.querySelector('.wheel-pad');
      wheelLock = true;
      col.scrollTop = target.offsetTop - (pad ? pad.offsetHeight : 0);
      requestAnimationFrame(() => { wheelLock = false; });
      if (col.dataset.wheel === 'hours' && target.dataset.value === '8') markWheelValue(form, 'minutes', 0);
      applyWheel(form);
      return;
    }
    if (action === 'pick-property') return pickProperty(target.dataset.id);
    if (action === 'clear-property') return clearProperty();
    if (action === 'show-add-customer') return showAddCustomer();
    if (action === 'add-booking-property') {
      guard(() => addBookingProperty());
      return;
    }
    if (action === 'copy-text') {
      guard(async () => {
        await navigator.clipboard.writeText(target.dataset.text || '');
        toast('Copied');
      });
      return;
    }
    if (action === 'edit-staff') {
      openStaffEditor(target.dataset.id);
      return;
    }
    if (action === 'copy-link') {
      const text = target.dataset.url || '';
      guard(async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          throw new Error('Could not copy the link.');
        }
        toast('Link copied');
      });
      return;
    }
    if (action === 'ack' || action === 'complete' || action === 'unack') {
      guard(async () => {
        const path = action === 'ack' ? 'ack' : action === 'unack' ? 'unack' : 'complete';
        const data = await api(`/api/elite-tasks/me/jobs/${encodeURIComponent(target.dataset.id)}/${path}`, { method: 'POST', body: '{}' });
        toast(action === 'ack' ? (data.count > 1 ? 'Acknowledged this schedule' : 'Acknowledged') : action === 'unack' ? 'Not acknowledged' : 'Marked completed');
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'pick-photos') {
      const input = document.getElementById('visitPhotoInput');
      if (!input) return;
      input.onchange = () => {
        const files = [...input.files];
        input.value = '';
        if (!files.length) return;
        guard(() => uploadVisitPhotos(target.dataset.id, files));
      };
      input.click();
      return;
    }
    if (action === 'view-photo') {
      guard(async () => {
        const blob = await photoBlob(target.dataset.id, target.dataset.photo);
        showPhoto(trackPhotoUrl(URL.createObjectURL(blob)), target.dataset.name);
      });
      return;
    }
    if (action === 'close-photo') {
      const lightbox = document.getElementById('photoLightbox');
      if (lightbox) lightbox.hidden = true;
      return;
    }
    if (action === 'open-drill') {
      state.drill = { kind: target.dataset.kind === 'month' ? 'month' : 'week', key: target.dataset.key, span: 1 };
      renderReports();
      window.scrollTo(0, 0);
      return;
    }
    if (action === 'close-drill') {
      state.drill = null;
      renderReports();
      window.scrollTo(0, 0);
      return;
    }
    if (action === 'drill-zoom' && state.drill) {
      state.drill.span = Number(target.dataset.span) || 1;
      renderReports();
      return;
    }
    if (action === 'drill-step' && state.drill) {
      const step = Number(target.dataset.step) || 0;
      const bounds = drillBounds(state.drill.kind);
      const next = state.drill.kind === 'week' ? addDays(state.drill.key, step * 7) : addMonths(state.drill.key, step);
      if (next < bounds.min || next > bounds.max) return;
      state.drill.key = next;
      renderReports();
      return;
    }
    if (action === 'staff-period') {
      state.staffPeriod = { kind: target.dataset.kind === 'month' ? 'month' : 'week', key: target.dataset.key };
      renderReports();
      return;
    }
    if (action === 'count-period') {
      const kind = target.dataset.kind;
      state.propertyPeriod = kind === 'week' || kind === 'month' ? { kind, key: target.dataset.key } : { kind: 'all', key: '' };
      renderReports();
      return;
    }
    if (action === 'property-sort') {
      const key = target.dataset.key;
      const current = state.propertySort;
      state.propertySort = current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'name' ? 'asc' : 'desc' };
      renderReports();
      return;
    }
    if (action === 'export-properties') {
      guard(() => downloadCsv('/api/elite-tasks/export/properties.csv', 'elite-properties.csv'));
      return;
    }
    if (action === 'export-calendar') {
      guard(() => downloadCsv('/api/elite-tasks/export/calendar.csv', 'elite-calendar.csv'));
      return;
    }
    if (action === 'download-insurance') {
      guard(() => downloadDocument('/api/elite-invoices/insurance/document', 'Elite_Cleaning_Certificate_of_Liability_Insurance.pdf'));
      return;
    }
    if (action === 'download-bond') {
      guard(() => downloadDocument('/api/elite-invoices/documents/bond', 'ColonialBond.pdf'));
      return;
    }
    if (action === 'payment') {
      const id = target.dataset.id;
      const payment = target.dataset.payment;
      const queued = state.screen === 'invoices' && state.invoices
        ? (state.invoices.items || []).find((item) => item.id === id)
        : null;
      if (queued && !queued.paid) {
        queued.invoiced = payment === 'invoiced';
        queued.overdue = !queued.invoiced && queued.week < state.invoices.start;
        renderInvoices();
      }
      guard(async () => {
        try {
          await api(`/api/elite-tasks/jobs/${encodeURIComponent(id)}/payment`, {
            method: 'POST',
            body: JSON.stringify({ payment })
          });
        } catch (err) {
          if (queued) await loadInvoices().catch(() => {});
          throw err;
        }
        await loadWeek({ keepScroll: true });
        if (state.screen === 'reports') await loadReport();
        else if (state.screen === 'invoices') {
          toast(payment === 'invoiced' ? 'Marked invoiced' : 'Invoice mark removed');
          await loadInvoices();
        } else openJob(id);
      });
      return;
    }
    if (action === 'assign-staff') {
      const id = target.dataset.id;
      const staffId = target.dataset.staff;
      const job = ((state.data && state.data.jobs) || []).find((item) => item.id === id);
      if (!job || !staffId) return;
      const current = jobStaffIds(job);
      const next = current.includes(staffId) ? current.filter((item) => item !== staffId) : current.concat(staffId);
      if (!next.length) {
        toast('Choose at least one cleaner.');
        return;
      }
      guard(async () => {
        await api(`/api/elite-tasks/jobs/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ staffIds: next })
        });
        toast(next.includes(staffId) ? 'Cleaner assigned' : 'Cleaner removed');
        await loadWeek({ keepScroll: true });
        openJob(id);
      });
      return;
    }
    if (action === 'manager-status') {
      const id = target.dataset.id;
      const status = target.dataset.status;
      guard(async () => {
        await api(`/api/elite-tasks/jobs/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status })
        });
        toast(status === 'completed' ? 'Completed' : status === 'scheduled' ? 'Not acknowledged' : 'Acknowledged');
        await loadWeek({ keepScroll: true });
        openJob(id);
      });
      return;
    }
    if (action === 'delete-job') {
      const future = target.dataset.scope === 'future';
      const question = target.dataset.personal === '1'
        ? 'Remove this personal time?'
        : future ? 'Remove this clean and every later visit in the series?' : 'Remove this clean?';
      if (!window.confirm(question)) return;
      guard(async () => {
        await api(`/api/elite-tasks/jobs/${encodeURIComponent(target.dataset.id)}?scope=${future ? 'future' : 'one'}`, { method: 'DELETE' });
        toast('Removed');
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'extend-job') {
      if (!window.confirm('Schedule 12 more weeks of this repeat?')) return;
      guard(async () => {
        const result = await api(`/api/elite-tasks/jobs/${encodeURIComponent(target.dataset.id)}/extend`, {
          method: 'POST',
          body: JSON.stringify({ weeks: 12 })
        });
        toast(`Added ${result.added} more visits through ${prettyDate(result.lastDate)}.${mailNote(result)}`);
        closeSheet();
        includeDates(result.lastDate, result.lastDate);
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'delete-block') {
      const label = target.dataset.label ? `${target.dataset.label}'s block` : 'this block';
      if (!window.confirm(`Clear ${label}?`)) return;
      guard(async () => {
        const path = MODE === 'cleaner'
          ? `/api/elite-tasks/me/blocks/${encodeURIComponent(target.dataset.id)}`
          : `/api/elite-tasks/blocks/${encodeURIComponent(target.dataset.id)}`;
        await api(path, { method: 'DELETE' });
        toast('Unavailable dates cleared');
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'pick-avatar') {
      const form = target.closest('#staffForm, #ownerForm');
      if (!form) return;
      form.elements.namedItem('avatar').value = target.dataset.value;
      form.dataset.avatarPicked = '1';
      form.querySelectorAll('.avatar-choice').forEach((btn) => btn.setAttribute('aria-pressed', btn === target ? 'true' : 'false'));
      const current = form.querySelector('.avatar-current');
      if (current) current.innerHTML = `<span class="avatar" style="--avatar-size:88px">${avatarSvg(target.dataset.value)}</span>`;
      return;
    }
    if (action === 'remove-staff-photo') {
      if (!window.confirm('Remove this photo and use a character instead?')) return;
      const kind = target.dataset.kind === 'owners' ? 'owners' : 'staff';
      guard(async () => {
        await api(`/api/elite-tasks/${kind}/${encodeURIComponent(target.dataset.id)}/photo`, { method: 'DELETE' });
        toast('Photo removed');
        await loadWeek({ keepScroll: true });
        if (kind === 'owners') openOwnerEditor(target.dataset.id);
        else openStaffEditor(target.dataset.id);
      });
      return;
    }
    if (action === 'edit-owner') return openOwnerEditor(target.dataset.id);
    if (action === 'rotate-owner') {
      if (!window.confirm(`Make a new link for ${target.dataset.name}? The old link stops working straight away.`)) return;
      guard(async () => {
        await api(`/api/elite-tasks/owners/${encodeURIComponent(target.dataset.id)}`, { method: 'PATCH', body: JSON.stringify({ rotateToken: true }) });
        toast('New owner link made. Copy it and send it to the owner.');
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'delete-owner') {
      const name = target.dataset.name;
      if (!window.confirm(`Delete owner ${name}?\n\nTheir link stops working and their properties go back to no owner. Cleans already on the calendar stay.`)) return;
      guard(async () => {
        await api(`/api/elite-tasks/owners/${encodeURIComponent(target.dataset.id)}`, { method: 'DELETE' });
        toast(`${name} deleted`);
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'owner-remove-job') {
      if (!window.confirm(`Remove the ${target.dataset.name} clean on ${target.dataset.when}?`)) return;
      guard(async () => {
        await api(`/api/elite-tasks/owner/jobs/${encodeURIComponent(target.dataset.id)}`, { method: 'DELETE' });
        toast('Clean removed');
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'owner-remove-checkin') {
      if (!window.confirm(`Remove the ${target.dataset.name} check-in on ${target.dataset.when}?`)) return;
      guard(async () => {
        await api(`/api/elite-tasks/owner/checkins/${encodeURIComponent(target.dataset.id)}`, { method: 'DELETE' });
        toast('Check-in removed');
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'delete-staff') {
      const name = target.dataset.name;
      if (!window.confirm(`Delete ${name} from the team?\n\nTheir private link stops working. Past cleans keep their name. Upcoming cleans assigned to ${name} become unassigned and stay on the calendar.`)) return;
      guard(async () => {
        const result = await api(`/api/elite-tasks/staff/${encodeURIComponent(target.dataset.id)}?today=${encodeURIComponent(todayISO())}`, { method: 'DELETE' });
        const open = result && result.futureNowEmpty;
        toast(open ? `${name} deleted. ${open} upcoming clean${open === 1 ? '' : 's'} now need${open === 1 ? 's' : ''} a cleaner.` : `${name} deleted`);
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (action === 'toggle-staff') {
      const next = target.dataset.next === 'true';
      if (!window.confirm(next ? `Activate ${target.dataset.name}?` : `Deactivate ${target.dataset.name}? Their link will stop working.`)) return;
      guard(async () => {
        await api(`/api/elite-tasks/staff/${encodeURIComponent(target.dataset.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: next })
        });
        toast(next ? 'Cleaner activated' : 'Cleaner deactivated');
        await loadWeek({ keepScroll: true });
      });
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || (event.target.id !== 'newPropertyAddress' && event.target.id !== 'newPropertyName')) return;
    event.preventDefault();
    const button = document.querySelector('[data-action="add-booking-property"]');
    if (button) button.click();
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'propertySearch') {
      const form = document.getElementById('jobForm');
      if (form) form.dataset.propertyMode = 'search';
      renderPropertyResults(event.target.value);
    }
    if (event.target.id === 'propCountSearch') {
      state.reportPropertyQuery = event.target.value;
      refreshPropertyCounts();
    }
    if (event.target.id === 'propFilter') {
      state.propertyQuery = event.target.value;
      renderPropertyList();
    }
    const form = event.target.closest('#jobForm');
    if (!form) return;
    if (event.target.name === 'startTime') setChoice(form, 'time', event.target.value);
    if ((event.target.name === 'startTime' || event.target.name === 'endTime') && form.dataset.personal === '1') updatePersonalLength(form);
  });

  document.addEventListener('change', (event) => {
    const photoInput = event.target.dataset && event.target.dataset.staffPhoto ? event.target : null;
    if (photoInput && photoInput.files && photoInput.files[0]) {
      const staffId = photoInput.dataset.staffPhoto;
      const kind = photoInput.dataset.photoKind === 'owners' ? 'owners' : 'staff';
      const file = photoInput.files[0];
      guard(async () => {
        if (!/^image\//.test(file.type || '')) throw new Error('Choose a photo.');
        toast('Uploading photo…');
        const shrunk = await shrinkPhoto(file, 640);
        const body = new FormData();
        body.append('photo', shrunk, 'photo.jpg');
        const headers = {};
        if (state.password) headers['x-elite-tasks-password'] = state.password;
        const response = await fetch(`/api/elite-tasks/${kind}/${encodeURIComponent(staffId)}/photo`, { method: 'POST', headers, body });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Could not upload that photo.');
        toast('Photo saved');
        await loadWeek({ keepScroll: true });
        if (kind === 'owners') openOwnerEditor(staffId);
        else openStaffEditor(staffId);
      });
      return;
    }
    const form = event.target.closest && event.target.closest('#jobForm');
    if (form && form.dataset.personal === '1' && event.target.name === 'startTime') keepEndAfterStart(form);
  });

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (form.id === 'loginForm') {
      event.preventDefault();
      enterKiosk();
      const password = new FormData(form).get('password');
      guard(async () => {
        const response = await fetch('/api/elite-tasks/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return showLogin(data.error || 'Incorrect password.');
        state.password = String(password || '');
        localStorage.setItem(PASS_KEY, state.password);
        await loadWeek();
      });
      return;
    }
    if (form.id === 'jobForm') {
      event.preventDefault();
      const applyTo = event.submitter && event.submitter.dataset.apply === 'future' ? 'future' : 'one';
      guard(() => submitJob(form, applyTo));
      return;
    }
    if (form.id === 'blockForm') {
      event.preventDefault();
      guard(async () => {
        const body = {
          staffId: form.elements.namedItem('staffId').value,
          startDate: form.elements.namedItem('startDate').value,
          endDate: form.elements.namedItem('endDate').value,
          note: form.elements.namedItem('note').value
        };
        if (MODE === 'manager' && !body.staffId) return toast('Choose a cleaner.');
        const path = MODE === 'cleaner' ? '/api/elite-tasks/me/blocks' : '/api/elite-tasks/blocks';
        await api(path, { method: 'POST', body: JSON.stringify(body) });
        toast('Dates blocked');
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (form.id === 'propertyForm') {
      event.preventDefault();
      guard(async () => {
        await api(`/api/elite-tasks/properties/${encodeURIComponent(form.dataset.id)}`, {
          method: 'PUT',
          body: JSON.stringify({
            propertyName: form.elements.namedItem('propertyName').value,
            address: form.elements.namedItem('address').value,
            doorCode: form.elements.namedItem('doorCode').value,
            cleanerPay: form.elements.namedItem('cleanerPay').value,
            invoice: form.elements.namedItem('invoice').value === '1',
            ownerId: form.elements.namedItem('ownerId').value,
            notes: form.elements.namedItem('notes').value
          })
        });
        toast('Customer saved');
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (form.id === 'addPropertyForm') {
      event.preventDefault();
      guard(async () => {
        await api('/api/elite-tasks/properties', {
          method: 'POST',
          body: JSON.stringify({
            name: form.elements.namedItem('name').value,
            address: form.elements.namedItem('address').value,
            doorCode: form.elements.namedItem('doorCode').value,
            cleanerPay: form.elements.namedItem('cleanerPay').value,
            invoice: form.elements.namedItem('invoice').value === '1',
            ownerId: form.elements.namedItem('ownerId') ? form.elements.namedItem('ownerId').value : '',
            notes: form.elements.namedItem('notes').value
          })
        });
        toast('Customer added');
        state.propertyQuery = '';
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (form.id === 'staffForm') {
      event.preventDefault();
      guard(async () => {
        await api(`/api/elite-tasks/staff/${encodeURIComponent(form.dataset.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.elements.namedItem('name').value,
            phone: form.elements.namedItem('phone').value,
            startDate: form.elements.namedItem('startDate').value,
            email: form.elements.namedItem('email').value,
            emailAlerts: form.elements.namedItem('emailAlerts').value === '1',
            ...(form.dataset.avatarPicked === '1' ? { avatar: form.elements.namedItem('avatar').value } : {})
          })
        });
        toast('Cleaner saved');
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (form.id === 'addOwnerForm') {
      event.preventDefault();
      guard(async () => {
        await api('/api/elite-tasks/owners', {
          method: 'POST',
          body: JSON.stringify({
            name: form.elements.namedItem('name').value,
            email: form.elements.namedItem('email').value,
            phone: form.elements.namedItem('phone').value
          })
        });
        toast('Owner added. Copy their link and send it to them.');
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (form.id === 'ownerForm') {
      event.preventDefault();
      guard(async () => {
        await api(`/api/elite-tasks/owners/${encodeURIComponent(form.dataset.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.elements.namedItem('name').value,
            email: form.elements.namedItem('email').value,
            phone: form.elements.namedItem('phone').value,
            ...(form.dataset.avatarPicked === '1' ? { avatar: form.elements.namedItem('avatar').value } : {})
          })
        });
        toast('Owner saved');
        closeSheet();
        await loadWeek({ keepScroll: true });
      });
      return;
    }
    if (form.id === 'ownerJobForm') {
      event.preventDefault();
      guard(async () => {
        const date = form.elements.namedItem('date').value;
        if (form.elements.namedItem('kind').value === 'in') {
          await api('/api/elite-tasks/owner/checkins', {
            method: 'POST',
            body: JSON.stringify({
              propertyId: form.elements.namedItem('propertyId').value,
              date,
              time: form.elements.namedItem('checkInTime').value
            })
          });
          toast('Check-in added. It now shows on the clean before it.');
          closeSheet();
          showBooked(date);
          await loadWeek();
          return;
        }
        await api('/api/elite-tasks/owner/jobs', {
          method: 'POST',
          body: JSON.stringify({
            propertyId: form.elements.namedItem('propertyId').value,
            date,
            startTime: form.elements.namedItem('startTime').value
          })
        });
        toast('Clean booked. Elite Cleaning will assign a cleaner.');
        closeSheet();
        showBooked(date);
        await loadWeek();
      });
      return;
    }
    if (form.id === 'addStaffForm') {
      event.preventDefault();
      guard(async () => {
        await api('/api/elite-tasks/staff', {
          method: 'POST',
          body: JSON.stringify({ name: form.elements.namedItem('name').value })
        });
        toast('Cleaner added');
        await loadWeek({ keepScroll: true });
      });
      return;
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const sheet = document.getElementById('sheet');
    if (sheet && !sheet.hidden) {
      closeSheet();
      return;
    }
    if (menuOpen) {
      menuOpen = false;
      renderNav();
    }
  });

  if (MODE === 'cleaner' || MODE === 'owner') {
    loadWeek().catch((err) => showCleanerError(err.message));
  } else if (state.password) {
    loadWeek().catch((err) => {
      if (err.status !== 401) showLogin(err.message);
    });
  } else {
    showLogin();
  }
})();

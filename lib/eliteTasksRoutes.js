'use strict';

const path = require('path');
const multer = require('multer');
const {
  resolveDataDir,
  expectedPassword,
  passwordsMatch,
  buildProperties,
  buildManagementCustomers,
  assignedIds,
  crewNames,
  businessToday,
  createStore,
  omitManagementFields,
  prettyDate,
  buildCalendar,
  formatUtc
} = require('./eliteTasks');

const REPEAT_LABEL = {
  once: 'Once',
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  every3: 'Every 3 weeks',
  every4: 'Every 4 weeks'
};

function staffRole(person) {
  return String(person && person.name || '').toLowerCase() === 'petra' ? 'Admin & cleaner' : 'Cleaner';
}

function listedStaff(staff) {
  return staff.filter((person) => {
    const name = String(person.name || '').toLowerCase();
    return name !== 'petr' && name !== 'maya';
  });
}

function registerEliteTasksRoutes(app, deps) {
  const readClientFull = deps && deps.readClientFull;
  const writeClientFull = deps && deps.writeClientFull;
  const sendMail = deps && typeof deps.sendMail === 'function' ? deps.sendMail : null;
  if (typeof readClientFull !== 'function' || typeof writeClientFull !== 'function') {
    throw new Error('Elite Tasks requires the Elite Management client list.');
  }

  const photoUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 8 }
  });

  const staffPhotoUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 }
  });

  function acceptStaffPhoto(req, res, next) {
    staffPhotoUpload.single('photo')(req, res, (err) => {
      if (!err) return next();
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'The photo must be 5 MB or smaller.' : 'Could not read that photo.';
      res.status(400).json({ error: message });
    });
  }

  function acceptPhotos(req, res, next) {
    photoUpload.array('photos', 8)(req, res, (err) => {
      if (!err) return next();
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? 'Each photo must be 8 MB or smaller.'
        : 'Could not read those photos.';
      res.status(400).json({ error: message });
    });
  }
  const dataDir = resolveDataDir();
  const store = createStore(dataDir);
  const page = path.join(__dirname, '..', 'public', 'elite-tasks.html');

  function noIndex(res) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    res.setHeader('Cache-Control', 'private, no-store');
  }

  function sendPage(req, res) {
    noIndex(res);
    res.sendFile(page);
  }

  app.use((req, res, next) => {
    const requestPath = String(req.path || '');
    if (
      /^\/elite-taskmgmt(?:\/|$)/i.test(requestPath) ||
      /^\/elite-tasks\.html$/i.test(requestPath) ||
      /^\/api\/elite-tasks(?:\/|$)/i.test(requestPath)
    ) {
      noIndex(res);
    }
    next();
  });

  function passwordFrom(req) {
    const header = String(req.get('x-elite-tasks-password') || '').trim();
    if (header) return header;
    const auth = String(req.get('authorization') || '').trim();
    if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
    return '';
  }

  function tokenFrom(req) {
    return String(req.get('x-elite-tasks-token') || '').trim();
  }

  function managerOk(req) {
    return passwordsMatch(passwordFrom(req), expectedPassword());
  }

  async function cleanerFrom(req) {
    return store.findByToken(tokenFrom(req));
  }

  async function properties() {
    return store.listCustomers();
  }

  async function propertyById(id) {
    const list = await properties();
    return list.find((item) => item.id === id) || null;
  }

  function hoursLabel(minutes) {
    const hours = Number(minutes) / 60;
    const text = Number.isInteger(hours) ? `${hours} hour${hours === 1 ? '' : 's'}` : `${hours} hours`;
    return text;
  }

  function htmlEscape(value) {
    return String(value || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function staffPageUrl(req, person, when) {
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const base = `${proto}://${req.get('host')}/Elite-TaskMgmt/${person.token}`;
    const date = String((when && when.date) || '');
    const time = String((when && when.time) || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return base;
    const params = new URLSearchParams({ date });
    if (/^\d{2}:\d{2}$/.test(time)) params.set('time', time);
    return `${base}?${params}`;
  }

  function emailClock(value) {
    const [hour, minute] = String(value || '00:00').split(':').map(Number);
    const suffix = hour >= 12 ? 'PM' : 'AM';
    const h = hour % 12 || 12;
    return `${h}:${String(minute || 0).padStart(2, '0')} ${suffix}`;
  }

  function emailCard(label, value, wide) {
    const span = wide ? ' colspan="2"' : ' width="50%"';
    return `<td${span} valign="top" style="padding:6px;font-family:Arial,Helvetica,sans-serif;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;border-radius:12px;">
        <tr><td style="padding:16px 16px 14px;">
          <div style="font-size:13px;line-height:1.2;color:#8b95a5;margin:0 0 8px;">${htmlEscape(label)}</div>
          <div style="font-size:18px;line-height:1.3;font-weight:700;color:#111827;">${value}</div>
        </td></tr>
      </table>
    </td>`;
  }

  function assignmentMessage(req, person, jobs, property) {
    const ordered = jobs.slice().sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    const place = (property && (property.propertyName || property.label)) || first.propertyName || 'Property';
    const address = (property && property.address) || first.address || '';
    const door = (property && property.doorCode) || '';
    const notes = [property && property.notes, ...ordered.map((job) => job.visitNote)].map((item) => String(item || '').trim()).filter(Boolean);
    const uniqueNotes = [...new Set(notes)];
    const dates = ordered.length > 8
      ? `${ordered.slice(0, 6).map((job) => prettyDate(job.date)).join(', ')} and ${ordered.length - 6} more through ${prettyDate(last.date)}`
      : ordered.map((job) => prettyDate(job.date)).join(', ');
    const repeat = ordered.length > 1 ? (REPEAT_LABEL[first.recurrence] || 'Repeating') : '';
    const service = first.deepClean ? 'Deep clean' : 'Standard clean';
    const start = emailClock(first.startTime);
    const duration = first.lengthPending ? 'length to be confirmed' : hoursLabel(first.durationMinutes);
    const link = staffPageUrl(req, person, { date: first.date, time: first.startTime });
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const logo = `${proto}://${req.get('host')}/elite-cleaning-assets/elite-invoice-logo-rectangle.png`;
    const schedule = ordered.length > 1
      ? (repeat ? `${repeat} · ${dates}` : dates)
      : '';
    const text = [
      'New Cleaning Assignment',
      '',
      `Hi ${person.name},`,
      '',
      'A new clean has been assigned to you. Here are the details:',
      '',
      `Property: ${place}`,
      address ? `Address: ${address}` : '',
      `Date: ${prettyDate(first.date)}`,
      `Start time: ${start}`,
      `Duration: ${duration}`,
      `Service: ${service}`,
      schedule ? `Schedule: ${schedule}` : '',
      door ? `Door code: ${door}` : '',
      uniqueNotes.length ? `Cleaning notes: ${uniqueNotes.join(' / ')}` : '',
      '',
      `View your cleaning schedule: ${link}`,
      '',
      'Please check the full job details before arrival.'
    ].filter((line) => line !== '').join('\n');
    const noteHtml = uniqueNotes.map((item) => htmlEscape(item)).join('<br>');
    const cards = [
      emailCard('Date', htmlEscape(prettyDate(first.date))),
      emailCard('Start time', htmlEscape(start)),
      emailCard('Duration', htmlEscape(duration)),
      emailCard('Service', htmlEscape(service))
    ];
    const extra = [
      schedule ? `<tr>${emailCard('Schedule', htmlEscape(schedule), true)}</tr>` : '',
      door ? `<tr>${emailCard('Door code', htmlEscape(door), true)}</tr>` : '',
      noteHtml ? `<tr>${emailCard('Cleaning notes', `<span style="font-weight:400;color:#6b7280;">${noteHtml}</span>`, true)}</tr>` : ''
    ].join('');
    const html = `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#eef0f4;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f4;">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
        <tr><td align="center" style="background:#000000;padding:22px 24px;">
          <img src="${htmlEscape(logo)}" width="300" alt="Elite Cleaning Services" style="display:block;width:300px;max-width:100%;height:auto;border:0;">
        </td></tr>
        <tr><td style="padding:28px 28px 8px;font-family:Arial,Helvetica,sans-serif;color:#111827;">
          <div style="font-size:22px;line-height:1.3;font-weight:700;margin:0 0 16px;">New Cleaning Assignment</div>
          <div style="font-size:15px;line-height:1.5;margin:0 0 8px;">Hi ${htmlEscape(person.name)},</div>
          <div style="font-size:15px;line-height:1.5;margin:0 0 18px;">A new clean has been assigned to you. Here are the details:</div>
          <div style="border-top:1px solid #e6e8ee;margin:0 0 16px;"></div>
          <div style="font-size:11px;letter-spacing:1.4px;font-weight:700;color:#9aa3b2;margin:0 0 8px;">PROPERTY</div>
          <div style="font-size:22px;line-height:1.3;font-weight:700;margin:0 0 6px;">${htmlEscape(place)}</div>
          ${address ? `<div style="font-size:14px;line-height:1.4;color:#6b7280;margin:0;">${htmlEscape(address)}</div>` : ''}
        </td></tr>
        <tr><td style="padding:8px 22px 0;font-family:Arial,Helvetica,sans-serif;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>${cards[0]}${cards[1]}</tr>
            <tr>${cards[2]}${cards[3]}</tr>
            ${extra}
          </table>
        </td></tr>
        <tr><td style="padding:18px 28px 8px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr><td align="center" bgcolor="#111318" style="background:#111318;border-radius:10px;">
              <a href="${htmlEscape(link)}" style="display:block;padding:16px 18px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.2;font-weight:700;color:#ffffff;text-decoration:none;">View My Cleaning Schedule</a>
            </td></tr>
          </table>
        </td></tr>
        <tr><td align="center" style="padding:8px 28px 22px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.4;color:#9aa3b2;">
          Please check the full job details before arrival.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
    return {
      to: person.email,
      subject: `New Cleaning Assignment · ${place} · ${prettyDate(first.date)}`,
      text,
      html
    };
  }

  async function mailAssignments(req, assignments) {
    const emailed = [];
    let emailPending = false;
    if (!assignments || !assignments.length) return { emailed, emailPending };
    const staff = await store.view((state) => state.staff);
    for (const group of assignments) {
      const person = staff.find((item) => item.id === group.staffId);
      const jobs = Array.isArray(group.jobs) ? group.jobs.filter((job) => job && !job.personal) : [];
      if (!person || !person.active || person.emailAlerts !== true || !person.email || !jobs.length) continue;
      if (!sendMail) {
        emailPending = true;
        continue;
      }
      const property = await propertyById(jobs[0].propertyId);
      try {
        await sendMail(assignmentMessage(req, person, jobs, property));
        emailed.push(person.name);
      } catch (err) {
        emailPending = true;
        console.error('[EliteTasks] assignment email failed for', person.name, err && err.message);
      }
    }
    return { emailed, emailPending };
  }

  async function finishJobs(res, status, req, result) {
    const mail = await mailAssignments(req, result && result.assignments);
    const body = { ...(result || {}) };
    delete body.assignments;
    res.status(status).json({ ok: true, ...body, emailed: mail.emailed, emailPending: mail.emailPending });
  }

  function presentOwner(owner, props) {
    return {
      id: owner.id,
      name: owner.name,
      email: owner.email || '',
      phone: owner.phone || '',
      avatar: owner.avatar,
      photoId: owner.photo ? owner.photo.id : '',
      token: owner.token,
      properties: (props || []).filter((item) => item.ownerId === owner.id).map((item) => item.id)
    };
  }

  function withCheckIn(shown, plan) {
    const next = plan && plan[shown.id];
    return { ...shown, nextCheckIn: next ? { date: next.date, time: next.time } : null };
  }

  function presentOwnerJob(job, ownerId, today) {
    return {
      id: job.id,
      date: job.date,
      startTime: job.startTime,
      durationMinutes: job.durationMinutes,
      lengthPending: job.lengthPending === true,
      propertyId: job.propertyId,
      propertyName: job.propertyName || 'Property',
      address: job.address || '',
      status: job.status,
      assigned: assignedIds(job).length > 0,
      bookedByYou: job.bookedByOwner === ownerId,
      canRemove: job.status !== 'completed' && job.date >= today
    };
  }

  function ownerTokenFrom(req) {
    return String(req.get('x-elite-owner-token') || '').trim();
  }

  async function ownerFrom(req) {
    return store.findOwnerByToken(ownerTokenFrom(req));
  }

  function presentJob(job, props, staff, role, owners) {
    const property = job.personal ? null : props.find((item) => item.id === job.propertyId);
    const ids = assignedIds(job);
    const people = ids.map((id) => staff.find((item) => item.id === id)).filter(Boolean);
    const person = people[0] || null;
    return {
      id: job.id,
      seriesId: job.seriesId || '',
      recurrence: job.recurrence,
      date: job.date,
      startTime: job.startTime,
      durationMinutes: job.durationMinutes,
      lengthPending: job.lengthPending === true,
      deepClean: job.deepClean === true,
      staffId: ids[0] || '',
      staffIds: ids,
      staffName: crewNames(job, staff).join(', '),
      staffColor: person ? person.color : '#57534e',
      status: job.status,
      acknowledgedAt: job.acknowledgedAt,
      completedAt: job.completedAt,
      visitNote: job.visitNote || '',
      alertDate: job.alertDate || '',
      alertTime: job.alertTime || '',
      propertyId: job.propertyId,
      clientId: '',
      propertyName: property
        ? (property.propertyName || property.clientId || property.name || job.propertyName || '')
        : (job.propertyName || ''),
      address: property ? property.address : (job.address || ''),
      doorCode: property ? property.doorCode : '',
      cleanerPay: property ? (property.cleanerPay || '') : '',
      propertyNotes: property ? property.notes : '',
      frequency: property ? property.frequency : '',
      photos: (Array.isArray(job.photos) ? job.photos : []).map((photo) => ({
        id: photo.id,
        name: photo.name,
        mime: photo.mime
      })),
      ...(job.personal ? { personal: true, description: job.description || '' } : {}),
      ...(role === 'manager' ? {
        bookedByOwner: job.bookedByOwner ? ((owners || []).find((owner) => owner.id === job.bookedByOwner)?.name || 'Owner') : '',
        payment: job.payment || '',
        invoicedAt: job.invoicedAt || null,
        paidAt: job.paidAt || null
      } : {})
    };
  }

  function rangeFrom(req) {
    const today = String(req.query.today || '').trim();
    return {
      from: String(req.query.from || '').trim(),
      to: String(req.query.to || '').trim(),
      blockFrom: String(req.query.blockFrom || '').trim(),
      blockTo: String(req.query.blockTo || '').trim(),
      today
    };
  }

  async function handle(res, fn) {
    try {
      await fn();
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error('[EliteTasks]', err);
      res.status(status).json({ error: err.message || 'Something went wrong.' });
    }
  }

  function sendStaffPage(req, res) {
    if (!/^[a-f0-9]{8}$/i.test(String(req.params.token || ''))) {
      noIndex(res);
      return res.status(404).type('html').send('<!doctype html><meta name="robots" content="noindex,nofollow"><title>Not found</title><p>This link is not valid.</p>');
    }
    return sendPage(req, res);
  }

  function sendCalendar(req, res) {
    noIndex(res);
    handle(res, async () => {
      const token = String(req.params.token || '');
      const found = await store.view((state) => {
        const person = state.staff.find((item) => item.active && passwordsMatch(token, item.token));
        const accepted = (job) => !job.personal && (job.status === 'acknowledged' || job.status === 'completed');
        if (person) {
          return {
            kind: 'person',
            person,
            staff: state.staff,
            jobs: person.calendarSync === false
              ? []
              : state.jobs.filter((job) => accepted(job) && assignedIds(job).includes(person.id))
          };
        }
        if (passwordsMatch(token, state.calendarToken)) {
          return {
            kind: 'all',
            staff: state.staff,
            jobs: state.calendarSync === false ? [] : state.jobs.filter(accepted)
          };
        }
        return null;
      });
      if (!found) {
        res.status(404).type('text/plain').send('This calendar link is not valid.');
        return;
      }
      const props = await properties();
      const events = found.jobs.map((job) => {
        const shown = presentJob(job, props, found.staff, found.kind === 'all' ? 'manager' : 'cleaner');
        const place = shown.propertyName || 'Clean';
        const when = new Date(job.acknowledgedAt || job.completedAt || job.createdAt || Date.now());
        return {
          id: job.id,
          date: job.date,
          startTime: job.startTime,
          durationMinutes: job.durationMinutes,
          summary: found.kind === 'all' && shown.staffName ? `${shown.staffName} · ${place}` : place,
          location: shown.address || '',
          description: [
            shown.deepClean ? 'Deep clean' : '',
            shown.staffName ? `Cleaner: ${shown.staffName}` : '',
            shown.doorCode ? `Door code: ${shown.doorCode}` : '',
            shown.propertyNotes || '',
            shown.visitNote || ''
          ].filter(Boolean).join('\n'),
          stamp: formatUtc(Number.isNaN(when.getTime()) ? new Date() : when)
        };
      });
      const name = found.kind === 'all' ? 'Elite accepted cleans' : `${found.person.name} accepted cleans`;
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline; filename="elite-cleans.ics"');
      res.send(buildCalendar(events, { name }));
    });
  }

  app.get(['/Elite-TaskMgmt/calendar/:token.ics', '/elite-taskmgmt/calendar/:token.ics'], sendCalendar);
  app.get(['/Elite-TaskMgmt', '/elite-taskmgmt'], sendPage);
  app.get(['/Elite-TaskMgmt/o/:token', '/elite-taskmgmt/o/:token'], (req, res) => {
    if (!/^[a-f0-9]{32}$/i.test(String(req.params.token || ''))) {
      noIndex(res);
      return res.status(404).type('html').send('<!doctype html><meta name="robots" content="noindex,nofollow"><title>Not found</title><p>This link is not valid.</p>');
    }
    return sendPage(req, res);
  });
  app.get(['/Elite-TaskMgmt/c/:token', '/elite-taskmgmt/c/:token'], sendStaffPage);
  app.get(['/Elite-TaskMgmt/:name/:token', '/elite-taskmgmt/:name/:token'], sendStaffPage);
  app.get(['/Elite-TaskMgmt/:token', '/elite-taskmgmt/:token'], (req, res, next) => {
    if (!/^[a-f0-9]{8}$/i.test(String(req.params.token || ''))) return next();
    return sendStaffPage(req, res);
  });

  app.post('/api/elite-tasks/auth/login', (req, res) => {
    noIndex(res);
    const expected = expectedPassword();
    if (!expected) {
      return res.status(503).json({ ok: false, error: 'Admin sign-in is not configured.' });
    }
    const password = String(req.body?.password || '');
    if (!passwordsMatch(password, expected)) {
      return res.status(401).json({ ok: false, error: 'Incorrect password.' });
    }
    return res.json({ ok: true });
  });

  app.get('/api/elite-tasks/week', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }
      const props = await properties();
      const snap = await store.snapshot(rangeFrom(req));
      const cleaned = await store.cleanedTotals();
      const owners = await store.listOwners();
      const booked = await store.bookedTotals();
      const checkIns = await store.checkInPlan();
      res.json({
        ok: true,
        role: 'manager',
        staff: listedStaff(snap.staff).map((person) => ({
          id: person.id,
          name: person.name,
          active: person.active,
          color: person.color,
          token: person.token,
          email: person.email || '',
          emailAlerts: person.emailAlerts === true,
          phone: person.phone || '',
          startDate: person.startDate || '',
          role: staffRole(person),
          avatar: person.avatar,
          photoId: person.photo ? person.photo.id : '',
          completed: snap.stats[person.id]?.completed || 0,
          acknowledged: snap.stats[person.id]?.acknowledged || 0,
          outstanding: snap.stats[person.id]?.outstanding || 0,
          week: snap.stats[person.id]?.week || 0,
          month: snap.stats[person.id]?.month || 0,
          all: snap.stats[person.id]?.all || 0
        })),
        calendarToken: snap.calendarToken || '',
        calendarSync: snap.calendarSync !== false,
        properties: props.map((item) => ({
          id: item.id,
          name: item.name,
          propertyName: item.propertyName || '',
          address: item.address,
          doorCode: item.doorCode,
          cleanerPay: item.cleanerPay || '',
          invoice: item.invoice === true,
          notes: item.notes,
          frequency: item.frequency,
          cleaner: item.cleaner,
          label: item.propertyName || item.name,
          ownerId: item.ownerId || '',
          cleanedTotal: cleaned[item.id] || 0,
          bookedTotal: booked[item.id] || 0,
          ...(item.personal ? { personal: true } : {})
        })),
        owners: owners.map((owner) => presentOwner(owner, props)),
        jobs: snap.jobs.map((job) => withCheckIn(presentJob(job, props, snap.staff, 'manager', owners), checkIns)),
        blocks: snap.blocks.map((block) => ({
          id: block.id,
          staffId: block.staffId,
          staffName: snap.staff.find((person) => person.id === block.staffId)?.name || '',
          startDate: block.startDate,
          endDate: block.endDate,
          note: block.note
        }))
      });
    });
  });

  app.get('/api/elite-tasks/me', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const person = await cleanerFrom(req);
      if (!person) {
        res.status(401).json({ error: 'This link is not valid. Ask for a new cleaner link.' });
        return;
      }
      const props = await properties();
      const snap = await store.snapshot(rangeFrom(req));
      const jobs = snap.jobs.filter((job) => !job.personal && assignedIds(job).includes(person.id));
      const checkIns = await store.checkInPlan();
      const blocks = snap.blocks.filter((block) => block.staffId === person.id);
      res.json({
        ok: true,
        role: 'cleaner',
        staff: {
          id: person.id,
          name: person.name,
          color: person.color,
          avatar: person.avatar,
          photoId: person.photo ? person.photo.id : ''
        },
        calendarSync: person.calendarSync !== false,
        jobs: jobs.map((job) => withCheckIn(presentJob(job, props, snap.staff), checkIns)),
        blocks: blocks.map((block) => ({
          id: block.id,
          staffId: block.staffId,
          startDate: block.startDate,
          endDate: block.endDate,
          note: block.note
        }))
      });
    });
  });

  app.post('/api/elite-tasks/settings', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const result = await store.setCalendarSync((req.body || {}).calendarSync === true);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/me/settings', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const person = await cleanerFrom(req);
      if (!person) return res.status(401).json({ error: 'This link is not valid. Ask for a new cleaner link.' });
      const result = await store.setCalendarSync((req.body || {}).calendarSync === true, person.id);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/staff', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const person = await store.addStaff(req.body?.name);
      res.status(201).json({ ok: true, staff: { id: person.id, name: person.name, token: person.token } });
    });
  });

  app.patch('/api/elite-tasks/staff/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const body = req.body || {};
      const patch = { rotateToken: Boolean(body.rotateToken) };
      if (body.name) patch.name = body.name;
      if (typeof body.active === 'boolean') patch.active = body.active;
      if (Object.prototype.hasOwnProperty.call(body, 'email')) patch.email = body.email;
      if (typeof body.emailAlerts === 'boolean') patch.emailAlerts = body.emailAlerts;
      if (Object.prototype.hasOwnProperty.call(body, 'phone')) patch.phone = body.phone;
      if (Object.prototype.hasOwnProperty.call(body, 'startDate')) patch.startDate = String(body.startDate || '').trim();
      if (body.avatar) patch.avatar = String(body.avatar);
      const person = await store.updateStaff(req.params.id, patch);
      res.json({
        ok: true,
        staff: {
          id: person.id,
          name: person.name,
          active: person.active,
          email: person.email || '',
          emailAlerts: person.emailAlerts === true,
          phone: person.phone || '',
          startDate: person.startDate || '',
          avatar: person.avatar,
          photoId: person.photo ? person.photo.id : '',
          token: person.token
        }
      });
    });
  });

  app.post('/api/elite-tasks/staff/:id/photo', acceptStaffPhoto, (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const file = req.file;
      if (!file) return res.status(400).json({ error: 'Choose a photo to upload.' });
      const result = await store.setStaffPhoto(req.params.id, { mime: file.mimetype, buffer: file.buffer });
      res.status(201).json({ ok: true, ...result });
    });
  });

  app.delete('/api/elite-tasks/staff/:id/photo', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const result = await store.clearStaffPhoto(req.params.id);
      res.json({ ok: true, ...result });
    });
  });

  app.get('/api/elite-tasks/staff/:id/photo', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) {
        const person = await cleanerFrom(req);
        if (!person || person.id !== req.params.id) return res.status(401).json({ error: 'Sign in required.' });
      }
      const photo = await store.readStaffPhoto(req.params.id);
      res.setHeader('Content-Type', photo.mime);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(photo.buffer);
    });
  });

  app.delete('/api/elite-tasks/staff/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const result = await store.deleteStaff(req.params.id, String(req.query.today || '').trim());
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/owners', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const owner = await store.addOwner(req.body || {});
      res.status(201).json({ ok: true, owner: presentOwner(owner, []) });
    });
  });

  app.patch('/api/elite-tasks/owners/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const body = req.body || {};
      const patch = { rotateToken: body.rotateToken === true };
      ['name', 'email', 'phone'].forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
      });
      if (body.avatar) patch.avatar = String(body.avatar);
      const owner = await store.updateOwner(req.params.id, patch);
      res.json({ ok: true, owner: presentOwner(owner, await properties()) });
    });
  });

  app.delete('/api/elite-tasks/owners/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const result = await store.deleteOwner(req.params.id);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/owners/:id/photo', acceptStaffPhoto, (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      if (!req.file) return res.status(400).json({ error: 'Choose a photo to upload.' });
      const result = await store.setOwnerPhoto(req.params.id, { mime: req.file.mimetype, buffer: req.file.buffer });
      res.status(201).json({ ok: true, ...result });
    });
  });

  app.delete('/api/elite-tasks/owners/:id/photo', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const result = await store.clearOwnerPhoto(req.params.id);
      res.json({ ok: true, ...result });
    });
  });

  app.get('/api/elite-tasks/owners/:id/photo', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) {
        const owner = await ownerFrom(req);
        if (!owner || owner.id !== req.params.id) return res.status(401).json({ error: 'Sign in required.' });
      }
      const photo = await store.readOwnerPhoto(req.params.id);
      res.setHeader('Content-Type', photo.mime);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(photo.buffer);
    });
  });

  app.get('/api/elite-tasks/owner', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const owner = await ownerFrom(req);
      if (!owner) return res.status(401).json({ error: 'This link is not valid. Ask Elite Cleaning for a new owner link.' });
      const found = await store.ownerView(owner.id, rangeFrom(req));
      const today = businessToday();
      const checkIns = await store.checkInPlan();
      const ownCheckIns = await store.ownerCheckIns(owner.id, rangeFrom(req));
      res.json({
        ok: true,
        role: 'owner',
        today,
        owner: { id: owner.id, name: owner.name, avatar: owner.avatar, photoId: owner.photo ? owner.photo.id : '' },
        properties: found.properties.map((item) => ({
          id: item.id,
          name: item.propertyName || item.name,
          address: item.address || ''
        })),
        jobs: found.jobs.map((job) => withCheckIn(presentOwnerJob(job, owner.id, today), checkIns)),
        checkIns: ownCheckIns.map((item) => ({
          id: item.id,
          propertyId: item.propertyId,
          date: item.date,
          time: item.time,
          cleanId: item.cleanId,
          cleanDate: item.cleanDate,
          cleanStartTime: item.cleanStartTime,
          superseded: item.superseded,
          canRemove: item.date >= today
        }))
      });
    });
  });

  app.post('/api/elite-tasks/owner/jobs', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const owner = await ownerFrom(req);
      if (!owner) return res.status(401).json({ error: 'This link is not valid. Ask Elite Cleaning for a new owner link.' });
      const body = req.body || {};
      const today = businessToday();
      const result = await store.createOwnerJob(owner.id, {
        propertyId: String(body.propertyId || ''),
        date: String(body.date || ''),
        startTime: String(body.startTime || '')
      }, today);
      res.status(201).json({ ok: true, job: presentOwnerJob(result.job, owner.id, today) });
    });
  });

  app.post('/api/elite-tasks/owner/checkins', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const owner = await ownerFrom(req);
      if (!owner) return res.status(401).json({ error: 'This link is not valid. Ask Elite Cleaning for a new owner link.' });
      const body = req.body || {};
      const result = await store.addOwnerCheckIn(owner.id, {
        propertyId: String(body.propertyId || ''),
        date: String(body.date || ''),
        time: String(body.time || '')
      }, businessToday());
      res.status(201).json({
        ok: true,
        checkIn: { id: result.checkIn.id, propertyId: result.checkIn.propertyId, date: result.checkIn.date, time: result.checkIn.time, cleanId: result.cleanId }
      });
    });
  });

  app.delete('/api/elite-tasks/owner/checkins/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const owner = await ownerFrom(req);
      if (!owner) return res.status(401).json({ error: 'This link is not valid. Ask Elite Cleaning for a new owner link.' });
      res.json({ ok: true, ...(await store.deleteOwnerCheckIn(owner.id, String(req.params.id || ''), businessToday())) });
    });
  });

  app.delete('/api/elite-tasks/owner/jobs/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const owner = await ownerFrom(req);
      if (!owner) return res.status(401).json({ error: 'This link is not valid. Ask Elite Cleaning for a new owner link.' });
      const result = await store.deleteOwnerJob(owner.id, req.params.id, businessToday());
      res.json({ ok: true, removed: result.removed });
    });
  });

  function csvEscape(value) {
    const text = String(value == null ? '' : value);
    if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  }

  function toCsv(headers, rows) {
    const lines = [headers.map(csvEscape).join(',')];
    rows.forEach((row) => lines.push(row.map(csvEscape).join(',')));
    return `${lines.join('\r\n')}\r\n`;
  }

  function sendCsv(res, filename, headers, rows) {
    noIndex(res);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(toCsv(headers, rows));
  }

  app.get('/api/elite-tasks/report', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const report = await store.report(String(req.query.today || ''));
      res.json({ ok: true, months: report.months, daily: report.daily, people: report.people, totalCleans: report.totalCleans, properties: report.properties });
    });
  });

  app.get('/api/elite-tasks/invoices', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const queue = await store.invoiceQueue(String(req.query.today || ''));
      res.json({ ok: true, ...queue });
    });
  });

  app.get('/api/elite-tasks/export/properties.csv', (req, res) => {
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const props = (await properties()).filter((item) => !item.personal);
      const cleaned = await store.cleanedTotals();
      const sorted = props.slice().sort((a, b) =>
        String(a.propertyName || a.name || '').localeCompare(String(b.propertyName || b.name || ''), undefined, { numeric: true, sensitivity: 'base' })
      );
      sendCsv(res, 'elite-properties.csv', [
        'Property name', 'Address', 'Door code', 'Payment', 'Invoice', 'Notes', 'Frequency', 'Cleaner', 'Times cleaned', 'Id'
      ], sorted.map((item) => [
        item.propertyName || item.name || '',
        item.address || '',
        item.doorCode || '',
        item.cleanerPay || '',
        item.invoice === true ? 'Enabled' : 'Disabled',
        item.notes || '',
        item.frequency || '',
        item.cleaner || '',
        cleaned[item.id] || 0,
        item.id || ''
      ]));
    });
  });

  app.get('/api/elite-tasks/export/calendar.csv', (req, res) => {
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const props = await properties();
      const snap = await store.view((state) => ({
        jobs: (state.jobs || []).slice().sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || String(a.id).localeCompare(String(b.id))),
        staff: state.staff || []
      }));
      const rows = snap.jobs.map((job) => {
        const shown = presentJob(job, props, snap.staff, 'manager');
        const personal = shown.personal === true;
        return [
          shown.date,
          shown.startTime,
          shown.durationMinutes,
          shown.propertyName || '',
          shown.address || '',
          shown.staffName || '',
          personal ? '' : (shown.status || ''),
          shown.payment || '',
          shown.recurrence || '',
          shown.deepClean ? 'yes' : '',
          personal ? shown.description : (shown.visitNote || ''),
          shown.doorCode || '',
          personal ? 'Personal' : 'Clean',
          shown.id || ''
        ];
      });
      sendCsv(res, 'elite-calendar.csv', [
        'Date', 'Start time', 'Duration minutes', 'Property', 'Address', 'Cleaner', 'Status', 'Payment', 'Recurrence', 'Deep clean', 'Visit note', 'Door code', 'Type', 'Id'
      ], rows);
    });
  });

  app.post('/api/elite-tasks/jobs/:id/payment', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const payment = String((req.body && req.body.payment) || '');
      const result = await store.setPayment(req.params.id, payment);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/jobs', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const body = req.body || {};
      const property = await propertyById(String(body.propertyId || ''));
      if (!property) {
        res.status(400).json({ error: 'Choose a customer.' });
        return;
      }
      if (property.personal) {
        const personal = await store.createPersonal({
          property,
          staffIds: Array.isArray(body.staffIds) ? body.staffIds.map((id) => String(id)) : [],
          date: String(body.date || ''),
          startTime: String(body.startTime || ''),
          endTime: String(body.endTime || ''),
          description: body.description,
          allowClash: body.allowClash === true
        });
        await finishJobs(res, 201, req, personal);
        return;
      }
      const result = await store.createJobs({
        property,
        staffId: String(body.staffId || ''),
        staffIds: Array.isArray(body.staffIds) ? body.staffIds.map((id) => String(id)) : [],
        date: String(body.date || ''),
        startTime: String(body.startTime || ''),
        durationMinutes: body.durationMinutes,
        deepClean: body.deepClean === true,
        recurrence: String(body.recurrence || 'once'),
        weeksAhead: body.weeksAhead,
        visitNote: body.visitNote,
        alertDate: body.alertDate,
        alertTime: body.alertTime,
        allowClash: body.allowClash === true
      });
      await finishJobs(res, 201, req, result);
    });
  });

  app.patch('/api/elite-tasks/jobs/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const body = req.body || {};
      let property = null;
      if (body.propertyId) {
        property = await propertyById(String(body.propertyId));
        if (!property) {
          res.status(400).json({ error: 'Choose a customer.' });
          return;
        }
      }
      const patch = { applyTo: body.applyTo === 'future' ? 'future' : 'one', allowClash: body.allowClash === true };
      if (body.startTime) patch.startTime = String(body.startTime);
      if (body.durationMinutes != null && body.durationMinutes !== '') patch.durationMinutes = body.durationMinutes;
      if (typeof body.deepClean === 'boolean') patch.deepClean = body.deepClean;
      if (Array.isArray(body.staffIds)) patch.staffIds = body.staffIds.map((id) => String(id));
      else if (body.staffId) patch.staffId = String(body.staffId);
      if (body.date) patch.date = String(body.date);
      if (body.status) patch.status = String(body.status);
      if (Object.prototype.hasOwnProperty.call(body, 'visitNote')) patch.visitNote = body.visitNote;
      if (Object.prototype.hasOwnProperty.call(body, 'description')) patch.description = body.description;
      if (body.endTime) patch.endTime = String(body.endTime);
      if (Object.prototype.hasOwnProperty.call(body, 'alertDate') || Object.prototype.hasOwnProperty.call(body, 'alertTime')) {
        patch.alertDate = body.alertDate || '';
        patch.alertTime = body.alertTime || '';
      }
      const result = await store.updateJob(req.params.id, patch, property);
      await finishJobs(res, 200, req, result);
    });
  });

  app.delete('/api/elite-tasks/jobs/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const scope = req.query.scope === 'future' ? 'future' : 'one';
      const result = await store.deleteJobs(req.params.id, scope);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/jobs/:id/extend', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const result = await store.extendSeries(req.params.id, req.body?.weeks || 12);
      await finishJobs(res, 200, req, result);
    });
  });

  app.post('/api/elite-tasks/blocks', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const body = req.body || {};
      const block = await store.addBlock({
        staffId: String(body.staffId || ''),
        startDate: String(body.startDate || ''),
        endDate: String(body.endDate || body.startDate || ''),
        note: body.note
      });
      res.status(201).json({ ok: true, block });
    });
  });

  app.delete('/api/elite-tasks/blocks/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const result = await store.deleteBlock(req.params.id);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/properties', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const customer = await store.addCustomer(req.body || {});
      res.status(201).json({ ok: true, property: omitManagementFields(customer) });
    });
  });

  app.put('/api/elite-tasks/properties/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const customer = await store.updateCustomer(req.params.id, req.body || {});
      res.json({ ok: true, property: omitManagementFields(customer) });
    });
  });

  app.delete('/api/elite-tasks/properties/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      if (!managerOk(req)) return res.status(401).json({ error: 'Sign in required.' });
      const result = await store.deleteCustomer(req.params.id);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/me/jobs/:id/ack', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const person = await cleanerFrom(req);
      if (!person) return res.status(401).json({ error: 'This link is not valid. Ask for a new cleaner link.' });
      const result = await store.setStatus(req.params.id, 'acknowledged', person.id);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/me/jobs/:id/unack', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const person = await cleanerFrom(req);
      if (!person) return res.status(401).json({ error: 'This link is not valid. Ask for a new cleaner link.' });
      const result = await store.unacknowledge(req.params.id, person.id);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/me/jobs/:id/complete', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const person = await cleanerFrom(req);
      if (!person) return res.status(401).json({ error: 'This link is not valid. Ask for a new cleaner link.' });
      const result = await store.setStatus(req.params.id, 'completed', person.id);
      res.json({ ok: true, ...result });
    });
  });

  app.post('/api/elite-tasks/me/jobs/:id/photos', acceptPhotos, (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const person = await cleanerFrom(req);
      if (!person) return res.status(401).json({ error: 'This link is not valid. Ask for a new cleaner link.' });
      const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
      const files = req.files || [];
      if (!files.length) return res.status(400).json({ error: 'Choose a photo to upload.' });
      if (files.some((file) => !allowed.has(file.mimetype))) {
        return res.status(400).json({ error: 'Use a JPEG, PNG, or WebP photo.' });
      }
      const result = await store.addJobPhotos(req.params.id, person.id, files.map((file) => ({
        name: file.originalname,
        mime: file.mimetype,
        buffer: file.buffer
      })));
      res.status(201).json({ ok: true, ...result });
    });
  });

  app.get('/api/elite-tasks/jobs/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      let staffId = '';
      let role = 'manager';
      if (!managerOk(req)) {
        const person = await cleanerFrom(req);
        if (!person) return res.status(401).json({ error: 'Sign in required.' });
        staffId = person.id;
        role = 'cleaner';
      }
      const found = await store.getJob(req.params.id, staffId);
      const props = await properties();
      const owners = role === 'manager' ? await store.listOwners() : [];
      res.json({ job: withCheckIn(presentJob(found.job, props, found.staff, role, owners), await store.checkInPlan()) });
    });
  });

  app.get('/api/elite-tasks/jobs/:id/photos/:photoId', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      let staffId = '';
      if (!managerOk(req)) {
        const person = await cleanerFrom(req);
        if (!person) return res.status(401).json({ error: 'Sign in required.' });
        staffId = person.id;
      }
      const photo = await store.readJobPhoto(req.params.id, req.params.photoId, staffId);
      res.setHeader('Content-Type', photo.mime);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(photo.buffer);
    });
  });

  app.post('/api/elite-tasks/me/blocks', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const person = await cleanerFrom(req);
      if (!person) return res.status(401).json({ error: 'This link is not valid. Ask for a new cleaner link.' });
      const body = req.body || {};
      const block = await store.addBlock({
        staffId: person.id,
        startDate: String(body.startDate || ''),
        endDate: String(body.endDate || body.startDate || ''),
        note: body.note
      });
      res.status(201).json({ ok: true, block });
    });
  });

  app.delete('/api/elite-tasks/me/blocks/:id', (req, res) => {
    noIndex(res);
    handle(res, async () => {
      const person = await cleanerFrom(req);
      if (!person) return res.status(401).json({ error: 'This link is not valid. Ask for a new cleaner link.' });
      const result = await store.deleteBlock(req.params.id, person.id);
      res.json({ ok: true, ...result });
    });
  });

  let imported = [];
  try {
    imported = buildProperties(readClientFull());
  } catch (err) {
    console.error('[EliteTasks] customer list was not copied from Elite Management', err);
  }
  let managementClients = [];
  if (deps && typeof deps.readClients === 'function') {
    try {
      managementClients = buildManagementCustomers(deps.readClients());
    } catch (err) {
      console.error('[EliteTasks] Elite Management client list was not read', err);
    }
  }
  if (managementClients.length) {
    store.adoptManagementClients(managementClients);
  } else {
    store.seedCustomers(imported);
    store.backfillPropertyNames(imported);
  }
  store.mergeExtraProperties();

  const passSource = String(process.env.ELITE_TASKS_PASSWORD || '').trim()
    ? 'ELITE_TASKS_PASSWORD'
    : String(process.env.ELITE_INVOICES_AUTH_PASS || '').trim()
      ? 'ELITE_INVOICES_AUTH_PASS'
      : 'not configured';
  console.log('[EliteTasks] data dir:', dataDir);
  console.log('[EliteTasks] photos:', path.join(dataDir, 'photos'));
  console.log('[EliteTasks] management: /Elite-TaskMgmt');
  console.log('[EliteTasks] auth:', passSource);
  return { store };
}

module.exports = { registerEliteTasksRoutes };

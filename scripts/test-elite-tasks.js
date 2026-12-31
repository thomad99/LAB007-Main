'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const {
  addDays,
  mondayOf,
  invoiceMonday,
  invoiceWindowStart,
  businessToday,
  buildInvoiceQueue,
  occurrenceDates,
  buildProperties,
  buildManagementCustomers,
  patchClientProperty,
  expectedPassword,
  createStore,
  AVATARS,
  buildCalendar
} = require('../lib/eliteTasks');
const { registerEliteTasksRoutes } = require('../lib/eliteTasksRoutes');

function testCalendarTime() {
  const winter = buildCalendar([{ id: 'j1', date: '2026-11-18', startTime: '10:00', durationMinutes: 120, summary: 'Beach road', location: '10 Gulf Dr' }]);
  assert.ok(winter.includes('DTSTART:20261118T150000Z'));
  assert.ok(winter.includes('DTEND:20261118T170000Z'));
  assert.ok(winter.includes('SUMMARY:Beach road'));
  const summer = buildCalendar([{ id: 'j2', date: '2026-07-15', startTime: '10:00', durationMinutes: 60, summary: 'Beach road' }]);
  assert.ok(summer.includes('DTSTART:20260715T140000Z'));
}

function testDates() {
  assert.strictEqual(mondayOf('2026-11-16'), '2026-11-16');
  assert.strictEqual(mondayOf('2026-11-15'), '2026-11-09');
  assert.strictEqual(invoiceMonday('2026-11-16'), '2026-11-16');
  assert.strictEqual(invoiceMonday('2026-11-15'), '2026-11-16');
  assert.strictEqual(invoiceMonday('2026-11-17'), '2026-11-23');
  assert.strictEqual(invoiceMonday('2026-11-18'), '2026-11-23');
  assert.strictEqual(addDays('2026-11-16', 14), '2026-11-30');
  assert.deepStrictEqual(occurrenceDates('2026-11-16', 'weekly', 4), [
    '2026-11-16',
    '2026-11-23',
    '2026-11-30',
    '2026-12-07'
  ]);
  const biweekly = occurrenceDates('2026-11-16', 'biweekly', 26);
  assert.strictEqual(biweekly.length, 13);
  assert.strictEqual(biweekly[0], '2026-11-16');
  assert.strictEqual(biweekly[12], addDays('2026-11-16', 168));
  assert.deepStrictEqual(occurrenceDates('2026-11-16', 'once', 26), ['2026-11-16']);
}

function testProperties() {
  const data = {
    columns: ['Client ID', 'Name', 'Address', 'Access Code', 'Notes'],
    rows: [
      { 'Client ID': '#85', Name: 'Tracy', Address: 'Siesta', 'Access Code': '1111', Notes: 'Gate' },
      { 'Client ID': 'A', Name: 'One', Address: '1 Main', 'Access Code': '', Notes: '' },
      { 'Client ID': 'A', Name: 'Two', Address: '2 Main', 'Access Code': '', Notes: '' }
    ]
  };
  const props = buildProperties(data);
  assert.strictEqual(props.find((item) => item.clientId === '#85').id, '85');
  assert.strictEqual(props.find((item) => item.clientId === '#85').doorCode, '1111');
  const dupes = props.filter((item) => item.clientId === 'A');
  assert.strictEqual(dupes.length, 2);
  assert.notStrictEqual(dupes[0].id, dupes[1].id);
  const target = props.find((item) => item.name === 'Two');
  patchClientProperty(data, target.id, { doorCode: '2468', notes: 'Use the side door' });
  assert.strictEqual(data.rows[target.index]['Access Code'], '2468');
  assert.strictEqual(data.rows[target.index].Notes, 'Use the side door');
  assert.strictEqual(data.rows[0]['Access Code'], '1111');
}

async function testStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-'));
  const store = createStore(dir);
  const snap = await store.snapshot({ from: '2026-11-16', to: '2026-11-22', today: '2026-11-16' });
  assert.deepStrictEqual(snap.staff.map((person) => person.name), ['Petra', 'Sarah', 'Jill', 'Kylie']);
  const sarah = snap.staff.find((person) => person.name === 'Sarah');
  const jill = snap.staff.find((person) => person.name === 'Jill');
  const created = await store.createJobs({
    property: { id: '85', clientId: '#85', name: 'Tracy', address: 'Siesta' },
    staffId: sarah.id,
    date: '2026-11-16',
    startTime: '10:00',
    durationMinutes: 120,
    recurrence: 'weekly',
    weeksAhead: 4,
    visitNote: 'Oven',
    alertDate: '2026-11-16',
    alertTime: '08:00'
  });
  assert.strictEqual(created.count, 4);
  const early = await store.createJobs({
    property: { id: '85', clientId: '#85', name: 'Tracy', address: 'Siesta' },
    staffId: sarah.id,
    date: '2026-11-15',
    startTime: '09:30',
    durationMinutes: 120,
    recurrence: 'once',
    weeksAhead: 1
  });
  assert.strictEqual(early.count, 1);
  const morning = await store.snapshot({ from: '2026-11-15', to: '2026-11-15', today: '2026-11-16' });
  assert.strictEqual(morning.jobs[0].startTime, '09:30');
  await assert.rejects(() => store.createJobs({
    property: { id: '85', clientId: '#85', name: 'Tracy', address: 'Siesta' },
    staffId: sarah.id,
    date: '2026-11-19',
    startTime: '25:00',
    durationMinutes: 120,
    recurrence: 'once',
    weeksAhead: 1
  }), /start time/);
  await store.createJobs({
    property: { id: '85', clientId: '#85', name: 'Tracy', address: 'Siesta' },
    staffId: sarah.id,
    date: '2026-11-17',
    startTime: '10:00',
    durationMinutes: 360,
    deepClean: true,
    recurrence: 'once',
    weeksAhead: 1
  });
  const week = await store.snapshot({ from: '2026-11-16', to: '2026-12-31', today: '2026-11-16' });
  assert.strictEqual(week.jobs[0].alertDate, '2026-11-16');
  assert.strictEqual(week.jobs[0].alertTime, '08:00');
  assert.strictEqual(week.jobs[0].deepClean, false);
  const deep = week.jobs.find((job) => job.date === '2026-11-17');
  assert.strictEqual(deep.deepClean, true);
  assert.strictEqual(deep.durationMinutes, 360);
  const nextWeekly = week.jobs.find((job) => job.date === '2026-11-23');
  assert.strictEqual(nextWeekly.alertDate, '2026-11-23');
  assert.strictEqual(nextWeekly.alertTime, '08:00');
  const first = week.jobs[0];
  const acked = await store.setStatus(first.id, 'acknowledged', sarah.id);
  assert.strictEqual(acked.count, 4);
  const seriesSnap = await store.snapshot({ from: '2026-11-16', to: '2026-12-31', today: '2026-11-16' });
  const seriesJobs = seriesSnap.jobs.filter((job) => job.seriesId && job.seriesId === first.seriesId);
  assert.strictEqual(seriesJobs.length, 4);
  assert.ok(seriesJobs.every((job) => job.status === 'acknowledged'));
  assert.strictEqual(seriesSnap.jobs.find((job) => job.date === '2026-11-17').status, 'scheduled');
  const swappedVisit = seriesJobs.find((job) => job.date === '2026-11-23');
  await store.updateJob(swappedVisit.id, { staffId: jill.id });
  const swapped = await store.snapshot({ from: '2026-11-23', to: '2026-11-23', today: '2026-11-16' });
  assert.strictEqual(swapped.jobs[0].staffId, jill.id);
  assert.strictEqual(swapped.jobs[0].status, 'scheduled');
  assert.strictEqual(swapped.jobs[0].acknowledgedAt, null);
  await store.setStatus(swapped.jobs[0].id, 'acknowledged', jill.id);
  const jillVisit = await store.snapshot({ from: '2026-11-23', to: '2026-11-23', today: '2026-11-16' });
  assert.strictEqual(jillVisit.jobs[0].status, 'acknowledged');
  const sarahLater = await store.snapshot({ from: '2026-11-30', to: '2026-11-30', today: '2026-11-16' });
  assert.strictEqual(sarahLater.jobs[0].staffId, sarah.id);
  assert.strictEqual(sarahLater.jobs[0].status, 'acknowledged');
  await assert.rejects(() => store.setStatus(first.id, 'acknowledged', 'jill'), /Clean not found/);
  const after = await store.snapshot({ from: '2026-11-16', to: '2026-11-16', today: '2026-11-16' });
  assert.strictEqual(after.jobs[0].status, 'acknowledged');
  const cleared = await store.unacknowledge(first.id, sarah.id);
  assert.strictEqual(cleared.status, 'scheduled');
  assert.strictEqual(cleared.acknowledgedAt, null);
  await assert.rejects(() => store.unacknowledge(first.id, sarah.id), /not acknowledged/);
  await store.setStatus(first.id, 'acknowledged', sarah.id);
  await store.setStatus(first.id, 'completed', sarah.id);
  const done = await store.snapshot({ from: '2026-11-16', to: '2026-11-16', today: '2026-11-16' });
  assert.strictEqual(done.jobs[0].status, 'completed');
  assert.ok(done.jobs[0].acknowledgedAt);
  const removed = await store.deleteJobs(nextWeekly.id, 'future');
  assert.strictEqual(removed.removed, 3);
  const left = await store.snapshot({ from: '2026-11-16', to: '2026-12-31', today: '2026-11-16' });
  assert.strictEqual(left.jobs.length, 2);
  assert.ok(left.jobs.some((job) => job.deepClean && job.date === '2026-11-17'));
  await store.createJobs({
    property: { id: '85', clientId: '#85', name: 'Tracy', address: 'Siesta' },
    staffIds: [sarah.id, jill.id],
    date: '2026-11-18',
    startTime: '11:00',
    durationMinutes: 120,
    recurrence: 'once',
    weeksAhead: 1
  });
  const paired = await store.snapshot({ from: '2026-11-18', to: '2026-11-18', today: '2026-11-16' });
  const shared = paired.jobs.find((job) => job.startTime === '11:00');
  assert.deepStrictEqual(shared.staffIds, [sarah.id, jill.id]);
  const bySarah = await store.setStatus(shared.id, 'acknowledged', sarah.id);
  assert.strictEqual(bySarah.status, 'acknowledged');
  await assert.rejects(() => store.setStatus(shared.id, 'completed', 'kylie'), /Clean not found/);
  await assert.rejects(() => store.createJobs({
    property: { id: '85', clientId: '#85', name: 'Tracy', address: 'Siesta' },
    staffId: sarah.id,
    date: '2026-11-18',
    startTime: '11:00',
    durationMinutes: 120,
    recurrence: 'once',
    weeksAhead: 1
  }), /already booked/i);
  const held = await store.snapshot({ from: '2026-11-18', to: '2026-11-18', today: '2026-11-16' });
  assert.strictEqual(held.jobs.filter((job) => job.startTime === '11:00').length, 1);
  const forced = await store.createJobs({
    property: { id: '85', clientId: '#85', name: 'Tracy', address: 'Siesta' },
    staffId: sarah.id,
    date: '2026-11-18',
    startTime: '11:00',
    durationMinutes: 120,
    recurrence: 'once',
    weeksAhead: 1,
    allowClash: true
  });
  assert.strictEqual(forced.count, 1);
  fs.rmSync(dir, { recursive: true, force: true });
}

async function testPetraAndAlerts() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-petra-'));
  fs.writeFileSync(path.join(dir, 'tasks.json'), JSON.stringify({
    version: 1,
    staff: [{ id: 'sarah', name: 'Sarah', token: 'a'.repeat(32), color: '#0f6e56', active: true }],
    jobs: [],
    blocks: []
  }));
  const store = createStore(dir);
  const snap = await store.snapshot({ from: '2026-11-15', to: '2026-11-21', today: '2026-11-16' });
  const petra = snap.staff.find((person) => person.name === 'Petra');
  assert.ok(petra && petra.active);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8'));
  assert.ok(saved.staff.some((person) => person.name === 'Petra'));
  const created = await store.createJobs({
    property: { id: '85', clientId: '#85', name: 'Tracy', address: 'Siesta' },
    staffId: petra.id,
    date: '2026-11-16',
    startTime: '10:00',
    durationMinutes: 120,
    recurrence: 'weekly',
    weeksAhead: 2,
    alertDate: '2026-11-15',
    alertTime: '18:00'
  });
  assert.strictEqual(created.count, 2);
  const week = await store.snapshot({ from: '2026-11-15', to: '2026-11-30', today: '2026-11-16' });
  assert.strictEqual(week.jobs[0].staffId, petra.id);
  assert.strictEqual(week.jobs[0].alertDate, '2026-11-15');
  assert.strictEqual(week.jobs[1].alertDate, '2026-11-22');
  await store.updateJob(week.jobs[0].id, { alertDate: '', alertTime: '', applyTo: 'one' });
  const cleared = await store.snapshot({ from: '2026-11-15', to: '2026-11-30', today: '2026-11-16' });
  assert.strictEqual(cleared.jobs[0].alertDate, '');
  assert.strictEqual(cleared.jobs[1].alertDate, '2026-11-22');
  const sarah = snap.staff.find((person) => person.name === 'Sarah');
  await store.updateJob(cleared.jobs[0].id, { staffIds: [petra.id, sarah.id] });
  const shared = await store.snapshot({ from: '2026-11-16', to: '2026-11-16', today: '2026-11-16' });
  assert.deepStrictEqual(shared.jobs[0].staffIds, [petra.id, sarah.id]);
  await store.updateJob(shared.jobs[0].id, { status: 'completed' });
  const done = await store.snapshot({ from: '2026-11-16', to: '2026-11-16', today: '2026-11-16' });
  assert.strictEqual(done.jobs[0].status, 'completed');
  assert.ok(done.jobs[0].acknowledgedAt);
  await store.updateJob(done.jobs[0].id, { status: 'acknowledged' });
  const reopened = await store.snapshot({ from: '2026-11-15', to: '2026-11-30', today: '2026-11-16' });
  assert.strictEqual(reopened.jobs[0].status, 'acknowledged');
  assert.strictEqual(reopened.jobs[0].completedAt, null);
  assert.strictEqual(reopened.jobs[1].status, 'scheduled');
  fs.rmSync(dir, { recursive: true, force: true });
}

async function testCustomers() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-customers-'));
  const store = createStore(dir);
  const first = await store.seedCustomers([{ id: '85', name: 'Tracy', address: 'Siesta', doorCode: '1111' }]);
  assert.strictEqual(first.seeded, true);
  assert.strictEqual(first.count, 1);
  const second = await store.seedCustomers([{ id: 'x', name: 'Other', address: 'Nope' }]);
  assert.strictEqual(second.seeded, false);
  assert.strictEqual(second.count, 2);
  const added = await store.addCustomer({ name: 'Beach House', address: '10 Gulf Dr' });
  const updated = await store.updateCustomer(added.id, { address: '12 Gulf Dr' });
  assert.strictEqual(updated.name, 'Beach House');
  assert.strictEqual(updated.address, '12 Gulf Dr');
  await store.deleteCustomer(added.id);
  const list = await store.listCustomers();
  assert.deepStrictEqual(list.map((item) => item.name), ['Personal', 'Tracy']);
  const filled = await store.backfillPropertyNames([{ id: '85', clientId: '#85', name: 'Tracy' }]);
  assert.strictEqual(filled.updated, 1);
  const labeled = (await store.listCustomers()).find((item) => item.id === '85');
  assert.strictEqual(labeled.propertyName, '#85');
  assert.strictEqual(labeled.name, 'Tracy');
  await store.updateCustomer('85', { name: 'Siesta House' });
  const renamedOwner = (await store.listCustomers()).find((item) => item.id === '85');
  assert.strictEqual(renamedOwner.name, 'Siesta House');
  assert.strictEqual(renamedOwner.propertyName, '#85');
  const again = await store.backfillPropertyNames([{ id: '85', clientId: '#85', name: 'Tracy' }]);
  assert.strictEqual(again.updated, 0);
  fs.rmSync(dir, { recursive: true, force: true });
}

async function testStaffProfile() {
  const previousPass = process.env.ELITE_TASKS_PASSWORD;
  const previousDir = process.env.ELITE_TASKS_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-profile-'));
  process.env.ELITE_TASKS_PASSWORD = 'test-pass';
  process.env.ELITE_TASKS_DATA_DIR = dir;
  const app = express();
  app.use(express.json());
  registerEliteTasksRoutes(app, {
    readClientFull: () => ({ columns: ['Client ID', 'Name', 'Address'], rows: [{ 'Client ID': '#85', Name: 'Tracy', Address: 'Siesta' }] }),
    writeClientFull: (data) => data
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const headers = { 'Content-Type': 'application/json', 'x-elite-tasks-password': 'test-pass' };
    const auth = { 'x-elite-tasks-password': 'test-pass' };
    const range = 'from=2026-11-01&to=2026-12-31&today=2026-11-18';
    const load = async () => (await fetch(`${base}/api/elite-tasks/week?${range}`, { headers })).json();
    const week = await load();
    const sarah = week.staff.find((person) => person.name === 'Sarah');
    const jill = week.staff.find((person) => person.name === 'Jill');
    const petra = week.staff.find((person) => person.name === 'Petra');
    assert.ok(AVATARS.includes(sarah.avatar));
    assert.strictEqual(new Set(week.staff.map((person) => person.avatar)).size, week.staff.length);
    assert.strictEqual(sarah.photoId, '');
    assert.strictEqual(petra.role, 'Admin & cleaner');
    assert.strictEqual(sarah.role, 'Cleaner');
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(sarah.startDate));

    const property = week.properties.find((item) => !item.personal);
    const personal = week.properties.find((item) => item.personal);
    const book = (body) => fetch(`${base}/api/elite-tasks/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ propertyId: property.id, startTime: '10:00', durationMinutes: 60, recurrence: 'once', weeksAhead: 1, ...body })
    });
    assert.strictEqual((await book({ staffIds: [sarah.id], date: '2026-11-17' })).status, 201);
    assert.strictEqual((await book({ staffIds: [sarah.id], date: '2026-11-03' })).status, 201);
    assert.strictEqual((await book({ staffIds: [sarah.id], date: '2026-10-20' })).status, 201);
    assert.strictEqual((await book({ staffIds: [petra.id], date: '2026-11-19' })).status, 201);
    assert.strictEqual((await book({ propertyId: personal.id, date: '2026-11-18', startTime: '13:00', endTime: '14:00', description: 'Dentist' })).status, 201);
    const counted = await load();
    const s2 = counted.staff.find((person) => person.id === sarah.id);
    const p2 = counted.staff.find((person) => person.id === petra.id);
    assert.deepStrictEqual([s2.week, s2.month, s2.all], [1, 2, 3]);
    assert.deepStrictEqual([p2.week, p2.month, p2.all], [1, 1, 1]);

    const patched = await fetch(`${base}/api/elite-tasks/staff/${sarah.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ phone: '(941) 555-0199', startDate: '2025-03-01', avatar: 'robot' })
    });
    assert.strictEqual(patched.status, 200);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}`, { method: 'PATCH', headers, body: JSON.stringify({ avatar: 'dragon' }) })).status, 400);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}`, { method: 'PATCH', headers, body: JSON.stringify({ startDate: 'soon' }) })).status, 400);

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const form = () => {
      const body = new FormData();
      body.append('photo', new Blob([png], { type: 'image/png' }), 'me.png');
      return body;
    };
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`, { method: 'POST', body: form() })).status, 401);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`, { method: 'POST', headers: { 'x-elite-tasks-token': sarah.token }, body: form() })).status, 401);
    const badForm = new FormData();
    badForm.append('photo', new Blob(['<svg/>'], { type: 'image/svg+xml' }), 'x.svg');
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`, { method: 'POST', headers: auth, body: badForm })).status, 400);
    const uploaded = await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`, { method: 'POST', headers: auth, body: form() });
    assert.strictEqual(uploaded.status, 201);
    const { photoId } = await uploaded.json();
    assert.ok(/^[a-f0-9]{16}$/.test(photoId));
    assert.ok(fs.existsSync(path.join(dir, 'photos', 'staff', sarah.id, `${photoId}.png`)));

    const asManager = await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`, { headers: auth });
    assert.strictEqual(asManager.status, 200);
    assert.strictEqual(asManager.headers.get('content-type'), 'image/png');
    assert.strictEqual(asManager.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`, { headers: { 'x-elite-tasks-token': sarah.token } })).status, 200);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`, { headers: { 'x-elite-tasks-token': jill.token } })).status, 401);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`)).status, 401);

    const after = (await load()).staff.find((person) => person.id === sarah.id);
    assert.strictEqual(after.phone, '(941) 555-0199');
    assert.strictEqual(after.startDate, '2025-03-01');
    assert.strictEqual(after.avatar, 'robot');
    assert.strictEqual(after.photoId, photoId);

    const meRes = await fetch(`${base}/api/elite-tasks/me?${range}`, { headers: { 'x-elite-tasks-token': sarah.token } });
    const me = await meRes.json();
    const meText = JSON.stringify(me);
    assert.strictEqual(me.staff.avatar, 'robot');
    assert.strictEqual(me.staff.photoId, photoId);
    assert.strictEqual(me.staff.phone, undefined);
    assert.strictEqual(me.staff.email, undefined);
    assert.strictEqual(me.staff.startDate, undefined);
    assert.ok(!meText.includes('555-0199'));
    const job = me.jobs[0];
    const jobText = JSON.stringify(await (await fetch(`${base}/api/elite-tasks/jobs/${job.id}`, { headers: { 'x-elite-tasks-token': sarah.token } })).json());
    assert.ok(!jobText.includes('555-0199'));

    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}`, { method: 'PATCH', headers, body: JSON.stringify({ avatar: 'owl' }) })).status, 200);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${sarah.id}/photo`, { headers: auth })).status, 404);
    assert.ok(!fs.existsSync(path.join(dir, 'photos', 'staff', sarah.id, `${photoId}.png`)));

    const again = await fetch(`${base}/api/elite-tasks/staff/${jill.id}/photo`, { method: 'POST', headers: auth, body: form() });
    assert.strictEqual(again.status, 201);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${jill.id}/photo`, { method: 'DELETE', headers: auth })).status, 200);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${jill.id}/photo`, { headers: auth })).status, 404);
    await fetch(`${base}/api/elite-tasks/staff/${jill.id}/photo`, { method: 'POST', headers: auth, body: form() });
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/staff/${jill.id}?today=2026-11-18`, { method: 'DELETE', headers })).status, 200);
    assert.ok(!fs.existsSync(path.join(dir, 'photos', 'staff', jill.id)));
  } finally {
    server.close();
    if (previousPass == null) delete process.env.ELITE_TASKS_PASSWORD;
    else process.env.ELITE_TASKS_PASSWORD = previousPass;
    if (previousDir == null) delete process.env.ELITE_TASKS_DATA_DIR;
    else process.env.ELITE_TASKS_DATA_DIR = previousDir;
  }
}

async function testOwners() {
  const previousPass = process.env.ELITE_TASKS_PASSWORD;
  const previousDir = process.env.ELITE_TASKS_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-owners-'));
  process.env.ELITE_TASKS_PASSWORD = 'test-pass';
  process.env.ELITE_TASKS_DATA_DIR = dir;
  const app = express();
  app.use(express.json());
  registerEliteTasksRoutes(app, {
    readClientFull: () => ({ columns: ['Client ID', 'Name', 'Address', 'Access Code'], rows: [{ 'Client ID': '#85', Name: 'Tracy', Address: 'Siesta', 'Access Code': '9911' }] }),
    writeClientFull: (data) => data
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const headers = { 'Content-Type': 'application/json', 'x-elite-tasks-password': 'test-pass' };
    const today = businessToday();
    const range = `from=${addDays(today, -30)}&to=${addDays(today, 30)}&today=${today}`;
    const load = async () => (await fetch(`${base}/api/elite-tasks/week?${range}`, { headers })).json();
    const call = (method, url, body, extra = headers) => fetch(`${base}${url}`, { method, headers: extra, body: body ? JSON.stringify(body) : undefined });

    assert.strictEqual((await call('POST', '/api/elite-tasks/owners', { name: 'Linda' }, { 'Content-Type': 'application/json' })).status, 401);
    const created = await call('POST', '/api/elite-tasks/owners', { name: 'Linda Carter', email: 'linda@example.com', phone: '941-555-0182' });
    assert.strictEqual(created.status, 201);
    assert.strictEqual((await call('POST', '/api/elite-tasks/owners', { name: 'linda carter' })).status, 400);
    assert.strictEqual((await call('POST', '/api/elite-tasks/owners', { name: 'Robert Hayes' })).status, 201);
    let week = await load();
    const linda = week.owners.find((owner) => owner.name === 'Linda Carter');
    const robert = week.owners.find((owner) => owner.name === 'Robert Hayes');
    assert.ok(/^[a-f0-9]{32}$/.test(linda.token));
    assert.notStrictEqual(linda.token, robert.token);
    assert.ok(AVATARS.includes(linda.avatar));
    assert.notStrictEqual(linda.avatar, robert.avatar);
    assert.strictEqual(linda.email, 'linda@example.com');

    const sarah = week.staff.find((person) => person.name === 'Sarah');
    const props = week.properties.filter((item) => !item.personal);
    const [mine, alsoMine, theirs, nobody] = props;
    const personal = week.properties.find((item) => item.personal);
    await call('PUT', `/api/elite-tasks/properties/${mine.id}`, { ...mine, ownerId: linda.id, price: 140 });
    await call('PUT', `/api/elite-tasks/properties/${alsoMine.id}`, { ...alsoMine, ownerId: linda.id });
    await call('PUT', `/api/elite-tasks/properties/${theirs.id}`, { ...theirs, ownerId: robert.id });
    assert.strictEqual((await call('PUT', `/api/elite-tasks/properties/${nobody.id}`, { ...nobody, ownerId: 'o_000000000000' })).status, 400);
    week = await load();
    assert.strictEqual(week.properties.find((item) => item.id === mine.id).ownerId, linda.id);
    assert.strictEqual(week.properties.find((item) => item.id === theirs.id).ownerId, robert.id);
    assert.strictEqual(week.properties.find((item) => item.id === nobody.id).ownerId, '');
    assert.deepStrictEqual(week.owners.find((owner) => owner.id === linda.id).properties.sort(), [mine.id, alsoMine.id].sort());

    const book = (body) => call('POST', '/api/elite-tasks/jobs', { startTime: '09:00', durationMinutes: 60, recurrence: 'once', weeksAhead: 1, allowClash: true, ...body });
    assert.strictEqual((await book({ propertyId: mine.id, staffIds: [sarah.id], date: addDays(today, 2) })).status, 201);
    assert.strictEqual((await book({ propertyId: theirs.id, staffIds: [sarah.id], date: addDays(today, 2), startTime: '13:00' })).status, 201);
    assert.strictEqual((await book({ propertyId: mine.id, staffIds: [sarah.id], date: addDays(today, -3) })).status, 201);
    assert.strictEqual((await book({ propertyId: mine.id, staffIds: [sarah.id], date: addDays(today, 3), startTime: '15:00' })).status, 201);
    assert.strictEqual((await book({ propertyId: personal.id, staffIds: [sarah.id], date: addDays(today, 2), startTime: '18:00', endTime: '19:00', description: 'Dentist' })).status, 201);

    const ownerHeaders = (token) => ({ 'Content-Type': 'application/json', 'x-elite-owner-token': token });
    const lindaH = ownerHeaders(linda.token);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/owner?${range}`)).status, 401);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/owner?${range}`, { headers: ownerHeaders('f'.repeat(32)) })).status, 401);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/owner?${range}`, { headers: { 'x-elite-tasks-token': sarah.token } })).status, 401);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/week?${range}`, { headers: lindaH })).status, 401);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/report?today=${today}`, { headers: lindaH })).status, 401);
    assert.strictEqual((await fetch(`${base}/Elite-TaskMgmt/o/${linda.token}`)).status, 200);
    assert.strictEqual((await fetch(`${base}/Elite-TaskMgmt/o/nope`)).status, 404);

    const ownerLoad = async (headersFor = lindaH) => fetch(`${base}/api/elite-tasks/owner?${range}`, { headers: headersFor });
    let response = await ownerLoad();
    assert.strictEqual(response.status, 200);
    let raw = await response.text();
    let portal = JSON.parse(raw);
    assert.strictEqual(portal.role, 'owner');
    assert.strictEqual(portal.today, today);
    assert.deepStrictEqual(portal.properties.map((item) => item.id).sort(), [mine.id, alsoMine.id].sort());
    assert.strictEqual(portal.jobs.length, 3);
    assert.ok(portal.jobs.every((job) => job.propertyId === mine.id));
    for (const secret of ['Sarah', sarah.token, sarah.id, 'Robert', robert.token, theirs.id, 'Dentist', 'price', 'payment', 'accessCode', 'notes', 'staff', 'linda@example.com', '555-0182', linda.token]) {
      assert.ok(!raw.includes(secret), `owner view leaked ${secret}`);
    }
    const pastStaffJob = portal.jobs.find((job) => job.date < today);
    const futureStaffJob = portal.jobs.find((job) => job.date === addDays(today, 2));
    assert.strictEqual(pastStaffJob.canRemove, false);
    assert.strictEqual(futureStaffJob.canRemove, true);
    assert.strictEqual(futureStaffJob.assigned, true);
    assert.strictEqual(futureStaffJob.bookedByYou, false);

    const ownerBook = (body, h = lindaH) => call('POST', '/api/elite-tasks/owner/jobs', { startTime: '11:00', ...body }, h);
    assert.strictEqual((await ownerBook({ propertyId: theirs.id, date: addDays(today, 4) })).status, 404);
    assert.strictEqual((await ownerBook({ propertyId: nobody.id, date: addDays(today, 4) })).status, 404);
    assert.strictEqual((await ownerBook({ propertyId: personal.id, date: addDays(today, 4) })).status, 404);
    assert.strictEqual((await ownerBook({ propertyId: mine.id, date: addDays(today, -1) })).status, 400);
    assert.strictEqual((await ownerBook({ propertyId: mine.id, date: addDays(today, 4), startTime: '' })).status, 400);
    assert.strictEqual((await ownerBook({ propertyId: mine.id, date: addDays(today, 4) }, { 'Content-Type': 'application/json' })).status, 401);
    assert.strictEqual((await ownerBook({ propertyId: mine.id, date: addDays(today, 4) }, headers)).status, 401);
    const booked = await ownerBook({ propertyId: alsoMine.id, date: addDays(today, 4), staffIds: [sarah.id], recurrence: 'weekly' });
    assert.strictEqual(booked.status, 201);
    assert.strictEqual((await ownerBook({ propertyId: mine.id, date: today })).status, 201);

    week = await load();
    const ownerJob = week.jobs.find((job) => job.propertyId === alsoMine.id);
    assert.ok(ownerJob);
    assert.strictEqual(week.jobs.filter((job) => job.propertyId === alsoMine.id).length, 1);
    assert.deepStrictEqual(ownerJob.staffIds, []);
    assert.strictEqual(ownerJob.status, 'scheduled');
    assert.strictEqual(ownerJob.bookedByOwner, 'Linda Carter');
    assert.strictEqual(ownerJob.lengthPending, true);
    assert.strictEqual(ownerJob.durationMinutes, 120);
    assert.strictEqual(week.properties.find((item) => item.id === alsoMine.id).bookedTotal, 1);
    const sarahMe = await (await fetch(`${base}/api/elite-tasks/me?${range}`, { headers: { 'x-elite-tasks-token': sarah.token } })).json();
    assert.ok(!sarahMe.jobs.some((job) => job.id === ownerJob.id));
    assert.ok(!JSON.stringify(sarahMe).includes('Linda'));

    portal = await (await ownerLoad()).json();
    const mineBooked = portal.jobs.find((job) => job.id === ownerJob.id);
    assert.strictEqual(mineBooked.assigned, false);
    assert.strictEqual(mineBooked.bookedByYou, true);
    const robertPortal = await (await ownerLoad(ownerHeaders(robert.token))).json();
    assert.ok(!robertPortal.jobs.some((job) => job.id === ownerJob.id));
    assert.ok(robertPortal.jobs.every((job) => job.propertyId === theirs.id));

    const assigned = await call('PATCH', `/api/elite-tasks/jobs/${ownerJob.id}`, { staffIds: [sarah.id] });
    assert.strictEqual(assigned.status, 200);
    portal = await (await ownerLoad()).json();
    assert.strictEqual(portal.jobs.find((job) => job.id === ownerJob.id).assigned, true);
    assert.strictEqual(portal.jobs.find((job) => job.id === ownerJob.id).lengthPending, true);
    assert.strictEqual((await load()).jobs.find((job) => job.id === ownerJob.id).lengthPending, true);
    assert.strictEqual((await call('PATCH', `/api/elite-tasks/jobs/${ownerJob.id}`, { durationMinutes: 180, allowClash: true })).status, 200);
    const lengthSet = (await load()).jobs.find((job) => job.id === ownerJob.id);
    assert.strictEqual(lengthSet.lengthPending, false);
    assert.strictEqual(lengthSet.durationMinutes, 180);
    assert.strictEqual((await (await ownerLoad()).json()).jobs.find((job) => job.id === ownerJob.id).lengthPending, false);
    assert.ok(!JSON.stringify(portal).includes('Sarah'));

    const theirJob = robertPortal.jobs[0];
    const removeJob = (id, h = lindaH) => call('DELETE', `/api/elite-tasks/owner/jobs/${id}`, null, h);
    assert.strictEqual((await removeJob(theirJob.id)).status, 404);
    assert.strictEqual((await removeJob(pastStaffJob.id)).status, 400);
    const personalJob = (await load()).jobs.find((job) => job.personal);
    assert.strictEqual((await removeJob(personalJob.id)).status, 404);
    const completedTarget = portal.jobs.find((job) => job.date === addDays(today, 3));
    assert.strictEqual((await call('PATCH', `/api/elite-tasks/jobs/${completedTarget.id}`, { status: 'completed' })).status, 200);
    assert.strictEqual((await removeJob(completedTarget.id)).status, 400);
    assert.strictEqual((await removeJob(ownerJob.id, headers)).status, 401);
    assert.strictEqual((await removeJob(futureStaffJob.id)).status, 200);
    assert.strictEqual((await removeJob(futureStaffJob.id)).status, 404);
    assert.ok(!(await load()).jobs.some((job) => job.id === futureStaffJob.id));
    assert.ok((await load()).jobs.some((job) => job.id === theirJob.id));

    const store = createStore(dir);
    const { job: old } = await store.createOwnerJob(linda.id, { propertyId: alsoMine.id, date: addDays(today, -5), startTime: '09:00', durationMinutes: 60 }, addDays(today, -6));
    await assert.rejects(() => store.deleteOwnerJob(linda.id, old.id, today), (err) => err.status === 400);
    await assert.rejects(() => store.deleteOwnerJob(robert.id, old.id, today), (err) => err.status === 404);
    const report = await (await fetch(`${base}/api/elite-tasks/report?today=${today}`, { headers })).json();
    assert.ok(report.ok);
    assert.ok(report.totalCleans >= 4);
    const queue = await fetch(`${base}/api/elite-tasks/invoices?today=${today}`, { headers });
    assert.strictEqual(queue.status, 200);

    assert.strictEqual((await call('PATCH', `/api/elite-tasks/owners/${linda.id}`, { phone: '941 555 0100', avatar: 'owl' })).status, 200);
    const rotated = await call('PATCH', `/api/elite-tasks/owners/${linda.id}`, { rotateToken: true });
    assert.strictEqual(rotated.status, 200);
    week = await load();
    const lindaNow = week.owners.find((owner) => owner.id === linda.id);
    assert.strictEqual(lindaNow.avatar, 'owl');
    assert.strictEqual(lindaNow.phone.replace(/\D/g, ''), '9415550100');
    assert.notStrictEqual(lindaNow.token, linda.token);
    assert.strictEqual((await ownerLoad()).status, 401);
    assert.strictEqual((await ownerLoad(ownerHeaders(lindaNow.token))).status, 200);

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const form = () => {
      const body = new FormData();
      body.append('photo', new Blob([png], { type: 'image/png' }), 'me.png');
      return body;
    };
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/owners/${linda.id}/photo`, { method: 'POST', headers: { 'x-elite-owner-token': lindaNow.token }, body: form() })).status, 401);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/owners/${linda.id}/photo`, { method: 'POST', headers: { 'x-elite-tasks-password': 'test-pass' }, body: form() })).status, 201);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/owners/${linda.id}/photo`, { headers: { 'x-elite-owner-token': lindaNow.token } })).status, 200);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/owners/${linda.id}/photo`, { headers: { 'x-elite-owner-token': robert.token } })).status, 401);
    assert.ok(fs.existsSync(path.join(dir, 'photos', 'owners', linda.id)));

    const removed = await call('DELETE', `/api/elite-tasks/owners/${linda.id}`);
    assert.strictEqual(removed.status, 200);
    const removedBody = await removed.json();
    assert.strictEqual(removedBody.propertiesReleased, 2);
    assert.ok(!fs.existsSync(path.join(dir, 'photos', 'owners', linda.id)));
    assert.strictEqual((await ownerLoad(ownerHeaders(lindaNow.token))).status, 401);
    week = await load();
    assert.ok(!week.owners.some((owner) => owner.id === linda.id));
    assert.strictEqual(week.properties.find((item) => item.id === mine.id).ownerId, '');
    assert.ok(week.jobs.some((job) => job.id === ownerJob.id));
    assert.strictEqual((await call('DELETE', `/api/elite-tasks/owners/${linda.id}`)).status, 404);
    assert.strictEqual((await ownerLoad(ownerHeaders(robert.token))).status, 200);
  } finally {
    server.close();
    if (previousPass == null) delete process.env.ELITE_TASKS_PASSWORD;
    else process.env.ELITE_TASKS_PASSWORD = previousPass;
    if (previousDir == null) delete process.env.ELITE_TASKS_DATA_DIR;
    else process.env.ELITE_TASKS_DATA_DIR = previousDir;
  }
}

async function testCheckIns() {
  const previousPass = process.env.ELITE_TASKS_PASSWORD;
  const previousDir = process.env.ELITE_TASKS_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-checkins-'));
  process.env.ELITE_TASKS_PASSWORD = 'test-pass';
  process.env.ELITE_TASKS_DATA_DIR = dir;
  const app = express();
  app.use(express.json());
  registerEliteTasksRoutes(app, {
    readClientFull: () => ({ columns: ['Client ID', 'Name', 'Address'], rows: [{ 'Client ID': '#85', Name: 'Tracy', Address: 'Siesta' }] }),
    writeClientFull: (data) => data
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const headers = { 'Content-Type': 'application/json', 'x-elite-tasks-password': 'test-pass' };
    const today = businessToday();
    const range = `from=${addDays(today, -7)}&to=${addDays(today, 30)}&today=${today}`;
    const call = (method, url, body, extra = headers) => fetch(`${base}${url}`, { method, headers: extra, body: body ? JSON.stringify(body) : undefined });
    const load = async () => (await fetch(`${base}/api/elite-tasks/week?${range}`, { headers })).json();
    await call('POST', '/api/elite-tasks/owners', { name: 'Linda' });
    await call('POST', '/api/elite-tasks/owners', { name: 'Robert' });
    let week = await load();
    const linda = week.owners.find((owner) => owner.name === 'Linda');
    const robert = week.owners.find((owner) => owner.name === 'Robert');
    const sarah = week.staff.find((person) => person.name === 'Sarah');
    const [mine, theirs] = week.properties.filter((item) => !item.personal);
    await call('PUT', `/api/elite-tasks/properties/${mine.id}`, { ...mine, ownerId: linda.id });
    await call('PUT', `/api/elite-tasks/properties/${theirs.id}`, { ...theirs, ownerId: robert.id });
    const LH = { 'Content-Type': 'application/json', 'x-elite-owner-token': linda.token };
    const RH = { 'Content-Type': 'application/json', 'x-elite-owner-token': robert.token };
    const ownerView = async (h = LH) => (await fetch(`${base}/api/elite-tasks/owner?${range}`, { headers: h })).json();
    const checkIn = (body, h = LH) => call('POST', '/api/elite-tasks/owner/checkins', body, h);
    const book = async (date, startTime = '10:00') => {
      const res = await call('POST', '/api/elite-tasks/owner/jobs', { propertyId: mine.id, date, startTime }, LH);
      assert.strictEqual(res.status, 201);
      return (await load()).jobs.find((job) => job.propertyId === mine.id && job.date === date && job.startTime === startTime);
    };

    // No earlier check-out: refused with a clear message.
    const early = await checkIn({ propertyId: mine.id, date: addDays(today, 3), time: '16:00' });
    assert.strictEqual(early.status, 400);
    assert.ok((await early.json()).error.includes('CHECK OUT'));

    const first = await book(addDays(today, 2));
    const before = await load();
    const bookedBefore = before.properties.find((item) => item.id === mine.id).bookedTotal;
    const reportBefore = (await (await fetch(`${base}/api/elite-tasks/report?today=${today}`, { headers })).json()).totalCleans;

    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, 4), time: '16:00' }, { 'Content-Type': 'application/json' })).status, 401);
    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, 4), time: '16:00' }, headers)).status, 401);
    assert.strictEqual((await checkIn({ propertyId: theirs.id, date: addDays(today, 4) })).status, 404);
    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, -1) })).status, 400);
    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, 4), time: '25:00' })).status, 400);
    // Same day, but a check-in time before the clean starts has no clean before it.
    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, 2), time: '09:00' })).status, 400);
    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, 4), time: '16:00' })).status, 201);
    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, 4), time: '18:00' })).status, 400);
    // A second check-in for the same clean is refused.
    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, 5) })).status, 400);

    week = await load();
    const shown = week.jobs.find((job) => job.id === first.id);
    assert.deepStrictEqual(shown.nextCheckIn, { date: addDays(today, 4), time: '16:00' });
    assert.strictEqual(week.jobs.filter((job) => job.propertyId === mine.id).length, 1);
    assert.strictEqual(week.properties.find((item) => item.id === mine.id).bookedTotal, bookedBefore);
    assert.strictEqual((await (await fetch(`${base}/api/elite-tasks/report?today=${today}`, { headers })).json()).totalCleans, reportBefore);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/invoices?today=${today}`, { headers })).status, 200);

    let portal = await ownerView();
    assert.strictEqual(portal.checkIns.length, 1);
    assert.strictEqual(portal.checkIns[0].cleanId, first.id);
    assert.strictEqual(portal.checkIns[0].canRemove, true);
    assert.deepStrictEqual(portal.jobs.find((job) => job.id === first.id).nextCheckIn, { date: addDays(today, 4), time: '16:00' });
    assert.strictEqual((await ownerView(RH)).checkIns.length, 0);
    assert.ok(!JSON.stringify(await ownerView(RH)).includes(portal.checkIns[0].id));

    // The cleaner sees it once assigned.
    assert.strictEqual((await call('PATCH', `/api/elite-tasks/jobs/${first.id}`, { staffIds: [sarah.id], allowClash: true })).status, 200);
    const me = await (await fetch(`${base}/api/elite-tasks/me?${range}`, { headers: { 'x-elite-tasks-token': sarah.token } })).json();
    assert.deepStrictEqual(me.jobs.find((job) => job.id === first.id).nextCheckIn, { date: addDays(today, 4), time: '16:00' });
    const one = await (await fetch(`${base}/api/elite-tasks/jobs/${first.id}`, { headers })).json();
    assert.deepStrictEqual(one.job.nextCheckIn, { date: addDays(today, 4), time: '16:00' });

    // A check-in added before a later check-out goes with the earlier clean.
    const second = await book(addDays(today, 6));
    assert.strictEqual((await checkIn({ propertyId: mine.id, date: addDays(today, 8) })).status, 201);
    week = await load();
    assert.strictEqual(week.jobs.find((job) => job.id === first.id).nextCheckIn.date, addDays(today, 4));
    assert.deepStrictEqual(week.jobs.find((job) => job.id === second.id).nextCheckIn, { date: addDays(today, 8), time: '' });

    // Removing the first clean leaves its check-in stored but unattached, since no earlier clean exists.
    assert.strictEqual((await call('DELETE', `/api/elite-tasks/jobs/${first.id}`)).status, 200);
    portal = await ownerView();
    const orphan = portal.checkIns.find((item) => item.date === addDays(today, 4));
    assert.strictEqual(orphan.cleanId, '');
    assert.strictEqual((await load()).jobs.find((job) => job.id === second.id).nextCheckIn.date, addDays(today, 8));

    // Removing a check-in clears it from the clean. Another owner cannot remove it.
    const ci = portal.checkIns.find((item) => item.date === addDays(today, 8));
    assert.strictEqual((await call('DELETE', `/api/elite-tasks/owner/checkins/${ci.id}`, null, RH)).status, 404);
    assert.strictEqual((await call('DELETE', `/api/elite-tasks/owner/checkins/${ci.id}`, null, headers)).status, 401);
    assert.strictEqual((await call('DELETE', `/api/elite-tasks/owner/checkins/${ci.id}`, null, LH)).status, 200);
    assert.strictEqual((await load()).jobs.find((job) => job.id === second.id).nextCheckIn, null);
    assert.strictEqual((await call('DELETE', `/api/elite-tasks/owner/checkins/${ci.id}`, null, LH)).status, 404);

    // Removing the clean from the owner side also leaves its check-in unattached rather than deleting it.
    assert.strictEqual((await call('DELETE', `/api/elite-tasks/owner/jobs/${second.id}`, null, LH)).status, 200);
    portal = await ownerView();
    assert.strictEqual(portal.checkIns.length, 1);
    assert.strictEqual(portal.checkIns[0].cleanId, '');
    assert.strictEqual((await call('DELETE', `/api/elite-tasks/owner/checkins/${portal.checkIns[0].id}`, null, LH)).status, 200);
    assert.strictEqual((await ownerView()).checkIns.length, 0);

    // Past check-ins cannot be removed: create one directly with an older "today".
    const store = createStore(dir);
    const old = await store.createOwnerJob(linda.id, { propertyId: mine.id, date: addDays(today, -5), startTime: '10:00' }, addDays(today, -6));
    const past = await store.addOwnerCheckIn(linda.id, { propertyId: mine.id, date: addDays(today, -3), time: '' }, addDays(today, -4));
    assert.strictEqual(past.cleanId, old.job.id);
    await assert.rejects(() => store.deleteOwnerCheckIn(linda.id, past.checkIn.id, today), (err) => err.status === 400);
    assert.strictEqual((await store.checkInPlan())[old.job.id].date, addDays(today, -3));
    assert.strictEqual((await store.ownerCheckIns(linda.id, { from: addDays(today, -7), to: today }))[0].canRemove, undefined);
  } finally {
    server.close();
    if (previousPass == null) delete process.env.ELITE_TASKS_PASSWORD;
    else process.env.ELITE_TASKS_PASSWORD = previousPass;
    if (previousDir == null) delete process.env.ELITE_TASKS_DATA_DIR;
    else process.env.ELITE_TASKS_DATA_DIR = previousDir;
  }
}

async function testDeleteStaff() {
  const previousPass = process.env.ELITE_TASKS_PASSWORD;
  const previousDir = process.env.ELITE_TASKS_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-delete-'));
  process.env.ELITE_TASKS_PASSWORD = 'test-pass';
  process.env.ELITE_TASKS_DATA_DIR = dir;
  const app = express();
  app.use(express.json());
  registerEliteTasksRoutes(app, {
    readClientFull: () => ({ columns: ['Client ID', 'Name', 'Address'], rows: [{ 'Client ID': '#85', Name: 'Tracy', Address: 'Siesta' }] }),
    writeClientFull: (data) => data
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const headers = { 'Content-Type': 'application/json', 'x-elite-tasks-password': 'test-pass' };
    const range = 'from=2026-11-01&to=2026-12-31&today=2026-11-18';
    const week = await (await fetch(`${base}/api/elite-tasks/week?${range}`, { headers })).json();
    const sarah = week.staff.find((person) => person.name === 'Sarah');
    const jill = week.staff.find((person) => person.name === 'Jill');
    const petra = week.staff.find((person) => person.name === 'Petra');
    const property = week.properties[0];
    const book = (body) => fetch(`${base}/api/elite-tasks/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ propertyId: property.id, startTime: '10:00', durationMinutes: 120, recurrence: 'once', weeksAhead: 1, ...body })
    });
    assert.strictEqual((await book({ staffIds: [sarah.id], date: '2026-11-10' })).status, 201);
    assert.strictEqual((await book({ staffIds: [sarah.id], date: '2026-11-20' })).status, 201);
    assert.strictEqual((await book({ staffIds: [sarah.id, jill.id], date: '2026-11-25', startTime: '13:00' })).status, 201);
    await fetch(`${base}/api/elite-tasks/me/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: JSON.stringify({ startDate: '2026-12-01', endDate: '2026-12-02' })
    });
    const before = await (await fetch(`${base}/api/elite-tasks/week?${range}`, { headers })).json();
    const solo = before.jobs.find((job) => job.date === '2026-11-20');
    const pastJob = before.jobs.find((job) => job.date === '2026-11-10');
    const cleaner = { 'x-elite-tasks-token': sarah.token };
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/me/jobs/${solo.id}/ack`, { method: 'POST', headers: cleaner })).status, 200);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/me/jobs/${pastJob.id}/complete`, { method: 'POST', headers: cleaner })).status, 200);

    const noAuth = await fetch(`${base}/api/elite-tasks/staff/${sarah.id}`, { method: 'DELETE' });
    assert.strictEqual(noAuth.status, 401);
    const petraRes = await fetch(`${base}/api/elite-tasks/staff/${petra.id}`, { method: 'DELETE', headers });
    assert.strictEqual(petraRes.status, 400);

    const res = await fetch(`${base}/api/elite-tasks/staff/${sarah.id}?today=2026-11-18`, { method: 'DELETE', headers });
    const result = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(result.pastKept, 1);
    assert.strictEqual(result.futureUnassigned, 2);
    assert.strictEqual(result.futureNowEmpty, 1);
    assert.strictEqual(result.blocksRemoved, 1);

    const after = await (await fetch(`${base}/api/elite-tasks/week?${range}`, { headers })).json();
    assert.ok(!after.staff.some((person) => person.id === sarah.id));
    assert.strictEqual(after.blocks.length, 0);
    const past = after.jobs.find((job) => job.date === '2026-11-10');
    assert.strictEqual(past.staffName, 'Sarah (removed)');
    assert.strictEqual(past.status, 'completed');
    assert.deepStrictEqual(past.staffIds, []);
    const empty = after.jobs.find((job) => job.date === '2026-11-20');
    assert.deepStrictEqual(empty.staffIds, []);
    assert.strictEqual(empty.staffName, '');
    assert.strictEqual(empty.status, 'scheduled');
    const shared = after.jobs.find((job) => job.date === '2026-11-25');
    assert.deepStrictEqual(shared.staffIds, [jill.id]);
    assert.strictEqual(shared.staffName, 'Jill');

    const me = await fetch(`${base}/api/elite-tasks/me?${range}`, { headers: { 'x-elite-tasks-token': sarah.token } });
    assert.strictEqual(me.status, 401);
    const calendar = await fetch(`${base}/Elite-TaskMgmt/calendar/${sarah.token}.ics`);
    assert.strictEqual(calendar.status, 404);

    const report = await (await fetch(`${base}/api/elite-tasks/report?today=2026-11-18`, { headers })).json();
    const names = Object.values(report.people);
    assert.ok(names.includes('Sarah (removed)'));

    const readded = await fetch(`${base}/api/elite-tasks/staff`, { method: 'POST', headers, body: JSON.stringify({ name: 'Sarah' }) });
    assert.strictEqual(readded.status, 201);
    const again = await (await fetch(`${base}/api/elite-tasks/week?${range}`, { headers })).json();
    assert.strictEqual(again.jobs.find((job) => job.date === '2026-11-10').staffName, 'Sarah (removed)');
  } finally {
    server.close();
    if (previousPass == null) delete process.env.ELITE_TASKS_PASSWORD;
    else process.env.ELITE_TASKS_PASSWORD = previousPass;
    if (previousDir == null) delete process.env.ELITE_TASKS_DATA_DIR;
    else process.env.ELITE_TASKS_DATA_DIR = previousDir;
  }
}

async function testHttp() {
  const previousPass = process.env.ELITE_TASKS_PASSWORD;
  const previousDir = process.env.ELITE_TASKS_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-http-'));
  process.env.ELITE_TASKS_PASSWORD = 'test-pass';
  process.env.ELITE_TASKS_DATA_DIR = dir;
  let db = {
    columns: ['Client ID', 'Name', 'Address', 'Access Code', 'Notes', 'Frequency', 'Phone number'],
    rows: [{
      'Client ID': '#85',
      Name: 'Tracy',
      Address: 'Siesta Key',
      'Access Code': '1111',
      Notes: 'Gate',
      Frequency: 'weekly',
      'Phone number': '9415550100'
    }]
  };
  const app = express();
  app.use(express.json());
  registerEliteTasksRoutes(app, {
    readClientFull: () => JSON.parse(JSON.stringify(db)),
    writeClientFull: (data) => {
      db = JSON.parse(JSON.stringify(data));
      return db;
    }
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const denied = await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-11-22&today=2026-11-16`);
    assert.strictEqual(denied.status, 401);
    const badLogin = await fetch(`${base}/api/elite-tasks/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'nope' })
    });
    assert.strictEqual(badLogin.status, 401);
    const headers = { 'Content-Type': 'application/json', 'x-elite-tasks-password': 'test-pass' };
    const weekRes = await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-12-31&today=2026-11-16`, { headers });
    const week = await weekRes.json();
    assert.strictEqual(week.role, 'manager');
    assert.ok(week.properties.some((item) => item.name === 'Tracy' && item.propertyName === '#85' && item.doorCode === '1111' && item.address === 'Siesta Key'));
    assert.ok(!JSON.stringify(week.properties).match(/Price per Visit|"Pay"/));
    assert.ok(!JSON.stringify(week.properties).match(/billToName|depositName|invoiceCode|nextInv|billingTotal/));
    const sarah = week.staff.find((person) => person.name === 'Sarah');
    const jill = week.staff.find((person) => person.name === 'Jill');
    assert.deepStrictEqual(week.staff.map((person) => person.name), ['Petra', 'Sarah', 'Jill', 'Kylie']);
    assert.ok(week.staff.every((person) => person.completed === 0 && person.acknowledged === 0 && person.outstanding === 0));
    for (const name of ['Petr', 'Maya']) {
      const added = await fetch(`${base}/api/elite-tasks/staff`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name })
      });
      assert.strictEqual(added.status, 201);
    }
    const hidden = await (await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-12-31&today=2026-11-16`, { headers })).json();
    assert.deepStrictEqual(hidden.staff.map((person) => person.name), ['Petra', 'Sarah', 'Jill', 'Kylie']);
    const property = week.properties.find((item) => item.name === 'Tracy');
    const adminPage = await fetch(`${base}/Elite-TaskMgmt`);
    assert.match(adminPage.headers.get('x-robots-tag') || '', /noindex/i);
    await adminPage.text();
    const staffPage = await fetch(`${base}/Elite-TaskMgmt/sarah/${sarah.token}`);
    assert.strictEqual(staffPage.status, 200);
    assert.match(staffPage.headers.get('x-robots-tag') || '', /noindex/i);
    await staffPage.text();
    assert.match(sarah.token, /^[a-f0-9]{8}$/);
    const shortPage = await fetch(`${base}/Elite-TaskMgmt/${sarah.token}`);
    assert.strictEqual(shortPage.status, 200);
    const createdRes = await fetch(`${base}/api/elite-tasks/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        propertyId: property.id,
        staffId: sarah.id,
        date: '2026-11-16',
        startTime: '10:00',
        durationMinutes: 90,
        recurrence: 'biweekly',
        weeksAhead: 8,
        visitNote: 'Extra oven'
      })
    });
    const created = await createdRes.json();
    assert.strictEqual(createdRes.status, 201);
    assert.strictEqual(created.count, 4);
    const bookedRes = await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-12-31&today=2026-11-16`, { headers });
    const booked = await bookedRes.json();
    assert.strictEqual(booked.jobs.length, 4);
    assert.strictEqual(booked.jobs[0].status, 'scheduled');
    assert.strictEqual(booked.jobs[0].doorCode, '1111');
    assert.strictEqual(booked.jobs[0].propertyName, '#85');
    assert.strictEqual(booked.jobs[0].address, 'Siesta Key');
    assert.ok(!JSON.stringify(booked.jobs).match(/Price per Visit|"Pay"/));
    assert.strictEqual(booked.jobs[0].payment, '');
    const invoicedRes = await fetch(`${base}/api/elite-tasks/jobs/${booked.jobs[0].id}/payment`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ payment: 'invoiced' })
    });
    assert.strictEqual(invoicedRes.status, 200);
    const paidRes = await fetch(`${base}/api/elite-tasks/jobs/${booked.jobs[1].id}/payment`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ payment: 'paid' })
    });
    assert.strictEqual(paidRes.status, 200);
    const report = await (await fetch(`${base}/api/elite-tasks/report`, { headers })).json();
    assert.strictEqual(report.weeks, undefined);
    assert.strictEqual(report.daily.find((day) => day.date === '2026-11-16').total, 1);
    const wrongAck = await fetch(`${base}/api/elite-tasks/me/jobs/${booked.jobs[0].id}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': jill.token },
      body: '{}'
    });
    assert.strictEqual(wrongAck.status, 404);
    const ackRes = await fetch(`${base}/api/elite-tasks/me/jobs/${booked.jobs[0].id}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: '{}'
    });
    assert.strictEqual(ackRes.status, 200);
    const mineRes = await fetch(`${base}/api/elite-tasks/me?from=2026-11-16&to=2026-12-31&today=2026-11-16`, {
      headers: { 'x-elite-tasks-token': sarah.token }
    });
    const mine = await mineRes.json();
    assert.strictEqual(mine.staff.name, 'Sarah');
    assert.strictEqual(mine.staff.token, undefined);
    assert.strictEqual(mine.properties, undefined);
    assert.ok(mine.jobs.every((job) => job.staffId === sarah.id));
    assert.strictEqual(mine.jobs[0].status, 'acknowledged');
    assert.strictEqual(mine.jobs[0].doorCode, '1111');
    assert.strictEqual(mine.jobs[0].payment, undefined);
    assert.strictEqual(mine.jobs[0].phone, undefined);
    assert.strictEqual(booked.jobs[0].phone, undefined);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const photoForm = new FormData();
    photoForm.append('photos', new Blob([png], { type: 'image/png' }), 'dot.png');
    const photoRes = await fetch(`${base}/api/elite-tasks/me/jobs/${booked.jobs[0].id}/photos`, {
      method: 'POST',
      headers: { 'x-elite-tasks-token': sarah.token },
      body: photoForm
    });
    assert.strictEqual(photoRes.status, 201);
    const photoBody = await photoRes.json();
    assert.strictEqual(photoBody.photos.length, 1);
    const managerPhoto = await fetch(`${base}/api/elite-tasks/jobs/${booked.jobs[0].id}/photos/${photoBody.photos[0].id}`, { headers });
    assert.strictEqual(managerPhoto.status, 200);
    assert.match(managerPhoto.headers.get('content-type') || '', /image\/png/);
    assert.strictEqual((await managerPhoto.arrayBuffer()).byteLength, png.length);
    const strangerPhoto = await fetch(`${base}/api/elite-tasks/jobs/${booked.jobs[0].id}/photos/${photoBody.photos[0].id}`, {
      headers: { 'x-elite-tasks-token': jill.token }
    });
    assert.strictEqual(strangerPhoto.status, 404);
    const withPhotos = await (await fetch(`${base}/api/elite-tasks/me?from=2026-11-16&to=2026-12-31&today=2026-11-16`, {
      headers: { 'x-elite-tasks-token': sarah.token }
    })).json();
    assert.strictEqual(withPhotos.jobs.find((job) => job.id === booked.jobs[0].id).photos.length, 1);
    const managerWeek = await (await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-12-31&today=2026-11-16`, { headers })).json();
    const managerJob = managerWeek.jobs.find((job) => job.id === booked.jobs[0].id);
    assert.strictEqual(managerJob.photos.length, 1);
    assert.strictEqual(managerJob.photos[0].id, photoBody.photos[0].id);
    const photoPath = path.join(dir, 'photos', booked.jobs[0].id, `${photoBody.photos[0].id}.png`);
    assert.strictEqual(fs.readFileSync(photoPath).length, png.length);
    const reopened = createStore(dir);
    const saved = await reopened.readJobPhoto(booked.jobs[0].id, photoBody.photos[0].id, '');
    assert.strictEqual(saved.buffer.length, png.length);
    const jobRes = await fetch(`${base}/api/elite-tasks/jobs/${booked.jobs[0].id}`, { headers });
    assert.strictEqual(jobRes.status, 200);
    const jobBody = await jobRes.json();
    assert.strictEqual(jobBody.job.photos[0].id, photoBody.photos[0].id);
    const unackRes = await fetch(`${base}/api/elite-tasks/me/jobs/${mine.jobs[0].id}/unack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: '{}'
    });
    assert.strictEqual(unackRes.status, 200);
    const unacked = await unackRes.json();
    assert.strictEqual(unacked.status, 'scheduled');
    assert.strictEqual(unacked.acknowledgedAt, null);
    const reackRes = await fetch(`${base}/api/elite-tasks/me/jobs/${mine.jobs[0].id}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: '{}'
    });
    assert.strictEqual(reackRes.status, 200);
    const doneRes = await fetch(`${base}/api/elite-tasks/me/jobs/${mine.jobs[0].id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: '{}'
    });
    assert.strictEqual(doneRes.status, 200);
    const seenRes = await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-11-22&today=2026-11-16`, { headers });
    const seen = await seenRes.json();
    assert.strictEqual(seen.jobs[0].status, 'completed');
    assert.ok(seen.jobs[0].acknowledgedAt);
    const saveRes = await fetch(`${base}/api/elite-tasks/properties/${property.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ doorCode: '4321', notes: 'Lockbox on the left' })
    });
    assert.strictEqual(saveRes.status, 200);
    const savedProperty = (await saveRes.json()).property;
    assert.strictEqual(savedProperty.invoice, false);
    assert.strictEqual(savedProperty.billToName, undefined);
    assert.strictEqual(savedProperty.email, undefined);
    assert.strictEqual(savedProperty.depositName, undefined);
    assert.strictEqual(savedProperty.invoiceCode, undefined);
    assert.strictEqual(savedProperty.nextInv, undefined);
    assert.strictEqual(savedProperty.billingTotal, undefined);
    assert.strictEqual(seen.properties.find((item) => item.id === property.id).invoice, false);
    const invoiceRes = await fetch(`${base}/api/elite-tasks/properties/${property.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ invoice: true })
    });
    assert.strictEqual(invoiceRes.status, 200);
    assert.strictEqual((await invoiceRes.json()).property.invoice, true);
    const invoiceWeek = await (await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-11-22&today=2026-11-16`, { headers })).json();
    assert.strictEqual(invoiceWeek.properties.find((item) => item.id === property.id).invoice, true);
    assert.ok(invoiceWeek.jobs.every((job) => job.invoice === undefined));
    const invoiceMine = await (await fetch(`${base}/api/elite-tasks/me?from=2026-11-16&to=2026-12-31&today=2026-11-16`, {
      headers: { 'x-elite-tasks-token': sarah.token }
    })).text();
    assert.ok(!/invoice"\s*:/i.test(invoiceMine));
    const propsCsv = await (await fetch(`${base}/api/elite-tasks/export/properties.csv`, { headers })).text();
    assert.match(propsCsv.split('\r\n')[0], /,Payment,Invoice,Notes,/);
    assert.ok(propsCsv.split('\r\n').some((line) => line.includes(',Enabled,')));
    const staffCsv = await fetch(`${base}/api/elite-tasks/export/properties.csv`, { headers: { 'x-elite-tasks-token': sarah.token } });
    assert.strictEqual(staffCsv.status, 401);
    const doneJob = seen.jobs[0];
    const queueUrl = `${base}/api/elite-tasks/invoices?today=${addDays(doneJob.date, 1)}`;
    assert.strictEqual(doneJob.payment, 'invoiced');
    const undoRes = await fetch(`${base}/api/elite-tasks/jobs/${doneJob.id}/payment`, { method: 'POST', headers, body: JSON.stringify({ payment: 'none' }) });
    assert.strictEqual(undoRes.status, 200);
    const queue = await (await fetch(queueUrl, { headers })).json();
    assert.ok(queue.items.some((item) => item.id === doneJob.id && item.invoiced === false && item.invoicedAt === null && item.overdue === true && item.week === '2026-11-10'));
    const staffQueue = await fetch(queueUrl, { headers: { 'x-elite-tasks-token': sarah.token } });
    assert.strictEqual(staffQueue.status, 401);
    const staffMark = await fetch(`${base}/api/elite-tasks/jobs/${doneJob.id}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: JSON.stringify({ payment: 'invoiced' })
    });
    assert.strictEqual(staffMark.status, 401);
    const markRes = await fetch(`${base}/api/elite-tasks/jobs/${doneJob.id}/payment`, { method: 'POST', headers, body: JSON.stringify({ payment: 'invoiced' }) });
    assert.strictEqual(markRes.status, 200);
    const marked = await (await fetch(queueUrl, { headers })).json();
    assert.ok(marked.items.some((item) => item.id === doneJob.id && item.invoiced === true && item.invoicedAt));
    const markedMine = await (await fetch(`${base}/api/elite-tasks/me?from=2026-11-16&to=2026-12-31&today=2026-11-16`, {
      headers: { 'x-elite-tasks-token': sarah.token }
    })).json();
    const mineDone = markedMine.jobs.find((item) => item.id === doneJob.id);
    assert.ok(mineDone);
    assert.strictEqual(mineDone.payment, undefined);
    assert.strictEqual(mineDone.invoicedAt, undefined);
    assert.ok(!/invoice/i.test(JSON.stringify(markedMine)));
    const refreshedRes = await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-11-22&today=2026-11-16`, { headers });
    const refreshed = await refreshedRes.json();
    assert.strictEqual(refreshed.jobs[0].doorCode, '4321');
    assert.strictEqual(refreshed.jobs[0].propertyNotes, 'Lockbox on the left');
    assert.strictEqual(db.rows[0]['Access Code'], '1111');
    const renamedRes = await fetch(`${base}/api/elite-tasks/properties/${property.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ propertyName: 'Siesta House', address: '100 Beach Rd', doorCode: '4321', notes: 'Lockbox on the left' })
    });
    assert.strictEqual(renamedRes.status, 200);
    const renamedWeek = await (await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-11-22&today=2026-11-16`, { headers })).json();
    assert.strictEqual(renamedWeek.jobs[0].propertyName, 'Siesta House');
    assert.strictEqual(renamedWeek.jobs[0].address, '100 Beach Rd');
    const addedRes = await fetch(`${base}/api/elite-tasks/properties`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Gulf Cottage', address: '4 Bay St' })
    });
    assert.strictEqual(addedRes.status, 201);
    const added = await addedRes.json();
    assert.strictEqual(added.property.invoice, false);
    const deleteRes = await fetch(`${base}/api/elite-tasks/properties/${added.property.id}`, { method: 'DELETE', headers });
    assert.strictEqual(deleteRes.status, 200);
    const afterDelete = await (await fetch(`${base}/api/elite-tasks/week?from=2026-11-16&to=2026-11-22&today=2026-11-16`, { headers })).json();
    assert.ok(afterDelete.properties.some((item) => item.propertyName === 'Siesta House' && item.name === 'Siesta House'));
    assert.ok(!afterDelete.properties.some((item) => item.propertyName === 'Gulf Cottage'));
    const blockRes = await fetch(`${base}/api/elite-tasks/me/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: JSON.stringify({ startDate: '2026-11-20', endDate: '2026-11-22', note: 'Off' })
    });
    assert.strictEqual(blockRes.status, 201);
    const warnRes = await fetch(`${base}/api/elite-tasks/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        propertyId: property.id,
        staffId: sarah.id,
        date: '2026-11-20',
        startTime: '10:00',
        durationMinutes: 60,
        recurrence: 'once'
      })
    });
    const warn = await warnRes.json();
    assert.strictEqual(warnRes.status, 400);
    assert.ok(/blocked/i.test(warn.error));
    const openRes = await fetch(`${base}/api/elite-tasks/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        propertyId: property.id,
        staffId: jill.id,
        date: '2026-11-20',
        startTime: '10:00',
        durationMinutes: 60,
        recurrence: 'once'
      })
    });
    assert.strictEqual(openRes.status, 201);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
    if (previousPass == null) delete process.env.ELITE_TASKS_PASSWORD;
    else process.env.ELITE_TASKS_PASSWORD = previousPass;
    if (previousDir == null) delete process.env.ELITE_TASKS_DATA_DIR;
    else process.env.ELITE_TASKS_DATA_DIR = previousDir;
  }
}

async function testAssignmentEmail() {
  const previousPass = process.env.ELITE_TASKS_PASSWORD;
  const previousDir = process.env.ELITE_TASKS_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-mail-'));
  process.env.ELITE_TASKS_PASSWORD = 'test-pass';
  process.env.ELITE_TASKS_DATA_DIR = dir;
  const sent = [];
  const app = express();
  app.use(express.json());
  registerEliteTasksRoutes(app, {
    readClientFull: () => ({
      columns: ['Client ID', 'Name', 'Address', 'Access Code', 'Phone number'],
      rows: [{ 'Client ID': 'Beach road', Name: 'Owner Person', Address: '10 Gulf Dr', 'Access Code': '4321', 'Phone number': '9415550100' }]
    }),
    writeClientFull: (data) => data,
    sendMail: async (mail) => { sent.push(mail); }
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const headers = { 'Content-Type': 'application/json', 'x-elite-tasks-password': 'test-pass' };
    const week = await (await fetch(`${base}/api/elite-tasks/week?from=2026-11-18&to=2026-12-31&today=2026-11-18`, { headers })).json();
    const sarah = week.staff.find((person) => person.name === 'Sarah');
    const jill = week.staff.find((person) => person.name === 'Jill');
    const property = week.properties.find((item) => item.propertyName === 'Beach road');
    const blocked = await fetch(`${base}/api/elite-tasks/staff/${sarah.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ emailAlerts: true })
    });
    assert.strictEqual(blocked.status, 400);
    const saved = await fetch(`${base}/api/elite-tasks/staff/${sarah.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ name: 'Sarah', email: 'sarah@example.com', emailAlerts: true })
    });
    assert.strictEqual(saved.status, 200);
    const createdRes = await fetch(`${base}/api/elite-tasks/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        propertyId: property.id,
        staffId: sarah.id,
        date: '2026-11-18',
        startTime: '10:00',
        durationMinutes: 120,
        recurrence: 'weekly',
        weeksAhead: 4
      })
    });
    const created = await createdRes.json();
    assert.strictEqual(createdRes.status, 201);
    assert.strictEqual(created.count, 4);
    assert.strictEqual(created.assignments, undefined);
    assert.deepStrictEqual(created.emailed, ['Sarah']);
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0].to, 'sarah@example.com');
    assert.ok(sent[0].text.includes('Beach road'));
    assert.ok(sent[0].text.includes('10 Gulf Dr'));
    assert.ok(sent[0].text.includes('Door code: 4321'));
    assert.ok(sent[0].text.includes('date=2026-11-18'));
    assert.ok(sent[0].text.includes('time=10%3A00'));
    assert.ok(sent[0].html.includes('date=2026-11-18'));
    assert.ok(sent[0].html.includes('New Cleaning Assignment'));
    assert.ok(sent[0].html.includes('View My Cleaning Schedule'));
    assert.ok(sent[0].html.includes('elite-invoice-logo-rectangle.png'));
    assert.ok(sent[0].html.includes('10:00 AM'));
    assert.ok(sent[0].html.includes('Door code'));
    assert.ok(!sent[0].text.includes('Owner Person'));
    assert.ok(!sent[0].html.includes('Owner Person'));
    assert.ok(!sent[0].html.includes('9415550100'));
    const booked = await (await fetch(`${base}/api/elite-tasks/week?from=2026-11-18&to=2026-12-31&today=2026-11-18`, { headers })).json();
    const visits = booked.jobs.filter((job) => job.propertyName === 'Beach road').sort((a, b) => a.date.localeCompare(b.date));
    const quiet = await fetch(`${base}/api/elite-tasks/jobs/${visits[1].id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ staffId: jill.id })
    });
    const quietBody = await quiet.json();
    assert.strictEqual(quiet.status, 200);
    assert.deepStrictEqual(quietBody.emailed, []);
    assert.strictEqual(sent.length, 1);
    await fetch(`${base}/api/elite-tasks/staff/${jill.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ email: 'jill@example.com', emailAlerts: true })
    });
    const swapped = await fetch(`${base}/api/elite-tasks/jobs/${visits[2].id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ staffId: jill.id })
    });
    const swappedBody = await swapped.json();
    assert.deepStrictEqual(swappedBody.emailed, ['Jill']);
    assert.strictEqual(sent[1].to, 'jill@example.com');
    assert.ok(sent[1].text.includes('Beach road'));
    const quietCalendar = await fetch(`${base}/Elite-TaskMgmt/calendar/${sarah.token}.ics`);
    assert.strictEqual(quietCalendar.status, 200);
    assert.ok(!(await quietCalendar.text()).includes('BEGIN:VEVENT'));
    const ackRes = await fetch(`${base}/api/elite-tasks/me/jobs/${visits[0].id}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: '{}'
    });
    assert.strictEqual(ackRes.status, 200);
    const sarahCalendar = await (await fetch(`${base}/Elite-TaskMgmt/calendar/${sarah.token}.ics`)).text();
    assert.ok(sarahCalendar.includes('SUMMARY:Beach road'));
    assert.ok(sarahCalendar.includes('DTSTART:20261118T150000Z'));
    assert.ok(sarahCalendar.includes('Door code: 4321'));
    assert.ok(!sarahCalendar.includes('Owner Person'));
    assert.ok(!sarahCalendar.includes('20261125T150000Z'));
    const allCalendar = await (await fetch(`${base}/Elite-TaskMgmt/calendar/${booked.calendarToken}.ics`)).text();
    assert.ok(allCalendar.includes('SUMMARY:Sarah · Beach road'));
    assert.ok(!allCalendar.includes('20261125T150000Z'));
    const paused = await fetch(`${base}/api/elite-tasks/settings`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ calendarSync: false })
    });
    assert.strictEqual(paused.status, 200);
    const pausedFeed = await (await fetch(`${base}/Elite-TaskMgmt/calendar/${booked.calendarToken}.ics`)).text();
    assert.ok(!pausedFeed.includes('BEGIN:VEVENT'));
    const staffPaused = await fetch(`${base}/api/elite-tasks/me/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token },
      body: JSON.stringify({ calendarSync: false })
    });
    assert.strictEqual(staffPaused.status, 200);
    const staffFeed = await (await fetch(`${base}/Elite-TaskMgmt/calendar/${sarah.token}.ics`)).text();
    assert.ok(!staffFeed.includes('BEGIN:VEVENT'));
    const missing = await fetch(`${base}/Elite-TaskMgmt/calendar/${'ab'.repeat(20)}.ics`);
    assert.strictEqual(missing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
    if (previousPass == null) delete process.env.ELITE_TASKS_PASSWORD;
    else process.env.ELITE_TASKS_PASSWORD = previousPass;
    if (previousDir == null) delete process.env.ELITE_TASKS_DATA_DIR;
    else process.env.ELITE_TASKS_DATA_DIR = previousDir;
  }
}

async function testPersonalTime() {
  const previousPass = process.env.ELITE_TASKS_PASSWORD;
  const previousDir = process.env.ELITE_TASKS_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-personal-'));
  process.env.ELITE_TASKS_PASSWORD = 'test-pass';
  process.env.ELITE_TASKS_DATA_DIR = dir;
  const sent = [];
  const app = express();
  app.use(express.json());
  registerEliteTasksRoutes(app, {
    readClientFull: () => ({ columns: ['Client ID', 'Name', 'Address'], rows: [{ 'Client ID': 'Beach road', Name: 'Owner', Address: '10 Gulf Dr' }] }),
    writeClientFull: (data) => data,
    sendMail: async (mail) => { sent.push(mail); }
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const range = 'from=2026-11-15&to=2026-11-28&today=2026-11-18';
  try {
    const headers = { 'Content-Type': 'application/json', 'x-elite-tasks-password': 'test-pass' };
    const getWeek = async () => (await fetch(`${base}/api/elite-tasks/week?${range}`, { headers })).json();
    const week = await getWeek();
    const personal = week.properties.filter((item) => item.personal === true);
    assert.strictEqual(personal.length, 1);
    assert.strictEqual(personal[0].propertyName, 'Personal');
    assert.strictEqual(personal[0].address, '');
    assert.strictEqual(personal[0].invoice, false);
    const beach = week.properties.find((item) => item.propertyName === 'Beach road');
    const sarah = week.staff.find((person) => person.name === 'Sarah');
    const petra = week.staff.find((person) => person.name === 'Petra');
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/properties/${personal[0].id}`, { method: 'DELETE', headers })).status, 400);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/properties/${personal[0].id}`, { method: 'PUT', headers, body: JSON.stringify({ invoice: true }) })).status, 400);
    await fetch(`${base}/api/elite-tasks/properties/${beach.id}`, { method: 'PUT', headers, body: JSON.stringify({ invoice: true }) });
    await fetch(`${base}/api/elite-tasks/staff/${sarah.id}`, { method: 'PATCH', headers, body: JSON.stringify({ email: 'sarah@example.com', emailAlerts: true }) });
    const post = (body) => fetch(`${base}/api/elite-tasks/jobs`, { method: 'POST', headers, body: JSON.stringify(body) });

    const clean = await post({ propertyId: beach.id, staffIds: [sarah.id], date: '2026-11-18', startTime: '10:00', durationMinutes: 120, recurrence: 'once' });
    assert.strictEqual(clean.status, 201);
    assert.strictEqual(sent.length, 1);
    const petraClean = await post({ propertyId: beach.id, staffIds: [petra.id], date: '2026-11-18', startTime: '11:00', durationMinutes: 60, recurrence: 'once' });
    assert.strictEqual(petraClean.status, 201);

    const own = await post({ propertyId: personal[0].id, date: '2026-11-18', startTime: '13:00', endTime: '14:30', description: 'Dentist' });
    assert.strictEqual(own.status, 201);
    assert.deepStrictEqual((await own.json()).emailed, []);
    const backwards = await post({ propertyId: personal[0].id, date: '2026-11-19', startTime: '13:00', endTime: '12:00', description: 'Nope' });
    assert.strictEqual(backwards.status, 400);
    const allDay = await post({ propertyId: personal[0].id, date: '2026-11-20', startTime: '08:00', endTime: '20:00', description: 'Day off' });
    assert.strictEqual(allDay.status, 201);

    const overlap = { propertyId: personal[0].id, staffIds: [sarah.id], date: '2026-11-18', startTime: '11:00', endTime: '12:00', description: 'School run' };
    const clash = await post(overlap);
    assert.strictEqual(clash.status, 409);
    assert.match((await clash.json()).error, /Petra is already booked/);
    const forced = await post({ ...overlap, allowClash: true });
    assert.strictEqual(forced.status, 201);
    assert.deepStrictEqual((await forced.json()).emailed, []);
    assert.strictEqual(sent.length, 1);
    const blocked = await post({ propertyId: beach.id, staffIds: [petra.id], date: '2026-11-18', startTime: '13:30', durationMinutes: 60, recurrence: 'once' });
    assert.strictEqual(blocked.status, 409);

    const booked = await getWeek();
    const cleanJob = booked.jobs.find((job) => !job.personal && job.staffIds.includes(sarah.id));
    const petraJob = booked.jobs.find((job) => !job.personal && job.staffIds.includes(petra.id));
    const dentist = booked.jobs.find((job) => job.description === 'Dentist');
    const school = booked.jobs.find((job) => job.description === 'School run');
    const dayOff = booked.jobs.find((job) => job.description === 'Day off');
    assert.strictEqual(dentist.personal, true);
    assert.strictEqual(dentist.propertyName, 'Personal');
    assert.strictEqual(dentist.durationMinutes, 90);
    assert.deepStrictEqual(dentist.staffIds, [petra.id]);
    assert.deepStrictEqual(dayOff.staffIds, [petra.id]);
    assert.strictEqual(dayOff.durationMinutes, 720);
    assert.deepStrictEqual(school.staffIds, [petra.id]);
    assert.strictEqual(cleanJob.personal, undefined);
    assert.strictEqual(booked.staff.find((person) => person.id === sarah.id).outstanding, 1);
    assert.strictEqual(booked.staff.find((person) => person.id === petra.id).outstanding, 1);

    const cleaner = { 'Content-Type': 'application/json', 'x-elite-tasks-token': petra.token };
    const mine = await (await fetch(`${base}/api/elite-tasks/me?${range}`, { headers: cleaner })).json();
    assert.deepStrictEqual(mine.jobs.map((job) => job.id), [petraJob.id]);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/me/jobs/${school.id}/ack`, { method: 'POST', headers: cleaner, body: '{}' })).status, 404);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/jobs/${school.id}`, { headers: cleaner })).status, 404);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/jobs/${school.id}`, { headers })).status, 200);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/jobs/${dentist.id}/payment`, { method: 'POST', headers, body: JSON.stringify({ payment: 'invoiced' }) })).status, 400);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/jobs/${dentist.id}`, { method: 'PATCH', headers, body: JSON.stringify({ status: 'completed' }) })).status, 400);
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/jobs/${cleanJob.id}`, { method: 'PATCH', headers, body: JSON.stringify({ propertyId: personal[0].id }) })).status, 400);
    const sarahToken = { 'Content-Type': 'application/json', 'x-elite-tasks-token': sarah.token };
    assert.strictEqual((await fetch(`${base}/api/elite-tasks/me/jobs/${cleanJob.id}/complete`, { method: 'POST', headers: sarahToken, body: '{}' })).status, 200);

    const edited = await fetch(`${base}/api/elite-tasks/jobs/${school.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ date: '2026-11-19', startTime: '09:00', endTime: '11:00', description: 'School play', staffIds: [] })
    });
    assert.strictEqual(edited.status, 200);
    assert.deepStrictEqual((await edited.json()).emailed, []);
    const after = (await getWeek()).jobs.find((job) => job.id === school.id);
    assert.strictEqual(after.date, '2026-11-19');
    assert.strictEqual(after.startTime, '09:00');
    assert.strictEqual(after.durationMinutes, 120);
    assert.strictEqual(after.description, 'School play');
    assert.deepStrictEqual(after.staffIds, [petra.id]);
    assert.strictEqual(after.status, 'scheduled');
    assert.strictEqual(sent.length, 1);

    const report = await (await fetch(`${base}/api/elite-tasks/report?today=2026-11-23`, { headers })).json();
    assert.strictEqual(report.totalCleans, 2);
    assert.deepStrictEqual(report.months, [{ month: '2026-11', total: 2, completed: 1 }]);
    assert.strictEqual(report.daily.reduce((sum, day) => sum + day.total, 0), 2);
    assert.ok(!report.daily.some((day) => day.date === '2026-11-19'));
    assert.ok(!report.properties.some((row) => row.name === 'Personal'));
    assert.strictEqual(report.invoices, undefined);
    const queue = await (await fetch(`${base}/api/elite-tasks/invoices?today=2026-11-23`, { headers })).json();
    assert.deepStrictEqual(queue.items.map((item) => item.id), [cleanJob.id]);
    const totals = (await getWeek()).properties.find((item) => item.personal);
    assert.strictEqual(totals.cleanedTotal, 0);

    const calendarCsv = (await (await fetch(`${base}/api/elite-tasks/export/calendar.csv`, { headers })).text()).split('\r\n');
    assert.match(calendarCsv[0], /,Door code,Type,Id$/);
    assert.ok(calendarCsv.some((line) => line.includes(',Personal,') && line.includes('Dentist') && line.endsWith(`,Personal,${dentist.id}`)));
    assert.ok(calendarCsv.some((line) => line.endsWith(`,Clean,${cleanJob.id}`)));
    const propsCsv = await (await fetch(`${base}/api/elite-tasks/export/properties.csv`, { headers })).text();
    assert.ok(!/^Personal,/m.test(propsCsv));
    const feed = await (await fetch(`${base}/Elite-TaskMgmt/calendar/${booked.calendarToken}.ics`)).text();
    assert.ok(feed.includes('Beach road'));
    assert.ok(!/Dentist|School|Day off/.test(feed));

    assert.strictEqual((await fetch(`${base}/api/elite-tasks/jobs/${dentist.id}`, { method: 'DELETE', headers })).status, 200);
    assert.ok(!(await getWeek()).jobs.some((job) => job.id === dentist.id));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
    if (previousPass == null) delete process.env.ELITE_TASKS_PASSWORD;
    else process.env.ELITE_TASKS_PASSWORD = previousPass;
    if (previousDir == null) delete process.env.ELITE_TASKS_DATA_DIR;
    else process.env.ELITE_TASKS_DATA_DIR = previousDir;
  }
}

async function testLegacyPersonal() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-legacy-personal-'));
  fs.writeFileSync(path.join(dir, 'tasks.json'), JSON.stringify({
    version: 1,
    staff: [
      { id: 'petra', name: 'Petra', token: 'aaaaaaaa', active: true },
      { id: 'sarah', name: 'Sarah', token: 'bbbbbbbb', active: true }
    ],
    customers: [{ id: 'beach', name: 'Beach road', propertyName: 'Beach road', address: '10 Gulf Dr' }],
    jobs: [{ id: 'j_old', personal: true, propertyId: 'personal', date: '2026-11-18', startTime: '13:00', durationMinutes: 90, staffIds: ['sarah'], description: 'Old entry' }],
    blocks: []
  }));
  const store = createStore(dir);
  const found = await store.getJob('j_old', '');
  assert.strictEqual(found.job.personal, true);
  assert.strictEqual(found.job.description, 'Old entry');
  assert.ok((await store.listCustomers()).some((item) => item.personal));
  await store.updateJob('j_old', { description: 'Old entry edited', endTime: '15:00', applyTo: 'one' }, null);
  const snap = await store.snapshot({ from: '2026-11-18', to: '2026-11-18', today: '2026-11-18' });
  assert.strictEqual(snap.jobs[0].description, 'Old entry edited');
  assert.strictEqual(snap.jobs[0].durationMinutes, 120);
  assert.deepStrictEqual(snap.jobs[0].staffIds, ['petra']);
  fs.rmSync(dir, { recursive: true, force: true });
}

function testInvoiceQueue() {
  assert.strictEqual(invoiceWindowStart('2026-12-22'), '2026-12-22');
  assert.strictEqual(invoiceWindowStart('2026-12-28'), '2026-12-22');
  assert.strictEqual(invoiceWindowStart('2026-12-29'), '2026-12-29');
  assert.strictEqual(invoiceWindowStart('2026-12-30'), '2026-12-29');
  assert.strictEqual(invoiceWindowStart('2027-01-03'), '2026-12-29');
  assert.strictEqual(invoiceWindowStart('2027-01-04'), '2026-12-29');
  assert.strictEqual(businessToday(new Date('2026-12-29T01:00:00Z')), '2026-12-28');
  assert.strictEqual(businessToday(new Date('2026-12-29T04:59:00Z')), '2026-12-28');
  assert.strictEqual(businessToday(new Date('2026-12-29T05:00:00Z')), '2026-12-29');
  assert.strictEqual(businessToday(new Date('2026-07-01T03:59:00Z')), '2026-06-30');
  const staff = [{ id: 's1', name: 'Sarah' }, { id: 's2', name: 'Jill' }];
  const customers = [
    { id: 'beach', name: 'Beach road', propertyName: 'Beach road', cleanerPay: '120', invoice: true },
    { id: 'bay', name: 'Bay house', propertyName: 'Bay house', cleanerPay: '', invoice: true },
    { id: 'off', name: 'No invoice', propertyName: 'No invoice', invoice: false }
  ];
  const job = (id, propertyId, date, extra) => ({ id, propertyId, date, startTime: '10:00', status: 'completed', staffId: 's1', staffIds: ['s1'], payment: '', ...extra });
  const jobs = [
    job('in-late', 'beach', '2026-12-27', { startTime: '09:00', staffIds: ['s1', 's2'] }),
    job('in-early', 'bay', '2026-12-22'),
    job('in-done', 'beach', '2026-12-24', { payment: 'invoiced', invoicedAt: '2026-12-25T00:00:00.000Z' }),
    job('in-paid', 'beach', '2026-12-23', { payment: 'paid' }),
    job('booked', 'beach', '2026-12-26', { status: 'scheduled' }),
    job('acked', 'beach', '2026-12-26', { status: 'acknowledged' }),
    job('future', 'beach', '2026-12-29'),
    job('not-invoice', 'off', '2026-12-23'),
    job('overdue', 'beach', '2026-12-15'),
    job('old-done', 'beach', '2026-12-16', { payment: 'invoiced' }),
    job('too-old', 'beach', '2026-11-23')
  ];
  const queue = buildInvoiceQueue(jobs, staff, customers, '2026-12-28');
  assert.strictEqual(queue.start, '2026-12-22');
  assert.strictEqual(queue.end, '2026-12-28');
  assert.strictEqual(queue.weekEnd, '2026-12-28');
  assert.strictEqual(queue.overdueFrom, '2026-11-24');
  assert.deepStrictEqual(queue.items.map((item) => item.id), ['overdue', 'old-done', 'in-early', 'in-paid', 'in-done', 'in-late']);
  assert.strictEqual(queue.toSend, 2);
  assert.strictEqual(queue.invoicedThisWeek, 2);
  assert.strictEqual(queue.overdue, 1);
  const byId = Object.fromEntries(queue.items.map((item) => [item.id, item]));
  assert.strictEqual(byId.overdue.overdue, true);
  assert.strictEqual(byId.overdue.week, '2026-12-15');
  assert.strictEqual(byId['old-done'].overdue, false);
  assert.strictEqual(byId['old-done'].week, '2026-12-15');
  assert.strictEqual(byId['in-early'].overdue, false);
  assert.strictEqual(byId['in-early'].week, '2026-12-22');
  assert.strictEqual(byId['in-late'].week, '2026-12-22');
  assert.strictEqual(byId['in-late'].staffName, 'Sarah, Jill');
  assert.strictEqual(byId['in-late'].price, '120');
  assert.strictEqual(byId['in-early'].price, '');
  assert.strictEqual(byId['in-done'].invoiced, true);
  assert.strictEqual(byId['in-paid'].invoiced, true);
  assert.strictEqual(byId['in-paid'].paid, true);
  assert.strictEqual(byId['in-late'].invoiced, false);
  const tuesday = buildInvoiceQueue(jobs, staff, customers, '2026-12-29');
  assert.strictEqual(tuesday.start, '2026-12-29');
  assert.strictEqual(tuesday.weekEnd, '2027-01-04');
  assert.strictEqual(tuesday.overdueFrom, '2026-12-01');
  assert.deepStrictEqual(tuesday.items.map((item) => item.id), ['overdue', 'old-done', 'in-early', 'in-paid', 'in-done', 'in-late', 'future']);
  const nextDay = Object.fromEntries(tuesday.items.map((item) => [item.id, item]));
  assert.strictEqual(nextDay['in-early'].overdue, true);
  assert.strictEqual(nextDay['in-late'].overdue, true);
  assert.strictEqual(nextDay['in-done'].overdue, false);
  assert.strictEqual(nextDay.future.overdue, false);
  assert.strictEqual(nextDay.future.week, '2026-12-29');
  assert.strictEqual(tuesday.overdue, 3);
  assert.strictEqual(tuesday.toSend, 1);
  assert.strictEqual(tuesday.invoicedThisWeek, 0);
  const mondays = buildInvoiceQueue([job('mon-prev', 'beach', '2026-12-21'), job('mon-today', 'beach', '2026-12-28'), job('tue-first', 'beach', '2026-12-22')], staff, customers, '2026-12-28');
  const mondayById = Object.fromEntries(mondays.items.map((item) => [item.id, item]));
  assert.strictEqual(mondayById['mon-today'].week, '2026-12-22');
  assert.strictEqual(mondayById['mon-today'].overdue, false);
  assert.strictEqual(mondayById['tue-first'].week, '2026-12-22');
  assert.strictEqual(mondayById['mon-prev'].week, '2026-12-15');
  assert.strictEqual(mondayById['mon-prev'].overdue, true);
  assert.strictEqual(mondays.toSend, 2);
}

async function testPaymentReport() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-report-'));
  const store = createStore(dir);
  const staff = (await store.snapshot({ from: '2026-11-15', to: '2026-11-22', today: '2026-11-16' })).staff;
  const sarah = staff.find((person) => person.name === 'Sarah');
  const jill = staff.find((person) => person.name === 'Jill');
  const property = { id: 'beach', name: 'Beach road', propertyName: 'Beach road', address: '10 Gulf Dr', doorCode: '1', notes: '' };
  const created = await store.createJobs({
    property,
    staffIds: [sarah.id, jill.id],
    date: '2026-11-15',
    startTime: '10:00',
    durationMinutes: 120,
    recurrence: 'once',
    weeksAhead: 1
  });
  const saturday = await store.createJobs({
    property,
    staffId: sarah.id,
    date: '2026-11-21',
    startTime: '11:00',
    durationMinutes: 120,
    recurrence: 'once',
    weeksAhead: 1
  });
  const next = await store.createJobs({
    property,
    staffId: jill.id,
    date: '2026-11-22',
    startTime: '10:00',
    durationMinutes: 120,
    recurrence: 'once',
    weeksAhead: 1
  });
  await store.setPayment(created.assignments[0].jobs[0].id, 'invoiced');
  await store.setPayment(saturday.assignments[0].jobs[0].id, 'paid');
  const report = await store.report('2026-11-22');
  assert.strictEqual(report.weeks, undefined);
  assert.strictEqual(report.totalCleans, 3);
  assert.deepStrictEqual(report.months, [{ month: '2026-11', total: 3, completed: 0 }]);
  assert.deepStrictEqual(report.daily.map((day) => [day.date, day.total]), [['2026-11-15', 1], ['2026-11-21', 1], ['2026-11-22', 1]]);
  assert.deepStrictEqual(report.daily[0].cleaners, { [sarah.id]: 1, [jill.id]: 1 });
  assert.strictEqual(report.people[sarah.id], 'Sarah');
  const beach = report.properties.find((row) => row.name === 'Beach road');
  assert.strictEqual(beach.cleaned, 0);
  assert.strictEqual(beach.booked, 3);
  await store.setStatus(saturday.assignments[0].jobs[0].id, 'completed');
  const afterClean = await store.report('2026-11-22');
  const cleanedBeach = afterClean.properties.find((row) => row.name === 'Beach road');
  assert.strictEqual(cleanedBeach.cleaned, 1);
  assert.strictEqual(cleanedBeach.booked, 2);
  assert.deepStrictEqual(cleanedBeach.weeks, { '2026-11-17': 1 });
  assert.deepStrictEqual(cleanedBeach.months, { '2026-11': 1 });
  assert.deepStrictEqual(cleanedBeach.totalWeeks, { '2026-11-10': 1, '2026-11-17': 2 });
  assert.deepStrictEqual(cleanedBeach.totalMonths, { '2026-11': 3 });
  assert.deepStrictEqual(await store.bookedTotals(), { beach: 2 });
  const office = await store.addCustomer({ name: 'office ASG', address: '1517 State St' });
  const officeRow = (await store.report('2026-11-22')).properties.find((row) => row.propertyId === office.id);
  assert.strictEqual(officeRow.name, 'office ASG');
  assert.strictEqual(officeRow.cleaned, 0);
  assert.deepStrictEqual(await store.cleanedTotals(), { beach: 1 });
  assert.strictEqual(afterClean.months[0].completed, 1);
  const undone = await store.setPayment(created.assignments[0].jobs[0].id, 'none');
  assert.strictEqual(undone.payment, '');
  const direct = await store.setPayment(next.assignments[0].jobs[0].id, 'paid');
  assert.strictEqual(direct.payment, 'paid');
  assert.ok(direct.invoicedAt);
  assert.ok(direct.paidAt);
  assert.ok(next.assignments[0].jobs[0].id);
  fs.rmSync(dir, { recursive: true, force: true });
}

async function testManagementCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-management-'));
  const store = createStore(dir);
  await store.seedCustomers([
    { id: '85', name: 'Tracy', address: 'Siesta Key', doorCode: '5619', notes: 'Gate' },
    { id: 'beach-road', name: 'Owner', address: 'Sarasota', doorCode: '1' }
  ]);
  const incoming = buildManagementCustomers([
    { id: '85', displayName: '#85', billToName: 'Bay Oaks', billToLines: [], defaultAmount: 150 },
    { id: 'afton', displayName: 'Afton', billToName: 'Magdalena Halbowicz', billToLines: ['1350 Paddock Place', 'Bartlett, IL 60103'], defaultAmount: 200 }
  ]);
  const first = await store.adoptManagementClients(incoming);
  assert.strictEqual(first.synced, true);
  assert.strictEqual(first.count, 2);
  const list = await store.listCustomers();
  const house = list.find((item) => item.id === '85');
  assert.strictEqual(house.propertyName, '#85');
  assert.strictEqual(house.name, '#85');
  assert.strictEqual(house.address, '');
  assert.strictEqual(house.doorCode, '5619');
  assert.strictEqual(house.notes, 'Gate');
  const afton = list.find((item) => item.propertyName === 'Afton');
  assert.strictEqual(afton.address, '1350 Paddock Place\nBartlett, IL 60103');
  assert.ok(!list.some((item) => item.name === 'Tracy' || item.propertyName === 'Beach road' || item.name === 'Bay Oaks' || item.name === 'Magdalena Halbowicz'));
  await store.updateCustomer('85', { doorCode: '9999', notes: 'Side door' });
  const second = await store.adoptManagementClients(incoming);
  assert.strictEqual(second.synced, false);
  const kept = (await store.listCustomers()).find((item) => item.id === '85');
  assert.strictEqual(kept.doorCode, '9999');
  assert.strictEqual(kept.notes, 'Side door');
  fs.rmSync(dir, { recursive: true, force: true });
}

async function testExtraProperties() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-tasks-extra-'));
  const store = createStore(dir);
  await store.seedCustomers([
    { id: 'alameda', name: 'Alameda', label: 'Alameda', address: '2400 Alameda Ave', doorCode: '44', notes: 'Dogs' }
  ]);
  const first = await store.mergeExtraProperties();
  assert.strictEqual(first.added, first.total - 1);
  assert.ok(first.total >= 29);
  const list = await store.listCustomers();
  const alameda = list.find((item) => item.propertyName === 'Alameda');
  assert.strictEqual(alameda.doorCode, '44');
  assert.strictEqual(alameda.notes, 'Dogs');
  assert.strictEqual(alameda.address, '2400 Alameda Ave');
  const cottage = list.find((item) => item.propertyName === 'Bay Shore Cottage');
  assert.strictEqual(cottage.address, '4522 Bayshore Rd Front Cottage');
  const house = list.find((item) => item.propertyName === 'The Beach House');
  assert.strictEqual(house.address, '564 Beach Rd (All 3 Units)');
  const second = await store.mergeExtraProperties();
  assert.strictEqual(second.added, 0);
  await store.deleteCustomer(cottage.id);
  const third = await store.mergeExtraProperties();
  assert.strictEqual(third.added, 0);
  assert.ok(!(await store.listCustomers()).some((item) => item.propertyName === 'Bay Shore Cottage'));
  fs.rmSync(dir, { recursive: true, force: true });
}

async function main() {
  const previousTasks = process.env.ELITE_TASKS_PASSWORD;
  const previousElite = process.env.ELITE_INVOICES_AUTH_PASS;
  delete process.env.ELITE_TASKS_PASSWORD;
  delete process.env.ELITE_INVOICES_AUTH_PASS;
  assert.strictEqual(expectedPassword(), '');
  process.env.ELITE_INVOICES_AUTH_PASS = '"from-render"';
  assert.strictEqual(expectedPassword(), 'from-render');
  process.env.ELITE_TASKS_PASSWORD = '"quoted-pass"';
  assert.strictEqual(expectedPassword(), 'quoted-pass');
  if (previousTasks == null) delete process.env.ELITE_TASKS_PASSWORD;
  else process.env.ELITE_TASKS_PASSWORD = previousTasks;
  if (previousElite == null) delete process.env.ELITE_INVOICES_AUTH_PASS;
  else process.env.ELITE_INVOICES_AUTH_PASS = previousElite;
  testDates();
  testCalendarTime();
  testProperties();
  await testStore();
  await testPetraAndAlerts();
  await testCustomers();
  await testManagementCopy();
  await testExtraProperties();
  await testPaymentReport();
  testInvoiceQueue();
  await testDeleteStaff();
  await testStaffProfile();
  await testOwners();
  await testCheckIns();
  await testHttp();
  await testAssignmentEmail();
  await testPersonalTime();
  await testLegacyPersonal();
  console.log('elite tasks tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../supabase/functions/health-sync/parse.js';
import { dueWeightReminders } from '../supabase/functions/send-reminders/reminders.js';

const now = new Date('2026-12-15T18:30:00Z'); // 22:30 in Dubai
const opt = { tz: 'Asia/Dubai', now };

test('simple form from an iPhone Shortcut', () => {
  const r = P.parsePayload({ steps: '8,421', active: '412.6 kcal', weight: '72.4 kg', sleep: '7:10:00' }, opt);
  assert.equal(r.kind, 'simple');
  assert.deepEqual(r.days, { '2026-12-15': { weight: 72.4, steps: 8421, sleepMin: 430, activeKcal: 413 } });
});

test('a field with one line per health sample is added up', () => {
  const r = P.parsePayload({ steps: '120\n3400\n901', active: ['100.5', '200.5'], sleep: '1:30:00\n4:15:00\n32:00\n1:00:00' }, opt);
  assert.deepEqual(r.days['2026-12-15'], { steps: 4421, sleepMin: 437, activeKcal: 301 });
});

test('sleep is read in many forms', () => {
  assert.equal(P.sleepMinutes('7.5'), 450, 'small plain number = hours');
  assert.equal(P.sleepMinutes('450'), 450, 'bigger plain number = minutes');
  assert.equal(P.sleepMinutes('27000'), 450, 'very big plain number = seconds');
  assert.equal(P.sleepMinutes('7 hr 30 min'), 450);
  assert.equal(P.sleepMinutes('7h 30m'), 450);
  assert.equal(P.sleepMinutes('45 min'), 45);
  assert.equal(P.sleepMinutes(''), null);
  assert.equal(P.sleepMinutes('Asleep'), null);
});

test('numbers with local formats', () => {
  assert.equal(P.readNumber('8,421'), 8421);
  assert.equal(P.readNumber('12,345,678'), 12345678);
  assert.equal(P.readNumber('72,4'), 72.4);
  assert.equal(P.readNumber('72.4 kg'), 72.4);
  assert.equal(P.readNumber('1 234 steps'), 1234);
  assert.equal(P.readNumber('none'), null);
});

test('out-of-range numbers are dropped, not saved', () => {
  const r = P.parsePayload({ steps: '900000', weight: '7', sleep: '30:00:00', active: '300' }, opt);
  assert.deepEqual(r.days['2026-12-15'], { activeKcal: 300 });
  assert.deepEqual(P.parsePayload({ hello: 'x' }, opt).days, {});
});

test('pounds, a date field and other field names', () => {
  const r = P.parsePayload({ date: '2026-12-14', Weight: '160 lb', 'Step Count': '5000', resting_hr: '58', distance: '5200' }, opt);
  assert.deepEqual(r.days, { '2026-12-14': { weight: 72.6, steps: 5000, distanceKm: 5.2, restingHr: 58 } });
  const many = P.parsePayload({ days: [{ date: '2026-12-13', steps: 1 }, { date: '2026-12-14', steps: 2 }, { steps: 3 }] }, opt);
  assert.deepEqual(many.days, { '2026-12-13': { steps: 1 }, '2026-12-14': { steps: 2 } });
});

test('request bodies: JSON, form and plain text', () => {
  assert.deepEqual(P.bodyToObject('{"steps": 5}', 'application/json'), { steps: 5 });
  assert.deepEqual(P.bodyToObject('steps=5&weight=72.4&steps=6', 'application/x-www-form-urlencoded'), { steps: '5\n6', weight: '72.4' });
  assert.deepEqual(P.bodyToObject('steps: 120\n300\nweight: 72.4 kg', 'text/plain'), { steps: '120\n300', weight: '72.4 kg' });
  assert.deepEqual(P.bodyToObject('', ''), {});
  assert.deepEqual(P.bodyToObject('{broken', 'application/json'), {});
});

test('Health Connect Webhook records (Android)', () => {
  const body = {
    timestamp: '2026-12-15T18:30:00.000+04:00', app_version: '1.2.3', timezone: 'Asia/Dubai',
    steps: [
      { count: 3000, start_time: '2026-12-15T08:00:00+04:00', end_time: '2026-12-15T09:00:00+04:00', metadata: { id: 'a1' } },
      { count: 2500, start_time: '2026-12-15T12:00:00+04:00', end_time: '2026-12-15T13:00:00+04:00', metadata: { id: 'a2' } },
      { count: 900, start_time: '2026-12-14T23:30:00+04:00', end_time: '2026-12-14T23:50:00+04:00', metadata: { id: 'a0' } },
    ],
    weight: [{ kilograms: 81.2, time: '2026-12-15T07:05:00+04:00', metadata: { id: 'w1' } }],
    active_calories: [{ calories: 210.4, start_time: '2026-12-15T08:00:00+04:00', end_time: '2026-12-15T09:00:00+04:00', metadata: { id: 'c1' } }],
    sleep: [{ session_end_time: '2026-12-15T06:40:00+04:00', duration_seconds: 27000, metadata: { id: 's1' }, stages: [
      { stage: 'light', start_time: 'x', end_time: 'y', duration_seconds: 14400 },
      { stage: 'awake', start_time: 'x', end_time: 'y', duration_seconds: 1800 },
      { stage: 'deep', start_time: 'x', end_time: 'y', duration_seconds: 10800 },
    ] }],
    deleted: [{ type: 'steps', id: 'old9' }],
  };
  assert.equal(P.isHealthConnect(body), true);
  const r = P.parsePayload(body, opt);
  assert.equal(r.kind, 'records');
  assert.equal(r.records.length, 6);
  assert.deepEqual(r.deleted, ['old9']);
  assert.equal(r.records.find((x) => x.id === 'sleepMin:s1').val, 420, 'awake time is not counted as sleep');
  const days = P.totalsFromRecords(r.records);
  assert.deepEqual(days['2026-12-15'], { weight: 81.2, steps: 5500, sleepMin: 420, activeKcal: 210 });
  assert.deepEqual(days['2026-12-14'], { steps: 900 });

  // The same record sent again (same id) replaces the old one when stored by id, so totals do not double.
  const byId = new Map();
  for (const rec of [...r.records, ...P.parsePayload(body, opt).records]) byId.set(rec.id, rec);
  assert.equal(P.totalsFromRecords([...byId.values()])['2026-12-15'].steps, 5500);
});

test('time stamps: an offset keeps the local day, UTC is moved to the time zone', () => {
  assert.equal(P.localDay('2026-12-15T23:30:00+04:00', 'UTC'), '2026-12-15');
  assert.equal(P.localDay('2026-12-15T21:30:00Z', 'Asia/Dubai'), '2026-12-16');
  assert.equal(P.localDay('nonsense', 'UTC'), null);
  const r = P.parsePayload({ timezone: 'UTC', steps: [{ count: 10, start_time: '2026-12-15T21:30:00Z', end_time: '2026-12-15T21:40:00Z' }] }, opt);
  assert.equal(r.records[0].day, '2026-12-16');
  assert.equal(r.records[0].id, 'steps:steps|2026-12-15T21:30:00Z', 'a record without an id gets one from its type and start time');
});

test('the newest weight of a day wins', () => {
  const days = P.totalsFromRecords([
    { kind: 'weight', day: '2026-12-15', at: '2026-12-15T03:00:00Z', val: 81.5 },
    { kind: 'weight', day: '2026-12-15', at: '2026-12-15T15:00:00Z', val: 81.0 },
    { kind: 'weight', day: '2026-12-15', at: '2026-12-15T09:00:00Z', val: 81.3 },
  ]);
  assert.equal(days['2026-12-15'].weight, 81);
});

test('describe gives a line a person can read', () => {
  assert.equal(P.describe({ steps: 8421, sleepMin: 430, activeKcal: 413, weight: 72.4 }), 'steps 8,421 · sleep 7 h 10 min · burned 413 kcal · weight 72.4 kg');
});

test('weight reminders: weigh-in, and a food log reminder for each meal', () => {
  const on = { on: true, remind: { on: true, weigh: '07:30', meals: { breakfast: '08:30', lunch: '13:30', snack: '17:00', dinner: '20:30' } } };
  const people = [
    { user: 'aaaaaaaa-1', role: 'tracker', profile: on, stats: {}, foodSlots: [] },
    { user: 'bbbbbbbb-2', role: 'partner', profile: on, stats: { weight: 80 }, foodSlots: [] },
    { user: 'cccccccc-3', role: 'partner', profile: { on: false }, stats: {}, foodSlots: [] },
    { user: 'dddddddd-4', role: 'partner', profile: { on: true, remind: { on: false } }, stats: {}, foodSlots: [] },
  ];
  const at = (h, m, extra = {}) => dueWeightReminders({ people, planOn: true, minutes: h * 60 + m, ...extra }).map((r) => r.key);
  assert.deepEqual(at(7, 33), ['wl-weigh-aaaaaaaa'], 'weigh-in: only the person who has not weighed in');
  assert.deepEqual(at(7, 45), [], 'outside the 10 minute window');
  // Four meals. The tracker gets none here: her iron plan already reminds her at each meal.
  assert.deepEqual(at(8, 31), ['wl-meal-breakfast-bbbbbbbb']);
  assert.deepEqual(at(13, 35), ['wl-meal-lunch-bbbbbbbb']);
  assert.deepEqual(at(17, 0), ['wl-meal-snack-bbbbbbbb']);
  assert.deepEqual(at(20, 39), ['wl-meal-dinner-bbbbbbbb']);
  assert.deepEqual(at(10, 30), [], 'no reminder between meals');
  // Without a running iron plan the tracker gets them too.
  assert.deepEqual(at(13, 30, { planOn: false }), ['wl-meal-lunch-aaaaaaaa', 'wl-meal-lunch-bbbbbbbb']);
  // A meal that is already logged gets no reminder. Other meals still do.
  people[1].foodSlots = ['lunch', 'other'];
  assert.deepEqual(at(13, 30), []);
  assert.deepEqual(at(20, 30), ['wl-meal-dinner-bbbbbbbb']);
  const r = dueWeightReminders({ people, planOn: true, minutes: 20 * 60 + 30 })[0];
  assert.deepEqual([r.user, r.title], ['bbbbbbbb-2', 'Dinner: log your food']);
  // Own times, defaults, and an older profile with one "food" time.
  const mine = [{ user: 'eeeeeeee-5', role: 'partner', profile: { on: true, remind: { meals: { breakfast: '06:15' } } }, stats: { weight: 1 }, foodSlots: [] }];
  assert.deepEqual(dueWeightReminders({ people: mine, minutes: 6 * 60 + 15 }).map((x) => x.key), ['wl-meal-breakfast-eeeeeeee']);
  assert.deepEqual(dueWeightReminders({ people: mine, minutes: 13 * 60 + 30 }).map((x) => x.key), ['wl-meal-lunch-eeeeeeee'], 'default time for a meal with no time set');
  const older = [{ user: 'ffffffff-6', role: 'partner', profile: { on: true, remind: { on: true, weigh: '07:30', food: '21:15' } }, stats: { weight: 1 }, foodSlots: [] }];
  assert.deepEqual(dueWeightReminders({ people: older, minutes: 21 * 60 + 15 }).map((x) => x.key), ['wl-meal-dinner-ffffffff']);
  assert.equal(dueWeightReminders({ people: [{ user: 'x', profile: { on: true } }], minutes: 7 * 60 + 30 }).length, 1, 'default weigh-in time applies');
});

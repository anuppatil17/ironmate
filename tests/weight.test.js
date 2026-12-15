import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../wl.js';
import { addDays } from '../core.js';

const T = '2026-12-15';

test('food list: every item is well formed and names are unique', () => {
  const names = new Set();
  let n = 0;
  for (const [title, items] of W.FOOD_GROUPS) {
    assert.ok(title && items.length >= 5, title);
    for (const it of items) {
      assert.equal(it.length, 4);
      assert.ok(typeof it[0] === 'string' && it[0].length <= 60, it[0]);
      assert.ok(typeof it[1] === 'string' && it[1].length <= 30, it[0]);
      assert.ok(it[2] >= 0 && it[2] <= 700, `${it[0]} kcal`);
      assert.ok(it[3] >= 0 && it[3] * 4 <= it[2] + 10, `${it[0]}: protein cannot give more calories than the food has`);
      assert.ok(!names.has(it[0]), `duplicate ${it[0]}`);
      names.add(it[0]); n++;
    }
  }
  assert.ok(n >= 80, `only ${n} foods`);
});

test('listEntry multiplies a portion and fits the database limits', () => {
  const roti = W.FOOD_GROUPS[0][1][0];
  const e = W.listEntry(roti, 2);
  assert.equal(e.kcal, 200);
  assert.equal(e.p, 6);
  assert.match(e.qty, /^2 × /);
  assert.equal(W.listEntry(roti, 99).kcal, 100, 'unknown portion falls back to 1');
  for (const [, items] of W.FOOD_GROUPS) for (const it of items) for (const q of W.PORTIONS) {
    const v = W.cleanFood({ ...W.listEntry(it, q), slot: 'lunch' });
    assert.ok(v && v.qty.length <= 40 && v.name.length <= 60, it[0]);
  }
});

test('cleanFood and parseFood refuse bad input', () => {
  assert.equal(W.cleanFood({ name: '', kcal: 100 }), null);
  assert.equal(W.cleanFood({ name: 'x', kcal: -1 }), null);
  assert.equal(W.cleanFood({ name: 'x', kcal: 99999 }), null);
  assert.equal(W.cleanFood({ name: 'x', kcal: 100, slot: 'hack' }).slot, 'other');
  assert.equal(W.parseFood({ name: 'Sandwich', kcal: '250', p: '', slot: 'lunch' }).value.kcal, 250);
  assert.equal(W.parseFood({ name: 'Sandwich', kcal: 'abc' }).ok, false);
  assert.equal(W.parseFood({ name: '', kcal: '10' }).ok, false);
  assert.equal(W.parseFood({ name: 'x', kcal: '10', p: '900' }).ok, false);
});

test('meal ideas are sorted by lowest calories', () => {
  const ideas = W.mealIdeas('lunch', 'nonveg');
  assert.ok(ideas.length >= 10);
  for (let i = 1; i < ideas.length; i++) assert.ok(ideas[i - 1].n.kcal <= ideas[i].n.kcal);
  assert.ok(W.mealIdeas('lunch', 'veg').every((x) => !x.meal.nonveg));
});

test('profile: the app never accepts an unsafe target or goal', () => {
  const base = { needStart: true, today: T };
  assert.equal(W.parseProfile({}, base).ok, false, 'weight is needed at the start');
  assert.equal(W.parseProfile({ startKg: '70', kcalTarget: '800' }, base).ok, false, 'under 1000 kcal is refused');
  assert.match(W.parseProfile({ startKg: '70', kcalTarget: '800' }, base).error, /doctor/);
  const low = W.parseProfile({ startKg: '70', kcalTarget: '1100' }, base);
  assert.ok(low.ok && low.notes.length === 1 && /doctor|dietitian/.test(low.notes[0]), 'under 1200 is saved with a note');
  assert.equal(W.parseProfile({ startKg: '70', kcalTarget: '1800' }, base).notes.length, 0);
  // 160 cm: BMI 18.5 is 47.4 kg
  assert.equal(W.minGoalKg(160), 47.4);
  assert.equal(W.parseProfile({ startKg: '60', heightCm: '160', goalKg: '45' }, base).ok, false, 'goal below a healthy BMI is refused');
  assert.equal(W.parseProfile({ startKg: '60', heightCm: '160', goalKg: '52' }, base).ok, true);
  assert.equal(W.parseProfile({ startKg: '10' }, base).ok, false);
  const ok = W.parseProfile({ startKg: '72,5', goalKg: '68', remindOn: 'on', weigh: '06:45', rm_breakfast: '09:00', rm_dinner: '21:00', rm_lunch: 'bad' }, base);
  assert.deepEqual(ok.value, { on: true, startDate: T, startKg: 72.5, goalKg: 68, heightCm: null, kcalTarget: null, remind: { on: true, weigh: '06:45', meals: { breakfast: '09:00', lunch: '13:30', snack: '17:00', dinner: '21:00' } } });
  // Changing goals later keeps the start weight and date, and uses the saved height for the goal check.
  const old = { ...ok.value, heightCm: 160, startDate: '2026-12-01' };
  const later = W.parseProfile({ goalKg: '66', kcalTarget: '1700' }, { today: T, old });
  assert.equal(later.value.startKg, 72.5);
  assert.equal(later.value.startDate, '2026-12-01');
  assert.equal(later.value.remind.on, false, 'unticked box turns reminders off');
  assert.deepEqual(later.value.remind.meals, ok.value.remind.meals, 'meal times stay when the form does not send them');
  assert.equal(W.parseProfile({ goalKg: '40' }, { today: T, old }).ok, false);
});

test('cleanProfile drops junk from the server', () => {
  const p = W.cleanProfile({ on: 'yes', startKg: 9999, goalKg: '70', kcalTarget: 300, remind: { weigh: '99:99' } });
  assert.equal(p.on, false);
  assert.equal(p.startKg, null);
  assert.equal(p.goalKg, 70);
  assert.equal(p.kcalTarget, null, 'a stored target under 1000 is ignored');
  assert.equal(p.remind.weigh, '07:30');
  assert.deepEqual(p.remind.meals, { breakfast: '08:30', lunch: '13:30', snack: '17:00', dinner: '20:30' }, 'four meal reminders by default');
  assert.equal(W.cleanProfile({ remind: { food: '21:15' } }).remind.meals.dinner, '21:15', 'an older single food time becomes the dinner time');
  assert.deepEqual(W.REMIND_MEALS.map((m) => m.label), ['Breakfast', 'Lunch', 'Evening snack', 'Dinner']);
});

test('stats: parse, clean and merge', () => {
  assert.deepEqual(W.parseStats({ weight: '72.44' }, ['weight']).patch, { weight: 72.4 });
  assert.deepEqual(W.parseStats({ weight: '' }, ['weight']).patch, { weight: null });
  assert.equal(W.parseStats({ weight: '700' }, ['weight']).ok, false);
  assert.deepEqual(W.parseStats({ sleepH: '7', sleepM: '30', steps: '8000' }, ['sleepMin', 'steps']).patch, { sleepMin: 450, steps: 8000 });
  assert.equal(W.parseStats({ sleepH: '7', sleepM: '75' }, ['sleepMin']).ok, false);
  assert.equal(W.parseStats({ sleepH: '20', sleepM: '0' }, ['sleepMin']).ok, false);
  assert.deepEqual(W.cleanStats({ weight: 72.4, steps: -5, junk: 1, manual: ['weight', 'steps', 'x'] }), { weight: 72.4, manual: ['weight'] });

  let d = W.applyStatsPatch({}, { steps: 4000, weight: 70 }, false); // from the phone
  assert.deepEqual(d, { weight: 70, steps: 4000 });
  d = W.applyStatsPatch(d, { weight: 70.6 }, true); // typed by hand
  assert.deepEqual(d.manual, ['weight']);
  d = W.applyStatsPatch(d, { weight: 69, steps: 9000 }, false); // phone again
  assert.equal(d.weight, 70.6, 'a typed number is never replaced by the phone');
  assert.equal(d.steps, 9000);
  d = W.applyStatsPatch(d, { weight: null }, true);
  assert.equal(d.weight, undefined);
  assert.equal(d.manual, undefined);
  d = W.applyStatsPatch(d, { weight: 69 }, false);
  assert.equal(d.weight, 69, 'after removing the typed number the phone can fill it again');
});

test('dayCalories adds the food log and the iron plan meals', () => {
  const entries = [{ kcal: 220, p: 4 }, { kcal: 200, p: 6 }];
  assert.deepEqual(W.dayCalories(entries, null, 1800), { logged: 420, plan: 0, total: 420, protein: 10, target: 1800, left: 1380, over: 0, pct: 23 });
  const c = W.dayCalories(entries, { kcal: 1500, p: 40 }, 1800);
  assert.equal(c.total, 1920);
  assert.equal(c.over, 120);
  assert.equal(c.left, 0);
  assert.equal(c.pct, 100);
  assert.equal(W.dayCalories([], null, null).target, null);
});

test('weight trend: average, pace and goal', () => {
  const stats = {};
  // 30 days, losing 0.1 kg a day from 80 kg, weigh-in every day
  for (let i = 29; i >= 0; i--) stats[addDays(T, -i)] = { weight: Math.round((80 - (29 - i) * 0.1) * 10) / 10 };
  const series = W.weightSeries(stats, addDays(T, -29), T);
  assert.equal(series.length, 30);
  const avg = W.movingAverage(series);
  assert.equal(avg[0].kg, 80);
  assert.equal(avg[29].kg, 77.4, 'mean of the last 7 weigh-ins: 77.7 … 77.1');
  assert.equal(W.pacePerWeek(series, T), -0.7);
  const sm = W.trendSummary(stats, { on: true, startDate: addDays(T, -29), startKg: 80, goalKg: 75 }, T);
  assert.equal(sm.now, 77.4);
  assert.equal(sm.change, -2.6);
  assert.equal(sm.toGoal, 2.4);
  assert.equal(sm.fast, false);
  assert.equal(sm.reached, false);

  const fast = {};
  for (let i = 20; i >= 0; i--) fast[addDays(T, -i)] = { weight: 80 - (20 - i) * 0.25 };
  assert.equal(W.trendSummary(fast, { on: true, startKg: 80 }, T).fast, true, '1.75 kg a week shows the safety note');

  assert.equal(W.pacePerWeek(series.slice(-3), T), null, 'three weigh-ins are not enough for a pace');
  const few = W.trendSummary({ [T]: { weight: 70 } }, { on: true, startKg: 70, goalKg: 70 }, T);
  assert.equal(few.pace, null);
  assert.equal(few.reached, true);
  assert.equal(W.trendSummary({}, { on: true }, T).now, null);
});

test('moving average uses calendar days, not the number of entries', () => {
  const s = [{ date: '2026-12-01', kg: 80 }, { date: '2026-12-02', kg: 79 }, { date: '2026-12-14', kg: 78 }, { date: '2026-12-15', kg: 77 }];
  assert.deepEqual(W.movingAverage(s).map((x) => x.kg), [80, 79.5, 78, 77.5]);
});

test('week rows and recent foods', () => {
  const stats = { [T]: { weight: 70, steps: 5000, sleepMin: 420 } };
  const food = { [T]: [{ name: 'Poha', qty: '1 katori', kcal: 220, p: 4 }], [addDays(T, -1)]: [{ name: 'Poha', qty: '1 katori', kcal: 220, p: 4 }, { name: 'Tea', qty: '', kcal: 70, p: 1 }] };
  const rows = W.weekRows(stats, food, (d) => (d === T ? { kcal: 300, p: 10 } : null), T, 1800);
  assert.equal(rows.length, 7);
  assert.equal(rows[6].date, T);
  assert.equal(rows[6].kcal, 520);
  assert.equal(rows[5].kcal, 290);
  assert.equal(rows[0].kcal, null, 'a day with nothing logged shows no number, not zero');
  assert.deepEqual(W.recentFoods(food).map((f) => f.name), ['Poha', 'Tea']);
});

test('small helpers', () => {
  assert.equal(W.bmi(70, 175), 22.9);
  assert.equal(W.fmtSleep(430), '7 h 10 min');
  assert.equal(W.fmtSleep(420), '7 h');
  assert.equal(W.fmtSleep(45), '45 min');
  assert.equal(W.fmtSleep(null), '–');
});

test('calorie estimate: Mifflin-St Jeor, activity, slow pace and a floor', () => {
  // Worked example: woman, 36 years, 54.55 kg, 165.1 cm -> 545.5 + 1031.9 - 180 - 161 = 1236 at rest
  const keep = W.estimateCalories({ sex: 'f', age: 36, kg: 54.55, heightCm: 165.1, activity: 'low', pace: 'keep' });
  assert.equal(keep.resting, 1240);
  assert.equal(keep.maintain, 1500, '1236 x 1.2 = 1484, rounded to the nearest 50');
  assert.equal(keep.target, 1500);
  // man, 44 years, 84 kg, 176 cm -> 840 + 1100 - 220 + 5 = 1725 at rest; x 1.55 = 2674
  const man = W.estimateCalories({ sex: 'm', age: '44', kg: '84', heightCm: '176', activity: 'moderate', pace: 'steady' });
  assert.deepEqual([man.resting, man.maintain, man.target, man.raised], [1730, 2650, 2150, false]);
  // the same person: a woman needs 166 kcal less at rest than a man
  const woman = W.estimateCalories({ sex: 'f', age: 44, kg: 84, heightCm: 176, activity: 'moderate', pace: 'steady' });
  assert.equal(woman.maintain, 2400);
  // slow pace cuts 250, steady cuts 500; nothing faster is offered
  assert.deepEqual(W.PACES.map((p) => p.cut), [0, 250, 500]);
  assert.equal(W.estimateCalories({ sex: 'f', age: 35, kg: 68.2, heightCm: 160, activity: 'light', pace: 'slow' }).target, 1600);
  // the floor: never under 1200 for a woman, 1500 for a man
  const low = W.estimateCalories({ sex: 'f', age: 35, kg: 68.2, heightCm: 160, activity: 'low', pace: 'steady' });
  assert.deepEqual([low.maintain, low.target, low.raised], [1600, 1200, true]);
  // man, 60 years, 60 kg, 165 cm: 600 + 1031 - 300 + 5 = 1336 at rest; x 1.2 = 1603
  const lowMan = W.estimateCalories({ sex: 'm', age: 60, kg: 60, heightCm: 165, activity: 'low', pace: 'steady' });
  assert.deepEqual([lowMan.maintain, lowMan.target, lowMan.raised], [1600, 1500, true]);
  // a daily need already under the floor: no cut at all
  const tiny = W.estimateCalories({ sex: 'f', age: 60, kg: 45, heightCm: 150, activity: 'low', pace: 'steady' });
  assert.deepEqual([tiny.maintain, tiny.target, tiny.raised], [1100, 1100, true]);
  // every result can be saved as a target
  for (const sex of ['f', 'm']) for (const a of W.ACTIVITY) for (const p of W.PACES) for (const kg of [40, 70, 150]) {
    const r = W.estimateCalories({ sex, age: 30, kg, heightCm: 165, activity: a.key, pace: p.key });
    assert.ok(r.ok && r.target >= W.KCAL[0] && r.target <= W.KCAL[1], JSON.stringify(r));
    assert.ok(r.target <= r.maintain || r.target === W.KCAL[0], `the target is never above the daily need: ${JSON.stringify(r)}`);
    assert.ok(p.cut === 0 || r.target >= Math.min(r.floor, r.maintain), `never under the floor: ${JSON.stringify(r)}`);
    assert.equal(W.parseProfile({ startKg: String(kg), kcalTarget: String(r.target) }, { needStart: true, today: T }).ok, true);
  }
});

test('calorie estimate asks for what is missing and is for adults only', () => {
  const base = { sex: 'f', age: 35, kg: 68, heightCm: 160, activity: 'light', pace: 'slow' };
  assert.match(W.estimateCalories({ ...base, sex: '' }).error, /woman or man/);
  assert.match(W.estimateCalories({ ...base, age: '' }).error, /age/);
  assert.match(W.estimateCalories({ ...base, age: 16 }).error, /adults/);
  assert.match(W.estimateCalories({ ...base, age: 95 }).error, /doctor/);
  assert.match(W.estimateCalories({ ...base, heightCm: '' }).error, /height/);
  assert.match(W.estimateCalories({ ...base, kg: '' }).error, /weight/);
  assert.match(W.estimateCalories({ ...base, activity: 'x' }).error, /active/);
  assert.match(W.estimateCalories({ ...base, pace: 'fast' }).error, /Choose what you want/);
});

test('calculator answers are kept with the goals', () => {
  const r = W.parseProfile({ startKg: '70', cSex: 'f', cAge: '35', cActivity: 'light', cPace: 'slow' }, { needStart: true, today: T });
  assert.deepEqual(r.value.calc, { sex: 'f', age: 35, activity: 'light', pace: 'slow' });
  assert.equal(W.cleanProfile({ on: true, calc: { sex: 'x', age: 5, activity: 'no' } }).calc, undefined);
  const later = W.parseProfile({ goalKg: '66' }, { today: T, old: r.value });
  assert.deepEqual(later.value.calc, r.value.calc, 'kept when the form does not send them');
});

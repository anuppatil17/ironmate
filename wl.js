// IronMate — weight journey: data and pure logic.
// No DOM and no network here, so this file can be unit tested with Node.
import { SLOTS, isISO, addDays, diffDays, optionsFor, nutrition } from './core.js';

/* ------------------------------------------------------------------ */
/* Limits and safety numbers                                           */
/* ------------------------------------------------------------------ */

export const KG = [25, 300];
export const CM = [120, 230];
export const KCAL = [1000, 5000]; // the app does not accept a daily target under 1000 kcal
export const LOW_KCAL = 1200; // under this, the app asks the person to check with a doctor
export const MIN_GOAL_BMI = 18.5; // a goal weight under this BMI is not accepted
export const FAST_KG_PER_WEEK = 1; // losing faster than this shows a "talk to your doctor" note

export const FOOD_SLOTS = SLOTS.map((s) => ({ key: s.key, label: s.short })).concat([{ key: 'other', label: 'Other' }]);
const SLOT_KEYS = FOOD_SLOTS.map((s) => s.key);

/** Daily numbers a person can type, or that come from the phone's health app. */
export const STAT_FIELDS = [
  { key: 'weight', label: 'Weight', unit: 'kg', lo: KG[0], hi: KG[1], dec: 1 },
  { key: 'steps', label: 'Steps', unit: 'steps', lo: 0, hi: 100000, dec: 0 },
  { key: 'sleepMin', label: 'Sleep', unit: 'min', lo: 0, hi: 960, dec: 0 },
  { key: 'activeKcal', label: 'Calories burned by activity', unit: 'kcal', lo: 0, hi: 6000, dec: 0 },
  { key: 'exerciseMin', label: 'Exercise', unit: 'min', lo: 0, hi: 600, dec: 0 },
  { key: 'distanceKm', label: 'Distance', unit: 'km', lo: 0, hi: 200, dec: 1 },
  { key: 'restingHr', label: 'Resting heart rate', unit: 'bpm', lo: 25, hi: 220, dec: 0 },
];
const STAT = Object.fromEntries(STAT_FIELDS.map((f) => [f.key, f]));
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const round = (v, dec) => { const m = 10 ** dec; return Math.round(v * m) / m; };
const numOrNull = (v) => {
  if (v == null) return null;
  const s = String(v).trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

/* ------------------------------------------------------------------ */
/* Common foods for the food log                                       */
/* [name, one portion, kcal, protein g]                                */
/* Rounded, typical home-style values (Indian Food Composition Tables  */
/* 2017 for raw foods, usual household recipes and portions). They are */
/* estimates. Oil, ghee and sugar change the number a lot.             */
/* ------------------------------------------------------------------ */

export const FOOD_GROUPS = [
  ['Roti, rice and breakfast', [
    ['Roti / chapati (no ghee)', '1 medium', 100, 3], ['Roti with ghee', '1 medium', 125, 3], ['Plain paratha', '1 medium', 200, 4],
    ['Aloo paratha', '1 medium', 280, 6], ['Bajra or jowar roti', '1 medium', 115, 3], ['Cooked rice', '1 katori', 190, 4],
    ['Brown rice, cooked', '1 katori', 170, 4], ['Khichdi', '1 katori', 200, 7], ['Curd rice', '1 katori', 220, 6],
    ['Veg pulao', '1 katori', 230, 5], ['Poha', '1 katori', 220, 4], ['Upma', '1 katori', 210, 5],
    ['Idli', '1 piece', 60, 2], ['Plain dosa', '1 medium', 150, 3], ['Masala dosa', '1 piece', 330, 6],
    ['Besan or moong chilla', '1 medium', 130, 7], ['Oats cooked in milk', '1 katori', 190, 8], ['Bread', '1 slice', 70, 2],
    ['Bread with butter', '1 slice', 110, 2],
  ]],
  ['Dal, sabzi and curry', [
    ['Dal (thin, home style)', '1 katori', 130, 8], ['Dal fry / tadka dal', '1 katori', 180, 9], ['Sambar', '1 katori', 120, 5],
    ['Rajma or chole curry', '1 katori', 220, 10], ['Dry sabzi (little oil)', '1 katori', 110, 3], ['Sabzi with gravy', '1 katori', 160, 4],
    ['Palak or methi sabzi', '1 katori', 110, 4], ['Aloo sabzi', '1 katori', 180, 3], ['Mixed veg salad', '1 katori', 35, 1],
    ['Sprouts salad', '1 katori', 110, 8], ['Vegetable soup', '1 bowl', 80, 3],
  ]],
  ['Egg, chicken, fish and paneer', [
    ['Boiled egg', '1 egg', 75, 6], ['Omelette (2 eggs, 1 tsp oil)', '1 piece', 200, 13], ['Egg bhurji (2 eggs)', '1 katori', 220, 13],
    ['Chicken curry', '1 katori', 250, 22], ['Grilled or tandoori chicken', '100 g', 170, 28], ['Fish curry', '1 katori', 220, 20],
    ['Fried fish', '1 piece', 220, 17], ['Mutton curry', '1 katori', 300, 20], ['Chicken biryani', '1 plate', 480, 22],
    ['Paneer (plain)', '50 g', 130, 9], ['Paneer sabzi', '1 katori', 280, 13], ['Soya chunk curry', '1 katori', 190, 16],
    ['Tofu', '100 g', 80, 9],
  ]],
  ['Milk, curd and drinks', [
    ['Toned milk', '1 glass (250 ml)', 150, 8], ['Full cream milk', '1 glass (250 ml)', 180, 8], ['Curd / dahi', '1 katori', 90, 5],
    ['Buttermilk / chaas', '1 glass', 45, 2], ['Sweet lassi', '1 glass', 200, 6], ['Tea with milk and sugar', '1 cup', 70, 1],
    ['Tea with milk, no sugar', '1 cup', 35, 1], ['Coffee with milk and sugar', '1 cup', 85, 2], ['Black coffee or green tea', '1 cup', 5, 0],
    ['Nimbu pani with sugar', '1 glass', 60, 0], ['Coconut water', '1 glass', 50, 1], ['Fruit juice', '1 glass', 120, 1],
    ['Soft drink', '1 can (330 ml)', 140, 0], ['Whey protein in water', '1 scoop', 120, 24],
  ]],
  ['Fruit, nuts and seeds', [
    ['Banana', '1 medium', 105, 1], ['Apple', '1 medium', 95, 0], ['Orange or mosambi', '1 medium', 60, 1],
    ['Guava', '1 medium', 60, 2], ['Papaya', '1 katori', 60, 1], ['Mango', '1 medium', 150, 1],
    ['Pomegranate', '1 katori', 110, 2], ['Watermelon', '1 katori', 45, 1], ['Grapes', '1 katori', 100, 1],
    ['Dates', '2 pieces', 50, 0], ['Almonds', '10 pieces', 70, 3], ['Peanuts, roasted', '1 handful (30 g)', 170, 8],
    ['Roasted chana', '1 handful (30 g)', 110, 6], ['Mixed seeds', '1 tbsp', 55, 2],
  ]],
  ['Snacks, sweets and outside food', [
    ['Samosa', '1 piece', 250, 4], ['Vada pav', '1 piece', 290, 6], ['Pakora / bhajiya', '4 pieces', 220, 4],
    ['Pav bhaji', '1 plate', 400, 9], ['Dhokla', '2 pieces', 120, 4], ['Bhel puri', '1 plate', 200, 5],
    ['Biscuits (Marie type)', '2 pieces', 50, 1], ['Cream biscuits', '2 pieces', 100, 1], ['Namkeen / sev', '1 handful (30 g)', 160, 4],
    ['Gulab jamun', '1 piece', 150, 2], ['Ladoo', '1 piece', 180, 3], ['Kheer', '1 katori', 220, 6],
    ['Ice cream', '1 scoop', 140, 2], ['Chocolate', '1 small bar (40 g)', 210, 3], ['Pizza', '1 slice', 280, 11],
    ['Burger', '1 piece', 350, 14], ['French fries', '1 medium pack', 360, 4], ['Instant noodles', '1 pack', 310, 7],
  ]],
  ['Extras', [
    ['Ghee', '1 tsp', 45, 0], ['Oil', '1 tsp', 45, 0], ['Butter', '1 tsp', 35, 0], ['Sugar', '1 tsp', 20, 0],
    ['Jaggery', '1 small piece (10 g)', 35, 0], ['Honey', '1 tsp', 20, 0], ['Pickle', '1 tsp', 15, 0], ['Papad, roasted', '1 piece', 40, 2],
  ]],
];

export const PORTIONS = [0.5, 1, 1.5, 2, 3];
export const portionLabel = (x) => ({ 0.5: '½', 1: '1', 1.5: '1½', 2: '2', 3: '3' }[x] || String(x));

/** One food from the list, as a log entry for `times` portions. */
export function listEntry(item, times = 1) {
  const t = PORTIONS.includes(Number(times)) ? Number(times) : 1;
  const [name, unit, kcal, protein] = item;
  return { name, qty: `${portionLabel(t)} × ${unit}`, kcal: Math.round(kcal * t), p: round(protein * t, 1) };
}

/** Meals from the IronMate meal library for one meal time, lowest calories first. */
export function mealIdeas(slot, diet = 'nonveg') {
  return optionsFor(slot, diet).map((m) => ({ meal: m, n: nutrition(m) })).sort((a, b) => a.n.kcal - b.n.kcal || b.n.fe - a.n.fe);
}

/* ------------------------------------------------------------------ */
/* Cleaning: data from a form or from the server is never trusted      */
/* ------------------------------------------------------------------ */

export function cleanFood(e) {
  const d = e && typeof e === 'object' ? e : {};
  const name = String(d.name || '').trim().slice(0, 60);
  const kcal = Math.round(Number(d.kcal));
  if (!name || !(kcal >= 0 && kcal <= 5000)) return null;
  const p = Number(d.p);
  const out = { slot: SLOT_KEYS.includes(d.slot) ? d.slot : 'other', name, qty: String(d.qty || '').trim().slice(0, 40), kcal, p: p >= 0 && p <= 300 ? round(p, 1) : 0 };
  if (d.id != null) out.id = d.id;
  return out;
}

/** Read the "my own food" form. */
export function parseFood(form) {
  const name = String(form.name || '').trim();
  const kcal = numOrNull(form.kcal);
  const p = numOrNull(form.p);
  if (!name) return { ok: false, error: 'Type the name of the food.' };
  if (kcal === null || Number.isNaN(kcal) || kcal < 0 || kcal > 5000) return { ok: false, error: 'Calories should be a number between 0 and 5000.' };
  if (p !== null && (Number.isNaN(p) || p < 0 || p > 300)) return { ok: false, error: 'Protein should be a number between 0 and 300 g.' };
  return { ok: true, value: cleanFood({ slot: form.slot, name, qty: form.qty, kcal, p: p || 0 }) };
}

export function cleanStats(doc) {
  const d = doc && typeof doc === 'object' ? doc : {};
  const out = {};
  for (const f of STAT_FIELDS) {
    const v = Number(d[f.key]);
    if (d[f.key] != null && Number.isFinite(v) && v >= f.lo && v <= f.hi) out[f.key] = round(v, f.dec);
  }
  const manual = Array.isArray(d.manual) ? d.manual.filter((k) => STAT[k] && out[k] != null) : [];
  if (manual.length) out.manual = manual;
  return out;
}

/** Read the daily numbers form. An empty box means "remove my number". Returns a patch: { key: number | null }. */
export function parseStats(form, keys = STAT_FIELDS.map((f) => f.key)) {
  const patch = {};
  for (const key of keys) {
    const f = STAT[key];
    if (!f || !(key in form) && !(key === 'sleepMin' && ('sleepH' in form || 'sleepM' in form))) continue;
    let v;
    if (key === 'sleepMin' && ('sleepH' in form || 'sleepM' in form)) {
      const h = numOrNull(form.sleepH), m = numOrNull(form.sleepM);
      if (h === null && m === null) v = null;
      else if (Number.isNaN(h) || Number.isNaN(m) || (m || 0) > 59 || (h || 0) < 0 || (m || 0) < 0) v = NaN;
      else v = (h || 0) * 60 + (m || 0);
    } else v = numOrNull(form[key]);
    if (v === null) { patch[key] = null; continue; }
    if (Number.isNaN(v) || v < f.lo || v > f.hi) {
      const range = key === 'sleepMin' ? 'between 0 and 16 hours' : `between ${f.lo} and ${f.hi}${f.unit && f.unit !== 'steps' ? ' ' + f.unit : ''}`;
      return { ok: false, error: `${f.label} should be ${range}.` };
    }
    patch[key] = round(v, f.dec);
  }
  return { ok: true, patch };
}

// One weigh-in reminder and four food log reminders a day. Each food reminder is skipped when that meal is already logged.
export const REMIND_MEALS = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'snack', label: 'Evening snack' },
  { key: 'dinner', label: 'Dinner' },
];
export const DEFAULT_REMIND = { on: true, weigh: '07:30', meals: { breakfast: '08:30', lunch: '13:30', snack: '17:00', dinner: '20:30' } };
function cleanMeals(m, oldFood) {
  const d = m && typeof m === 'object' ? m : {};
  const out = {};
  for (const x of REMIND_MEALS) out[x.key] = HHMM.test(d[x.key]) ? d[x.key] : DEFAULT_REMIND.meals[x.key];
  if (!HHMM.test(d.dinner) && HHMM.test(oldFood)) out.dinner = oldFood; // older profiles had one "food" time
  return out;
}

/* ------------------------------------------------------------------ */
/* Calorie estimate                                                    */
/* Resting need: Mifflin-St Jeor equation (1990), for adults.          */
/*   women: 10 x kg + 6.25 x cm - 5 x age - 161                        */
/*   men:   10 x kg + 6.25 x cm - 5 x age + 5                          */
/* Daily need = resting need x activity factor.                        */
/* It is an estimate. A real person can be 10% above or below it.      */
/* ------------------------------------------------------------------ */

export const ACTIVITY = [
  { key: 'low', label: 'Mostly sitting (desk work, little exercise)', f: 1.2 },
  { key: 'light', label: 'Lightly active (walks or light exercise 1 to 3 days a week)', f: 1.375 },
  { key: 'moderate', label: 'Active (exercise 3 to 5 days a week)', f: 1.55 },
  { key: 'high', label: 'Very active (hard exercise 6 to 7 days a week)', f: 1.725 },
];
// The app offers no faster pace than about half a kilo a week (500 kcal a day less).
export const PACES = [
  { key: 'keep', label: 'Keep my weight', cut: 0 },
  { key: 'slow', label: 'Lose slowly: about 0.25 kg a week', cut: 250 },
  { key: 'steady', label: 'Lose steadily: about 0.5 kg a week', cut: 500 },
];
// The app never suggests less than this for weight loss.
export const KCAL_FLOOR = { f: 1200, m: 1500 };
export const CALC_AGE = [18, 80];

export function cleanCalc(c) {
  const d = c && typeof c === 'object' ? c : {};
  const age = Math.round(Number(d.age));
  const out = {};
  if (d.sex === 'f' || d.sex === 'm') out.sex = d.sex;
  if (age >= CALC_AGE[0] && age <= CALC_AGE[1]) out.age = age;
  if (ACTIVITY.some((a) => a.key === d.activity)) out.activity = d.activity;
  if (PACES.some((p) => p.key === d.pace)) out.pace = d.pace;
  return Object.keys(out).length ? out : null;
}

/**
 * Daily calorie estimate. Input: { sex: 'f' | 'm', age, kg, heightCm, activity, pace }.
 * Returns { ok: false, error } or
 *   { ok: true, resting, maintain, target, floor, raised, cut, inputs }
 *   maintain = calories to keep the weight; target = maintain minus the cut, never under the floor.
 */
export function estimateCalories(form) {
  const sex = form.sex === 'f' || form.sex === 'm' ? form.sex : null;
  const age = numOrNull(form.age), kg = numOrNull(form.kg), cm = numOrNull(form.heightCm);
  const act = ACTIVITY.find((a) => a.key === form.activity) || null;
  const pace = PACES.find((p) => p.key === form.pace) || null;
  if (!sex) return { ok: false, error: 'Choose woman or man. The formula needs it.' };
  if (age === null || Number.isNaN(age)) return { ok: false, error: 'Type your age in years.' };
  if (age < CALC_AGE[0]) return { ok: false, error: 'This calculator is for adults. Under 18, please ask a doctor for the number.' };
  if (age > CALC_AGE[1]) return { ok: false, error: `This calculator works up to age ${CALC_AGE[1]}. Please ask a doctor for the number.` };
  if (kg === null || Number.isNaN(kg) || kg < KG[0] || kg > KG[1]) return { ok: false, error: 'Type your weight first. It is needed for the estimate.' };
  if (cm === null || Number.isNaN(cm) || cm < CM[0] || cm > CM[1]) return { ok: false, error: `Type your height in cm first (between ${CM[0]} and ${CM[1]}). It is needed for the estimate.` };
  if (!act) return { ok: false, error: 'Choose how active you are.' };
  if (!pace) return { ok: false, error: 'Choose what you want: keep your weight or lose slowly.' };
  const resting = 10 * kg + 6.25 * cm - 5 * Math.round(age) + (sex === 'm' ? 5 : -161);
  const maintainRaw = resting * act.f;
  const r50 = (v) => Math.round(v / 50) * 50;
  const maintain = r50(maintainRaw);
  const floor = KCAL_FLOOR[sex];
  let target = maintain, raised = false;
  if (pace.cut > 0) {
    // Never under the floor. If the daily need is already under the floor, no cut is suggested at all.
    const lowest = Math.min(floor, maintain);
    target = Math.max(r50(maintainRaw - pace.cut), lowest);
    raised = target > r50(maintainRaw - pace.cut);
  }
  target = Math.max(KCAL[0], Math.min(KCAL[1], target));
  return { ok: true, resting: Math.round(resting / 10) * 10, maintain, target, floor, raised, cut: pace.cut, inputs: { sex, age: Math.round(age), activity: act.key, pace: pace.key } };
}

export function cleanProfile(doc) {
  const d = doc && typeof doc === 'object' ? doc : {};
  const inR = (v, r) => (v != null && Number(v) >= r[0] && Number(v) <= r[1] ? Number(v) : null);
  const r = d.remind && typeof d.remind === 'object' ? d.remind : {};
  return {
    on: d.on === true,
    startDate: isISO(d.startDate) ? d.startDate : null,
    startKg: inR(d.startKg, KG) === null ? null : round(Number(d.startKg), 1),
    goalKg: inR(d.goalKg, KG) === null ? null : round(Number(d.goalKg), 1),
    heightCm: inR(d.heightCm, CM) === null ? null : Math.round(Number(d.heightCm)),
    kcalTarget: inR(d.kcalTarget, KCAL) === null ? null : Math.round(Number(d.kcalTarget)),
    remind: { on: r.on !== false, weigh: HHMM.test(r.weigh) ? r.weigh : DEFAULT_REMIND.weigh, meals: cleanMeals(r.meals, r.food) },
    ...(cleanCalc(d.calc) ? { calc: cleanCalc(d.calc) } : {}),
  };
}

export function bmi(kg, cm) {
  if (!(kg > 0) || !(cm > 0)) return null;
  return round(kg / (cm / 100) ** 2, 1);
}
/** Lowest goal weight the app accepts for a height. */
export function minGoalKg(cm) {
  return cm > 0 ? Math.ceil(MIN_GOAL_BMI * (cm / 100) ** 2 * 10) / 10 : null;
}

/**
 * Read the goals form. `needStart` is true the first time (current weight is required).
 * Returns { ok, value, error, notes }. Notes are shown, but do not stop saving.
 */
export function parseProfile(form, { needStart = false, today, old = {} } = {}) {
  const g = (k) => numOrNull(form[k]);
  const startKg = g('startKg'), goalKg = g('goalKg'), heightCm = g('heightCm'), kcal = g('kcalTarget');
  const bad = (v, r) => v !== null && (Number.isNaN(v) || v < r[0] || v > r[1]);
  if (needStart && startKg === null) return { ok: false, error: 'Type your weight today in kg.' };
  if (bad(startKg, KG)) return { ok: false, error: `Weight should be between ${KG[0]} and ${KG[1]} kg.` };
  if (bad(heightCm, CM)) return { ok: false, error: `Height should be between ${CM[0]} and ${CM[1]} cm.` };
  if (bad(goalKg, KG)) return { ok: false, error: `Goal weight should be between ${KG[0]} and ${KG[1]} kg.` };
  if (kcal !== null && (Number.isNaN(kcal) || kcal > KCAL[1])) return { ok: false, error: `The daily calorie target should be between ${KCAL[0]} and ${KCAL[1]}.` };
  if (kcal !== null && kcal < KCAL[0]) return { ok: false, error: `A target under ${KCAL[0]} kcal a day is too low to use without a doctor. Please ask your doctor or dietitian for a number.` };
  const cm = heightCm ?? old.heightCm ?? null;
  const floor = minGoalKg(cm);
  if (goalKg !== null && floor !== null && goalKg < floor) return { ok: false, error: `For your height, a goal under ${floor} kg is below the healthy range. Please choose a higher goal, or ask your doctor.` };
  const notes = [];
  if (kcal !== null && kcal < LOW_KCAL) notes.push(`${kcal} kcal a day is a low target. Please check it with a doctor or dietitian.`);
  const weigh = HHMM.test(form.weigh) ? form.weigh : (old.remind && old.remind.weigh) || DEFAULT_REMIND.weigh;
  const oldMeals = cleanMeals(old.remind && old.remind.meals, old.remind && old.remind.food);
  const meals = {};
  for (const x of REMIND_MEALS) meals[x.key] = HHMM.test(form['rm_' + x.key]) ? form['rm_' + x.key] : oldMeals[x.key];
  const value = cleanProfile({
    on: true,
    startDate: needStart ? today : old.startDate || today,
    startKg: needStart ? startKg : old.startKg ?? startKg,
    goalKg, heightCm: cm, kcalTarget: kcal,
    remind: { on: form.remindOn === 'on' || form.remindOn === true, weigh, meals },
    // What the person typed into the calorie calculator, kept so the boxes are filled next time.
    calc: cleanCalc({ sex: form.cSex, age: form.cAge, activity: form.cActivity, pace: form.cPace }) || old.calc,
  });
  return { ok: true, value, notes };
}

/* ------------------------------------------------------------------ */
/* Calories                                                            */
/* ------------------------------------------------------------------ */

/**
 * Calories for one day.
 *   entries : food log entries of that day
 *   plan    : { kcal, p } from the iron meal plan (meals marked eaten or partly eaten), or null
 */
export function dayCalories(entries = [], plan = null, target = null) {
  let kcal = 0, p = 0;
  for (const e of entries) { kcal += Number(e.kcal) || 0; p += Number(e.p) || 0; }
  const planKcal = plan ? Number(plan.kcal) || 0 : 0;
  const total = Math.round(kcal + planKcal);
  const out = { logged: Math.round(kcal), plan: planKcal, total, protein: Math.round(p + (plan ? Number(plan.p) || 0 : 0)), target: target || null, left: null, over: null, pct: 0 };
  if (target) {
    out.left = Math.max(0, target - total);
    out.over = Math.max(0, total - target);
    out.pct = Math.min(100, Math.round((total / target) * 100));
  }
  return out;
}

export function fmtSleep(min) {
  if (min == null) return '–';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h} h ${m ? m + ' min' : ''}`.trim() : `${m} min`;
}

/* ------------------------------------------------------------------ */
/* Weight trend                                                        */
/* ------------------------------------------------------------------ */

/** Weigh-ins between two dates, oldest first: [{ date, kg }]. */
export function weightSeries(statsByDate, fromISO, toISO) {
  return Object.keys(statsByDate || {})
    .filter((d) => isISO(d) && d >= fromISO && d <= toISO && statsByDate[d] && statsByDate[d].weight != null)
    .sort()
    .map((d) => ({ date: d, kg: Number(statsByDate[d].weight) }));
}

/** 7-day average at each weigh-in: the mean of all weigh-ins in the 7 days that end on that date. */
export function movingAverage(series, days = 7) {
  return series.map((pt, i) => {
    let sum = 0, n = 0;
    for (let j = i; j >= 0 && diffDays(series[j].date, pt.date) < days; j--) { sum += series[j].kg; n++; }
    return { date: pt.date, kg: round(sum / n, 1) };
  });
}

/** Straight-line pace in kg per week over the last `window` days. Negative means losing. Null when there is too little data. */
export function pacePerWeek(series, todayISO, window = 28) {
  const from = addDays(todayISO, -window);
  const pts = series.filter((p) => p.date >= from && p.date <= todayISO);
  if (pts.length < 4 || diffDays(pts[0].date, pts[pts.length - 1].date) < 10) return null;
  const xs = pts.map((p) => diffDays(pts[0].date, p.date));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = pts.reduce((a, p) => a + p.kg, 0) / pts.length;
  let num = 0, den = 0;
  pts.forEach((p, i) => { num += (xs[i] - mx) * (p.kg - my); den += (xs[i] - mx) ** 2; });
  return den ? round((num / den) * 7, 2) : null;
}

/** The numbers under the trend chart. */
export function trendSummary(statsByDate, profile, todayISO) {
  const p = cleanProfile(profile);
  const from = p.startDate && p.startDate < todayISO ? p.startDate : addDays(todayISO, -400);
  const series = weightSeries(statsByDate, addDays(from, -1), todayISO);
  const avg = movingAverage(series);
  const last = series[series.length - 1] || null;
  const now = avg.length ? avg[avg.length - 1].kg : null;
  const start = p.startKg ?? (series[0] ? series[0].kg : null);
  const pace = pacePerWeek(series, todayISO);
  const change = now != null && start != null ? round(now - start, 1) : null;
  let toGoal = null, reached = false;
  if (p.goalKg != null && now != null && start != null) {
    const losing = p.goalKg <= start;
    reached = losing ? now <= p.goalKg : now >= p.goalKg;
    toGoal = reached ? 0 : round(Math.abs(now - p.goalKg), 1);
  }
  return {
    count: series.length, start, last, now, change, pace, goal: p.goalKg, toGoal, reached,
    fast: pace != null && pace < -FAST_KG_PER_WEEK,
    daysSinceWeighIn: last ? diffDays(last.date, todayISO) : null,
  };
}

/** Rows for the "last 7 days" table. */
export function weekRows(statsByDate, foodByDate, planKcalFor, todayISO, target = null) {
  const rows = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(todayISO, -i);
    const s = (statsByDate && statsByDate[date]) || {};
    const plan = planKcalFor ? planKcalFor(date) : null;
    const cal = dayCalories((foodByDate && foodByDate[date]) || [], plan, target);
    const any = ((foodByDate && foodByDate[date]) || []).length > 0 || (plan && plan.kcal > 0);
    rows.push({ date, kcal: any ? cal.total : null, steps: s.steps ?? null, sleepMin: s.sleepMin ?? null, weight: s.weight ?? null, activeKcal: s.activeKcal ?? null });
  }
  return rows;
}

/** Foods the person typed before, newest first, without repeats. For quick adding. */
export function recentFoods(foodByDate, limit = 8) {
  const seen = new Set(), out = [];
  for (const date of Object.keys(foodByDate || {}).sort().reverse()) {
    for (const e of (foodByDate[date] || []).slice().reverse()) {
      const k = `${e.name}|${e.qty}|${e.kcal}`.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ name: e.name, qty: e.qty, kcal: e.kcal, p: e.p || 0 });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Merging daily numbers                                               */
/* ------------------------------------------------------------------ */

/**
 * Put new numbers into a day's record.
 *   byHand = true : the person typed them. null removes a number. Typed numbers are remembered in `manual`.
 *   byHand = false: they came from the phone's health app. A typed number is never replaced.
 * The database does the same thing in wl_save_stats / wl_ingest_stats.
 */
export function applyStatsPatch(current, patch, byHand = true) {
  const cur = { ...(current && typeof current === 'object' ? current : {}) };
  let manual = Array.isArray(cur.manual) ? cur.manual.slice() : [];
  for (const [k, v] of Object.entries(patch || {})) {
    if (!STAT[k]) continue;
    if (byHand) {
      if (v == null) { delete cur[k]; manual = manual.filter((m) => m !== k); } else if (Number.isFinite(Number(v))) { cur[k] = Number(v); if (!manual.includes(k)) manual.push(k); }
    } else if (v != null && Number.isFinite(Number(v)) && !manual.includes(k)) cur[k] = Number(v);
  }
  if (manual.length) cur.manual = manual; else delete cur.manual;
  return cleanStats(cur);
}

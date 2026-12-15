// Pure logic for reading health data sent by a phone. No network here, so it can be unit tested.
//
// Two message shapes are understood:
//   1. "Simple" (iPhone Shortcut, or anything else): day totals as form fields or JSON, for example
//        steps=8421  active=412  weight=72.4  sleep=7:10:00
//      A field may also hold many lines (one per health sample). They are added up.
//   2. "Health Connect Webhook" (Android app): JSON with one list of records per data type.
//      That app sends only new or changed records, so records are stored by id and totalled later.

export const FIELDS = {
  weight: { lo: 25, hi: 300, dec: 1 },
  steps: { lo: 0, hi: 100000, dec: 0 },
  sleepMin: { lo: 0, hi: 960, dec: 0 },
  activeKcal: { lo: 0, hi: 6000, dec: 0 },
  exerciseMin: { lo: 0, hi: 600, dec: 0 },
  distanceKm: { lo: 0, hi: 200, dec: 1 },
  restingHr: { lo: 25, hi: 220, dec: 0 },
};
const SUM_KINDS = ['steps', 'sleepMin', 'activeKcal', 'exerciseMin', 'distanceKm'];
const LAST_KINDS = ['weight', 'restingHr'];

const ALIASES = {
  steps: ['steps', 'step_count', 'stepcount'],
  activeKcal: ['active', 'active_energy', 'active_calories', 'activekcal', 'active_kcal', 'burned', 'calories_burned'],
  sleepMin: ['sleep', 'sleep_minutes', 'sleepmin', 'sleep_hours', 'sleep_duration'],
  weight: ['weight', 'weight_kg', 'kg', 'body_mass'],
  exerciseMin: ['exercise', 'exercise_minutes', 'exercisemin', 'workout_minutes'],
  distanceKm: ['distance', 'distance_km', 'distancekm'],
  restingHr: ['resting_hr', 'restinghr', 'rhr', 'resting_heart_rate'],
};

const round = (v, dec) => { const m = 10 ** dec; return Math.round(v * m) / m; };
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** yyyy-mm-dd of a moment in a time zone. */
export function dayInZone(date, tz) {
  let zone = tz || 'UTC';
  try { new Intl.DateTimeFormat('en-CA', { timeZone: zone }); } catch { zone = 'UTC'; }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Local day of a time stamp. A stamp with its own offset ("…+04:00") already shows local time. */
export function localDay(stamp, tz) {
  const s = String(stamp || '');
  if (/^\d{4}-\d{2}-\d{2}T.*[+-]\d{2}:?\d{2}$/.test(s)) return s.slice(0, 10);
  if (ISO_DAY.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : dayInZone(d, tz);
}

/** One number from one line of text: "8,421", "72,4", "72.4 kg", "412 kcal". */
export function readNumber(line) {
  let s = String(line ?? '').trim();
  if (!s) return null;
  if (/^\d{1,3}([,   ]\d{3})+(\.\d+)?(\D|$)/.test(s)) s = s.replace(/[,   ](?=\d{3})/g, ''); // 8,421 -> 8421
  else s = s.replace(/^(\d+),(\d{1,2})(\D|$)/, '$1.$2$3'); // 72,4 -> 72.4
  const m = s.match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const lines = (v) => (Array.isArray(v) ? v.flatMap((x) => String(x ?? '').split(/\r?\n/)) : String(v ?? '').split(/\r?\n/)).map((x) => x.trim()).filter(Boolean);

/** Add up the numbers in a field. Returns null when there is none. */
export function sumField(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const nums = lines(v).map(readNumber).filter((n) => n != null);
  return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
}
export function lastField(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const nums = lines(v).map(readNumber).filter((n) => n != null);
  return nums.length ? nums[nums.length - 1] : null;
}

/**
 * Sleep in minutes from a field. Understands, per line:
 *   "7:10:00" (h:mm:ss), "32:00" (mm:ss), "7 hr 10 min", "7h 10m", "430 min", or a plain number.
 * Plain numbers are added first, then read as hours (up to 24), minutes (up to 1440) or seconds.
 */
export function sleepMinutes(v) {
  if (typeof v === 'number') v = String(v);
  let min = 0, plain = 0, anyPlain = false, any = false;
  for (const line of lines(v)) {
    let m;
    if ((m = line.match(/^(\d+):(\d{2}):(\d{2})$/))) { min += Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 60; any = true; continue; }
    if ((m = line.match(/^(\d+):(\d{2})$/))) { min += Number(m[1]) + Number(m[2]) / 60; any = true; continue; }
    const h = line.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i);
    const mm = line.match(/(\d+(?:[.,]\d+)?)\s*(?:m|min|mins|minute|minutes)\b/i);
    if (h || mm) { min += (h ? Number(h[1].replace(',', '.')) * 60 : 0) + (mm ? Number(mm[1].replace(',', '.')) : 0); any = true; continue; }
    const n = readNumber(line);
    if (n != null) { plain += n; anyPlain = true; }
  }
  if (anyPlain) { min += plain <= 24 ? plain * 60 : plain <= 1440 ? plain : plain / 60; any = true; }
  return any ? min : null;
}

/** Keep numbers that are in a sensible range; drop the rest. */
export function cleanPatch(patch) {
  const out = {};
  for (const [k, f] of Object.entries(FIELDS)) {
    const v = patch[k];
    if (v == null || !Number.isFinite(Number(v))) continue;
    const n = round(Number(v), f.dec);
    if (n >= f.lo && n <= f.hi && !(k === 'weight' && n === 0)) out[k] = n;
  }
  return out;
}

function simplePatch(obj) {
  const low = {};
  for (const [k, v] of Object.entries(obj || {})) low[String(k).trim().toLowerCase().replace(/[\s-]+/g, '_')] = v;
  const pick = (kind) => { for (const a of ALIASES[kind]) if (low[a] != null && low[a] !== '') return low[a]; return null; };
  const patch = {};
  for (const kind of ['steps', 'activeKcal', 'exerciseMin', 'distanceKm']) { const v = pick(kind); if (v != null) patch[kind] = sumField(v); }
  for (const kind of ['restingHr']) { const v = pick(kind); if (v != null) patch[kind] = lastField(v); }
  const sl = pick('sleepMin');
  if (sl != null) patch.sleepMin = low.sleep_minutes != null && low.sleep == null ? sumField(sl) : sleepMinutes(sl);
  let w = pick('weight');
  if (w != null) {
    const n = lastField(w);
    patch.weight = n != null && /\blbs?\b|pound/i.test(String(w)) ? n * 0.45359237 : n;
  } else if (low.weight_lb != null || low.weight_lbs != null) {
    w = lastField(low.weight_lb ?? low.weight_lbs);
    patch.weight = w != null ? w * 0.45359237 : null;
  }
  // Distance: a number over 200 is surely metres, not kilometres.
  if (patch.distanceKm != null && patch.distanceKm > 200) patch.distanceKm /= 1000;
  if (patch.activeKcal != null && /\bkj\b/i.test(String(pick('activeKcal')))) patch.activeKcal /= 4.184;
  const date = ISO_DAY.test(String(low.date || '').trim()) ? String(low.date).trim() : null;
  return { date, patch: cleanPatch(patch) };
}

const HC_LISTS = ['steps', 'sleep', 'weight', 'active_calories', 'exercise', 'distance', 'resting_heart_rate'];
export const isHealthConnect = (obj) => !!obj && typeof obj === 'object' && HC_LISTS.some((k) => Array.isArray(obj[k]) && obj[k].some((r) => r && typeof r === 'object'));

function hcRecords(obj, tz) {
  const zone = obj.timezone && obj.timezone !== 'UTC' ? obj.timezone : tz;
  const out = [];
  const push = (kind, r, val, stamp, dayStamp) => {
    const day = localDay(dayStamp || stamp, zone);
    if (day == null || val == null || !Number.isFinite(Number(val))) return;
    const id = String((r.metadata && r.metadata.id) || r.id || `${kind}|${stamp}`).slice(0, 120);
    const at = new Date(stamp);
    out.push({ id: `${kind}:${id}`, kind, day, at: Number.isNaN(at.getTime()) ? null : at.toISOString(), val: Number(val) });
  };
  const each = (key, fn) => { for (const r of Array.isArray(obj[key]) ? obj[key] : []) if (r && typeof r === 'object') fn(r); };
  each('steps', (r) => push('steps', r, r.count, r.start_time));
  each('active_calories', (r) => push('activeKcal', r, r.calories, r.start_time));
  each('distance', (r) => push('distanceKm', r, r.meters != null ? r.meters / 1000 : null, r.start_time));
  each('exercise', (r) => push('exerciseMin', r, r.duration_seconds != null ? r.duration_seconds / 60 : null, r.start_time));
  each('weight', (r) => push('weight', r, r.kilograms, r.time));
  each('resting_heart_rate', (r) => push('restingHr', r, r.bpm, r.time));
  each('sleep', (r) => {
    let sec = r.duration_seconds;
    if (Array.isArray(r.stages) && r.stages.length) {
      const asleep = r.stages.filter((s) => s && !/awake|out.?of.?bed|unknown/i.test(String(s.stage))).reduce((a, s) => a + (Number(s.duration_seconds) || 0), 0);
      if (asleep > 0) sec = asleep;
    }
    const end = r.session_end_time || r.end_time || r.time;
    push('sleepMin', r, sec != null ? sec / 60 : null, end, end); // a night counts for the day it ends on
  });
  const deleted = (Array.isArray(obj.deleted) ? obj.deleted : []).filter((d) => d && d.id != null).map((d) => String(d.id).slice(0, 120));
  return { records: out, deleted };
}

/**
 * Read one message from a phone.
 * Returns { kind: 'simple', days: { 'yyyy-mm-dd': patch } }
 *      or { kind: 'records', records: [...], deleted: [...ids without the kind prefix] }.
 */
export function parsePayload(obj, { tz = 'UTC', now = new Date() } = {}) {
  if (isHealthConnect(obj)) return { kind: 'records', ...hcRecords(obj, tz) };
  const today = dayInZone(now, tz);
  const days = {};
  if (obj && Array.isArray(obj.days)) {
    for (const d of obj.days.slice(0, 31)) { const r = simplePatch(d); if (r.date && Object.keys(r.patch).length) days[r.date] = r.patch; }
  } else {
    const r = simplePatch(obj);
    if (Object.keys(r.patch).length) days[r.date || today] = r.patch;
  }
  return { kind: 'simple', days };
}

/** Day totals from stored records: [{ kind, day, at, val }] -> { day: patch }. */
export function totalsFromRecords(rows) {
  const days = {};
  const latest = {};
  for (const r of rows || []) {
    const d = (days[r.day] = days[r.day] || {});
    const v = Number(r.val);
    if (!Number.isFinite(v)) continue;
    if (SUM_KINDS.includes(r.kind)) d[r.kind] = (d[r.kind] || 0) + v;
    else if (LAST_KINDS.includes(r.kind)) {
      const key = `${r.day}|${r.kind}`;
      const at = r.at ? new Date(r.at).getTime() : 0;
      if (latest[key] == null || at >= latest[key]) { latest[key] = at; d[r.kind] = v; }
    }
  }
  for (const day of Object.keys(days)) days[day] = cleanPatch(days[day]);
  return days;
}

/** A short line a person can read: "steps 8,421 · sleep 7 h 10 min · weight 72.4 kg". */
export function describe(patch) {
  const parts = [];
  const n = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (patch.steps != null) parts.push(`steps ${n(patch.steps)}`);
  if (patch.sleepMin != null) parts.push(`sleep ${Math.floor(patch.sleepMin / 60)} h ${Math.round(patch.sleepMin % 60)} min`);
  if (patch.activeKcal != null) parts.push(`burned ${n(patch.activeKcal)} kcal`);
  if (patch.weight != null) parts.push(`weight ${patch.weight} kg`);
  if (patch.exerciseMin != null) parts.push(`exercise ${n(patch.exerciseMin)} min`);
  if (patch.distanceKm != null) parts.push(`distance ${patch.distanceKm} km`);
  if (patch.restingHr != null) parts.push(`resting heart rate ${n(patch.restingHr)}`);
  return parts.join(' · ');
}

/** Turn a request body into a plain object, whatever way the phone sent it. */
export function bodyToObject(text, contentType = '') {
  const t = String(text || '').trim();
  if (!t) return {};
  if (/json/i.test(contentType) || /^[{[]/.test(t)) {
    try { const j = JSON.parse(t); return Array.isArray(j) ? { days: j } : j && typeof j === 'object' ? j : {}; } catch { /* try the other shapes */ }
  }
  const out = {};
  if (/x-www-form-urlencoded/i.test(contentType) || (/^[\w.-]+=/.test(t) && !/\n/.test(t))) {
    for (const [k, v] of new URLSearchParams(t)) out[k] = out[k] != null ? `${out[k]}\n${v}` : v;
    return out;
  }
  // Plain text: "steps: 8421" or "steps=8421", one per line. Lines without a name belong to the name above.
  let key = null;
  for (const line of t.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][\w -]*?)\s*[:=]\s*(.*)$/);
    if (m && !/^\d/.test(m[1])) { key = m[1]; out[key] = m[2]; } else if (key && line.trim()) out[key] = `${out[key]}\n${line.trim()}`;
  }
  return out;
}

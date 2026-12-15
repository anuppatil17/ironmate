// IronMate — weight journey screens. Each person has their own journey; the other one can read it.
import * as W from './wl.js';

export const WEIGHT_ICON = '<svg viewBox="0 0 24 24"><rect x="3.5" y="4" width="17" height="16" rx="4"/><path d="M8 9.500a5.500 5.500 0 0 1 8 0M12 8.200l1.600 2.300"/></svg>';

const IOS_STEPS = [
  'Open the <b>Shortcuts</b> app. Tap <b>+</b> to make a new shortcut. Name it “IronMate sync”.',
  'Add the action <b>Find Health Samples</b>. Set the type to <b>Steps</b>. Add the filter <b>Start Date is today</b>. Then add <b>Calculate Statistics</b> and choose <b>Sum</b>.',
  'Do the same for <b>Active Energy</b>: Find Health Samples, Start Date is today, then Calculate Statistics, Sum.',
  'Add <b>Find Health Samples</b> for <b>Weight</b>. Sort by <b>Start Date</b>, <b>Latest First</b>. Limit <b>1</b>.',
  'Add <b>Find Health Samples</b> for <b>Sleep</b>. Add the filter <b>End Date is today</b>. Then add <b>Get Details of Health Sample</b> and choose <b>Duration</b>.',
  'Add <b>Get Contents of URL</b>. Paste your sync link. Open the options: Method <b>POST</b>, Request Body <b>Form</b>. Add four text fields named <b>steps</b>, <b>active</b>, <b>weight</b> and <b>sleep</b>. For each value, pick the result of the matching step above.',
  'Tap ▶ to run it once. Allow access to Health when the phone asks. The new numbers show here in a few seconds.',
  'To run it every day: open the <b>Automation</b> tab, tap <b>+</b>, choose <b>Time of Day</b>, pick a time when you use your phone (for example 21:30), <b>Daily</b>, <b>Run Immediately</b>, then choose “IronMate sync”.',
];
const ANDROID_STEPS = [
  'Install the app <b>Health Connect Webhook</b> (HC Webhook) from Google Play. It is made by another developer, not by IronMate. Check its price and what it asks for before you install it.',
  'Open it. Allow it to read these from Health Connect: <b>Steps, Sleep, Weight, Active calories burned, Exercise, Distance, Resting heart rate</b>.',
  'Add a webhook and paste your sync link as the URL.',
  'Choose how often it should sync (for example every 1 to 3 hours). Then tap <b>Sync now</b>.',
];

export function createWeight(x) {
  const { store, S, ui, C, esc } = x;
  const fp = { slot: null, mode: 'list', msg: '' }; // state of the "add food" sheet
  const sp = { os: null, url: '', busy: false, err: '' }; // state of the "auto sync" sheet

  const wl = () => S().wl || { profiles: {}, stats: {}, food: {} };
  const meId = () => (S().me && S().me.id) || null;
  const members = () => S().members || [];
  const whoId = () => (ui.wWho && members().some((m) => m.id === ui.wWho) ? ui.wWho : meId());
  const canEdit = () => whoId() === meId() && S().canWrite !== false;
  const profileOf = (id) => W.cleanProfile(wl().profiles[id]);
  const statsOf = (id) => wl().stats[id] || {};
  const foodOf = (id) => wl().food[id] || {};
  const wdate = () => (ui.wDate && ui.wDate <= x.today() ? ui.wDate : x.today());
  const n0 = (v) => Number(v).toLocaleString('en-IN');
  const kg1 = (v) => Number(v).toFixed(1);
  const signed = (v, unit) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} ${unit}`;
  function nameOf(id) {
    const m = members().find((q) => q.id === id);
    if (!m) return 'Partner';
    return m.name || (m.role === 'tracker' ? (S().config && S().config.trackerName) || '' : '') || (m.role === 'tracker' ? 'Partner (tracking)' : 'Partner');
  }
  /** Calories from the iron meal plan, for the person who follows it. */
  function planFor(id, date) {
    const m = members().find((q) => q.id === id);
    if (!m || m.role !== 'tracker' || !S().config || !S().config.setupDone) return null;
    const j = x.journeyInfo(date);
    if (j.jd < 1) return null;
    const t = C.dayNutrition(S().days[date] || {}, j.planDay, x.cfg().diet).eaten;
    return { kcal: t.kcal, p: t.p };
  }
  // The person who follows the iron plan already gets a reminder at each plan meal time.
  const planMeals = () => S().role === 'tracker' && !!(S().config && S().config.setupDone);
  const defaultSlot = () => {
    const h = new Date().getHours();
    return h < 10 ? 'breakfast' : h < 12 ? 'mid' : h < 16 ? 'lunch' : h < 19 ? 'snack' : 'dinner';
  };

  /* ---------------- main view ---------------- */
  function view() {
    if (!store.saveWlProfile) return `<section class="card"><h2>Weight journey</h2><p class="muted">This part is not available in this version of the app.</p></section>`;
    const me = meId(), who = whoId(), mine = who === me;
    const ids = [me].concat(members().filter((m) => m.id !== me).map((m) => m.id));
    const switcher = ids.length > 1 ? `<div class="choice" role="group" aria-label="Whose weight journey">${ids.map((id) => `<button data-act="w-who" data-id="${esc(id)}" aria-pressed="${id === who}">${id === me ? 'Me' : esc(nameOf(id))}</button>`).join('')}</div>` : '';
    const p = profileOf(who);
    if (!p.on) return switcher + (mine ? intro() : `<section class="card"><h2>${esc(nameOf(who))} has not started yet</h2><p class="muted">When ${esc(nameOf(who))} starts a weight journey, you will see the progress here.</p></section>`);
    const date = wdate(), t = x.today(), edit = canEdit();
    return `${switcher}${dateNav(date, t)}
      ${weightCard(who, date, edit, p)}
      <div class="sec-title">Food and calories</div>
      ${caloriesCard(who, date, edit, p)}
      <div class="sec-title">Activity and sleep</div>
      ${statsCard(who, date, edit)}
      <div class="sec-title">Weight trend</div>
      ${trendCard(who, p)}
      <div class="sec-title">Last 7 days</div>
      ${weekCard(who, p)}
      ${mine ? `<div class="sec-title">Health app</div>${syncCard()}<div class="sec-title">My goals and reminders</div>${goalsCard(p)}` : ''}
      <p class="foot">${mine ? 'Your partner can see this page but cannot change it. ' : `You can read ${esc(nameOf(who))}'s page. Only ${esc(nameOf(who))} can change it. `}Calories and trends are estimates. They are not medical advice.</p>`;
  }

  function intro() {
    const tracker = S().role === 'tracker';
    return `<section class="card">
      <h2>Your weight journey</h2>
      <p>Keep your weight, your food and your daily activity in one place.</p>
      <ul class="stack small" style="margin:0;padding-left:18px">
        <li>Log what you eat and see the calories.</li>
        <li>See steps, sleep and calories burned from your phone's health app.</li>
        <li>See your weight trend over the weeks.</li>
        <li>Get a daily reminder to log.</li>
      </ul>
      ${tracker ? '<p class="muted small">Your iron-rich meal plan stays the same. Meals you mark as eaten are counted here by themselves.</p>' : ''}
      <div class="banner care"><span class="ico">!</span><div><b>Ask your doctor first</b> if you are pregnant or breastfeeding, are under 18, have or had an eating disorder, or have a health condition such as low Hb, diabetes or a thyroid problem.</div></div>
      ${S().canWrite !== false ? '<button class="btn primary block" data-act="w-setup">Start my weight journey</button>' : ''}
    </section>`;
  }

  function dateNav(date, t) {
    const label = date === t ? 'Today' : date === C.addDays(t, -1) ? 'Yesterday' : C.fmtDate(date);
    const first = C.addDays(t, -180);
    return `<div class="datenav">
      <button class="iconbtn" data-act="w-date" data-d="-1" aria-label="Previous day" ${date <= first ? 'disabled' : ''}>‹</button>
      <div class="row"><strong>${label}</strong>${date !== t ? `<button class="btn sm" data-act="w-date" data-d="0">Back to today</button>` : `<span class="muted small">${C.fmtDate(t)}</span>`}</div>
      <button class="iconbtn" data-act="w-date" data-d="1" aria-label="Next day" ${date >= t ? 'disabled' : ''}>›</button>
    </div>`;
  }

  const fromHealth = (s, key) => s[key] != null && !(s.manual || []).includes(key);
  const healthTag = '<span class="tag">Health app</span>';

  function weightCard(who, date, edit, p) {
    const s = W.cleanStats(statsOf(who)[date]);
    const before = W.weightSeries(statsOf(who), C.addDays(date, -400), C.addDays(date, -1));
    const prev = before[before.length - 1] || null;
    let sub = '';
    if (s.weight != null && prev) {
      const d = Math.round((s.weight - prev.kg) * 10) / 10;
      sub = d === 0 ? `Same as on ${C.fmtDate(prev.date)}.` : `${Math.abs(d).toFixed(1)} kg ${d < 0 ? 'less' : 'more'} than on ${C.fmtDate(prev.date)}.`;
    } else if (prev) sub = `Last weigh-in: ${kg1(prev.kg)} kg on ${C.fmtDate(prev.date)}.`;
    else if (s.weight == null) sub = 'No weigh-in yet.';
    return `<section class="card">
      <div class="card-head"><h2>Weight</h2><span class="meta">${p.goalKg != null ? `Goal <b class="num">${kg1(p.goalKg)} kg</b>` : ''}</span></div>
      <div class="row between">
        <div><div class="big num">${s.weight != null ? kg1(s.weight) + '<small> kg</small>' : '<span class="muted">Not logged</span>'}</div>${fromHealth(s, 'weight') ? healthTag : ''}</div>
        ${edit ? `<button class="btn ${s.weight == null ? 'primary' : ''}" data-act="w-weigh">${s.weight == null ? 'Log weight' : 'Change'}</button>` : ''}
      </div>
      ${sub ? `<p class="muted small num">${sub}</p>` : ''}
      <p class="muted small">Weigh at the same time each day, for example in the morning. Weight goes up and down by a kilo or more from day to day. That is normal.</p>
    </section>`;
  }

  function caloriesCard(who, date, edit, p) {
    const entries = (foodOf(who)[date] || []).map(W.cleanFood).filter(Boolean);
    const plan = planFor(who, date);
    const cal = W.dayCalories(entries, plan, p.kcalTarget);
    const s = W.cleanStats(statsOf(who)[date]);
    const head = cal.target ? `<span class="num">${n0(cal.total)}</span> of ${n0(cal.target)} kcal` : `<span class="num">${n0(cal.total)}</span> kcal eaten`;
    const meta = cal.target ? (cal.over ? `<span class="num">${n0(cal.over)}</span> kcal over target` : `<span class="num">${n0(cal.left)}</span> kcal left`) : '';
    const groups = W.FOOD_SLOTS.map((slot) => {
      const rows = entries.filter((e) => e.slot === slot.key);
      if (!rows.length) return '';
      return `<div class="fgroup"><div class="fg-h"><span>${slot.label}</span><span class="num">${n0(rows.reduce((a, e) => a + e.kcal, 0))} kcal</span></div>${rows.map((e) => `<div class="li"><div class="grow"><div class="t">${esc(e.name)}</div><div class="s num">${e.qty ? esc(e.qty) + ' · ' : ''}${n0(e.kcal)} kcal${e.p ? ` · ${e.p} g protein` : ''}</div></div>${edit ? `<button class="btn sm ghost" data-act="w-food-del" data-id="${esc(e.id)}" aria-label="Remove ${esc(e.name)}">Remove</button>` : ''}</div>`).join('')}</div>`;
    }).join('');
    return `<section class="card">
      <div class="card-head"><h2>${head}</h2><span class="meta">${meta}</span></div>
      ${cal.target ? `<div class="kbar ${cal.over ? 'over' : ''}" role="img" aria-label="${cal.pct}% of the daily target"><i style="width:${Math.max(2, cal.pct)}%"></i></div>` : ''}
      <div class="facts">
        <div><small>Protein</small><b class="num">${cal.protein} g</b></div>
        <div><small>Burned by activity</small><b class="num">${s.activeKcal != null ? n0(s.activeKcal) + ' kcal' : 'No data'}</b></div>
      </div>
      ${plan ? `<div class="banner"><span class="ico">=</span><div><b class="num">${n0(plan.kcal)} kcal from the iron meal plan.</b> These are the plan meals marked eaten or partly eaten on the Today screen. Add other food below.</div></div>` : ''}
      ${groups ? `<div class="list">${groups}</div>` : `<p class="muted">${plan ? 'No other food is logged for this day.' : 'No food is logged for this day.'}</p>`}
      ${edit ? '<button class="btn primary" data-act="w-food-add">+ Add food</button>' : ''}
      ${cal.target && cal.target < W.LOW_KCAL ? `<div class="banner care"><span class="ico">!</span><div>A target of ${n0(cal.target)} kcal a day is low. Please check it with a doctor or dietitian.</div></div>` : ''}
      ${!cal.target && edit ? '<p class="muted small">No daily target is set. You can add one under My goals. Use a number from your doctor or dietitian, or let the app work out an estimate there.</p>' : ''}
      <p class="muted small">Calorie numbers are estimates. Oil, ghee, sugar and portion size change them a lot.</p>
    </section>`;
  }

  function statsCard(who, date, edit) {
    const s = W.cleanStats(statsOf(who)[date]);
    const cell = (key, label, val) => `<div><small>${label}</small><b class="num">${s[key] != null ? val : '–'}</b>${fromHealth(s, key) ? '<br>' + healthTag : ''}</div>`;
    const any = W.STAT_FIELDS.some((f) => f.key !== 'weight' && s[f.key] != null);
    return `<section class="card">
      <div class="facts">
        ${cell('steps', 'Steps', s.steps != null ? n0(s.steps) : '')}
        ${cell('sleepMin', 'Sleep', W.fmtSleep(s.sleepMin))}
        ${cell('activeKcal', 'Calories burned', s.activeKcal != null ? n0(s.activeKcal) + ' kcal' : '')}
        ${cell('exerciseMin', 'Exercise', s.exerciseMin + ' min')}
        ${cell('distanceKm', 'Distance', s.distanceKm + ' km')}
        ${cell('restingHr', 'Resting heart rate', s.restingHr + ' bpm')}
      </div>
      ${any ? '' : `<p class="muted small">No numbers for this day yet.</p>`}
      ${edit ? `<button class="btn" data-act="w-stats-edit">${any ? 'Change these numbers' : 'Type the numbers'}</button>` : ''}
      <p class="muted small">“Calories burned” is the active energy from your phone or watch. It is a rough number. A number you type by hand is kept, and the health app does not replace it.</p>
    </section>`;
  }

  function trendChart(who, p) {
    const t = x.today();
    const range = ui.wRange === 90 ? 90 : 30;
    const from = C.addDays(t, -(range - 1));
    const all = W.weightSeries(statsOf(who), C.addDays(from, -7), t);
    const avgAll = W.movingAverage(all);
    const pts = all.filter((q) => q.date >= from);
    const avg = avgAll.filter((q) => q.date >= from);
    if (pts.length < 2) return `<p class="muted small">Log your weight on two or more days to see the line here.</p>`;
    const Wd = 328, H = 184, L = 36, R = 16, T = 18, B = 26;
    const vals = pts.map((q) => q.kg).concat(avg.map((q) => q.kg));
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const goalIn = p.goalKg != null && p.goalKg >= lo - 3 && p.goalKg <= hi + 3;
    if (goalIn) { lo = Math.min(lo, p.goalKg); hi = Math.max(hi, p.goalKg); }
    lo = Math.floor(lo - 0.5); hi = Math.ceil(hi + 0.5);
    if (hi - lo < 2) hi = lo + 2;
    const X = (d) => L + (C.diffDays(from, d) / (range - 1)) * (Wd - L - R);
    const Y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    let g = '';
    for (const v of [lo, (lo + hi) / 2, hi]) g += `<line class="grid" x1="${L}" x2="${Wd - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${Number.isInteger(v) ? v : v.toFixed(1)}</text>`;
    g += `<text x="${L}" y="${H - 6}" text-anchor="start">${esc(C.fmtDate(from).slice(4))}</text><text x="${Wd - R}" y="${H - 6}" text-anchor="end">Today</text>`;
    if (goalIn) g += `<line class="goal" x1="${L}" x2="${Wd - R}" y1="${Y(p.goalKg)}" y2="${Y(p.goalKg)}"/>`;
    pts.forEach((q) => { g += `<circle class="day" cx="${X(q.date).toFixed(1)}" cy="${Y(q.kg).toFixed(1)}" r="3"/>`; });
    g += `<path class="ln" d="${avg.map((q, i) => `${i ? 'L' : 'M'}${X(q.date).toFixed(1)},${Y(q.kg).toFixed(1)}`).join('')}"/>`;
    const last = avg[avg.length - 1];
    g += `<circle class="pt" cx="${X(last.date)}" cy="${Y(last.kg)}" r="5"/><text class="val" x="${X(last.date)}" y="${Y(last.kg) - 10}" text-anchor="end">${kg1(last.kg)}</text>`;
    pts.forEach((q, i) => {
      const tip = `${C.fmtDate(q.date)}: ${kg1(q.kg)} kg · 7-day average ${kg1(avg[i].kg)} kg`;
      g += `<circle class="hit" data-act="tip" data-k="wt" data-tip="${esc(tip)}" cx="${X(q.date).toFixed(1)}" cy="${Y(q.kg).toFixed(1)}" r="${pts.length > 20 ? 9 : 14}" tabindex="0" role="img" aria-label="${esc(tip)}"><title>${esc(tip)}</title></circle>`;
    });
    return `<svg class="chart wchart" viewBox="0 0 ${Wd} ${H}" role="group" aria-label="Weight in kg, last ${range} days">${g}</svg>
      <div class="bead-key"><span><i class="k-day"></i>Daily weight</span><span><i class="k-avg"></i>7-day average</span>${goalIn ? `<span><i class="k-goal"></i>Goal ${kg1(p.goalKg)} kg</span>` : ''}</div>
      <p class="tip" aria-live="polite">${esc(ui.tip.wt || 'Weight in kg. Tap a dot to see the day.')}</p>`;
  }

  function trendCard(who, p) {
    const t = x.today();
    const sm = W.trendSummary(statsOf(who), p, t);
    const range = ui.wRange === 90 ? 90 : 30;
    const pace = sm.pace == null ? 'Not enough data yet' : Math.abs(sm.pace) < 0.05 ? 'Steady' : `${Math.abs(sm.pace).toFixed(1)} kg a week ${sm.pace < 0 ? 'down' : 'up'}`;
    return `<section class="card">
      <div class="card-head"><h2>${range} days</h2><div class="choice mini" role="group" aria-label="Chart range"><button data-act="w-range" data-d="30" aria-pressed="${range === 30}">30 days</button><button data-act="w-range" data-d="90" aria-pressed="${range === 90}">90 days</button></div></div>
      ${trendChart(who, p)}
      <div class="facts">
        <div><small>Start</small><b class="num">${sm.start != null ? kg1(sm.start) + ' kg' : '–'}</b></div>
        <div><small>Now (7-day average)</small><b class="num">${sm.now != null ? kg1(sm.now) + ' kg' : '–'}</b></div>
        <div><small>Change since start</small><b class="num">${sm.change != null ? signed(sm.change, 'kg') : '–'}</b></div>
        <div><small>Pace, last 4 weeks</small><b class="num">${pace}</b></div>
        ${sm.goal != null ? `<div><small>Goal</small><b class="num">${kg1(sm.goal)} kg</b></div><div><small>Left to goal</small><b class="num">${sm.reached ? 'Goal reached' : sm.toGoal != null ? kg1(sm.toGoal) + ' kg' : '–'}</b></div>` : ''}
      </div>
      ${sm.fast ? `<div class="banner care"><span class="ico">!</span><div><b>The weight is going down faster than ${W.FAST_KG_PER_WEEK} kg a week.</b> Losing weight too fast can be unsafe. Please eat enough and talk to your doctor.</div></div>` : ''}
      ${sm.reached ? `<div class="banner"><span class="ico">✓</span><div><b>The goal weight is reached.</b> You can set a new goal, or keep this weight steady.</div></div>` : ''}
      <p class="muted small">Look at the line, not at one day. The line is the average of the last 7 days. The pace needs four or more weigh-ins over ten days.</p>
    </section>`;
  }

  function weekCard(who, p) {
    const t = x.today();
    const rows = W.weekRows(statsOf(who), foodOf(who), (d) => planFor(who, d), t, p.kcalTarget);
    const body = rows.map((r) => `<tr><td>${C.fmtDate(r.date).slice(0, -4)}${r.date === t ? ' <span class="muted">(today)</span>' : ''}</td><td class="num">${r.kcal != null ? n0(r.kcal) : '–'}</td><td class="num">${r.steps != null ? n0(r.steps) : '–'}</td><td class="num">${r.sleepMin != null ? (r.sleepMin / 60).toFixed(1) + ' h' : '–'}</td><td class="num">${r.weight != null ? kg1(r.weight) : '–'}</td></tr>`).join('');
    const logged = rows.filter((r) => r.kcal != null);
    const avgK = logged.length ? Math.round(logged.reduce((a, r) => a + r.kcal, 0) / logged.length / 10) * 10 : null;
    const st = rows.filter((r) => r.steps != null);
    const avgS = st.length ? Math.round(st.reduce((a, r) => a + r.steps, 0) / st.length) : null;
    return `<section class="card">
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Day</th><th>kcal</th><th>Steps</th><th>Sleep</th><th>kg</th></tr></thead><tbody>${body}</tbody></table></div>
      <p class="muted small num">${avgK != null ? `Average on logged days: ${n0(avgK)} kcal${p.kcalTarget ? ` (target ${n0(p.kcalTarget)})` : ''}. ` : ''}${avgS != null ? `Average steps: ${n0(avgS)}.` : ''}${avgK == null && avgS == null ? 'Nothing logged in the last 7 days.' : ''}</p>
    </section>`;
  }

  function syncCard() {
    if (!store.wlSync) {
      return `<section class="card"><h2>Steps, sleep and calories burned</h2><p>In this version you type the numbers by hand.</p><p class="muted small">Automatic sync with Apple Health or Health Connect works in the installed IronMate web app, not in the Claude-hosted page.</p></section>`;
    }
    const sy = wl().sync || {};
    const when = sy.lastAt ? new Date(sy.lastAt) : null;
    const whenTxt = when ? `${C.fmtDate(C.iso(when))}, ${C.fmtTime(String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0'))}` : '';
    return `<section class="card">
      <div class="card-head"><h2>Auto sync</h2><span class="meta">${sy.on ? (when ? 'Last sync ' + esc(whenTxt) : 'Waiting for the first sync') : 'Not set up'}</span></div>
      ${sy.on && sy.lastNote ? `<p class="small num">${esc(sy.lastNote)}</p>` : ''}
      <p class="muted small">A website cannot read Apple Health or Health Connect by itself. A small shortcut on your phone sends the daily numbers to IronMate: steps, sleep, calories burned and weight.</p>
      <div class="row"><button class="btn ${sy.on ? '' : 'primary'}" data-act="w-sync">${sy.on ? 'Show the setup steps' : 'Set up auto sync'}</button>${sy.on ? '<button class="btn ghost" data-act="w-sync-off">Turn off</button>' : ''}</div>
    </section>`;
  }

  function goalsCard(p) {
    const r = p.remind;
    return `<section class="card">
      <div class="facts">
        <div><small>Goal weight</small><b class="num">${p.goalKg != null ? kg1(p.goalKg) + ' kg' : 'Not set'}</b></div>
        <div><small>Daily calorie target</small><b class="num">${p.kcalTarget ? n0(p.kcalTarget) + ' kcal' : 'Not set'}</b></div>
        <div><small>Height</small><b class="num">${p.heightCm ? p.heightCm + ' cm' : 'Not set'}</b></div>
        <div><small>Started</small><b class="num">${p.startDate ? C.fmtDate(p.startDate, true) : '–'}${p.startKg != null ? ' · ' + kg1(p.startKg) + ' kg' : ''}</b></div>
        <div><small>Weigh-in reminder</small><b class="num">${r.on ? C.fmtTime(r.weigh) : 'Off'}</b></div>
        <div><small>Food log reminders</small><b class="num">${!r.on ? 'Off' : planMeals() ? 'At your iron plan meal times' : W.REMIND_MEALS.length + ' a day'}</b></div>
      </div>
      ${r.on && !planMeals() ? `<div class="list">${W.REMIND_MEALS.map((m) => `<div class="li"><span>${m.label}</span><span class="pill num">${C.fmtTime(r.meals[m.key])}</span></div>`).join('')}</div>` : ''}
      ${r.on && store.push ? '<p class="muted small">Reminders come as notifications. Turn notifications on for this phone under More. A reminder is skipped when the thing is already logged.</p>' : ''}
      ${r.on && !store.push ? '<p class="muted small">This version cannot send an alert when it is closed.</p>' : ''}
      ${S().canWrite !== false ? '<div class="row"><button class="btn" data-act="w-goals">Change goals and reminders</button><button class="btn ghost" data-act="w-stop">Stop my weight journey</button></div>' : ''}
    </section>`;
  }

  /* ---------------- sheets ---------------- */
  function profileSheet(needStart) {
    const old = profileOf(meId());
    const latest = W.weightSeries(statsOf(meId()), C.addDays(x.today(), -400), x.today()).pop();
    const calc = old.calc || {};
    x.openSheet(`<h2>${needStart ? 'Start my weight journey' : 'My goals and reminders'}</h2>
      ${needStart ? `<label class="field" for="wp-start">Your weight today (kg)<input id="wp-start" name="startKg" inputmode="decimal" placeholder="e.g. 72.5" value="${latest ? latest.kg : ''}" required></label>` : ''}
      <div class="grid2">
        <label class="field" for="wp-goal">Goal weight (kg) <span class="hint">Optional</span><input id="wp-goal" name="goalKg" inputmode="decimal" value="${old.goalKg ?? ''}"></label>
        <label class="field" for="wp-h">Height (cm) <span class="hint">Optional</span><input id="wp-h" name="heightCm" inputmode="numeric" value="${old.heightCm ?? ''}"></label>
      </div>
      <label class="field" for="wp-kcal">Daily calorie target (kcal) <span class="hint">Optional. Type the number from your doctor or dietitian. If you have none, the app can work out an estimate.</span><input id="wp-kcal" name="kcalTarget" inputmode="numeric" placeholder="e.g. 1800" value="${old.kcalTarget ?? ''}"></label>
      <details class="calc">
        <summary class="link">Calculate an estimate for me</summary>
        <div class="stack">
          <p class="muted small">Uses your weight${needStart ? ' and height from the boxes above' : latest ? ` (${latest.kg} kg, your last weigh-in) and the height above` : ' and the height above'}, with a standard formula (Mifflin-St Jeor).</p>
          <div class="grid2">
            <label class="field" for="wc-sex">Sex <span class="hint">For the formula</span><select id="wc-sex" name="cSex"><option value="">Choose</option><option value="f" ${calc.sex === 'f' ? 'selected' : ''}>Woman</option><option value="m" ${calc.sex === 'm' ? 'selected' : ''}>Man</option></select></label>
            <label class="field" for="wc-age">Age <span class="hint">Years</span><input id="wc-age" name="cAge" inputmode="numeric" value="${calc.age ?? ''}"></label>
          </div>
          <label class="field" for="wc-act">How active are you?<select id="wc-act" name="cActivity">${W.ACTIVITY.map((a) => `<option value="${a.key}" ${(calc.activity || 'light') === a.key ? 'selected' : ''}>${a.label}</option>`).join('')}</select></label>
          <label class="field" for="wc-pace">What do you want?<select id="wc-pace" name="cPace">${W.PACES.map((q) => `<option value="${q.key}" ${(calc.pace || 'slow') === q.key ? 'selected' : ''}>${q.label}</option>`).join('')}</select></label>
          <button type="button" class="btn" data-calc>Calculate</button>
          <p class="calc-out small" role="status"></p>
          <p class="muted small">Do not use this if you are pregnant or breastfeeding. If you have a health condition such as low Hb, diabetes or a thyroid problem, ask your doctor for the number.</p>
        </div>
      </details>
      <label class="check" for="wp-rem"><input id="wp-rem" name="remindOn" type="checkbox" ${old.remind.on ? 'checked' : ''}><span>Remind me every day to weigh in and to log my food at each meal.</span></label>
      <label class="field" for="wp-rw">Weigh-in reminder<input id="wp-rw" name="weigh" type="time" value="${old.remind.weigh}"></label>
      ${planMeals() ? '<p class="muted small">Your food reminders come from your iron plan: breakfast, mid-morning, lunch, evening snack and dinner. Change those times under More → Meal times.</p>' : `<p class="small"><b>Food log reminders</b> <span class="muted">A reminder is skipped when that meal is already logged.</span></p>
      <div class="grid2">${W.REMIND_MEALS.map((m) => `<label class="field" for="wp-rm-${m.key}">${m.label}<input id="wp-rm-${m.key}" name="rm_${m.key}" type="time" value="${old.remind.meals[m.key]}"></label>`).join('')}</div>`}
      <p class="muted small">A slow pace is the safe one: about half a kilo a week, and not more than 1 kg a week.</p>
      ${x.sheetActions(needStart ? 'Start' : 'Save')}`, async (d) => {
      const r = W.parseProfile(d, { needStart, today: x.today(), old });
      if (!r.ok) return r.error;
      const ok = await x.guard(store.saveWlProfile(r.value));
      if (ok === null) return 'Could not save. Try again.';
      if (needStart) await x.guard(store.saveWlStats(x.today(), { weight: r.value.startKg }));
      x.toast(r.notes.length ? r.notes[0] : needStart ? 'Your weight journey has started' : 'Saved');
      return '';
    }, (e, form) => {
      // "Calculate": work out the estimate, show how, and put it into the target box. Nothing is saved until Save.
      if (!e.target.closest('[data-calc]')) return;
      const d = Object.fromEntries(new FormData(form).entries());
      const out = form.querySelector('.calc-out');
      const kg = needStart ? d.startKg : latest ? latest.kg : old.startKg;
      const r = W.estimateCalories({ sex: d.cSex, age: d.cAge, kg, heightCm: d.heightCm, activity: d.cActivity, pace: d.cPace });
      out.classList.toggle('err', !r.ok);
      if (!r.ok) { out.textContent = r.error; return; }
      form.querySelector('[name=kcalTarget]').value = r.target;
      const how = r.cut === 0 ? `To keep your weight, the target is ${n0(r.target)} kcal a day.`
        : r.raised ? (r.target >= r.maintain ? `Your daily need is already low, so the app does not suggest eating less. The target is ${n0(r.target)} kcal a day. Please ask a doctor or dietitian before you eat less than this.` : `A cut of ${r.cut} kcal would go under ${n0(r.floor)} kcal, the lowest the app suggests. So the target is ${n0(r.target)} kcal a day.`)
        : `With ${r.cut} kcal less each day, the target is ${n0(r.target)} kcal a day.`;
      out.textContent = `Your body uses about ${n0(r.maintain)} kcal a day (about ${n0(r.resting)} at rest). ${how} This is an estimate, not medical advice. You can change the number. Tap Save to keep it.`;
    });
  }

  function weighSheet() {
    const date = wdate();
    const s = W.cleanStats(statsOf(meId())[date]);
    const latest = W.weightSeries(statsOf(meId()), C.addDays(date, -400), date).pop();
    x.openSheet(`<h2>Weight on ${date === x.today() ? 'today' : esc(C.fmtDate(date))}</h2>
      <label class="field" for="ww-kg">Weight (kg) <span class="hint">Leave empty to remove the entry.</span><input id="ww-kg" name="weight" inputmode="decimal" placeholder="${latest ? latest.kg : 'e.g. 72.5'}" value="${s.weight ?? ''}"></label>
      ${x.sheetActions('Save')}`, async (d) => {
      const r = W.parseStats(d, ['weight']);
      if (!r.ok) return r.error;
      const ok = await x.guard(store.saveWlStats(date, r.patch), r.patch.weight == null ? 'Removed' : 'Weight saved');
      return ok === null ? 'Could not save. Try again.' : '';
    });
  }

  function statsSheet() {
    const date = wdate();
    const s = W.cleanStats(statsOf(meId())[date]);
    const f = (key, label, hint, mode = 'numeric') => `<label class="field" for="ws-${key}">${label}${hint ? ` <span class="hint">${hint}</span>` : ''}<input id="ws-${key}" name="${key}" inputmode="${mode}" value="${s[key] ?? ''}"></label>`;
    x.openSheet(`<h2>Numbers for ${date === x.today() ? 'today' : esc(C.fmtDate(date))}</h2>
      <p class="muted small">Fill in what you know. Leave a box empty to remove your number. Then the health app can fill it again.</p>
      <div class="grid2">
        ${f('steps', 'Steps')}
        ${f('activeKcal', 'Calories burned', 'kcal')}
        <label class="field" for="ws-sh">Sleep, hours<input id="ws-sh" name="sleepH" inputmode="numeric" value="${s.sleepMin != null ? Math.floor(s.sleepMin / 60) : ''}"></label>
        <label class="field" for="ws-sm">Sleep, minutes<input id="ws-sm" name="sleepM" inputmode="numeric" value="${s.sleepMin != null ? s.sleepMin % 60 : ''}"></label>
        ${f('exerciseMin', 'Exercise', 'minutes')}
        ${f('distanceKm', 'Distance', 'km', 'decimal')}
        ${f('restingHr', 'Resting heart rate', 'bpm')}
      </div>
      ${x.sheetActions('Save')}`, async (d) => {
      const r = W.parseStats(d, ['steps', 'activeKcal', 'sleepMin', 'exerciseMin', 'distanceKm', 'restingHr']);
      if (!r.ok) return r.error;
      // Send only what changed, so numbers from the health app are not marked as typed by hand.
      const patch = {};
      for (const [k, v] of Object.entries(r.patch)) if ((v ?? null) !== (s[k] ?? null)) patch[k] = v;
      if (!Object.keys(patch).length) return '';
      const ok = await x.guard(store.saveWlStats(date, patch), 'Saved');
      return ok === null ? 'Could not save. Try again.' : '';
    });
  }

  /* ---- add food ---- */
  function foodSheet() {
    const date = wdate();
    const tracker = S().role === 'tracker';
    fp.slot = fp.slot || defaultSlot();
    fp.msg = '';
    fp.mode = 'list';
    const p = profileOf(meId());

    const draw = () => {
      const entries = (foodOf(meId())[date] || []).map(W.cleanFood).filter(Boolean);
      const cal = W.dayCalories(entries, planFor(meId(), date), p.kcalTarget);
      const modes = [['list', 'Food list'], ['ideas', 'Meal ideas'], ['own', 'My own food']];
      const slotSel = `<label class="field" for="fd-slot">Meal time<select id="fd-slot" data-fd="slot">${W.FOOD_SLOTS.map((s) => `<option value="${s.key}" ${s.key === fp.slot ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>`;
      const qtySel = (i) => `<select aria-label="How many portions" data-qty="${i}">${W.PORTIONS.map((q) => `<option value="${q}" ${q === 1 ? 'selected' : ''}>${W.portionLabel(q)}</option>`).join('')}</select>`;
      let body = '';
      if (fp.mode === 'list') {
        const recent = W.recentFoods(foodOf(meId()));
        let i = 0;
        const groups = W.FOOD_GROUPS.map(([title, items]) => `<div class="fgroup" data-group><div class="fg-h"><span>${title}</span></div>${items.map((it) => `<div class="li frow" data-name="${esc(it[0].toLowerCase())}"><div class="grow"><div class="t">${esc(it[0])}</div><div class="s num">${esc(it[1])} · ${it[2]} kcal${it[3] ? ` · ${it[3]} g protein` : ''}</div></div>${qtySel(i)}<button type="button" class="btn sm primary" data-add="${i++}">Add</button></div>`).join('')}</div>`).join('');
        body = `<label class="field" for="fd-q">Search<input id="fd-q" type="search" data-fd="q" placeholder="roti, dal, tea…" autocomplete="off"></label>
          ${recent.length ? `<div class="fgroup" data-group><div class="fg-h"><span>You had these before</span></div>${recent.map((r, k) => `<div class="li frow" data-name="${esc(r.name.toLowerCase())}"><div class="grow"><div class="t">${esc(r.name)}</div><div class="s num">${r.qty ? esc(r.qty) + ' · ' : ''}${r.kcal} kcal</div></div><button type="button" class="btn sm primary" data-again="${k}">Add</button></div>`).join('')}</div>` : ''}
          ${groups}<p class="muted small" data-none hidden>Nothing found. Use “My own food” to type it.</p>`;
      } else if (fp.mode === 'ideas') {
        if (tracker) {
          body = `<div class="banner"><span class="ico">i</span><div><b>Your meal ideas are in your iron plan.</b> On the Today screen, tap “Choose another meal” to see every option with its calories. A meal you mark as eaten there is counted here by itself.</div></div><button type="button" class="btn" data-goto="today">Open Today</button>`;
        } else {
          const ideas = W.mealIdeas(fp.slot === 'other' ? 'snack' : fp.slot, 'nonveg');
          body = `<p class="muted small">Meals from the IronMate plan for this meal time, lowest calories first. One serving each.</p><div class="opts">${ideas.map(({ meal, n }) => `<article class="opt">
            <div class="meal-head">${meal.nonveg ? '<span class="tag">Non-veg</span>' : ''}${cal.target && n.kcal <= cal.left ? '<span class="tag">Fits what is left today</span>' : ''}</div>
            <h3>${esc(meal.n)}</h3><p class="small"><b>How much:</b> ${esc(meal.q)}</p>
            <p class="small num"><b>${n.kcal} kcal</b> · protein ${n.p} g · iron ${n.fe} mg</p>
            <button type="button" class="btn sm primary" data-idea="${meal.id}">Add to my log</button></article>`).join('')}</div>`;
        }
      } else {
        body = `<label class="field" for="fo-name">Food<input id="fo-name" name="name" maxlength="60" placeholder="e.g. Home-made sandwich" required></label>
          <div class="grid2">
            <label class="field" for="fo-kcal">Calories (kcal)<input id="fo-kcal" name="kcal" inputmode="numeric" required></label>
            <label class="field" for="fo-p">Protein (g) <span class="hint">Optional</span><input id="fo-p" name="p" inputmode="decimal"></label>
          </div>
          <label class="field" for="fo-qty">How much <span class="hint">Optional</span><input id="fo-qty" name="qty" maxlength="40" placeholder="e.g. 1 plate"></label>
          <p class="muted small">You can read the calories on the pack label.</p>
          <p class="err" role="alert"></p><button class="btn primary block">Add</button>`;
      }
      return `<h2>Add food</h2>
        <p class="small num" aria-live="polite">${fp.msg ? `<b>${esc(fp.msg)}</b> ` : ''}${date === x.today() ? 'Today' : esc(C.fmtDate(date))} so far: <b>${n0(cal.total)} kcal</b>${cal.target ? ` of ${n0(cal.target)}` : ''}.</p>
        ${slotSel}
        <div class="choice three" role="group" aria-label="How to add">${modes.map(([k, l]) => `<button type="button" data-mode="${k}" aria-pressed="${fp.mode === k}">${l}</button>`).join('')}</div>
        <form class="stack" data-own novalidate>${body}</form>
        <button type="button" class="btn block" data-close>Done</button>`;
    };

    const add = async (entry, redraw) => {
      const v = W.cleanFood({ ...entry, slot: fp.slot });
      if (!v) return;
      const ok = await x.guard(store.addWlFood(date, v));
      if (ok === null) return;
      fp.msg = `Added: ${v.name}.`;
      redraw();
    };

    const flat = W.FOOD_GROUPS.flatMap((g) => g[1]);
    const panel = x.openPanel(draw, {
      label: 'Add food',
      click(e, redraw) {
        const t = e.target;
        const mode = t.closest('[data-mode]');
        if (mode) { fp.mode = mode.dataset.mode; fp.msg = ''; return redraw(); }
        const go = t.closest('[data-goto]');
        if (go) { x.closeSheet(true); return x.go(go.dataset.goto); }
        const a = t.closest('[data-add]');
        if (a) {
          const i = Number(a.dataset.add);
          const sel = panel.el.querySelector(`[data-qty="${i}"]`);
          return void add(W.listEntry(flat[i], sel ? Number(sel.value) : 1), redraw);
        }
        const again = t.closest('[data-again]');
        if (again) return void add(W.recentFoods(foodOf(meId()))[Number(again.dataset.again)], redraw);
        const idea = t.closest('[data-idea]');
        if (idea) {
          const meal = C.mealById(idea.dataset.idea);
          if (!meal) return;
          const n = C.nutrition(meal);
          return void add({ name: meal.n, qty: '1 serving', kcal: n.kcal, p: n.p }, redraw);
        }
      },
      submit(e, redraw) {
        const form = e.target.closest('[data-own]');
        if (!form || fp.mode !== 'own') return;
        const r = W.parseFood({ ...Object.fromEntries(new FormData(form).entries()), slot: fp.slot });
        const box = form.querySelector('.err');
        if (!r.ok) { if (box) box.textContent = r.error; return; }
        add(r.value, redraw);
      },
    });
    panel.el.addEventListener('change', (e) => {
      if (e.target.dataset && e.target.dataset.fd === 'slot') { fp.slot = e.target.value; if (fp.mode === 'ideas') panel.redraw(); }
    });
    panel.el.addEventListener('input', (e) => {
      if (!e.target.dataset || e.target.dataset.fd !== 'q') return;
      const q = e.target.value.trim().toLowerCase();
      let shown = 0;
      panel.el.querySelectorAll('.frow').forEach((row) => { const hit = !q || row.dataset.name.includes(q); row.hidden = !hit; if (hit) shown++; });
      panel.el.querySelectorAll('[data-group]').forEach((gr) => { gr.hidden = !gr.querySelector('.frow:not([hidden])'); });
      const none = panel.el.querySelector('[data-none]');
      if (none) none.hidden = shown > 0;
    });
  }

  /* ---- auto sync ---- */
  function syncSheet() {
    const ua = navigator.userAgent || '';
    sp.os = sp.os || (/android/i.test(ua) ? 'android' : 'ios');
    sp.err = '';
    const draw = () => {
      const steps = sp.os === 'ios' ? IOS_STEPS : ANDROID_STEPS;
      return `<h2>Auto sync with your phone</h2>
        <div class="choice" role="group" aria-label="Phone"><button type="button" data-os="ios" aria-pressed="${sp.os === 'ios'}">iPhone</button><button type="button" data-os="android" aria-pressed="${sp.os === 'android'}">Android</button></div>
        <div class="banner"><span class="ico">1</span><div><b>Your private sync link</b><br>${sp.url ? `<input class="copybox" readonly value="${esc(sp.url)}" aria-label="Sync link"><div class="row" style="margin-top:8px"><button type="button" class="btn sm primary" data-copy>Copy the link</button></div><span class="muted small">Keep it private. Anyone with this link can send numbers into your log. The link is shown only now. If you lose it, make a new one. The old one then stops working.</span>` : `<span class="muted small">The link is like a password for your phone's shortcut. Making a new link turns off the old one.</span><div class="row" style="margin-top:8px"><button type="button" class="btn sm primary" data-make ${sp.busy ? 'disabled' : ''}>${sp.busy ? 'Please wait…' : 'Make my sync link'}</button></div>`}<p class="err" role="alert">${esc(sp.err)}</p></div></div>
        <div class="banner"><span class="ico">2</span><div><b>${sp.os === 'ios' ? 'Build the shortcut on your iPhone' : 'Set up the Android app'}</b><ol class="steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol></div></div>
        <p class="muted small">${sp.os === 'ios' ? 'iPhone cannot read Health data while the phone is locked. So choose a time when you are using it. You can also run the shortcut by hand at any time. Names of the actions can be a little different on your iOS version.' : 'Your watch or fitness app must save its data to Health Connect. Google Health, Fitbit and Samsung Health can do this.'}</p>
        <p class="muted small">Sleep from the phone can be off, because phones and watches record it in different ways. If a number looks wrong, type the right one by hand. Your number is kept.</p>
        <button type="button" class="btn block" data-close>Done</button>`;
    };
    const panel = x.openPanel(draw, {
      label: 'Auto sync',
      async click(e, redraw) {
        const os = e.target.closest('[data-os]');
        if (os) { sp.os = os.dataset.os; return redraw(); }
        if (e.target.closest('[data-make]')) {
          sp.busy = true; sp.err = ''; redraw();
          try { const r = await store.wlSync.create(); sp.url = r.url; } catch (err) { sp.err = (err && err.userMessage) || 'Could not make the link. Please try again.'; }
          sp.busy = false;
          return redraw();
        }
        if (e.target.closest('[data-copy]')) {
          const box = panel.el.querySelector('.copybox');
          try { await navigator.clipboard.writeText(sp.url); x.toast('Link copied'); } catch { if (box) { box.focus(); box.select(); } x.toast('Select the link and copy it'); }
        }
      },
    });
  }

  /* ---------------- events ---------------- */
  function click(a, el) {
    switch (a) {
      case 'w-who': ui.wWho = el.dataset.id; ui.tip.wt = ''; x.render(true); return true;
      case 'w-date': {
        const d = Number(el.dataset.d);
        ui.wDate = d === 0 ? x.today() : C.addDays(wdate(), d);
        if (ui.wDate > x.today()) ui.wDate = x.today();
        x.render(true); return true;
      }
      case 'w-range': ui.wRange = Number(el.dataset.d) === 90 ? 90 : 30; ui.tip.wt = ''; x.render(true); return true;
      case 'w-setup': profileSheet(true); return true;
      case 'w-goals': profileSheet(false); return true;
      case 'w-weigh': weighSheet(); return true;
      case 'w-stats-edit': statsSheet(); return true;
      case 'w-food-add': foodSheet(); return true;
      case 'w-food-del': x.guard(store.deleteWlFood(el.dataset.id), 'Removed'); x.render(true); return true;
      case 'w-sync': sp.url = ''; syncSheet(); return true;
      case 'w-sync-off': x.confirmSheet('Turn off auto sync?', 'Your sync link stops working. The numbers already saved stay.', 'Turn off', () => x.guard(store.wlSync.remove(), 'Auto sync is off')); return true;
      case 'w-stop': x.confirmSheet('Stop your weight journey?', 'The weight page is hidden and the reminders stop. Your saved numbers are kept. You can start again at any time.', 'Stop', () => x.guard(store.saveWlProfile({ ...profileOf(meId()), on: false }), 'Stopped')); return true;
      default: return false;
    }
  }

  return { view, click };
}

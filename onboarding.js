'use strict';

/* Sign-up: one question per screen. The answers become the rules the app holds the owner to. */

const DAYS_PER_MONTH = 30;
const BILL_IDEAS = ['Rent', 'Phone', 'Internet', 'Subscriptions', 'Family', 'Staff or help', 'School'];
const DEBT_IDEAS = ['Car finance', 'Personal finance', 'Credit card', 'Family or friend', 'Business debt'];
const INCOME_TYPES = [
  { value: 'fixed', title: 'A steady salary', sub: 'About the same every month' },
  { value: 'uneven', title: 'Uneven', sub: 'Deals, commissions, clients, my own businesses' },
  { value: 'both', title: 'A mix of both', sub: 'A base amount plus uneven money on top' },
];
const WINDFALL_HABITS = [
  { value: 'gone', title: 'It is gone within weeks' },
  { value: 'business', title: 'It goes back into my businesses' },
  { value: 'debts', title: 'I pay things off' },
  { value: 'saves', title: 'I save most of it' },
];
const WEAK_SPOTS = [
  { value: 'Dining out', title: 'Eating out and coffee' },
  { value: 'Shopping', title: 'Shopping and gadgets' },
  { value: 'Bills & subscriptions', title: 'Subscriptions, apps and tools' },
  { value: 'Family', title: 'Family and friends' },
  { value: 'Travel', title: 'Travel' },
  { value: POCKET_CATEGORY, title: 'Business costs from my own pocket' },
];
const PUSH_STYLES = [
  { value: 'strict', title: 'No mercy', sub: 'Tell me to stop the moment I slip' },
  { value: 'firm', title: 'Firm', sub: 'A little room, then push' },
  { value: 'gentle', title: 'Gentle', sub: 'Only speak up when it matters' },
];
const BILL_CATEGORY_HINTS = [[/rent|house|home|flat|apartment/i, 'Housing'], [/family|staff|help|school|maid|driver/i, 'Family'], [/car|insurance|fuel/i, 'Transport']];

const toNumber = (text) => {
  const value = Number(String(text).replace(/,/g, '').trim());
  return String(text).trim() === '' || !Number.isFinite(value) ? NaN : value;
};

function newDraft() {
  return {
    name: '', currency: 'KWD', passcode: '', passcode2: '', incomeType: null, normalIncome: '', lowIncome: '', cash: '',
    bills: [], debts: [], wantsDebtFree: false, debtFreeBy: shiftMonth(monthKey(todayStr()), 11),
    wantsCushion: false, cushionMonths: '3', wantsSave: false, saveName: '', saveAmount: '', saveBy: shiftMonth(monthKey(todayStr()), 11),
    windfallHabit: null, weakSpot: null, weakLimit: '', strictness: 'strict', islamic: true, mixesBusiness: null, aiKey: '',
  };
}

/* ---------- Small builders ---------- */

function bound(target, key, label, attrs = {}) {
  const input = h('input', { type: 'text', autocomplete: 'off', value: target[key] ?? '', 'aria-label': label, ...attrs,
    oninput: () => { target[key] = input.value; } });
  return input;
}
const labelled = (label, input) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input);
const amountAttrs = { inputmode: 'decimal', placeholder: '0' };

function pickCards(target, key, options, repaint) {
  return h('div', { class: 'ob-cards', role: 'radiogroup' }, options.map((option) => h('button', {
    type: 'button', class: 'ob-card', role: 'radio', 'aria-checked': String(target[key] === option.value),
    onclick: () => { target[key] = option.value; repaint(); },
  }, h('span', { class: 'ob-card-title' }, option.title), option.sub && h('span', { class: 'ob-card-sub' }, option.sub))));
}

function toggleCard(target, key, title, sub, inner, repaint) {
  return h('div', { class: `ob-toggle${target[key] ? ' is-on' : ''}` },
    h('button', { type: 'button', class: 'ob-card', role: 'checkbox', 'aria-checked': String(Boolean(target[key])),
      onclick: () => { target[key] = !target[key]; repaint(); } },
    h('span', { class: 'ob-card-title' }, title), h('span', { class: 'ob-card-sub' }, sub)),
    target[key] && h('div', { class: 'ob-inner' }, inner));
}

/* A small editable list: rows of inputs, quick-add ideas, remove buttons. */
function listEditor(rows, columns, ideas, repaint) {
  const addRow = (name = '') => { rows.push({ name, ...Object.fromEntries(columns.slice(1).map((c) => [c.key, ''])) }); repaint(); };
  return [
    rows.map((row, i) => h('div', { class: 'ob-row' },
      columns.map((c) => bound(row, c.key, `${c.label} ${i + 1}`, { placeholder: c.label, inputmode: c.isNumber ? 'decimal' : null, class: c.isNumber ? 'is-num' : null })),
      h('button', { type: 'button', class: 'ob-remove', 'aria-label': `Remove row ${i + 1}`, onclick: () => { rows.splice(i, 1); repaint(); } }, '✕'))),
    h('div', { class: 'asks' },
      ideas.filter((idea) => !rows.some((r) => r.name === idea)).map((idea) => h('button', { type: 'button', class: 'pill soft', onclick: () => addRow(idea) }, `+ ${idea}`)),
      h('button', { type: 'button', class: 'pill soft', onclick: () => addRow() }, '+ Something else')),
  ];
}

const filledRows = (rows) => rows.filter((r) => Object.values(r).some((v) => String(v).trim() !== ''));

/* ---------- The plan the answers produce ---------- */

function draftPlan(d) {
  const baseline = d.incomeType === 'fixed' ? toNumber(d.normalIncome) : toNumber(d.lowIncome);
  const bills = filledRows(d.bills).reduce((total, b) => total + toNumber(b.amount), 0);
  const debts = filledRows(d.debts);
  const owed = debts.reduce((total, x) => total + toNumber(x.owed), 0);
  const debtPay = debts.reduce((total, x) => total + (toNumber(x.monthly) || 0), 0);
  const nowKey = monthKey(todayStr());
  const debtNeed = d.wantsDebtFree && owed > 0 ? Math.max(debtPay, owed / monthsLeft(d.debtFreeBy, nowKey)) : debtPay;
  const cushionTarget = d.wantsCushion ? Number(d.cushionMonths) * ((bills + debtPay) || baseline * 0.5) : 0;
  const goals = [
    d.wantsCushion && { name: 'Safety cushion', target: cushionTarget, due: shiftMonth(nowKey, 11) },
    d.wantsSave && { name: d.saveName.trim(), target: toNumber(d.saveAmount), due: d.saveBy },
  ].filter(Boolean);
  const goalPay = goals.reduce((total, g) => total + g.target / monthsLeft(g.due, nowKey), 0);
  const living = baseline - bills - debtNeed - goalPay;
  return { baseline, bills, owed, debtPay, debtNeed, goals, goalPay, living, perDay: living / DAYS_PER_MONTH };
}

function planSummary(d) {
  const p = draftPlan(d);
  const symbol = CURRENCIES[d.currency].symbol;
  const show = (n) => `${n < 0 ? '−' : ''}${symbol} ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
  const line = (label, value, tone = '') => h('div', { class: 'cell plain' },
    h('span', { class: 'cell-body' }, h('p', { class: 'cell-title' }, label)),
    h('span', { class: `cell-value ${tone}` }, value));
  const split = STRICTNESS[d.strictness].split;
  return [
    h('div', { class: 'group' },
      line(d.incomeType === 'fixed' ? 'Plan on, each month' : 'Plan on a slow month', show(p.baseline)),
      line('Bills', show(-p.bills)),
      p.debtNeed > 0 && line(d.wantsDebtFree ? 'Debts, to be clear on time' : 'Debt payments', show(-p.debtNeed)),
      p.goalPay > 0 && line('Goals', show(-p.goalPay)),
      line('Left to live on', show(p.living), p.living < 0 ? 'neg' : 'pos')),
    p.living < 0
      ? h('p', { class: 'ob-warning' }, `This does not fit yet. You are ${show(-p.living)} short every month. Push a goal date back or cut a bill. You can change both later under Plan.`)
      : h('p', { class: 'ob-note' }, `That is about ${show(p.perDay)} a day. Stay under it and every bill, debt and goal is covered.`),
    d.incomeType !== 'fixed' && h('p', { class: 'ob-note' }, `In a good month, the money above normal is split before it disappears: ${split[0]}% debts, ${split[1]}% goals, ${split[2]}% yours.`),
    h('p', { class: 'ob-note' }, 'Tip: in Safari, tap Share, then Add to Home Screen. It then opens like an app and your data is kept.'),
  ];
}

/* ---------- The questions ---------- */

const rowErrors = (rows, kind, test) => (filledRows(rows).every(test) ? null : `Check your ${kind}: each one needs a name and numbers.`);

const STEPS = [
  { title: 'Let us build your money plan.', sub: 'A few honest questions. Your answers set the rules this app will hold you to.',
    body: (d) => [
      labelled('Your first name', bound(d, 'name', 'First name', { autocomplete: 'given-name', autofocus: true })),
      labelled('Currency', (() => { const s = h('select', { onchange: () => { d.currency = s.value; } }, Object.entries(CURRENCIES).map(([code, c]) => h('option', { value: code, selected: code === d.currency }, `${c.name} (${c.symbol})`))); return s; })()),
    ],
    check: (d) => (d.name.trim() ? null : 'Type your first name.') },
  { title: 'Set a passcode.', sub: 'Your numbers are saved encrypted on this phone. Only this passcode opens them. If you forget it, nobody can get them back.',
    body: (d) => [
      labelled(`Passcode, ${MIN_PASSCODE} or more`, bound(d, 'passcode', 'Passcode', { type: 'password', autocomplete: 'new-password', autofocus: true })),
      labelled('Type it again', bound(d, 'passcode2', 'Passcode again', { type: 'password', autocomplete: 'new-password' })),
    ],
    check: (d) => (d.passcode.length < MIN_PASSCODE ? `Use at least ${MIN_PASSCODE} characters.` : d.passcode !== d.passcode2 ? 'The two passcodes do not match.' : null) },
  { title: 'How does your money come in?', sub: 'This decides how the plan treats good and slow months.',
    body: (d, repaint) => pickCards(d, 'incomeType', INCOME_TYPES, repaint),
    check: (d) => (d.incomeType ? null : 'Pick one.') },
  { title: 'How much comes in?', sub: 'Rough numbers are fine. You can change them later.',
    body: (d) => [
      labelled('In a normal month', bound(d, 'normalIncome', 'Normal month income', { ...amountAttrs, autofocus: true })),
      d.incomeType !== 'fixed' && labelled('In a slow month', bound(d, 'lowIncome', 'Slow month income', amountAttrs)),
      d.incomeType !== 'fixed' && h('p', { class: 'ob-note' }, 'The plan is built on the slow month, so a bad month does not break it.'),
    ],
    check: (d) => {
      if (!(toNumber(d.normalIncome) > 0)) return 'Enter what a normal month brings in.';
      if (d.incomeType === 'fixed') return null;
      if (!(toNumber(d.lowIncome) >= 0)) return 'Enter what a slow month brings in. Zero is allowed.';
      return toNumber(d.lowIncome) > toNumber(d.normalIncome) ? 'A slow month cannot be more than a normal one.' : null;
    } },
  { title: 'How much can you spend right now?', sub: 'Your everyday account plus cash in hand. Leave savings out.',
    body: (d) => labelled('Right now', bound(d, 'cash', 'Spendable money now', { ...amountAttrs, autofocus: true })),
    check: (d) => (Number.isNaN(toNumber(d.cash)) ? 'Enter a number. Zero is allowed.' : null) },
  { title: 'What goes out every month, no matter what?', sub: 'Name, amount, and the day of the month it is due. Bills whose day has passed are taken as already paid this month.',
    body: (d, repaint) => listEditor(d.bills, [{ key: 'name', label: 'Name' }, { key: 'amount', label: 'Amount', isNumber: true }, { key: 'day', label: 'Day', isNumber: true }], BILL_IDEAS, repaint),
    check: (d) => rowErrors(d.bills, 'bills', (b) => b.name.trim() && toNumber(b.amount) > 0 && Number.isInteger(toNumber(b.day)) && toNumber(b.day) >= 1 && toNumber(b.day) <= 31)
      && 'Each bill needs a name, an amount, and a day between 1 and 31.' },
  { title: 'Do you owe anything?', sub: 'Name, how much is still owed, and what you pay each month. Skip this if you owe nothing.',
    body: (d, repaint) => listEditor(d.debts, [{ key: 'name', label: 'Name' }, { key: 'owed', label: 'Owed', isNumber: true }, { key: 'monthly', label: 'Monthly', isNumber: true }], DEBT_IDEAS, repaint),
    check: (d) => rowErrors(d.debts, 'debts', (x) => x.name.trim() && toNumber(x.owed) > 0 && (x.monthly === '' || toNumber(x.monthly) >= 0)) },
  { title: 'What must be true a year from now?', sub: 'Pick at least one. A plan with no target is only a diary.',
    body: (d, repaint) => [
      filledRows(d.debts).length > 0 && toggleCard(d, 'wantsDebtFree', 'I owe nothing', 'Every debt cleared by a date you choose',
        labelled('Clear by', bound(d, 'debtFreeBy', 'Debt-free month', { type: 'month' })), repaint),
      toggleCard(d, 'wantsCushion', 'I have a safety cushion', 'Money set aside so a slow month does not hurt',
        labelled('How many months of bills should it cover', (() => { const s = h('select', { onchange: () => { d.cushionMonths = s.value; } }, ['1', '3', '6'].map((n) => h('option', { value: n, selected: n === d.cushionMonths }, `${n} ${n === '1' ? 'month' : 'months'}`))); return s; })()), repaint),
      toggleCard(d, 'wantsSave', 'I have saved for something', 'A car, a trip, a wedding, a business, anything with a price',
        [labelled('What is it', bound(d, 'saveName', 'Goal name', { placeholder: 'New car' })),
          labelled('How much', bound(d, 'saveAmount', 'Goal amount', amountAttrs)),
          labelled('By when', bound(d, 'saveBy', 'Goal month', { type: 'month' }))], repaint),
    ],
    check: (d) => {
      const hasDebts = filledRows(d.debts).length > 0;
      if (!(d.wantsDebtFree && hasDebts) && !d.wantsCushion && !d.wantsSave) return 'Pick at least one.';
      if (d.wantsDebtFree && hasDebts && !isMonth(d.debtFreeBy)) return 'Pick the month to be debt-free by.';
      if (d.wantsSave && (!d.saveName.trim() || !(toNumber(d.saveAmount) > 0) || !isMonth(d.saveBy))) return 'Your savings goal needs a name, an amount and a month.';
      return null;
    } },
  { title: 'Be honest. When a big payment lands, what happens?', sub: 'No judgement. The plan is built around the truth.',
    body: (d, repaint) => pickCards(d, 'windfallHabit', WINDFALL_HABITS, repaint),
    check: (d) => (d.windfallHabit ? null : 'Pick the one closest to the truth.') },
  { title: 'Where does your money leak?', sub: 'Pick the worst one. It gets a monthly cap.',
    body: (d, repaint) => [
      pickCards(d, 'weakSpot', WEAK_SPOTS, repaint),
      d.weakSpot && labelled('The most you will spend there in a month', bound(d, 'weakLimit', 'Monthly cap', amountAttrs)),
    ],
    check: (d) => (!d.weakSpot ? 'Pick one.' : toNumber(d.weakLimit) > 0 ? null : 'Set the monthly cap. Go over it and the app tells you to stop.') },
  { title: 'How hard should I push you?', sub: 'You can change this later.',
    body: (d, repaint) => [
      pickCards(d, 'strictness', PUSH_STYLES, repaint),
      h('p', { class: 'field-label ob-gap' }, 'Do you pay business costs from your own pocket?'),
      pickCards(d, 'mixesBusiness', [{ value: true, title: 'Yes, it happens' }, { value: false, title: 'No, they are separate' }], repaint),
      h('p', { class: 'field-label ob-gap' }, 'Should advice follow Islamic finance rules?'),
      pickCards(d, 'islamic', [{ value: true, title: 'Yes, no interest' }, { value: false, title: 'No' }], repaint),
    ],
    check: (d) => (d.mixesBusiness === null ? 'Answer the business question.' : null) },
  { title: 'Add your AI advisor.', sub: 'Optional, and you can add it later. It answers questions about your own numbers, like a strict money coach.',
    body: (d) => [
      labelled('Anthropic API key', bound(d, 'aiKey', 'Anthropic API key', { type: 'password', placeholder: 'sk-ant-…  (leave empty to skip)', autocapitalize: 'off', spellcheck: 'false' })),
      h('p', { class: 'ob-note' }, 'Get a key at console.anthropic.com. When you ask the advisor something, a summary of your numbers goes to Anthropic to get the answer. Nothing is sent at any other time.'),
    ],
    check: (d) => (d.aiKey.trim() === '' || KEY_PATTERN.test(d.aiKey.trim()) ? null : 'That does not look like an Anthropic key. Leave it empty to skip.') },
  { title: 'Here is your plan.', sub: 'Built from your answers. This is what the app will hold you to.', isLast: true,
    body: (d) => planSummary(d),
    check: () => null },
];

/* ---------- Turning answers into saved data ---------- */

function stateFromDraft(d) {
  const p = draftPlan(d);
  const base = emptyState(d.currency);
  const mixes = d.mixesBusiness === true || d.weakSpot === POCKET_CATEGORY;
  const categories = mixes ? [...base.categories.slice(0, -1), POCKET_CATEGORY, 'Other'] : base.categories;
  const billCategory = (name) => (BILL_CATEGORY_HINTS.find(([pattern]) => pattern.test(name)) || [null, 'Bills & subscriptions'])[1];
  const hasDebts = filledRows(d.debts).length > 0;
  const bills = filledRows(d.bills).map((b) => ({ id: uid(), name: b.name.trim().slice(0, MAX_TEXT), amount: toNumber(b.amount), day: toNumber(b.day), category: billCategory(b.name) }));
  /* Bills whose day has already passed this month are taken as paid. They are dated before
     the spendable-money figure, so they tick the bill off without reducing it twice. */
  const today = todayStr();
  const alreadyPaid = bills.filter((b) => b.day < Number(today.slice(8))).map((b) => (
    { id: uid(), type: 'expense', amount: b.amount, category: b.category, note: b.name, date: `${monthKey(today)}-${pad(b.day)}`, billId: b.id }));
  return {
    ...base,
    transactions: alreadyPaid,
    categories,
    profile: {
      name: d.name.trim().slice(0, MAX_TEXT), incomeType: d.incomeType, normalIncome: toNumber(d.normalIncome),
      lowIncome: d.incomeType === 'fixed' ? toNumber(d.normalIncome) : toNumber(d.lowIncome),
      windfallHabit: d.windfallHabit, weakSpot: d.weakSpot, strictness: d.strictness, islamic: d.islamic, mixesBusiness: mixes,
      debtFreeBy: d.wantsDebtFree && hasDebts ? d.debtFreeBy : null, createdAt: todayStr(),
    },
    bills,
    debts: filledRows(d.debts).map((x) => ({ id: uid(), name: x.name.trim().slice(0, MAX_TEXT), lender: '', original: toNumber(x.owed), remaining: toNumber(x.owed), monthly: toNumber(x.monthly) || 0 })),
    goals: p.goals.map((g) => ({ id: uid(), name: g.name.slice(0, MAX_TEXT), target: Math.round(g.target), saved: 0, due: g.due })),
    limits: { [d.weakSpot]: toNumber(d.weakLimit) },
    cash: { amount: toNumber(d.cash), date: shiftDay(todayStr(), -1) },
    ai: { ...base.ai, key: d.aiKey.trim() },
  };
}

/* ---------- Running the flow ---------- */

function startOnboarding() {
  const draft = newDraft();
  let index = 0;
  let message = '';

  async function finish(button) {
    button.disabled = true;
    button.textContent = 'Locking your data…';
    const next = stateFromDraft(draft);
    const isSaved = await Vault.create(draft.passcode, next);
    if (!isSaved) { message = 'Could not save on this device. Check that storage is allowed, then try again.'; paint(); return; }
    App.state = next;
    appEl.className = 'shell';
    render();
    toast(`Welcome, ${next.profile.name}. Your plan is live.`);
  }

  function paint() {
    const step = STEPS[index];
    const error = h('p', { class: 'form-error', role: 'alert' }, message);
    const next = h('button', { type: 'submit', class: 'btn primary wide' }, step.isLast ? 'Start' : 'Continue');
    appEl.className = 'shell onboarding';
    appEl.replaceChildren(h('form', {
      class: 'ob', novalidate: true,
      onsubmit: (event) => {
        event.preventDefault();
        message = step.check(draft) || '';
        if (message) { paint(); return; }
        if (step.isLast) { finish(next); return; }
        index += 1;
        paint();
        window.scrollTo({ top: 0 });
      },
    },
    h('div', { class: 'ob-top' },
      h('button', { type: 'button', class: 'circle', 'aria-label': 'Back', disabled: index === 0, onclick: () => { index -= 1; message = ''; paint(); } }, icon('back', 20)),
      h('div', { class: 'ob-progress', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': STEPS.length, 'aria-valuenow': index + 1 },
        h('span', { style: `transform:scaleX(${(index + 1) / STEPS.length})` })),
      h('span', { class: 'ob-count' }, `${index + 1} of ${STEPS.length}`)),
    h('h1', { class: 'ob-title' }, step.title),
    h('p', { class: 'ob-sub' }, step.sub),
    h('div', { class: 'ob-body' }, step.body(draft, () => { message = ''; paint(); })),
    error,
    h('div', { class: 'ob-foot' }, next)));
    message = '';
  }
  paint();
}

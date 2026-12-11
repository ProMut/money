'use strict';

/* Sign-up: one simple question per screen. The answers become the rules the app holds the owner to. */

const DAYS_PER_MONTH = 30;
const BILL_TILES = [
  { name: 'Rent', icon: 'house', category: 'Housing' },
  { name: 'Phone', icon: 'phone', category: 'Bills & subscriptions' },
  { name: 'Internet', icon: 'wifi', category: 'Bills & subscriptions' },
  { name: 'Subscriptions', icon: 'play', category: 'Bills & subscriptions' },
  { name: 'Family', icon: 'people', category: 'Family' },
  { name: 'Help at home', icon: 'heart', category: 'Family' },
  { name: 'School', icon: 'book', category: 'Family' },
  { name: 'Car costs', icon: 'car', category: 'Transport' },
];
const DEBT_TILES = [
  { name: 'Car finance', icon: 'car' },
  { name: 'Personal finance', icon: 'bank' },
  { name: 'Credit card', icon: 'card' },
  { name: 'Family or friend', icon: 'people' },
  { name: 'Business debt', icon: 'briefcase' },
];
const OTHER_TILE = { name: 'Something else', icon: 'dots', category: 'Bills & subscriptions', isCustom: true };
const INCOME_TYPES = [
  { value: 'fixed', title: 'A steady salary', sub: 'About the same every month' },
  { value: 'uneven', title: 'It changes', sub: 'Deals, commissions, clients, my own businesses' },
  { value: 'both', title: 'A bit of both', sub: 'A base amount, plus extra some months' },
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
const HORIZONS = [
  { value: 6, title: 'In 6 months' }, { value: 12, title: 'In 1 year' }, { value: 18, title: 'In 18 months' }, { value: 24, title: 'In 2 years' },
];
const CUSHIONS = [
  { value: 1, title: '1 month of bills' }, { value: 3, title: '3 months of bills' }, { value: 6, title: '6 months of bills' },
];

const toNumber = (text) => {
  const value = Number(String(text).replace(/,/g, '').trim());
  return String(text).trim() === '' || !Number.isFinite(value) ? NaN : value;
};
const dueIn = (months) => shiftMonth(monthKey(todayStr()), months - 1);
/* A number box left empty means the owner tapped "I don't have this now". */
const SKIP_LABEL = 'I don\u2019t have this now';
const isBlank = (text) => String(text ?? '').trim() === '';
const known = (text) => { const value = toNumber(text); return Number.isNaN(value) ? 0 : value; };

function newDraft() {
  return {
    name: '', currency: 'KWD', passcode: '', passcode2: '', incomeType: null, normalIncome: '', lowIncome: '', cash: '',
    bills: [], debts: [], wantsDebtFree: false, debtFreeIn: 12, wantsCushion: false, cushionMonths: 3,
    wantsSave: false, saveName: '', saveAmount: '', saveIn: 12,
    windfallHabit: null, weakSpot: null, weakLimit: '', strictness: 'strict', islamic: true, mixesBusiness: false, aiKey: '',
  };
}

/* ---------- Building blocks ---------- */

function bound(target, key, label, attrs = {}) {
  const input = h('input', { type: 'text', autocomplete: 'off', value: target[key] ?? '', 'aria-label': label, enterkeyhint: 'next', ...attrs,
    oninput: () => { target[key] = input.value; } });
  return input;
}

const textField = (target, key, label, attrs) => h('div', { class: 'field ob-text' }, bound(target, key, label, attrs));

/*
 * Amounts are typed on the app's own keypad, the way a payment app does it: one large
 * number on screen and big keys under it. No system keyboard covers the question.
 * `padFields` lists the amounts on the current screen; `padActive` is the one the keys write to.
 */
const PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];
const PAD_MAX_DIGITS = 9;
let padFields = [];
let padActive = null;

const padText = (text) => {
  if (text === '') return '0';
  const [whole, decimals] = text.split('.');
  const grouped = Number(whole || '0').toLocaleString('en-US');
  return decimals === undefined ? grouped : `${grouped}.${decimals}`;
};

function padPress(key, d) {
  const field = padActive;
  if (!field) return;
  const limit = CURRENCIES[d.currency].decimals;
  let text = String(field.target[field.key] ?? '');
  if (key === 'del') text = text.slice(0, -1);
  else if (key === '.') { if (!text.includes('.')) text = (text || '0') + '.'; }
  else {
    const [whole, decimals] = text.split('.');
    if (decimals !== undefined) { if (decimals.length < limit) text += key; }
    else if (whole === '0') text = key;
    else if (whole.length < PAD_MAX_DIGITS) text += key;
  }
  field.target[field.key] = text;
  field.paint();
}

function moneyField(d, target, key, label, attrs = {}) {
  const number = h('span', { class: 'amount-number' });
  const el = h('button', { type: 'button', class: `amount${attrs.class ? ` ${attrs.class}` : ''}`, 'aria-label': label },
    h('span', { class: 'amount-unit' }, CURRENCIES[d.currency].symbol), number);
  const field = { target, key, el,
    paint: () => {
      const text = String(target[key] ?? '');
      number.textContent = padText(text);
      el.classList.toggle('is-empty', text === '');
      el.setAttribute('aria-pressed', String(padActive === field));
    } };
  el.addEventListener('click', () => { padActive = field; padFields.forEach((f) => f.paint()); });
  padFields.push(field);
  if (!padActive) padActive = field;
  field.paint();
  return el;
}

function keypad(d) {
  const label = (key) => (key === 'del' ? 'Delete' : key === '.' ? 'Decimal point' : key);
  return h('div', { class: 'pad', role: 'group', 'aria-label': 'Number keys' }, PAD_KEYS.map((key) => h('button', {
    type: 'button', class: `pad-key${key === 'del' ? ' is-del' : ''}`, 'aria-label': label(key),
    onclick: () => padPress(key, d),
  }, key === 'del' ? icon('back', 24) : key)));
}

function pickCards(target, key, options, repaint) {
  return h('div', { class: 'ob-cards', role: 'radiogroup' }, options.map((option) => h('button', {
    type: 'button', class: 'ob-card', role: 'radio', 'aria-checked': String(target[key] === option.value),
    onclick: () => { target[key] = option.value; repaint(); },
  }, h('span', { class: 'ob-card-text' },
    h('span', { class: 'ob-card-title' }, option.title), option.sub && h('span', { class: 'ob-card-sub' }, option.sub)),
  h('span', { class: 'ob-check' }, icon('check', 16)))));
}

function multiCards(d, options, repaint) {
  return h('div', { class: 'ob-cards' }, options.map((option) => h('button', {
    type: 'button', class: 'ob-card', role: 'checkbox', 'aria-checked': String(Boolean(d[option.key])),
    onclick: () => { d[option.key] = !d[option.key]; repaint(); },
  }, h('span', { class: 'ob-card-text' },
    h('span', { class: 'ob-card-title' }, option.title), h('span', { class: 'ob-card-sub' }, option.sub)),
  h('span', { class: 'ob-check' }, icon('check', 16)))));
}

/* A grid of tap-to-pick tiles. `list` holds the picked items. */
function tileGrid(tiles, list, repaint) {
  const toggle = (tile) => {
    const at = list.findIndex((item) => item.name === tile.name || (tile.isCustom && item.isCustom));
    if (at >= 0) list.splice(at, 1);
    else list.push({ ...tile, name: tile.isCustom ? '' : tile.name, amount: '', monthly: '', isPaid: false });
    repaint();
  };
  return h('div', { class: 'ob-tiles' }, tiles.map((tile) => {
    const isOn = list.some((item) => item.name === tile.name || (tile.isCustom && item.isCustom));
    return h('button', { type: 'button', class: 'ob-tile', 'aria-pressed': String(isOn), onclick: () => toggle(tile) },
      h('span', { class: 'ob-tile-icon' }, icon(tile.icon, 24)),
      h('span', { class: 'ob-tile-name' }, tile.name),
      h('span', { class: 'ob-check' }, icon('check', 14)));
  }));
}

function switchRow(target, key, title, sub, repaint) {
  return h('button', { type: 'button', class: 'ob-switch', role: 'switch', 'aria-checked': String(Boolean(target[key])),
    onclick: () => { target[key] = !target[key]; repaint(); } },
  h('span', { class: 'ob-card-text' }, h('span', { class: 'ob-card-title' }, title), h('span', { class: 'ob-card-sub' }, sub)),
  h('span', { class: 'switch' }, h('span', { class: 'switch-knob' })));
}

/* ---------- The plan the answers produce ---------- */

const CUSHION_NAME = 'Safety cushion';
const baselineKind = (d) => (d.incomeType === 'fixed' ? 'income' : 'slow');

/* Every number the owner skipped, as the list the Today screen will ask for later. */
function draftMissing(d) {
  const clip = (text) => text.trim().slice(0, MAX_TEXT);
  const hasCushion = draftPlan(d).goals.some((goal) => goal.name === CUSHION_NAME);
  return [
    isBlank(d.normalIncome) && { kind: 'income' },
    d.incomeType !== 'fixed' && isBlank(d.lowIncome) && { kind: 'slow' },
    isBlank(d.cash) && { kind: 'cash' },
    ...d.bills.filter((b) => isBlank(b.amount)).map((b) => ({ kind: 'bill', name: clip(b.name), category: b.category })),
    ...d.debts.filter((x) => isBlank(x.amount)).map((x) => ({ kind: 'debt', name: clip(x.name), monthly: known(x.monthly) })),
    d.wantsCushion && !hasCushion && { kind: 'goal', name: CUSHION_NAME, due: dueIn(12), cushionMonths: d.cushionMonths },
    d.wantsSave && !(known(d.saveAmount) > 0) && { kind: 'goal', name: clip(d.saveName), due: dueIn(d.saveIn) },
    d.weakSpot && isBlank(d.weakLimit) && { kind: 'cap', category: d.weakSpot },
  ].filter(Boolean);
}

function draftPlan(d) {
  /* Skipped numbers count as zero here. draftMissing lists them so nothing is passed off as known. */
  const baseline = d.incomeType === 'fixed' ? known(d.normalIncome) : known(d.lowIncome);
  const bills = d.bills.reduce((total, b) => total + known(b.amount), 0);
  const owed = d.debts.reduce((total, x) => total + known(x.amount), 0);
  const debtPay = d.debts.reduce((total, x) => total + (isBlank(x.amount) ? 0 : known(x.monthly)), 0);
  const isDebtFreeOn = d.wantsDebtFree && owed > 0;
  const debtNeed = isDebtFreeOn ? Math.max(debtPay, owed / d.debtFreeIn) : debtPay;
  /* The cushion is a number of months of bills, so it can only be sized once every bill and debt is known. */
  const isCushionSizable = ![...d.bills, ...d.debts].some((item) => isBlank(item.amount));
  const goals = [
    d.wantsCushion && isCushionSizable && { name: CUSHION_NAME, target: d.cushionMonths * ((bills + debtPay) || baseline * 0.5), due: dueIn(12), months: 12 },
    d.wantsSave && { name: d.saveName.trim(), target: known(d.saveAmount), due: dueIn(d.saveIn), months: d.saveIn },
  ].filter((goal) => goal && goal.target > 0);
  const goalPay = goals.reduce((total, g) => total + g.target / g.months, 0);
  const living = baseline - bills - debtNeed - goalPay;
  return { baseline, bills, owed, debtPay, debtNeed, isDebtFreeOn, goals, goalPay, living, perDay: living / DAYS_PER_MONTH };
}

function planSummary(d) {
  const p = draftPlan(d);
  const symbol = CURRENCIES[d.currency].symbol;
  const show = (n) => `${n < 0 ? '−' : ''}${symbol} ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
  const line = (label, value, tone = '') => h('div', { class: 'cell plain' },
    h('span', { class: 'cell-body' }, h('p', { class: 'cell-title' }, label)),
    h('span', { class: `cell-value ${tone}` }, value));
  const split = STRICTNESS[d.strictness].split;
  const missing = draftMissing(d);
  const hasBaseline = !missing.some((item) => item.kind === baselineKind(d));
  return [
    hasBaseline
      ? h('div', { class: 'card ob-hero' },
        h('p', { class: 'label' }, p.living < 0 ? 'Short each month' : 'Your daily number'),
        h('p', { class: `figure${p.living < 0 ? ' is-neg' : ''}` }, h('span', { class: 'unit' }, symbol), Math.abs(Math.round(p.living < 0 ? p.living : p.perDay)).toLocaleString('en-US')),
        h('p', { class: 'insight' }, p.living < 0
          ? 'The plan does not fit yet. Push a goal back or cut a bill. You can change both later under Plan.'
          : missing.length
            ? 'This is from the numbers you gave. It will change when you add the rest.'
            : 'Spend less than this each day and every bill, debt and goal is covered.'))
      : h('div', { class: 'card ob-hero' },
        h('p', { class: 'label' }, 'Your daily number'),
        h('p', { class: 'insight' }, 'It shows up once you add your income. You can still open the app and log spending now.')),
    h('div', { class: 'group' },
      line(d.incomeType === 'fixed' ? 'Coming in each month' : 'Planned on a slow month', hasBaseline ? show(p.baseline) : 'To add'),
      p.bills > 0 && line('Monthly payments', show(-p.bills)),
      p.debtNeed > 0 && line(p.isDebtFreeOn ? 'Debts, to be clear on time' : 'Debt payments', show(-p.debtNeed)),
      p.goalPay > 0 && line('Goals', show(-p.goalPay)),
      hasBaseline && line('Left to live on', show(p.living), p.living < 0 ? 'neg' : 'pos')),
    missing.length > 0 && [
      h('p', { class: 'ob-label' }, 'Still to add'),
      h('div', { class: 'group' }, missing.map((item) => line(pendingLabel(item), 'Later'))),
      h('p', { class: 'ob-note' }, 'They wait for you at the top of the Today screen. Tap one when you have the number.'),
    ],
    d.incomeType !== 'fixed' && h('p', { class: 'ob-note' }, `In a good month, the extra is split before it disappears: ${split[0]}% debts, ${split[1]}% goals, ${split[2]}% yours.`),
    h('p', { class: 'ob-note' }, 'On iPhone: tap Share, then Add to Home Screen. It opens like an app and keeps your data.'),
  ];
}

/* ---------- The questions ---------- */

const amountOk = (text) => toNumber(text) > 0;

function billStep(bill) {
  return {
    id: `bill:${bill.isCustom ? 'custom' : bill.name}`, kind: 'typing',
    title: bill.isCustom ? 'What else do you pay every month?' : `How much is ${bill.name.toLowerCase()} each month?`,
    sub: bill.isCustom ? 'Name it, then the amount.' : 'A rough number is fine.',
    body: (d) => [bill.isCustom && textField(bill, 'name', 'Payment name', { placeholder: 'Gym, insurance, club…', autofocus: true }), moneyField(d, bill, 'amount', `${bill.name || 'Payment'} amount`, { autofocus: !bill.isCustom })],
    check: () => (!bill.name.trim() ? 'Give it a name.' : amountOk(bill.amount) ? null : 'Enter the amount.'),
    skipLabel: SKIP_LABEL, skip: () => { bill.amount = ''; if (!bill.name.trim()) bill.name = 'Monthly payment'; },
  };
}

function debtStep(debt) {
  return {
    id: `debt:${debt.isCustom ? 'custom' : debt.name}`, kind: 'typing',
    title: debt.isCustom ? 'What else do you owe?' : `${debt.name}: how much do you still owe?`,
    sub: 'The total left to pay, then what you pay each month.',
    body: (d) => [
      debt.isCustom && textField(debt, 'name', 'Debt name', { placeholder: 'Who or what it is', autofocus: true }),
      moneyField(d, debt, 'amount', `${debt.name || 'Debt'} still owed`, { autofocus: !debt.isCustom }),
      h('p', { class: 'ob-label' }, 'You pay each month'),
      moneyField(d, debt, 'monthly', `${debt.name || 'Debt'} monthly payment`, { autofocus: false, class: 'is-second' }),
    ],
    check: () => (!debt.name.trim() ? 'Give it a name.' : !amountOk(debt.amount) ? 'Enter how much you still owe.'
      : debt.monthly === '' || toNumber(debt.monthly) >= 0 ? null : 'The monthly payment must be a number.'),
    skipLabel: SKIP_LABEL, skip: () => { debt.amount = ''; if (!debt.name.trim()) debt.name = 'Debt'; },
  };
}

function buildSteps(d) {
  const month = parseDate(todayStr()).toLocaleDateString('en-GB', { month: 'long' });
  const weak = WEAK_SPOTS.find((w) => w.value === d.weakSpot);
  const steps = [
    { id: 'welcome', kind: 'info', nextLabel: 'Get started', isWelcome: true,
      title: 'Know what you can spend. Every day.', sub: 'Bills, debts and goals come out first. The rest is yours.',
      body: () => h('p', { class: 'ob-note ob-private' }, icon('lock', 15), 'Stays on this phone, locked with your passcode.'),
      check: () => null },
    { id: 'name', kind: 'typing', title: 'What should I call you?', sub: 'Your first name is enough.',
      body: (x) => textField(x, 'name', 'First name', { autocomplete: 'given-name', autofocus: true, placeholder: 'First name' }),
      check: (x) => (x.name.trim() ? null : 'Type your first name.') },
    !d.isLocked && { id: 'passcode', kind: 'typing', title: 'Lock it with a passcode.', sub: 'Your numbers are encrypted on this phone. Forget the passcode and they are gone for good.',
      body: (x) => [
        textField(x, 'passcode', 'Passcode', { type: 'password', autocomplete: 'new-password', autofocus: true, placeholder: `Passcode, ${MIN_PASSCODE} or more` }),
        textField(x, 'passcode2', 'Passcode again', { type: 'password', autocomplete: 'new-password', placeholder: 'Type it again' }),
      ],
      check: (x) => (x.passcode.length < MIN_PASSCODE ? `Use at least ${MIN_PASSCODE} characters.` : x.passcode !== x.passcode2 ? 'The two passcodes do not match.' : null) },
    { id: 'income-type', kind: 'choice', title: 'How does your money come in?', sub: 'This decides how the plan treats good and slow months.',
      body: (x, repaint) => pickCards(x, 'incomeType', INCOME_TYPES, repaint),
      check: (x) => (x.incomeType ? null : 'Pick one.') },
    { id: 'normal', kind: 'typing', title: 'In a normal month, how much comes in?', sub: 'A rough number is fine.',
      body: (x) => moneyField(x, x, 'normalIncome', 'Normal month income'),
      check: (x) => (amountOk(x.normalIncome) ? null : 'Enter what a normal month brings in.'),
      skipLabel: SKIP_LABEL, skip: (x) => { x.normalIncome = ''; } },
  ];
  if (d.incomeType !== 'fixed') {
    steps.push({ id: 'slow', kind: 'typing', title: 'And in a slow month?', sub: 'Your plan is built on this number, so a bad month does not break it.',
      body: (x) => moneyField(x, x, 'lowIncome', 'Slow month income'),
      check: (x) => (!(toNumber(x.lowIncome) >= 0) ? 'Enter a number. Zero is allowed.' : toNumber(x.lowIncome) > toNumber(x.normalIncome) ? 'A slow month cannot be more than a normal one.' : null),
      skipLabel: SKIP_LABEL, skip: (x) => { x.lowIncome = ''; } });
  }
  steps.push(
    { id: 'cash', kind: 'typing', title: 'How much can you spend right now?', sub: 'Your everyday account plus cash. Leave savings out.',
      body: (x) => moneyField(x, x, 'cash', 'Spendable money now'),
      check: (x) => (Number.isNaN(toNumber(x.cash)) ? 'Enter a number. Zero is allowed.' : null),
      skipLabel: SKIP_LABEL, skip: (x) => { x.cash = ''; } },
    { id: 'bills', kind: 'choice', title: 'What do you pay every month?', sub: 'Tap all that apply.', nextLabel: d.bills.length ? null : 'Nothing fixed',
      body: (x, repaint) => tileGrid([...BILL_TILES, OTHER_TILE], x.bills, repaint),
      check: () => null },
    ...d.bills.map(billStep));
  if (d.bills.length) {
    steps.push({ id: 'paid', kind: 'choice', title: `Already paid any of these in ${month}?`, sub: 'Tap the ones that are paid.', nextLabel: d.bills.some((b) => b.isPaid) ? null : 'None yet',
      body: (x, repaint) => h('div', { class: 'ob-tiles' }, x.bills.map((bill) => h('button', { type: 'button', class: 'ob-tile', 'aria-pressed': String(bill.isPaid),
        onclick: () => { bill.isPaid = !bill.isPaid; repaint(); } },
      h('span', { class: 'ob-tile-icon' }, icon(bill.icon, 24)), h('span', { class: 'ob-tile-name' }, bill.name), h('span', { class: 'ob-check' }, icon('check', 14))))),
      check: () => null });
  }
  steps.push(
    { id: 'debts', kind: 'choice', title: 'Do you owe money?', sub: 'Tap all that apply.', nextLabel: d.debts.length ? null : 'I owe nothing',
      body: (x, repaint) => tileGrid([...DEBT_TILES, { ...OTHER_TILE }], x.debts, repaint),
      check: () => null },
    ...d.debts.map(debtStep),
    { id: 'year', kind: 'choice', title: 'A year from now, what must be true?', sub: 'Pick at least one. A plan needs a target.',
      body: (x, repaint) => multiCards(x, [
        x.debts.length > 0 && { key: 'wantsDebtFree', title: 'I owe nothing', sub: 'Every debt cleared' },
        { key: 'wantsCushion', title: 'I have a safety cushion', sub: 'So a slow month does not hurt' },
        { key: 'wantsSave', title: 'I have saved for something', sub: 'A car, a trip, a wedding, a business' },
      ].filter(Boolean), repaint),
      check: (x) => ((x.wantsDebtFree && x.debts.length) || x.wantsCushion || x.wantsSave ? null : 'Pick at least one.') });
  if (d.wantsDebtFree && d.debts.length) {
    steps.push({ id: 'debt-when', kind: 'choice', title: 'Debt-free by when?', sub: 'Pick what is hard but possible.',
      body: (x, repaint) => pickCards(x, 'debtFreeIn', HORIZONS, repaint), check: () => null });
  }
  if (d.wantsCushion) {
    steps.push({ id: 'cushion', kind: 'choice', title: 'How big a cushion?', sub: 'You will build it over the next year.',
      body: (x, repaint) => pickCards(x, 'cushionMonths', CUSHIONS, repaint), check: () => null });
  }
  if (d.wantsSave) {
    steps.push(
      { id: 'save-what', kind: 'typing', title: 'What are you saving for?', sub: 'Name it, then the price.',
        body: (x) => [textField(x, 'saveName', 'Goal name', { placeholder: 'New car', autofocus: true }), moneyField(x, x, 'saveAmount', 'Goal amount', { autofocus: false })],
        check: (x) => (!x.saveName.trim() ? 'Give it a name.' : amountOk(x.saveAmount) ? null : 'Enter the price.'),
        skipLabel: 'I don\u2019t know the price yet', skip: (x) => { x.saveAmount = ''; if (!x.saveName.trim()) x.saveName = 'Savings goal'; } },
      { id: 'save-when', kind: 'choice', title: 'By when?', sub: `For ${d.saveName.trim() || 'your goal'}.`,
        body: (x, repaint) => pickCards(x, 'saveIn', HORIZONS, repaint), check: () => null });
  }
  steps.push(
    { id: 'habit', kind: 'choice', title: 'When a big payment lands, what happens?', sub: 'Be honest. The plan is built around the truth.',
      body: (x, repaint) => pickCards(x, 'windfallHabit', WINDFALL_HABITS, repaint),
      check: (x) => (x.windfallHabit ? null : 'Pick the one closest to the truth.') },
    { id: 'leak', kind: 'choice', title: 'Where does your money leak?', sub: 'Pick the worst one.',
      body: (x, repaint) => pickCards(x, 'weakSpot', WEAK_SPOTS, repaint),
      check: (x) => (x.weakSpot ? null : 'Pick one.') },
    { id: 'cap', kind: 'typing', title: 'What is the most you will spend there in a month?', sub: `${weak ? weak.title : 'This'} gets a monthly cap. Go over it and the app tells you to stop.`,
      body: (x) => moneyField(x, x, 'weakLimit', 'Monthly cap'),
      check: (x) => (amountOk(x.weakLimit) ? null : 'Enter the cap.'),
      skipLabel: 'Decide later', skip: (x) => { x.weakLimit = ''; } },
    { id: 'push', kind: 'choice', title: 'How hard should I push you?', sub: 'You can change this later.',
      body: (x, repaint) => pickCards(x, 'strictness', PUSH_STYLES, repaint), check: () => null },
    { id: 'rules', kind: 'choice', title: 'Two last things.', sub: 'Switch on what is true for you.',
      body: (x, repaint) => h('div', { class: 'ob-cards' },
        switchRow(x, 'islamic', 'Follow Islamic finance rules', 'No interest in any advice', repaint),
        switchRow(x, 'mixesBusiness', 'I pay business costs from my own pocket', 'The app will track how much your businesses take from you', repaint)),
      check: () => null },
    { id: 'ai', kind: 'typing', title: 'Add your AI advisor?', sub: 'It answers questions about your own numbers. You can add it later in the Advisor tab.',
      skipLabel: 'Not now', skip: (x) => { x.aiKey = ''; },
      body: (x) => [
        textField(x, 'aiKey', 'Anthropic API key', { type: 'password', placeholder: 'Paste your Anthropic key', autocapitalize: 'off', spellcheck: 'false' }),
        h('p', { class: 'ob-note' }, 'You can leave to get the key: your answers are saved, and your passcode brings you back to this question.'),
        h('p', { class: 'ob-note' }, 'Get a key at platform.claude.com. When you ask the advisor something, a summary of your numbers goes to Anthropic to get the answer. Nothing is sent at any other time.'),
      ],
      check: (x) => (x.aiKey.trim() === '' || KEY_PATTERN.test(x.aiKey.trim()) ? null : 'That does not look like an Anthropic key. Clear the box to skip.') },
    { id: 'plan', kind: 'info', isLast: true, nextLabel: 'Start',
      title: `Your plan is ${draftMissing(d).length ? 'started' : 'ready'}, ${d.name.trim() || 'friend'}.`,
      sub: draftMissing(d).length ? 'Some numbers are still missing. Add them when you have them.' : 'Built from your answers. This is what the app will hold you to.',
      body: (x) => planSummary(x), check: () => null });
  return steps.filter(Boolean);
}

/* ---------- Turning answers into saved data ---------- */

function stateFromDraft(d) {
  const p = draftPlan(d);
  const base = emptyState(d.currency);
  const mixes = d.mixesBusiness === true || d.weakSpot === POCKET_CATEGORY;
  const categories = mixes ? [...base.categories.slice(0, -1), POCKET_CATEGORY, 'Other'] : base.categories;
  const today = todayStr();
  const clip = (text) => text.trim().slice(0, MAX_TEXT);
  const bills = d.bills.filter((b) => !isBlank(b.amount)).map((b) => ({ id: uid(), name: clip(b.name), amount: toNumber(b.amount), day: null, category: b.category, isPaid: b.isPaid }));
  /* Bills already paid this month are logged so they tick off, without lowering spendable money a second time. */
  const alreadyPaid = bills.filter((b) => b.isPaid).map((b) => (
    { id: uid(), type: 'expense', amount: b.amount, category: b.category, note: b.name, date: today, billId: b.id, isBeforeCash: true }));
  return {
    ...base,
    categories,
    transactions: alreadyPaid,
    profile: {
      name: clip(d.name), incomeType: d.incomeType, normalIncome: known(d.normalIncome),
      lowIncome: d.incomeType === 'fixed' ? known(d.normalIncome) : known(d.lowIncome),
      windfallHabit: d.windfallHabit, weakSpot: d.weakSpot, strictness: d.strictness, islamic: d.islamic, mixesBusiness: mixes,
      debtFreeBy: d.wantsDebtFree && d.debts.length ? dueIn(d.debtFreeIn) : null, createdAt: today,
    },
    bills: bills.map(({ isPaid, ...bill }) => bill),
    debts: d.debts.filter((x) => !isBlank(x.amount)).map((x) => ({ id: uid(), name: clip(x.name), lender: '', original: toNumber(x.amount), remaining: toNumber(x.amount), monthly: toNumber(x.monthly) || 0 })),
    goals: p.goals.map((g) => ({ id: uid(), name: g.name.slice(0, MAX_TEXT), target: Math.round(g.target), saved: 0, due: g.due })),
    limits: isBlank(d.weakLimit) ? {} : { [d.weakSpot]: toNumber(d.weakLimit) },
    cash: { amount: known(d.cash), date: shiftDay(today, -1) },
    pending: draftMissing(d).map((item) => ({ id: uid(), ...item })),
    ai: { ...base.ai, key: d.aiKey.trim() },
  };
}

/* ---------- The welcome screen ---------- */

/* One colour and one word, full screen. The name rises in letter by letter. */
const WELCOME_COLOR = '#d2f95c';

function welcomeHero() {
  return h('p', { class: 'wordmark', 'aria-label': 'bilyo' },
    [...'bilyo'].map((letter, i) => h('span', { 'aria-hidden': 'true', style: `--i:${i}` }, letter)));
}

/* The browser bars take the welcome colour while it shows, then go back to the app's own. */
function paintChrome(color) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    if (!meta.dataset.own) meta.dataset.own = meta.content;
    meta.content = color || meta.dataset.own;
  });
}

/* ---------- Running the flow ---------- */

/*
 * Sign-up survives leaving the page. As soon as the passcode is chosen the answers are saved,
 * encrypted like everything else, after every screen. Coming back asks for the passcode and
 * carries on from the same question. `saved` is what an earlier visit left behind.
 */
function startOnboarding() {
  const saved = App.state && App.state.draft;
  const draft = { ...newDraft(), ...(saved ? saved.answers : {}) };
  let currentId = saved ? saved.step : 'welcome';
  let message = '';
  let direction = 'forward';
  let shownProgress = 0;
  let isDone = false;

  function saveDraft() {
    if (isDone || !Vault.isOpen()) return Promise.resolve(false);
    const { passcode, passcode2, ...answers } = draft;
    App.state = { ...emptyState(draft.currency), draft: { step: currentId, answers } };
    return Vault.save(App.state);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveDraft(); });

  /* Choosing the passcode creates the locked store, so everything after it can be saved. */
  async function lockIn(button) {
    button.disabled = true;
    button.textContent = 'Locking…';
    const isSaved = await Vault.create(draft.passcode, emptyState(draft.currency));
    if (!isSaved) return false;
    draft.passcode = '';
    draft.passcode2 = '';
    draft.isLocked = true;
    return true;
  }

  async function finish(button) {
    button.disabled = true;
    button.textContent = 'Locking your data…';
    const next = stateFromDraft(draft);
    isDone = true;
    const isSaved = Vault.isOpen() ? await Vault.save(next) : await Vault.create(draft.passcode, next);
    if (!isSaved) isDone = false;
    if (!isSaved) { message = 'Could not save on this device. Check that storage is allowed, then try again.'; paint(); return; }
    App.state = next;
    appEl.className = 'shell';
    paintChrome(null);
    render();
    toast(next.pending.length ? `Welcome, ${next.profile.name}. Add your missing numbers when you can.` : `Welcome, ${next.profile.name}. Your plan is live.`);
  }

  /* The bar starts where it was on the last screen, then grows to the new spot. */
  function progressBar(index, last) {
    const target = index / last;
    const bar = h('div', { class: 'ob-progress', role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': 0, 'aria-valuemax': last, 'aria-valuenow': index, style: `--p:${shownProgress}` },
      h('span', {}));
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.setProperty('--p', target); }));
    shownProgress = target;
    return bar;
  }

  function paint() {
    saveDraft();
    const steps = buildSteps(draft);
    const index = Math.max(0, steps.findIndex((s) => s.id === currentId));
    const step = steps[index];
    const move = (to, way) => { currentId = steps[to].id; direction = way; message = ''; paint(); window.scrollTo({ top: 0 }); };
    const next = h('button', { type: 'submit', class: 'btn primary wide' }, step.nextLabel || 'Continue');
    const shown = message;
    message = '';
    appEl.className = 'shell onboarding';
    paintChrome(step.isWelcome ? WELCOME_COLOR : null);
    padFields = [];
    padActive = null;
    const body = step.body(draft, () => { direction = 'none'; paint(); });
    appEl.replaceChildren(h('form', {
      onkeydown: (event) => {
        if (!padFields.length || /^(INPUT|TEXTAREA)$/.test(event.target.tagName) || event.metaKey || event.ctrlKey) return;
        const key = event.key === 'Backspace' ? 'del' : event.key;
        if (PAD_KEYS.includes(key)) { event.preventDefault(); padPress(key, draft); }
      },
      class: `ob is-${step.kind} from-${direction}${step.isWelcome ? ' is-welcome' : ''}${padFields.length ? ' has-pad' : ''}`, novalidate: true,
      onsubmit: async (event) => {
        event.preventDefault();
        message = step.check(draft) || '';
        if (message) { direction = 'none'; paint(); return; }
        if (step.isLast) { finish(next); return; }
        const stepsBefore = buildSteps(draft);
        const nextId = stepsBefore[stepsBefore.findIndex((s) => s.id === step.id) + 1].id;
        if (step.id === 'passcode' && !(await lockIn(next))) {
          message = 'Could not save on this device. Check that storage is allowed, then try again.';
          direction = 'none'; paint(); return;
        }
        currentId = nextId;
        direction = 'forward';
        paint();
        window.scrollTo({ top: 0 });
      },
    },
    !step.isWelcome && h('div', { class: 'ob-top' },
      h('button', { type: 'button', class: 'circle', 'aria-label': 'Back', onclick: () => move(index - 1, 'back') }, icon('back', 20)),
      progressBar(index, steps.length - 1)),
    h('div', { class: 'ob-stage' },
      step.isWelcome && welcomeHero(),
      h('h1', { class: 'ob-title' }, step.title),
      h('p', { class: 'ob-sub' }, step.sub),
      h('div', { class: 'ob-body' }, body, padFields.length > 0 && keypad(draft)),
      h('p', { class: 'form-error', role: 'alert' }, shown)),
    h('div', { class: 'ob-foot' }, next,
      step.skip && h('button', { type: 'button', class: 'link-quiet', onclick: () => { step.skip(draft); move(index + 1, 'forward'); } }, step.skipLabel))));
  }
  paint();
}

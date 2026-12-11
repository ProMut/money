'use strict';

/* Today: the order of the day, safe to spend, what is coming up, where the money went. */

function verdictCard(advice) {
  return h('section', { class: `card verdict is-${advice.level}`, 'aria-labelledby': 'verdict-title' },
    h('p', { class: 'verdict-tag' }, h('span', { class: 'verdict-dot' }), 'Do this today'),
    h('h2', { class: 'verdict-title', id: 'verdict-title' }, advice.title),
    h('p', { class: 'verdict-detail' }, advice.detail),
    advice.steps.length > 0 && h('ul', { class: 'verdict-steps' }, advice.steps.map((step) => h('li', { class: `is-${step.level}` },
      h('span', { class: 'verdict-dot' }),
      h('div', {}, h('p', { class: 'step-title' }, step.title), h('p', { class: 'step-detail' }, step.detail))))),
    h('button', { class: 'pill soft verdict-ask', onclick: () => go({ tab: 'advisor' }) }, icon('spark', 16), 'Ask the advisor'));
}

function pastInsight(m) {
  if (!m.list.length) return h('p', { class: 'insight' }, 'Nothing was logged for this month.');
  const prev = metrics(shiftMonth(m.key, -1));
  const perDay = m.spent / m.days;
  const prevPerDay = prev.spent / prev.days;
  const change = prevPerDay > 0 ? Math.round((perDay / prevPerDay - 1) * 100) : 0;
  return h('p', { class: 'insight' }, 'You spent about ', h('b', {}, moneyRound(perDay)), ' a day',
    change !== 0 && [', ', h('b', {}, `${Math.abs(change)}% ${change < 0 ? 'less' : 'more'}`), ` than in ${monthName(prev.key)}`], '.');
}

const stat = (label, value, tone = '') => h('div', {},
  h('p', { class: 'stat-label' }, label),
  h('p', { class: `stat-value ${tone}` }, value));

/* A past month: what was left, with the spending line. */
function heroCard(m) {
  const prev = metrics(shiftMonth(m.key, -1));
  const savedRate = m.income > 0 ? Math.round((m.net / m.income) * 100) : null;
  return h('section', { class: 'card hero gap', 'aria-labelledby': 'hero-title' },
    h('h2', { class: 'label', id: 'hero-title' }, `Left over in ${monthName(m.key)}`),
    figure(m.net),
    pastInsight(m),
    paceBlock(m, prev),
    h('div', { class: 'stats' },
      stat('In', moneyRound(m.income)),
      stat('Out', moneyRound(m.spent)),
      stat('Kept', savedRate == null ? '—' : `${savedRate}%`, savedRate > 0 ? 'pos' : '')));
}

function paceBlock(m, prev) {
  if (!(m.spent > 0 || prev.spent > 0)) return null;
  const slots = Math.max(daysInMonth(m.key), daysInMonth(prev.key));
  return [
    paceChart([
      { values: runningSpend(m, m.days), className: 'now' },
      { values: runningSpend(prev, daysInMonth(prev.key)), className: 'before' },
    ], slots, `Spending so far in ${monthName(m.key)} compared with ${monthName(prev.key)}`),
    h('div', { class: 'pace-key' },
      h('span', {}, h('i', {}), `Spent in ${monthName(m.key)}`),
      h('span', {}, h('i', { class: 'before' }), monthName(prev.key))),
  ];
}

/*
 * This month as a board of tiles instead of one long card: the number that matters
 * is the big tile, and the four numbers that explain it sit under it, two by two.
 */
function board(m, plan) {
  const isMissing = hasPending(['cash']);
  const isShort = !isMissing && plan.safe < 0;
  const days = `${plan.daysLeft} ${plan.daysLeft === 1 ? 'day' : 'days'}`;
  const unpaid = plan.commitments.filter((c) => !c.isPaid).length;
  const tile = (tone, label, value, sub) => h('div', { class: `tile ${tone}` },
    h('p', { class: 'tile-label' }, label), h('p', { class: 'tile-value' }, value), h('p', { class: 'tile-sub' }, sub));
  const main = h('section', { class: `tile tile-main${isShort ? ' is-short' : ''}`, 'aria-labelledby': 'hero-title' },
    h('h2', { class: 'tile-label', id: 'hero-title' }, 'Safe to spend'),
    isMissing
      ? [h('p', { class: 'tile-note' }, 'Add what you can spend right now and this number shows up.'),
        h('button', { class: 'pill tile-action', onclick: openCash }, icon('plus', 16), 'Add it now')]
      : [figure(plan.safe),
        h('p', { class: 'tile-note' }, isShort
          ? `You have ${moneyRound(plan.available)} and ${moneyRound(plan.upcoming)} is still due this month.`
          : plan.upcoming > 0 ? `After keeping ${moneyRound(plan.upcoming)} aside for what is due.` : 'Nothing else is due this month.'),
        hasPending(['bill', 'debt', 'goal']) && h('p', { class: 'tile-note' }, 'Some payments are not added yet, so the real number is lower.')]);
  const prev = metrics(shiftMonth(m.key, -1));
  const pace = paceBlock(m, prev);
  return [
    h('div', { class: 'board gap' },
      main,
      tile('tile-ink', 'A day', isMissing || isShort ? '—' : moneyRound(plan.perDay), `for the next ${days}`),
      tile('', 'Still due', moneyRound(plan.upcoming), unpaid ? `${unpaid} to pay` : 'All paid'),
      tile('', 'In', moneyRound(m.income), monthName(m.key)),
      tile('', 'Out', moneyRound(m.spent), monthName(m.key))),
    pace && h('section', { class: 'card gap' }, h('p', { class: 'label' }, 'Spending this month'), pace),
  ];
}

/* A statement that was opened but not finished waits here until it is added or discarded. */
function waitingStatement() {
  const r = state.review;
  if (!r || !r.entries.length) return null;
  const left = r.picks.filter((p) => p !== SKIP).length;
  return h('button', { class: 'tile waiting gap', onclick: resumeStatementReview },
    h('p', { class: 'tile-label' }, 'Statement waiting'),
    h('p', { class: 'tile-value' }, `${left} ${left === 1 ? 'entry' : 'entries'} to add`),
    h('p', { class: 'tile-sub' }, `From ${r.fileName}. Your category choices are saved. Tap to carry on.`));
}

function uploadCell() {
  const last = state.lastImport;
  const when = last && last.date === todayStr() ? 'today' : last ? parseDate(last.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null;
  return h('div', { class: 'group gap' },
    h('button', { class: 'cell action', onclick: startStatementUpload },
      h('span', { class: 'glyph ink' }, icon('upload', 20)),
      h('span', { class: 'cell-body' },
        h('p', { class: 'cell-title' }, 'Upload statement'),
        h('p', { class: 'cell-sub' }, when ? `Last upload ${when} · ${last.count} added` : 'PDF, Excel or CSV from your bank')),
      h('span', { class: 'chev' }, icon('chevron', 18))));
}

/* ---------- Coming up ---------- */

function dueText(c) {
  if (c.kind === 'goal') return 'For your goal';
  if (c.kind === 'debt') return 'Debt payment';
  if (c.day == null) return 'This month';
  const day = Math.min(c.day, daysInMonth(currentMonth()));
  const gap = day - new Date().getDate();
  if (gap < 0) return 'Overdue';
  if (gap === 0) return 'Due today';
  if (gap === 1) return 'Due tomorrow';
  return `Due ${day} ${monthName(currentMonth(), 'short')}`;
}

function openCommitment(c) {
  if (c.kind === 'bill') openBill(state.bills.find((b) => b.id === c.id), c.isPaid);
  else if (c.kind === 'debt') openPayment(state.debts.find((d) => d.id === c.id));
  else openGoalMoney(state.goals.find((g) => g.id === c.id), c.isPaid ? null : c.amount);
}

/* What is due this month, as a row of cards to swipe through instead of a list. */
function commitmentCard(c) {
  const isLate = !c.isPaid && dueText(c) === 'Overdue';
  const isLocked = c.kind === 'debt' && c.isPaid;
  return h('button', { class: `due${c.isPaid ? ' is-done' : ''}`, onclick: isLocked ? null : () => openCommitment(c),
    'aria-label': `${c.name}, ${money(c.amount)}, ${c.isPaid ? 'done' : dueText(c)}` },
    h('span', { class: 'due-top' }, glyph(c.kind === 'goal' ? 'saving' : 'expense', c.category), c.isPaid && h('span', { class: 'tick' }, icon('check', 16))),
    h('span', { class: 'due-name' }, c.name),
    h('span', { class: 'due-amount' }, moneyRound(c.amount)),
    h('span', { class: `due-when${isLate ? ' late' : ''}` }, c.isPaid ? 'Done' : dueText(c)));
}

function comingUp(plan) {
  const sorted = [...plan.commitments].sort((a, b) => Number(a.isPaid) - Number(b.isPaid));
  return [
    sectionHead('Coming up', plan.upcoming > 0 ? `${moneyRound(plan.upcoming)} due` : plan.commitments.length ? 'All done' : null),
    h('div', { class: 'strip' },
      sorted.map(commitmentCard),
      h('button', { class: 'due is-add', onclick: () => openBill() }, h('span', { class: 'due-top' }, h('span', { class: 'glyph ink' }, icon('plus', 20))), h('span', { class: 'due-name' }, 'Add a bill'))),
  ];
}

/* ---------- Where it went / came from ---------- */

function shareCell(type, part, total, biggest, onPick) {
  const limit = type === 'expense' ? state.limits[part.name] : null;
  const isOver = limit != null && part.amount > limit;
  const share = total > 0 ? `${Math.round((part.amount / total) * 100)}%` : '0%';
  const aside = limit == null ? share : isOver ? `${moneyRound(part.amount - limit)} over` : `of ${formatNumber(limit, 0)}`;
  const inner = [
    glyph(type, part.name),
    h('span', { class: 'cell-body' },
      h('p', { class: 'cell-title' }, part.name),
      progressBar(limit != null ? part.amount / limit : part.amount / biggest, `slim${isOver ? ' over' : ''}`)),
    h('span', { class: 'cell-value' }, moneyRound(part.amount), h('small', { class: isOver ? 'late' : '' }, aside)),
  ];
  if (!onPick) return h('div', { class: 'cell' }, inner);
  return h('button', { class: 'cell', 'aria-label': `${part.name}, ${moneyRound(part.amount)}. Show entries`, onclick: () => onPick(part.name) },
    inner, h('span', { class: 'chev' }, icon('chevron', 18)));
}

function shareGroup(m, type, total, emptyText, onPick) {
  const spentParts = breakdown(m.list, type);
  const untouched = type === 'expense'
    ? Object.keys(state.limits).filter((name) => !spentParts.some((p) => p.name === name)).map((name) => ({ name, amount: 0 }))
    : [];
  const parts = [...spentParts, ...untouched];
  const limitsCell = type === 'expense' ? addCell(Object.keys(state.limits).length ? 'Change monthly limits' : 'Set monthly limits', openLimits) : null;
  if (!parts.length) return h('div', { class: 'group' }, h('div', { class: 'cell plain' }, h('p', { class: 'empty' }, emptyText)), limitsCell);
  const biggest = Math.max(parts[0].amount, 1);
  return h('div', { class: 'group' }, parts.map((part) => shareCell(type, part, total, biggest, onPick)), limitsCell);
}

function monthsCard() {
  const now = currentMonth();
  const end = view.month >= shiftMonth(now, -(MONTHS_SHOWN - 1)) ? now : view.month;
  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => metrics(shiftMonth(end, i - MONTHS_SHOWN + 1)));
  const peak = Math.max(1, ...months.flatMap((m) => [m.income, m.spent]));
  return h('div', { class: 'card' },
    h('div', { class: 'legend' },
      h('span', {}, h('i', { style: 'background:var(--pos)' }), 'Money in'),
      h('span', {}, h('i', { style: 'background:var(--ink)' }), 'Money out')),
    h('div', { class: 'bars' }, months.map((m) => h('button', {
      class: `bar-col${m.key === view.month ? ' is-current' : ''}`,
      'aria-label': `${monthTitle(m.key)}: in ${moneyRound(m.income)}, out ${moneyRound(m.spent)}`,
      onclick: () => { go({ month: m.key, category: null }); window.scrollTo({ top: 0 }); },
    },
    h('span', { class: 'bar-pair' },
      h('span', { class: 'bar in', style: `height:${(m.income / peak) * 100}%` }),
      h('span', { class: 'bar out', style: `height:${(m.spent / peak) * 100}%` })),
    h('span', { class: 'bar-label' }, monthName(m.key, 'short'))))));
}

SCREENS.today = function todayScreen() {
  const m = metrics(view.month);
  const plan = m.isCurrent ? planFor(m) : null;
  const showCategory = (name) => { go({ tab: 'activity', category: name, filter: 'all', query: '' }); };
  const first = state.profile.name ? `, ${state.profile.name}` : '';
  return [
    navBar(m.isCurrent ? `Today${first}` : monthName(m.key)),
    monthBar(),
    waitingStatement(),
    plan && pendingSection(),
    plan ? board(m, plan) : heroCard(m),
    plan && verdictCard(guidanceFor(m, plan)),
    uploadCell(),
    plan && comingUp(plan),
    sectionHead('Spending', moneyRound(m.spent)),
    shareGroup(m, 'expense', m.spent, 'No spending this month.', showCategory),
    sectionHead('Income', moneyRound(m.income)),
    shareGroup(m, 'income', m.income, 'No income this month.'),
    sectionHead('Six months'),
    monthsCard(),
  ];
};

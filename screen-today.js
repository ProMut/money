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

function safeInsight(plan) {
  const days = `${plan.daysLeft} ${plan.daysLeft === 1 ? 'day' : 'days'}`;
  if (plan.safe < 0) {
    return h('p', { class: 'insight' }, 'You have ', h('b', {}, moneyRound(plan.available)), ' and ',
      h('b', {}, moneyRound(plan.upcoming)), ' is still due this month.');
  }
  return h('p', { class: 'insight' }, 'About ', h('b', {}, `${moneyRound(plan.perDay)} a day`), ` for the next ${days}`,
    plan.upcoming > 0 ? [', after keeping ', h('b', {}, moneyRound(plan.upcoming)), ' aside for what is due.'] : '.');
}

const stat = (label, value, tone = '') => h('div', {},
  h('p', { class: 'stat-label' }, label),
  h('p', { class: `stat-value ${tone}` }, value));

function heroCard(m, plan) {
  const prev = metrics(shiftMonth(m.key, -1));
  const slots = Math.max(daysInMonth(m.key), daysInMonth(prev.key));
  const hasChart = m.spent > 0 || prev.spent > 0;
  const savedRate = m.income > 0 ? Math.round((m.net / m.income) * 100) : null;
  const tone = !plan ? '' : hasPending(['cash']) ? ' is-brand' : plan.safe < 0 ? ' is-short' : ' is-brand';
  const coin = plan ? coinBadge('hero-coin') : null;
  const card = h('section', { class: `card hero gap${tone}`, 'aria-labelledby': 'hero-title' },
    coin && h('button', { type: 'button', class: 'hero-coin-tap', 'aria-hidden': 'true', tabindex: '-1', onclick: () => coinHop(coin.firstElementChild.nextElementSibling) }, coin),
    h('h2', { class: 'label', id: 'hero-title' }, plan ? 'Safe to spend' : `Left over in ${monthName(m.key)}`),
    plan && hasPending(['cash'])
      ? [h('p', { class: 'insight' }, 'This shows up once you add what you can spend right now.'),
        h('button', { class: 'pill soft verdict-ask', onclick: openCash }, icon('plus', 16), 'Add it now')]
      : [figure(plan ? plan.safe : m.net), plan ? safeInsight(plan) : pastInsight(m)],
    plan && !hasPending(['cash']) && hasPending(['bill', 'debt', 'goal'])
      && h('p', { class: 'insight' }, 'Some payments are not added yet, so the real number is lower.'),
    hasChart && [
      paceChart([
        { values: runningSpend(m, m.days), className: 'now' },
        { values: runningSpend(prev, daysInMonth(prev.key)), className: 'before' },
      ], slots, `Spending so far in ${monthName(m.key)} compared with ${monthName(prev.key)}`),
      h('div', { class: 'pace-key' },
        h('span', {}, h('i', {}), `Spent in ${monthName(m.key)}`),
        h('span', {}, h('i', { class: 'before' }), monthName(prev.key))),
    ],
    h('div', { class: 'stats' },
      stat('In', moneyRound(m.income)),
      stat('Out', moneyRound(m.spent)),
      plan ? stat('Still due', moneyRound(plan.upcoming))
        : stat('Kept', savedRate == null ? '—' : `${savedRate}%`, savedRate > 0 ? 'pos' : '')));
  if (coin) coinWatch(card, coin, coin.eyes, 4);
  return card;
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

function commitmentCell(c) {
  const isLate = !c.isPaid && dueText(c) === 'Overdue';
  const isLocked = c.kind === 'debt' && c.isPaid;
  return h('button', { class: `cell${c.isPaid ? ' is-done' : ''}`, onclick: isLocked ? null : () => openCommitment(c),
    'aria-label': `${c.name}, ${money(c.amount)}, ${c.isPaid ? 'done' : dueText(c)}` },
    glyph(c.kind === 'goal' ? 'saving' : 'expense', c.category),
    h('span', { class: 'cell-body' },
      h('p', { class: 'cell-title' }, c.name),
      h('p', { class: `cell-sub${isLate ? ' late' : ''}` }, c.isPaid ? 'Done' : dueText(c))),
    h('span', { class: 'cell-value' }, money(c.amount)),
    c.isPaid ? h('span', { class: 'tick' }, icon('check', 18)) : h('span', { class: 'chev' }, icon('chevron', 18)));
}

function comingUp(plan) {
  const sorted = [...plan.commitments].sort((a, b) => Number(a.isPaid) - Number(b.isPaid));
  return [
    sectionHead('Coming up', plan.upcoming > 0 ? `${moneyRound(plan.upcoming)} due` : plan.commitments.length ? 'All done' : null),
    h('div', { class: 'group' },
      sorted.map(commitmentCell),
      addCell('Add a monthly bill', () => openBill())),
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
    plan && pendingSection(),
    plan && verdictCard(guidanceFor(m, plan)),
    heroCard(m, plan),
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

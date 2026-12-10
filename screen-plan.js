'use strict';

/* Plan: the year, the goals, the debts and everything you own. */

function yearCard() {
  const year = todayStr().slice(0, 4);
  const y = yearSummary(state.transactions, year);
  const monthsGone = Number(todayStr().slice(5, 7));
  const pace = y.income > 0 ? (y.kept / monthsGone) * 12 : null;
  return h('section', { class: 'card gap', 'aria-labelledby': 'year-title' },
    h('h2', { class: 'label', id: 'year-title' }, `${year} so far: money kept`),
    y.income > 0 && h('div', { class: 'year-figure' }, figure(y.kept)),
    h('p', { class: 'insight' }, y.income > 0
      ? ['You kept ', h('b', {}, `${Math.round(y.rate * 100)}%`), ' of what came in.',
        pace !== null && [' At this pace the year ends at ', h('b', {}, moneyRound(pace)), '.']]
      : 'Once income and spending are logged, this shows how much of the year you kept.'),
    h('div', { class: 'stats' },
      stat('In', moneyRound(y.income)),
      stat('Out', moneyRound(y.spent)),
      stat('To goals', moneyRound(y.saved), y.saved > 0 ? 'pos' : '')));
}

function finishText(status, goal) {
  if (status.isDone) return 'Reached.';
  if (status.monthsAtPace === null) return `Needs ${moneyRound(status.perMonth)} a month. Nothing moved in yet.`;
  const finish = shiftMonth(currentMonth(), status.monthsAtPace - 1);
  if (status.isBehind) return `Behind. At your pace it lands ${monthShortTitle(finish)}, not ${monthShortTitle(goal.due)}. Needs ${moneyRound(status.perMonth)} a month.`;
  return `On track for ${monthShortTitle(goal.due)}. Keep moving ${moneyRound(status.perMonth)} a month.`;
}

function goalBlock(goal) {
  const nowKey = currentMonth();
  const paidNow = entriesIn(nowKey).reduce((total, t) => (t.type === 'saving' && t.goalId === goal.id ? total + t.amount : total), 0);
  const need = goalNeed(goal, nowKey, paidNow);
  const status = goalStatus(goal, nowKey, goalPace(goal, state.transactions, nowKey, shiftMonth), need);
  return h('div', { class: 'debt' },
    h('div', { class: 'debt-top' },
      h('div', { class: 'cell-body' },
        h('p', { class: 'cell-title' }, goal.name),
        h('p', { class: 'cell-sub' }, `${money(goal.saved)} of ${moneyRound(goal.target)} · by ${monthShortTitle(goal.due)}`)),
      h('span', { class: 'cell-value' }, `${Math.round(status.share * 100)}%`)),
    progressBar(status.share, 'slim good'),
    h('div', { class: 'debt-foot' },
      h('p', { class: status.isBehind && !status.isDone ? 'late' : '' }, finishText(status, goal)),
      h('div', { class: 'debt-buttons' },
        h('button', { class: 'pill soft', onclick: () => openGoal(goal), 'aria-label': `Edit ${goal.name}` }, 'Edit'),
        !status.isDone && h('button', { class: 'pill', onclick: () => openGoalMoney(goal, need.remaining || null), 'aria-label': `Add money to ${goal.name}` }, 'Add'))));
}

function debtFreeCard() {
  const plan = debtPlan(state.debts, state.profile.debtFreeBy || null, currentMonth());
  if (plan.isClear) return null;
  const atPace = plan.monthsAtPace === null ? null : monthShortTitle(shiftMonth(currentMonth(), plan.monthsAtPace - 1));
  let line = atPace ? `At ${moneyRound(plan.paying)} a month you are debt-free in ${atPace}.` : 'Set a monthly payment on every debt to see your debt-free date.';
  if (plan.needed != null) {
    line = plan.isBehind
      ? `To be clear by ${monthShortTitle(state.profile.debtFreeBy)} you need ${moneyRound(plan.needed)} a month. You pay ${moneyRound(plan.paying)}. Add ${moneyRound(plan.extra)} a month to ${plan.focus} first.`
      : `On track to be clear by ${monthShortTitle(state.profile.debtFreeBy)}. Any extra goes to ${plan.focus} first.`;
  }
  return h('div', { class: 'card gap' },
    h('p', { class: 'label' }, 'Debt-free plan'),
    h('p', { class: `plan-line${plan.isBehind ? ' late' : ''}` }, line),
    h('button', { class: 'pill soft', onclick: openDebtTarget }, state.profile.debtFreeBy ? 'Change target date' : 'Set a target date'));
}

function payoffText(debt) {
  if (debt.remaining <= 0) return 'Cleared';
  if (!(debt.monthly > 0)) return 'No monthly payment set';
  const clearKey = shiftMonth(currentMonth(), Math.ceil(debt.remaining / debt.monthly) - 1);
  return `${moneyRound(debt.monthly)} a month · clear by ${monthShortTitle(clearKey)}`;
}

function debtBlock(debt) {
  const paid = debt.original > 0 ? 1 - debt.remaining / debt.original : 1;
  return h('div', { class: 'debt' },
    h('div', { class: 'debt-top' },
      h('div', { class: 'cell-body' },
        h('p', { class: 'cell-title' }, debt.name),
        debt.lender && h('p', { class: 'cell-sub' }, debt.lender)),
      h('span', { class: 'cell-value' }, money(debt.remaining))),
    progressBar(paid, 'slim good'),
    h('div', { class: 'debt-foot' },
      h('p', {}, `${Math.round(paid * 100)}% paid · ${payoffText(debt)}`),
      h('div', { class: 'debt-buttons' },
        h('button', { class: 'pill soft', onclick: () => openDebt(debt), 'aria-label': `Edit ${debt.name}` }, 'Edit'),
        debt.remaining > 0 && h('button', { class: 'pill', onclick: () => openPayment(debt), 'aria-label': `Pay ${debt.name}` }, 'Pay'))));
}

SCREENS.plan = function planScreen() {
  const available = cashAvailable(state.cash, state.transactions);
  const inGoals = state.goals.reduce((total, g) => total + g.saved, 0);
  const held = state.accounts.reduce((total, a) => total + a.balance, 0);
  const owed = state.debts.reduce((total, d) => total + d.remaining, 0);
  const monthly = state.debts.reduce((total, d) => (d.remaining > 0 ? total + d.monthly : total), 0);
  const worth = available + inGoals + held - owed;
  const tile = (tone, label, value, sub, onclick) => h(onclick ? 'button' : 'div', { class: `tile ${tone}`, onclick },
    h('p', { class: 'tile-label' }, label), h('p', { class: 'tile-value' }, value), sub && h('p', { class: 'tile-sub' }, sub));
  return [
    navBar('Plan'),
    h('div', { class: 'board gap' },
      h('section', { class: 'tile tile-main is-ink', 'aria-labelledby': 'worth-title' },
        h('h2', { class: 'tile-label', id: 'worth-title' }, 'Net worth'),
        figure(worth),
        h('p', { class: 'tile-note' }, 'Everything you have, minus everything you owe.')),
      tile('', 'Spendable', moneyRound(available), hasPending(['cash']) ? 'Not added yet. Tap to add' : 'Tap to correct', openCash),
      tile('', 'In goals', moneyRound(inGoals), `${state.goals.length} ${state.goals.length === 1 ? 'goal' : 'goals'}`),
      tile('', 'Owed', moneyRound(owed), monthly > 0 ? `${moneyRound(monthly)} a month` : 'No payments set'),
      tile('', 'Other accounts', moneyRound(held), state.accounts.length ? 'Tap to add another' : 'Tap to add one', () => openAccount())),
    sectionHead('Goals', state.goals.length ? `${state.goals.length} running` : null),
    h('div', { class: 'stack' },
      state.goals.map((goal) => h('div', { class: 'card plan-card' }, goalBlock(goal))),
      h('button', { class: 'add-card', onclick: () => openGoal() }, icon('plus', 20), 'Add a goal')),
    sectionHead('Debts', monthly > 0 ? `${moneyRound(monthly)} a month` : null),
    debtFreeCard(),
    h('div', { class: 'stack gap' },
      state.debts.map((debt) => h('div', { class: 'card plan-card' }, debtBlock(debt))),
      h('button', { class: 'add-card', onclick: () => openDebt() }, icon('plus', 20), 'Add a debt')),
    state.accounts.length > 0 && [
      sectionHead('Other accounts'),
      h('div', { class: 'group' }, state.accounts.map((a) => h('button', { class: 'cell plain', onclick: () => openAccount(a), 'aria-label': `Update ${a.name}` },
        h('span', { class: 'cell-body' }, h('p', { class: 'cell-title' }, a.name)),
        h('span', { class: `cell-value${a.balance < 0 ? ' neg' : ''}` }, money(a.balance)),
        h('span', { class: 'chev' }, icon('chevron', 18))))),
    ],
    sectionHead('This year'),
    yearCard(),
  ];
};

'use strict';

/*
 * The advisor's rules. No screen code and no AI here: given the numbers, it decides
 * what the owner must do today. Works with no internet. Sentences stay short and direct.
 */

const STRICTNESS = {
  gentle: { label: 'Gentle', goalFromDay: 20, slack: 0.25, split: [30, 30, 40] },
  firm: { label: 'Firm', goalFromDay: 10, slack: 0.1, split: [40, 30, 30] },
  strict: { label: 'No mercy', goalFromDay: 1, slack: 0, split: [50, 30, 20] },
};
const WINDFALL_FACTOR = 1.25;
const STALE_DAYS = 3;
const MAX_STEPS = 3;
const AVERAGE_MONTHS = 3;

const strictnessOf = (profile) => STRICTNESS[(profile && profile.strictness) || 'strict'] || STRICTNESS.strict;

/*
 * input: {
 *   profile, fmt(amount) -> text, dayOfMonth, daysLeft, nextMonthName,
 *   plan: { safe, perDay, upcoming, commitments },
 *   todaySpent, incomeThisMonth, owedTotal,
 *   limitsOver: [{ name, over }], overdue: [{ name, amount }],
 *   staleDays (null when there are no entries at all),
 * }
 * returns { level: 'red' | 'amber' | 'info' | 'green', title, detail, steps: [{ level, title, detail }] }
 */
function guidance(input) {
  const { profile, fmt, plan, daysLeft } = input;
  const rules = strictnessOf(profile);
  const notes = [];
  const add = (level, title, detail) => notes.push({ level, title, detail });

  for (const item of input.overdue) add('red', `Pay ${item.name} today`, `${fmt(item.amount)} is overdue.`);

  if (plan.safe < 0) {
    add('red', 'Stop spending', `You are ${fmt(-plan.safe)} short for what is still due this month. Essentials only until money comes in.`);
  } else {
    const allowance = (plan.safe + input.todaySpent) / Math.max(daysLeft, 1);
    if (input.todaySpent > allowance * (1 + rules.slack) && input.todaySpent > 0) {
      add('amber', 'Done for today', `You spent ${fmt(input.todaySpent)} today. Your limit was ${fmt(allowance)}. Nothing more until tomorrow.`);
    }
  }

  for (const limit of input.limitsOver) {
    add('amber', `Freeze ${limit.name}`, `${fmt(limit.over)} over its monthly limit. Nothing more there until ${input.nextMonthName}.`);
  }

  if (input.dayOfMonth >= rules.goalFromDay) {
    for (const c of plan.commitments) {
      if (c.kind === 'goal' && !c.isPaid) {
        add('amber', `Move ${fmt(c.amount)} to ${c.name}`, 'Do it before you spend anything else. This is what hits the yearly goal.');
      }
    }
  }

  const normal = profile ? Number(profile.normalIncome) || 0 : 0;
  if (normal > 0 && input.incomeThisMonth > normal * WINDFALL_FACTOR) {
    const extra = input.incomeThisMonth - normal;
    const [toDebt, toGoals, yours] = rules.split.map((share) => (extra * share) / 100);
    const detail = input.owedTotal > 0
      ? `${fmt(extra)} above a normal month. Before it disappears: ${fmt(toDebt)} to debts, ${fmt(toGoals)} to goals, ${fmt(yours)} is yours.`
      : `${fmt(extra)} above a normal month. Before it disappears: ${fmt(toDebt + toGoals)} to goals, ${fmt(yours)} is yours.`;
    add('info', 'Big month. Lock it in', detail);
  }

  if (input.staleDays !== null && input.staleDays >= STALE_DAYS) {
    add('amber', 'Update your numbers', `Your last entry was ${input.staleDays} days ago. Upload your statement so this stays true.`);
  }

  if (input.staleDays === null) {
    const start = { level: 'info', title: 'Start here', detail: 'Upload your latest bank statement, or add what you spent today. The plan needs your real numbers.' };
    if (notes.some((n) => n.level === 'red' || n.level === 'amber')) notes.push(start); else notes.unshift(start);
  } else if (!notes.length || notes.every((n) => n.level === 'info')) {
    const days = `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`;
    notes.unshift({ level: 'green', title: 'On track', detail: `${fmt(Math.max(plan.perDay, 0))} a day for the next ${days} keeps every bill and goal covered.` });
  }
  const [top, ...rest] = notes;
  return { ...top, steps: rest.slice(0, MAX_STEPS) };
}

/* Where a savings goal stands, and when it will really finish at the current pace. */
function goalStatus(goal, nowKey, monthlyPace, need) {
  const gap = Math.max(0, goal.target - goal.saved);
  const share = goal.target > 0 ? Math.min(1, goal.saved / goal.target) : 1;
  if (gap <= 0) return { share: 1, isDone: true, isBehind: false, perMonth: 0, monthsAtPace: 0 };
  const monthsAtPace = monthlyPace > 0 ? Math.ceil(gap / monthlyPace) : null;
  const allowed = monthsLeft(goal.due, nowKey);
  return {
    share, isDone: false, perMonth: need.perMonth, monthsAtPace,
    isLate: goal.due < nowKey,
    isBehind: monthsAtPace === null || monthsAtPace > allowed,
  };
}

/* Average money put into a goal per month, over this month and the two before it,
   counted from the first month money actually went in. */
function goalPace(goal, transactions, nowKey, shift) {
  const keys = Array.from({ length: AVERAGE_MONTHS }, (_, i) => shift(nowKey, -i));
  const perMonth = keys.map((key) => transactions.reduce((sum, t) => (
    t.type === 'saving' && t.goalId === goal.id && t.date.startsWith(key) ? sum + t.amount : sum), 0));
  const monthsCounted = perMonth.reduce((count, amount, i) => (amount > 0 ? i + 1 : count), 0);
  return monthsCounted ? perMonth.reduce((a, b) => a + b, 0) / monthsCounted : 0;
}

/*
 * Debt-free plan. Extra money goes to the smallest debt first: it clears fastest
 * and frees its payment for the next one.
 */
function debtPlan(debts, targetKey, nowKey) {
  const open = debts.filter((d) => d.remaining > 0);
  const owed = open.reduce((total, d) => total + d.remaining, 0);
  const paying = open.reduce((total, d) => total + d.monthly, 0);
  if (!open.length) return { owed: 0, paying: 0, isClear: true };
  const monthsAtPace = open.every((d) => d.monthly > 0) ? Math.max(...open.map((d) => Math.ceil(d.remaining / d.monthly))) : null;
  const smallest = [...open].sort((a, b) => a.remaining - b.remaining)[0];
  if (!targetKey) return { owed, paying, monthsAtPace, isClear: false, focus: smallest.name };
  const needed = owed / monthsLeft(targetKey, nowKey);
  return {
    owed, paying, monthsAtPace, isClear: false, focus: smallest.name,
    needed, extra: Math.max(0, needed - paying), isBehind: needed > paying + MATCH_FLOOR,
  };
}

function yearSummary(transactions, year) {
  const totals = { income: 0, expense: 0, saving: 0 };
  for (const t of transactions) {
    if (t.date.startsWith(`${year}-`)) totals[t.type] += t.amount;
  }
  const kept = totals.income - totals.expense;
  return { income: totals.income, spent: totals.expense, saved: totals.saving, kept, rate: totals.income > 0 ? kept / totals.income : null };
}

if (typeof module !== 'undefined') {
  module.exports = { guidance, goalStatus, goalPace, debtPlan, yearSummary, STRICTNESS };
}

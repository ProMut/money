'use strict';

/*
 * The AI advisor. Runs on Claude through the official Anthropic library, straight from this
 * device with the owner's own key. A summary of the numbers is sent only when a question is asked.
 */

const AI_LIBRARY = 'vendor/anthropic.min.js';
const AI_MODELS = ['claude-fable-5-2', 'claude-opus-5-5'];
const AI_MAX_TOKENS = 16000;
const CHAT_KEEP = 30;
const SNAPSHOT_ENTRIES = 60;
const KEY_PATTERN = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

const TONE = {
  gentle: 'Encouraging and calm. Point out problems kindly, then give the fix.',
  firm: 'Direct and firm. Say plainly what is wrong and what to do about it.',
  strict: 'Very direct, no softening and no praise for ordinary things. They asked to be pushed hard. If they are about to make a bad money decision, tell them not to and say why in one line.',
};
const HABITS = {
  gone: 'big payments tend to disappear within weeks',
  debts: 'they usually pay things off when a big payment lands',
  business: 'big payments usually go back into their businesses',
  saves: 'they usually save most of a big payment',
};

function advisorSystemPrompt(profile, currencyCode) {
  const p = profile || {};
  const about = [
    p.incomeType === 'fixed' ? 'Income is a steady salary.' : p.incomeType === 'both' ? 'Income is part steady, part uneven (deals, commissions, clients).' : 'Income is uneven: deals, commissions and clients, so some months are slow.',
    p.normalIncome ? `A normal month brings in about ${p.normalIncome} ${currencyCode}${p.lowIncome ? `, a slow month about ${p.lowIncome}` : ''}.` : '',
    HABITS[p.windfallHabit] ? `By their own account, ${HABITS[p.windfallHabit]}.` : '',
    p.weakSpot ? `Their self-declared weak spot is "${p.weakSpot}".` : '',
    p.mixesBusiness ? `They mix business and personal money. Business costs paid personally are logged under "${POCKET_CATEGORY}".` : '',
  ].filter(Boolean).join(' ');

  return [
    `You are the personal money advisor inside ${p.name || 'the owner'}'s own finance app. They depend on you for day-to-day money decisions and for staying on their monthly and yearly goals.`,
    `About them, from their sign-up answers: ${about}`,
    `Tone: ${TONE[p.strictness] || TONE.strict}`,
    'Every message arrives with a <snapshot> of their real numbers, taken from the app at that moment. Base every figure on it and check your arithmetic before stating a total. If something you need is not in the snapshot, say what is missing and how to add it in the app, instead of guessing.',
    'The app defines "safe to spend" as spendable money minus the bills, debt payments and goal money still due this month. Use the same definition so your numbers match what they see on screen.',
    'Start with the verdict or the direct answer in one sentence. Then give at most three actions, each with an amount and a date or deadline. Stop there unless they ask for more detail.',
    `Write plain, everyday English in short sentences, with no finance jargon. They read this on a phone and the reply is shown as plain text, so do not use markdown symbols, headings or tables; simple lines starting with "- " are fine. Write amounts like "${CURRENCIES[currencyCode].symbol} 1,250".`,
    p.islamic === false ? '' : 'They follow Islamic finance rules. Never suggest interest-bearing loans, savings or bonds, conventional insurance products built on interest, gambling or speculation. When financing or investing comes up, point to Sharia-compliant routes (for example murabaha, ijara, sukuk, Islamic funds) and say they should confirm the specific product with their Islamic bank.',
    'You are a guide, not a licensed financial advisor. For large investment, legal or tax decisions, add one line saying they should confirm with a licensed professional. Leave that line out of ordinary budgeting answers.',
  ].filter(Boolean).join('\n\n');
}

const tidy = (n) => Math.round(n * 1000) / 1000;

function buildSnapshot() {
  const { state } = App;
  const nowKey = currentMonth();
  const m = metrics(nowKey);
  const plan = planFor(m);
  const advice = guidanceFor(m, plan);
  const parts = (type) => Object.fromEntries(breakdown(m.list, type).map((p) => [p.name, tidy(p.amount)]));
  const debts = debtPlan(state.debts, state.profile.debtFreeBy || null, nowKey);
  const recent = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, SNAPSHOT_ENTRIES);
  return {
    today: todayStr(),
    currency: state.currency,
    safeToSpend: { spendableMoney: tidy(plan.available), stillDueThisMonth: tidy(plan.upcoming), safe: tidy(plan.safe), perDay: tidy(plan.perDay), daysLeftInMonth: plan.daysLeft },
    appAdviceToday: { title: advice.title, detail: advice.detail, more: advice.steps.map((s) => s.title) },
    thisMonth: { income: tidy(m.income), spent: tidy(m.spent), movedToGoals: tidy(m.saved), spendingByCategory: parts('expense'), incomeBySource: parts('income') },
    monthlyLimits: Object.entries(state.limits).map(([category, limit]) => ({ category, limit })),
    dueThisMonth: plan.commitments.map((c) => ({ name: c.name, kind: c.kind, amount: tidy(c.amount), dueDay: c.day, done: c.isPaid })),
    debts: state.debts.map((d) => ({ name: d.name, owed: tidy(d.remaining), monthlyPayment: d.monthly })),
    debtFreeTarget: state.profile.debtFreeBy || null,
    debtPlan: debts.isClear ? 'no debts' : { owed: tidy(debts.owed), payingPerMonth: debts.paying, neededPerMonth: debts.needed == null ? null : tidy(debts.needed) },
    goals: state.goals.map((g) => ({ name: g.name, target: g.target, saved: tidy(g.saved), due: g.due, neededPerMonth: tidy(goalNeed(g, nowKey, 0).perMonth) })),
    otherAccounts: state.accounts.map((a) => ({ name: a.name, balance: a.balance })),
    lastSixMonths: Array.from({ length: 6 }, (_, i) => metrics(shiftMonth(nowKey, i - 5))).map((x) => ({ month: x.key, income: tidy(x.income), spent: tidy(x.spent), movedToGoals: tidy(x.saved) })),
    yearSoFar: (({ income, spent, saved }) => ({ income: tidy(income), spent: tidy(spent), movedToGoals: tidy(saved) }))(yearSummary(state.transactions, nowKey.slice(0, 4))),
    recentEntries: recent.map((t) => ({ date: t.date, type: t.type, category: t.category, note: t.note || '', amount: t.amount })),
  };
}

function friendlyAiError(err) {
  const SDK = window.AnthropicSDK;
  if (!SDK) return 'Could not load the AI. Check your internet and try again.';
  if (err instanceof SDK.AuthenticationError) return 'That AI key was not accepted. Check it in Settings.';
  if (err instanceof SDK.PermissionDeniedError) return 'Your AI key is not allowed to use this model. Check the key in the Anthropic console.';
  if (err instanceof SDK.RateLimitError) return 'The AI is busy or your AI limit was reached. Try again in a minute.';
  if (err instanceof SDK.BadRequestError && /credit|billing/i.test(err.message)) return 'Your AI account has no credit. Add credit in the Anthropic console.';
  if (err instanceof SDK.APIConnectionError) return 'No connection to the AI. Check your internet.';
  if (err instanceof SDK.APIError && err.status >= 500) return 'The AI service is busy right now. Try again shortly.';
  return err && err.isFriendly ? err.message : 'The AI could not answer that. Try again.';
}

function isModelUnavailable(err) {
  const SDK = window.AnthropicSDK;
  return err instanceof SDK.NotFoundError || err instanceof SDK.PermissionDeniedError
    || (err instanceof SDK.BadRequestError && !/credit|billing/i.test(err.message));
}

/* Sends the question with a fresh snapshot. onText gets the answer piece by piece. */
async function askAdvisor(question, onText) {
  const { state } = App;
  await loadScript(AI_LIBRARY);
  const client = new window.AnthropicSDK({ apiKey: state.ai.key, dangerouslyAllowBrowser: true });
  const history = state.ai.chat.slice(-CHAT_KEEP).map(({ role, content }) => ({ role, content }));
  const messages = [...history, { role: 'user', content: `<snapshot>\n${JSON.stringify(buildSnapshot())}\n</snapshot>\n\n${question}` }];
  const system = advisorSystemPrompt(state.profile, state.currency);
  const models = state.ai.model ? [state.ai.model, ...AI_MODELS.filter((id) => id !== state.ai.model)] : AI_MODELS;

  let failure = null;
  for (const model of models) {
    try {
      const stream = client.messages.stream({ model, max_tokens: AI_MAX_TOKENS, system, messages, output_config: { effort: 'medium' } });
      stream.on('text', (delta) => onText(delta));
      const final = await stream.finalMessage();
      if (final.stop_reason === 'refusal') {
        throw Object.assign(new Error('The AI declined to answer that one. Try asking it another way.'), { isFriendly: true });
      }
      return { text: final.content.filter((block) => block.type === 'text').map((block) => block.text).join(''), model };
    } catch (err) {
      failure = err;
      if (err.isFriendly || !isModelUnavailable(err)) break;
    }
  }
  console.error('Advisor request failed:', failure && failure.status ? `status ${failure.status}` : failure);
  throw new Error(friendlyAiError(failure));
}

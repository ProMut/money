'use strict';

/* Advisor: talk to the AI about your own numbers. */

const QUICK_ASKS = ['Review my month so far', 'Where am I leaking money?', 'Am I on track for my goals this year?', 'Plan my next month'];
let isAdvisorBusy = false;
let advisorDraft = '';

const cleanReply = (text) => text.replace(/\*\*/g, '').replace(/^#+\s*/gm, '');

function bubble(role, text) {
  return h('div', { class: `bubble is-${role}` }, role === 'assistant' ? cleanReply(text) : text);
}

async function sendToAdvisor(question, listEl) {
  const text = question.trim();
  if (!text || isAdvisorBusy) return;
  isAdvisorBusy = true;
  advisorDraft = '';
  const reply = bubble('assistant', '');
  reply.classList.add('is-thinking');
  reply.textContent = 'Looking at your numbers…';
  listEl.querySelector('.ask-intro')?.remove();
  listEl.append(bubble('user', text), reply);
  reply.scrollIntoView({ behavior: 'smooth', block: 'end' });
  document.querySelectorAll('.composer input, .composer button').forEach((el) => { el.disabled = true; });

  let answer = '';
  try {
    const result = await askAdvisor(text, (delta) => {
      answer += delta;
      reply.classList.remove('is-thinking');
      reply.textContent = cleanReply(answer);
    });
    const chat = [...App.state.ai.chat, { role: 'user', content: text }, { role: 'assistant', content: result.text }].slice(-CHAT_KEEP);
    App.commit({ ...App.state, ai: { ...App.state.ai, model: result.model, chat } }, { silent: true });
  } catch (err) {
    toast(err.message);
  }
  isAdvisorBusy = false;
  render();
}

function keySetupCard() {
  const input = h('input', { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off', 'aria-label': 'Anthropic API key', autocapitalize: 'off', spellcheck: 'false' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const save = async (event) => {
    const key = input.value.trim();
    const button = event.currentTarget;
    if (!KEY_PATTERN.test(key)) { error.textContent = 'That does not look like an Anthropic key. It starts with sk-ant-'; return; }
    button.disabled = true;
    button.textContent = 'Checking the key…';
    error.textContent = '';
    try {
      const check = await verifyAiKey(key);
      App.commit({ ...App.state, ai: { ...App.state.ai, key, model: check.model } });
      toast('AI advisor is on and answering');
    } catch (err) {
      button.disabled = false;
      button.textContent = 'Turn on';
      error.textContent = err.message;
    }
  };
  return h('section', { class: 'card gap ai-setup' },
    h('span', { class: 'ask-coin' }, coinBadge()),
    h('h2', { class: 'verdict-title' }, 'Turn on your AI advisor'),
    h('p', { class: 'insight' }, 'It reads your real numbers and answers like a strict money coach. It runs on Claude, the most capable AI model available.'),
    h('ol', { class: 'setup-steps' },
      h('li', {}, 'On any browser, open console.anthropic.com and create an account.'),
      h('li', {}, 'Add a little credit, then create an API key.'),
      h('li', {}, 'Paste the key below.')),
    h('div', { class: 'field' }, input),
    error,
    h('button', { class: 'btn primary wide', onclick: save }, 'Turn on'),
    h('p', { class: 'privacy' }, 'When you ask a question, a summary of your numbers goes to Anthropic to get the answer. Nothing is sent at any other time. The key is saved encrypted on this phone.'));
}

function clearChat() {
  if (!window.confirm('Clear this conversation?')) return;
  App.commit({ ...App.state, ai: { ...App.state.ai, chat: [] } });
}

SCREENS.advisor = function advisorScreen() {
  if (!state.ai.key) {
    return [
      navBar('Advisor'),
      keySetupCard(),
      h('p', { class: 'privacy gap' }, 'Without AI, your daily orders on Today still work. They follow the rules you set at sign-up.'),
    ];
  }
  const listEl = h('div', { class: 'chat', 'aria-live': 'polite' });
  const send = (text) => sendToAdvisor(text, listEl);
  if (state.ai.chat.length) {
    listEl.append(...state.ai.chat.map((message) => bubble(message.role, message.content)));
  } else {
    listEl.append(h('div', { class: 'ask-intro' },
      h('span', { class: 'ask-coin' }, coinBadge()),
      h('p', { class: 'insight' }, 'Ask anything about your money. I see your numbers as they are right now.'),
      h('div', { class: 'asks' }, QUICK_ASKS.map((text) => h('button', { class: 'pill soft', onclick: () => send(text) }, text)))));
  }
  const input = h('input', { type: 'text', placeholder: 'Can I afford…?', 'aria-label': 'Ask the advisor', value: advisorDraft, enterkeyhint: 'send', autocomplete: 'off',
    oninput: () => { advisorDraft = input.value; } });
  return [
    navBar('Advisor'),
    state.ai.chat.length > 0 && h('button', { class: 'pill soft gap', onclick: clearChat }, 'Clear chat'),
    listEl,
    h('form', { class: 'composer', onsubmit: (event) => { event.preventDefault(); send(input.value); } },
      input,
      h('button', { type: 'submit', class: 'send', 'aria-label': 'Send' }, icon('send', 20))),
  ];
};

function afterAdvisorPaint() {
  const last = document.querySelector('.chat .bubble:last-child');
  if (last) last.scrollIntoView({ block: 'end' });
}

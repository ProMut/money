'use strict';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TOAST_MS = 3400;

/* Build DOM safely: text is always inserted as text, never as HTML. */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') el.style.cssText = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : String(kid));
  }
  return el;
}

function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  el.append(...kids);
  return el;
}

function progressBar(fraction, className = '') {
  const safe = Math.min(Math.max(fraction, 0), 1);
  return h('div', { class: `meter ${className}` },
    h('span', { class: 'meter-fill', style: `transform:scaleX(${safe})` }));
}

/*
 * Running-total line: this month against last month, the way Stocks draws a day.
 * series: [{ values: number[], className }], drawn over `slots` days.
 */
function paceChart(series, slots, label) {
  const WIDTH = 100;
  const HEIGHT = 40;
  const peak = Math.max(1, ...series.flatMap((s) => s.values));
  const point = (value, i) => `${((i / Math.max(slots - 1, 1)) * WIDTH).toFixed(2)},${(HEIGHT - (value / peak) * HEIGHT).toFixed(2)}`;
  const chart = svg('svg', { viewBox: `0 -1 ${WIDTH} ${HEIGHT + 2}`, preserveAspectRatio: 'none', class: 'pace', role: 'img', 'aria-label': label });
  for (const s of [...series].reverse()) {
    if (!s.values.length) continue;
    const points = s.values.map(point);
    chart.append(svg('polyline', { points: points.join(' '), class: `pace-line ${s.className}`, 'vector-effect': 'non-scaling-stroke' }));
  }
  const main = series[0].values;
  const dot = main.length ? h('span', {
    class: 'pace-dot',
    style: `left:${((main.length - 1) / Math.max(slots - 1, 1)) * 100}%; top:${100 - (main[main.length - 1] / peak) * 100}%`,
  }) : null;
  return h('div', { class: 'pace-wrap' }, chart, dot);
}

const loadedScripts = new Map();
function loadScript(src) {
  if (!loadedScripts.has(src)) {
    loadedScripts.set(src, new Promise((resolve, reject) => {
      const tag = h('script', { src });
      tag.onload = resolve;
      tag.onerror = () => { loadedScripts.delete(src); reject(new Error(`Could not load ${src}`)); };
      document.head.append(tag);
    }));
  }
  return loadedScripts.get(src);
}

let toastTimer = null;
function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), TOAST_MS);
}

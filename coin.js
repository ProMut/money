'use strict';

/*
 * The bilyo coin: the one character in the app. Drawn once here and reused on the
 * welcome stage, the sign-up progress bar and the Today card, so it looks the same everywhere.
 * Shading is done with gradients so it reads as a solid object, not a flat sticker.
 */

let coinCount = 0;

function coinPaint(id) {
  const stop = (offset, color, opacity = 1) => svg('stop', { offset, 'stop-color': color, 'stop-opacity': opacity });
  return svg('defs', {},
    svg('radialGradient', { id: `${id}-face`, cx: '36%', cy: '30%', r: '85%' }, stop('0%', '#ffffff'), stop('62%', '#f6f7ee'), stop('100%', '#dfe3cf')),
    svg('linearGradient', { id: `${id}-edge`, x1: '0', y1: '0', x2: '1', y2: '1' }, stop('0%', '#d5dbbd'), stop('100%', '#a9b28a')),
    svg('radialGradient', { id: `${id}-pink`, cx: '34%', cy: '28%', r: '90%' }, stop('0%', '#ff8dbd'), stop('55%', '#ff4f9a'), stop('100%', '#e02d7a')),
    svg('linearGradient', { id: `${id}-ink`, x1: '0', y1: '0', x2: '0', y2: '1' }, stop('0%', '#3a3a31'), stop('100%', '#14140f')),
    svg('linearGradient', { id: `${id}-side`, x1: '0', y1: '0', x2: '1', y2: '0' }, stop('0%', '#e9eed6'), stop('55%', '#d2d9b8'), stop('100%', '#b3bc93')),
    svg('filter', { id: `${id}-soft`, x: '-30%', y: '-80%', width: '160%', height: '260%' }, svg('feGaussianBlur', { stdDeviation: '5' })));
}

/* A coin with a face, centred on (x, y). Returns { node, eyes } so callers can move the eyes. */
function coinBody(id, x, y, r) {
  const eye = (dx) => svg('g', { class: 'coin-eye' },
    svg('ellipse', { cx: x + dx, cy: y - r * 0.05, rx: r * 0.098, ry: r * 0.148, fill: '#0b0b0b' }),
    svg('circle', { cx: x + dx + r * 0.032, cy: y - r * 0.105, r: r * 0.03, fill: '#fff' }));
  const eyes = svg('g', { class: 'coin-eyes' }, eye(-r * 0.225), eye(r * 0.225));
  const node = svg('g', { class: 'coin-hero' },
    svg('circle', { cx: x + r * 0.1, cy: y + r * 0.075, r, fill: `url(#${id}-edge)` }),
    svg('circle', { cx: x, cy: y, r, fill: `url(#${id}-face)` }),
    svg('circle', { cx: x, cy: y, r: r * 0.79, fill: 'none', stroke: 'rgba(60,70,20,0.10)', 'stroke-width': r * 0.035 }),
    svg('path', { d: `M${x - r * 0.62} ${y - r * 0.42}A${r * 0.76} ${r * 0.76} 0 0 1 ${x - r * 0.1} ${y - r * 0.75}`, fill: 'none', stroke: '#fff', 'stroke-width': r * 0.06, 'stroke-linecap': 'round', opacity: 0.9 }),
    eyes);
  return { node, eyes };
}

/* A small stand-alone coin, for the progress bar and the Today card. */
function coinBadge(className = '') {
  const id = `coin${++coinCount}`;
  const { node, eyes } = coinBody(id, 48, 48, 42);
  const el = svg('svg', { viewBox: '0 0 100 100', class: `coin-badge ${className}`, 'aria-hidden': 'true' }, coinPaint(id), node);
  el.eyes = eyes;
  return el;
}

/* Eyes follow a finger or the mouse while it is over `area`. */
function coinWatch(area, art, eyes, range) {
  area.addEventListener('pointermove', (event) => {
    const box = art.getBoundingClientRect();
    const pull = (n) => Math.max(-1, Math.min(1, n * 2.2));
    const dx = pull((event.clientX - (box.left + box.width / 2)) / box.width);
    const dy = pull((event.clientY - (box.top + box.height / 2)) / box.height);
    eyes.style.transform = `translate(${(dx * range).toFixed(1)}px, ${(dy * range * 0.7).toFixed(1)}px)`;
  });
  area.addEventListener('pointerleave', () => { eyes.style.transform = ''; });
}

function coinHop(node) {
  node.classList.remove('is-hopping');
  void node.getBoundingClientRect();
  node.classList.add('is-hopping');
}

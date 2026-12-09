'use strict';

/* Small line icons, drawn on a 24 grid. */
const DOT = { fill: 'currentColor', stroke: 'none' };
const ICON_SHAPES = {
  house: [['path', { d: 'M3.5 10.5 12 3.5l8.5 7V19a1.5 1.5 0 0 1-1.5 1.5h-4.5v-6h-5v6H5A1.5 1.5 0 0 1 3.5 19z' }]],
  cart: [['path', { d: 'M2.5 4h2.3l2.3 10.5h10.4L19.8 7H6' }], ['circle', { cx: 8.5, cy: 18.6, r: 1.4, ...DOT }], ['circle', { cx: 16.5, cy: 18.6, r: 1.4, ...DOT }]],
  fork: [['path', { d: 'M6 3v6a2.5 2.5 0 0 0 5 0V3M8.5 3v18M17.5 21V3c-2 1.6-3 4.2-3 7.5v1.5h3' }]],
  car: [['path', { d: 'M5 11l1.5-4.3A2 2 0 0 1 8.4 5.3h7.2a2 2 0 0 1 1.9 1.4L19 11' }], ['path', { d: 'M4.5 11h15a1.5 1.5 0 0 1 1.5 1.5V17H3v-4.5A1.5 1.5 0 0 1 4.5 11zM6 17v2M18 17v2' }], ['circle', { cx: 7.3, cy: 14, r: 1, ...DOT }], ['circle', { cx: 16.7, cy: 14, r: 1, ...DOT }]],
  bag: [['path', { d: 'M5 8h14l-1 12.5H6zM9 8V6.5a3 3 0 0 1 6 0V8' }]],
  bolt: [['path', { d: 'M13 3 5 13.5h6L10 21l8.5-10.5h-6z' }]],
  heart: [['path', { d: 'M12 20.2s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.7a4.2 4.2 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z' }]],
  people: [['circle', { cx: 9, cy: 8, r: 3.2 }], ['path', { d: 'M3 20a6 6 0 0 1 12 0M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3A5.5 5.5 0 0 1 21 19.5' }]],
  plane: [['path', { d: 'M21 3 3 10.3l6.8 2.9L12.7 20z M9.8 13.2 21 3' }]],
  card: [['rect', { x: 3, y: 5.5, width: 18, height: 13, rx: 2.5 }], ['path', { d: 'M3 10h18M6.5 14.5h3.5' }]],
  briefcase: [['rect', { x: 3, y: 7.5, width: 18, height: 12, rx: 2.5 }], ['path', { d: 'M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3 12.5h18' }]],
  arrowdown: [['path', { d: 'M12 4.5v14M6 13l6 6 6-6' }]],
  dots: [['circle', { cx: 6, cy: 12, r: 1.6, ...DOT }], ['circle', { cx: 12, cy: 12, r: 1.6, ...DOT }], ['circle', { cx: 18, cy: 12, r: 1.6, ...DOT }]],
  bank: [['path', { d: 'M4 9.5 12 4l8 5.5M5.5 10v7.5M10 10v7.5M14 10v7.5M18.5 10v7.5M3.5 20h17' }]],
  pie: [['path', { d: 'M11 4.5a8.5 8.5 0 1 0 8.5 8.5H11z' }], ['path', { d: 'M14.5 3.3a7.5 7.5 0 0 1 6.2 6.2h-6.2z' }]],
  list: [['path', { d: 'M9 7h11M9 12h11M9 17h11' }], ['circle', { cx: 4.5, cy: 7, r: 1.3, ...DOT }], ['circle', { cx: 4.5, cy: 12, r: 1.3, ...DOT }], ['circle', { cx: 4.5, cy: 17, r: 1.3, ...DOT }]],
  target: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['circle', { cx: 12, cy: 12, r: 4.5 }], ['circle', { cx: 12, cy: 12, r: 1.2, fill: 'currentColor', stroke: 'none' }]],
  chat: [['path', { d: 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z' }]],
  lock: [['rect', { x: 5, y: 10.5, width: 14, height: 10, rx: 2.5 }], ['path', { d: 'M8 10.5V8a4 4 0 0 1 8 0v2.5' }]],
  send: [['path', { d: 'M12 19V5.5M6 11l6-6 6 6' }]],
  spark: [['path', { d: 'M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z' }]],
  phone: [['rect', { x: 7, y: 3, width: 10, height: 18, rx: 2.8 }], ['path', { d: 'M11 17.5h2' }]],
  wifi: [['path', { d: 'M4 10.2a11.5 11.5 0 0 1 16 0M7.3 13.6a6.8 6.8 0 0 1 9.4 0' }], ['circle', { cx: 12, cy: 17.3, r: 1.4, fill: 'currentColor', stroke: 'none' }]],
  play: [['rect', { x: 3, y: 5, width: 18, height: 14, rx: 3.2 }], ['path', { d: 'M10.3 9.3v5.4l4.4-2.7z' }]],
  book: [['path', { d: 'M5 4.5h11a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2z' }], ['path', { d: 'M5 18a2 2 0 0 1 2-2h11' }]],
  check: [['path', { d: 'm5 12.5 4.5 4.5L19 7.5' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  upload: [['path', { d: 'M12 15.5V4M7.5 8.5 12 4l4.5 4.5M5 14.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3.5' }]],
  chevron: [['path', { d: 'm9 5.5 6.5 6.5L9 18.5' }]],
  back: [['path', { d: 'M15 5.5 8.5 12l6.5 6.5' }]],
  search: [['circle', { cx: 11, cy: 11, r: 6.5 }], ['path', { d: 'm16 16 4.5 4.5' }]],
};

const CATEGORY_ICONS = {
  housing: 'house', groceries: 'cart', 'dining out': 'fork', transport: 'car', shopping: 'bag',
  'bills & subscriptions': 'bolt', health: 'heart', family: 'people', travel: 'plane',
  'debt payments': 'card', other: 'dots',
  salary: 'briefcase', 'commissions and deals': 'house', 'client work': 'briefcase', 'business income': 'bank',
  'other income': 'arrowdown', 'business from my pocket': 'briefcase', goals: 'target',
};

function icon(name, size = 22) {
  const shapes = ICON_SHAPES[name] || ICON_SHAPES.dots;
  return svg('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon',
  }, ...shapes.map(([tag, attrs]) => svg(tag, attrs)));
}

function iconNameFor(type, name) {
  if (type === 'saving') return 'target';
  return CATEGORY_ICONS[name.toLowerCase()] || (type === 'income' ? 'arrowdown' : 'dots');
}

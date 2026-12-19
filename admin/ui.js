// One set of small line icons for navigation, actions and status panels.
const paths = {
  home: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  news: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2Z M3 6l9 7 9-7',
  people: 'M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 3.5a4 4 0 0 1 0 7.5 M18 15.4q4 .8 4 4.6v1',
  tips: 'M20.4 5.7a5.45 5.45 0 0 0-7.7 0l-.7.7-.7-.7a5.45 5.45 0 0 0-7.7 7.7L12 21l8.4-7.6a5.45 5.45 0 0 0 0-7.7Z',
  bugs: 'M8 3l2 2.5m6-2.5-2 2.5M6 13v-1a6 6 0 0 1 12 0v3a6 6 0 0 1-12 0zM6 11H3L2 9m4 6H2m4 3-3 3m15-10h3l1-2m-4 6h4m-4 3 3 3M7 10h10m-5 5v6',
  telemetry: 'M2 12h5l3.5-10 4 20L18 12h4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
  draft: 'M18 13v6q0 2-2 2H5q-2 0-2-2V8q0-2 2-2h6 M9 15l1-4 8-8q1.5-1.5 3 0t0 3l-8 8z M16 5l3 3',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5',
  chevron: 'M9 6l6 6-6 6',
  right: 'M4 12h16m-6-6 6 6-6 6',
  left: 'M20 12H4m6-6-6 6 6 6',
  external: 'M6 18 18 6M7 6h11v11',
  logout: 'M10 3H5Q3 3 3 5v14q0 2 2 2h5M9 12h13m-5-5 5 5-5 5',
  refresh: 'M3 11a9 9 0 0 1 15.5-5L21 9m0-6v6h-6M21 13a9 9 0 0 1-15.5 5L3 15m0 6v-6h6',
  plus: 'M5 12h14M12 5v14',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  moon: 'M20.9 14A9 9 0 0 1 10 3a9 9 0 1 0 10.9 11Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  globe: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM2.5 12h19M12 2.5q-8 9.5 0 19 8-9.5 0-19',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4',
  play: 'M6 4q0-1 1-.5l13 8q1 .5 0 1l-13 8q-1 .5-1-.5Z',
  download: 'M12 3v12m-5-5 5 5 5-5M3 16v3q0 2 2 2h14q2 0 2-2v-3',
  close: 'M6 6l12 12M6 18 18 6',
  phone: 'M7 2h10v20H7zM11 19h2',
  desktop: 'M2 4h20v13H2z M12 17v4M8 21h8',
  text: 'M4 5h16M4 10h16M4 15h16M4 20h10',
  send: 'M3 10l18-7-7 18-3-8zM11 13 21 3',
  saved: 'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name]);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon', 'icon-' + name);
  svg.append(path);
  return svg;
}

export function badge(label, tone) {
  const pill = document.createElement('span');
  pill.className = 'badge ' + tone;
  pill.textContent = label;
  return pill;
}

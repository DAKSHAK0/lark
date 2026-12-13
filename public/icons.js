const drawings = {
  studio: 'M3 9v6 M7.5 5v14 M12 2v20 M16.5 6v12 M21 10v4',
  library: 'M4 4v16M9 4v16M14 5l5 15M4 6h5M4 17h5',
  chart: 'M4 20v-7M10 20V4M16 20V9M22 20v-4',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3 M9 22h6',
  settings:
    'M10 3l.5-1h3l.8 2.5 2.8 1.6 2.6-.5 1.6 2.8-1.6 2.1v3l1.6 2.1-1.6 2.8-2.6-.5-2.8 1.6-.8 2.5h-3l-.8-2.5-2.8-1.6-2.6.5-1.6-2.8 1.6-2.1v-3L2.7 8.4l1.6-2.8 2.6.5 2.8-1.6z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  plus: 'M12 5v14 M5 12h14',
  music: 'M9 17V5l12-2v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0 M21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  note: 'M12 17V3l8 2v4l-8-2M12 17a4 3.5 0 1 1-8 0 4 3.5 0 1 1 8 0',
  tempo: 'M9 3h5l6 18H3z M5 16h13 M11 16l8-12 M10 12h2',
  heart: 'M12 21 3.7 12.6C-1.9 6.4 6 0 12 6.3 18 0 25.9 6.4 20.3 12.6Z',
  dots: 'M5 11.5a.5.5 0 1 0 0 1 .5.5 0 1 0 0-1 M12 11.5a.5.5 0 1 0 0 1 .5.5 0 1 0 0-1 M19 11.5a.5.5 0 1 0 0 1 .5.5 0 1 0 0-1',
  play: 'M6 4q0-2.2 2-1L21 11q1.5 1 0 2L8 21q-2 1-2-1Z',
  pause: 'M5 4h4v16H5zM15 4h4v16h-4Z',
  stop: 'M5 5h14v14H5z',
  repeat: 'M5 17H3V9a4 4 0 0 1 4-4h13 M17 2l3 3-3 3 M19 7h2v8a4 4 0 0 1-4 4H4 M7 16l-3 3 3 3',
  tune: 'M3 7h3m4 0h11M3 17h10m4 0h4 M10 7a2 2 0 1 0-4 0 2 2 0 1 0 4 0 M17 17a2 2 0 1 0-4 0 2 2 0 1 0 4 0',
  wave: 'M2 13h4l4-10 4 18 4-10 2 2h2',
  expand: 'M4 9V4h5M15 4h5v5M4 15v5h5M15 20h5v-5',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  sparkle:
    'M10 4c1.5 6.7 1.7 7 8 8.5-6.3 1.5-6.5 1.8-8 8.5-1.5-6.7-1.7-7-8-8.5 6.3-1.5 6.5-1.8 8-8.5z M19 1v6M16 4h6 M20 17v4 M18 19h4',
  head: 'M3 16v-4a9 9 0 0 1 18 0v4M3 14Q3 12 5 12H8V21H5Q3 21 3 19Z M21 14Q21 12 19 12H16V21H19Q21 21 21 19Z',
  download: 'M12 3v12M7 10l5 5 5-5M4 15v5h16v-5',
  list: 'M4 6h16M4 12h12M4 18h14',
  edit: 'm14 5 5 5m-16 11 5-1L21 7a1 1 0 0 0 0-2l-2-2a1 1 0 0 0-2 0L4 16z',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M4 12l5 5L20 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
  code: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 1 1 8 0v4M12 15v2',
  back: 'M4 10a8 8 0 1 1 1 7 M4 4v6h6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
};
export function icon(name, size = 18) {
  const fill = ['pause', 'play', 'stop'].includes(name) ? 'currentColor' : 'none';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="${name === 'dots' ? 2.7 : 1.85}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${drawings[name]}"/></svg>`;
}

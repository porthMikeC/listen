// Inline SVG icons. All decorative: buttons carry their own aria-labels.
const svg = (body, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const I = {
  play: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect fill="currentColor" x="6" y="5" width="4.2" height="14" rx="1.2"/><rect fill="currentColor" x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>`,
  prev: svg('<path d="M18 6 10 12l8 6V6z" fill="currentColor"/><path d="M6 6v12"/>'),
  next: svg('<path d="m6 6 8 6-8 6V6z" fill="currentColor"/><path d="M18 6v12"/>'),
  back: svg('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>'),
  fwd: svg('<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  tick: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  more: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>`,
  chevronLeft: svg('<path d="m15 5-7 7 7 7"/>'),
  chevronUp: svg('<path d="m5 15 7-7 7 7"/>'),
  chevronDown: svg('<path d="m5 9 7 7 7-7"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  plus: svg('<path d="M5 12h14M12 5v14"/>'),
  read: svg('<path d="M12 6.500C10 4.800 7 4.300 3 4.500V18c4-.2 7 .3 9 2 2-1.700 5-2.200 9-2V4.500c-4-.2-7 .3-9 2zM12 6.500V20"/>'),
  idea: svg('<path d="M9 17c0-2.500-3-3.800-3-7.500a6 6 0 0 1 12 0c0 3.700-3 5-3 7.500zM9.500 20.500h5"/>'),
  deep: svg('<circle cx="12" cy="12" r="9"/><path d="m15.500 8.500-2 5-5 2 2-5z"/>'),
  out: svg('<path d="M7 17 17 7M9 7h8v8"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  download: svg('<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>'),
  podcast: svg('<circle cx="12" cy="11" r="2.5"/><path d="M12 13.5V21"/><path d="M7.8 15.2a6 6 0 1 1 8.4 0"/><path d="M5 18a10 10 0 1 1 14 0"/>'),
  check: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>'),
  install: svg('<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M12 8v6"/><path d="m9.5 11.5 2.5 2.5 2.5-2.5"/>'),
  share: svg('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.7 7.6-4.4M8.2 13.3l7.6 4.4"/>'),
  bars: '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>',
};

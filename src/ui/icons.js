// Small line icons for the chrome (the scene's own icons come from the renderer).
const svg = (body, fill = false) =>
  `<svg viewBox="0 0 20 20" width="18" height="18" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  play: svg('<path d="M6 4l10 6-10 6z"/>', true),
  pause: svg('<path d="M6 4v12M14 4v12" stroke-width="3"/>'),
  reset: svg('<path d="M4 10a6 6 0 1 0 2-4.5"/><path d="M3 3v4h4"/>'),
  next: svg('<path d="M4 10h12M11 5l5 5-5 5"/>'),
  select: svg('<path d="M5 3l10 7-4.5 1 2.5 5-2 1-2.5-5L5 15z"/>'),
  erase: svg('<path d="M3 13l8-8 6 6-5 5H7z"/><path d="M8 8l6 6M4 17h13"/>'),
  undo: svg('<path d="M7 5L3 9l4 4"/><path d="M3 9h8a5 5 0 0 1 0 8H9"/>'),
  redo: svg('<path d="M13 5l4 4-4 4"/><path d="M17 9H9a5 5 0 0 0 0 8h2"/>'),
  trash: svg('<path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11"/>'),
  tick: svg('<path d="M4 11l4 4 8-10" stroke-width="2.4"/>'),
  cross: svg('<path d="M5 5l10 10M15 5L5 15" stroke-width="2.4"/>'),
  clock: svg('<circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2"/>'),
};

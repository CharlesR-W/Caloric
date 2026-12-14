// The tool palette: only the tools the contract offers, plus move and erase.
import { ICON } from './icons.js';

const LABEL = {
  select: 'move', erase: 'erase', pipe: 'pipe', cam: 'valve', check: 'one-way',
  boiler: 'boiler', furnace: 'furnace',
  'cylinder-L': 'cylinder', 'cylinder-S': 'narrow', 'cylinder-P': 'pump',
  'tank-S': 'tank', 'tank-M': 'big tank', thermo: 'thermometer', gauge: 'gauge',
};
const OWN = { select: ICON.select, erase: ICON.erase };
const ICON_PX = 40;

/** app: { setTool(tool), undo(), redo() } */
export function createPalette(root, renderer, app) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tool) app.setTool(b.dataset.tool);
    else app[b.dataset.act]?.();
    b.blur();
  });

  /** Rebuild for a contract's tool list. */
  function build(tools) {
    root.hidden = !tools.length;
    root.innerHTML = '';
    if (!tools.length) return;
    const all = ['select', ...tools, 'erase'];
    root.classList.toggle('two', all.length > 8);
    const grid = document.createElement('div');
    grid.className = 'tools';
    for (const tool of all) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.tool = tool;
      if (OWN[tool]) b.innerHTML = `<span class="ico">${OWN[tool]}</span>`;
      else {
        const c = document.createElement('canvas');
        const dpr = window.devicePixelRatio || 1;
        c.width = c.height = ICON_PX * dpr;
        c.style.width = c.style.height = `${ICON_PX}px`;
        b.append(c);
        try { renderer.icon(c, tool); } catch (err) { console.warn('icon', tool, err); }
      }
      const label = document.createElement('span');
      label.textContent = LABEL[tool] || tool;
      b.append(label);
      grid.append(b);
    }
    const hist = document.createElement('div');
    hist.className = 'history';
    hist.innerHTML = `<button type="button" data-act="undo">${ICON.undo}<span>undo</span></button><button type="button" data-act="redo">${ICON.redo}<span>redo</span></button>`;
    root.append(grid, hist);
  }

  function update({ tool, canUndo, canRedo }) {
    for (const b of root.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === (tool || 'select'));
    const u = root.querySelector('[data-act=undo]'), r = root.querySelector('[data-act=redo]');
    if (u) u.disabled = !canUndo;
    if (r) r.disabled = !canRedo;
  }

  return { build, update };
}

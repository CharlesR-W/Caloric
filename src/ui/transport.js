// Bottom bar: play/pause, speed, reset, the trial clock and the result.
import { ICON } from './icons.js';

export const SPEEDS = [1, 4, 16, 64];

/** app: { play(), reset(), setSpeed(n), next() } */
const WHY = { drowned: 'the level is under water', flooded: 'water over the ledge', 'coal-out': 'coal ran out' };

export function createTransport(root, app) {
  root.innerHTML = `
    <button type="button" class="btn play" data-act="play"></button>
    <div class="speeds">${SPEEDS.map((s) => `<button type="button" data-speed="${s}">${s}x</button>`).join('')}</div>
    <button type="button" class="btn" data-act="reset">${ICON.reset}<span>Reset</span></button>
    <div class="clock">${ICON.clock}<div class="clock-bar"><i></i></div></div>
    <div class="result" hidden><span class="mark"></span><span class="why"></span></div>
    <button type="button" class="btn next" data-act="next" hidden><span>Next</span>${ICON.next}</button>
    <span class="spacer"></span>
    <span class="mock" hidden>mock physics</span>`;
  const $ = (s) => root.querySelector(s);
  const play = $('.play'), fill = $('.clock-bar i'), result = $('.result'), next = $('.next');
  const shown = {};

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.speed) app.setSpeed(Number(b.dataset.speed));
    else app[b.dataset.act]?.();
    b.blur();
  });

  /** Cheap to call every frame: the DOM is touched only when something changed. */
  function update({ running, paused, finished, speed, progress, status, fault, canNext, mock }) {
    const playing = running && !paused && !finished;
    if (shown.playing !== playing) {
      shown.playing = playing;
    }
    const face = playing ? 'pause' : finished ? 'again' : 'play';
    if (shown.face !== face) {
      shown.face = face;
      play.innerHTML = face === 'pause' ? `${ICON.pause}<span>Pause</span>` : face === 'again' ? `${ICON.reset}<span>Again</span>` : `${ICON.play}<span>Play</span>`;
    }
    if (shown.speed !== speed) {
      shown.speed = speed;
      for (const b of root.querySelectorAll('[data-speed]')) b.classList.toggle('on', Number(b.dataset.speed) === speed);
    }
    if (shown.running !== running) { shown.running = running; $('[data-act=reset]').disabled = !running; }
    const pct = Math.round(Math.max(0, Math.min(1, progress)) * 1000) / 10;
    if (shown.pct !== pct) { shown.pct = pct; fill.style.width = `${pct}%`; }
    const res = finished ? `${status}:${fault || ''}` : '';
    if (shown.res !== res) {
      shown.res = res;
      result.hidden = !finished;
      result.className = `result ${status}`;
      $('.mark').innerHTML = status === 'pass' ? ICON.tick : ICON.cross;
      $('.why').textContent = status === 'fail' ? WHY[fault] || (fault || '').replace(/-/g, ' ') : '';
    }
    const showNext = finished && status === 'pass' && canNext;
    if (shown.next !== showNext) { shown.next = showNext; next.hidden = !showNext; }
    if (shown.mock !== mock) { shown.mock = mock; $('.mock').hidden = !mock; }
  }

  return { update };
}

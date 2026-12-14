// Drives the app shell in headless Chromium and checks that edits produce the plant
// data they should. The editing steps run against the mock simulator (index.html?mock);
// a few full trials then run on the real engine, each in its own browser, side by side.
//   node scripts/ui-check.mjs [screenshot-dir]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { open } from './shot.mjs';

const shots = process.argv[2] || null;
if (shots) mkdirSync(shots, { recursive: true });

let failed = 0;
const TRIAL_MS = 120000; // a 600 s trial takes about 20 s at 64x on the real engine; more when browsers share the machine

/** A drum track with slots a..b (inclusive) cut. */
const cut = (a, b, slots = 24) => '0'.repeat(a) + '1'.repeat(b - a + 1) + '0'.repeat(slots - 1 - b);
const BLANK = '0'.repeat(24);
const GIVEN = { A: cut(0, 9), B: cut(12, 15) }; // the drum of the reference engine in contracts/ch1.js

/** Every mask bit points at a pipe cell that points back, or at a vessel cell. */
function maskProblems(plant) {
  const D = [[1, 0, -1, 4], [2, 1, 0, 8], [4, 0, 1, 1], [8, -1, 0, 2]];
  const vessel = new Set();
  for (const p of plant.parts) {
    const wh = p.type === 'boiler' ? [3, 2] : p.type === 'cylinder' ? { L: [2, 3], S: [1, 3], P: [1, 2] }[p.size]
      : p.type === 'tank' ? { S: [1, 2], M: [2, 2] }[p.size] : null;
    if (!wh) continue;
    for (let i = 0; i < wh[0]; i++) for (let j = 0; j < wh[1]; j++) vessel.add(`${p.x + i},${p.y + j}`);
  }
  const bad = [];
  for (const [k, m] of Object.entries(plant.pipes)) {
    const [x, y] = k.split(',').map(Number);
    if (!m) bad.push(`${k}: empty mask`);
    for (const [bit, dx, dy, opp] of D) {
      if (!(m & bit)) continue;
      const nk = `${x + dx},${y + dy}`;
      if (!vessel.has(nk) && !((plant.pipes[nk] || 0) & opp)) bad.push(`${k} bit ${bit}`);
    }
  }
  return bad;
}

/**
 * One browser on one page. `body` gets the page helpers; its steps are logged through
 * `log`, so sessions that run side by side can hold their lines back and print in order.
 */
async function session(path, log, body) {
  const s = await open(path);
  const { page } = s;
  const h = {
    page, errors: s.errors,
    state: () => page.evaluate(() => {
      const { app, editor } = window.caloric;
      const snap = app.snap;
      return { plant: JSON.parse(JSON.stringify(app.plant)), running: app.running, paused: app.paused, finished: app.finished,
        t: snap?.t ?? null, status: snap?.status ?? null, fault: snap?.faults?.[0]?.kind ?? null,
        tool: editor.state.tool, selected: editor.state.selected, index: app.index };
    }),
    cell: (x, y) => page.evaluate(([a, b]) => window.caloric.cellPoint(a, b), [x, y]),
    slot: (l, i) => page.evaluate(([a, b]) => window.caloric.slotPoint(a, b), [l, i]),
    tool: (name) => page.click(`#palette [data-tool="${name}"]`),
    tab: (n) => page.click(`#tabs .tab[data-i="${n - 1}"]`),
    /** Screenshot, after two frames so a canvas that was just resized has been redrawn. */
    async shot(name) {
      if (!shots) return;
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({ path: `${shots}/${name}.png` });
    },
    async drag(points, button = 'left') {
      const [first, ...rest] = points;
      await page.mouse.move(first.x, first.y);
      await page.mouse.down({ button });
      for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 6 });
      await page.mouse.up({ button });
    },
    async clickCell(x, y) { const p = await h.cell(x, y); await page.mouse.click(p.x, p.y); },
    /** Track letters with a row on the drum. */
    rows: () => page.evaluate(() => window.caloric.ops.tracksInUse(window.caloric.app.plant).join('')),
    /** Cut drum tracks through the app, as one undo step. */
    setDrum: (tracks) => page.evaluate((t) => {
      const { app } = window.caloric;
      Object.assign(app.plant.drum.tracks, t);
      app.drumEdited(true);
    }, tracks),
    /** Play at 64x to the end of the trial; returns the state and what the bar says. */
    async runTrial() {
      await page.keyboard.press('4');
      await page.keyboard.press('Space');
      await page.waitForFunction(() => window.caloric.app.finished, null, { timeout: TRIAL_MS });
      await page.waitForFunction(() => !document.querySelector('#bar .result').hidden);
      const st = await h.state();
      st.why = await page.textContent('#bar .result .why');
      await page.keyboard.press('1');
      return st;
    },
    async step(name, fn) {
      try { await fn(); log(`ok    ${name}`); } catch (e) { failed++; log(`FAIL  ${name}\n      ${String(e.message).split('\n').join('\n      ')}`); }
    },
  };
  try {
    await page.waitForFunction(() => window.caloric?.app?.plant, null, { timeout: 15000 });
    await body(h);
    await h.step(`no page errors (${path})`, async () => { assert.deepEqual(s.errors, []); });
  } catch (e) {
    failed++; log(`FAIL  ${path} stopped early\n      ${String(e.message).split('\n').join('\n      ')}`);
  } finally {
    await s.close();
  }
}

// ---- the shell, on the mock simulator ---------------------------------------
async function shell({ page, state, cell, slot, tool, tab, shot, drag, clickCell, rows, runTrial, step }) {
  const PIPE = { '8,7': 6, '9,7': 10, '10,7': 9 };
  const count = (plant, type) => plant.parts.filter((p) => p.type === type).length;

  await step('contract 3 opens on the mock with a palette and a drum already cut', async () => {
    const st = await state();
    assert.equal(st.index, 2);
    assert.ok(await page.isVisible('#bar .mock'), '?mock shows the mock badge');
    assert.equal(await page.locator('#palette [data-tool]').count(), 5);
    assert.ok(await page.isVisible('#drum'));
    assert.ok(await page.isVisible('#over'));
    assert.deepEqual(st.plant.drum.tracks, GIVEN);
    assert.equal(await rows(), '', 'no drum row until a valve uses the track');
  });

  await step('pipe tool lays boiler -> cylinder with ports at both ends', async () => {
    await tool('pipe');
    await drag([await cell(8, 8), await cell(8, 7), await cell(10, 7), await cell(10, 6)]);
    assert.deepEqual((await state()).plant.pipes, PIPE);
  });

  await step('cam valve takes the first free track, a drum row, and the pattern already cut on it', async () => {
    await tool('cam');
    await clickCell(9, 7);
    await clickCell(9, 7); // a second valve in the same cell is refused
    await clickCell(8, 7); // a corner is fine for a valve (two links)
    const { plant, tool: t } = await state();
    const valves = plant.parts.filter((p) => p.type === 'valve');
    assert.deepEqual(valves.map((v) => [v.x, v.y, v.kind, v.track, v.open]), [[9, 7, 'cam', 'A', 1], [8, 7, 'cam', 'B', 1]]);
    assert.deepEqual(plant.drum.tracks, GIVEN);
    assert.equal(await rows(), 'AB');
    assert.equal(t, 'cam');
  });

  await step('Esc drops the tool; Delete removes the selected valve', async () => {
    await page.keyboard.press('Escape');
    await clickCell(8, 7);
    assert.equal((await state()).selected, 'v2');
    assert.ok(await page.isVisible('#popover'));
    await page.keyboard.press('Delete');
    const { plant, tool: t } = await state();
    assert.equal(t, null);
    assert.deepEqual(plant.parts.filter((p) => p.type === 'valve').map((v) => v.id), ['v1']);
    assert.equal(await rows(), 'A');
  });

  await step('drum: a drag from a blank slot paints, a drag from a cut slot unpaints', async () => {
    await drag([await slot('A', 12), await slot('A', 21)]);
    assert.equal((await state()).plant.drum.tracks.A, cut(0, 9).slice(0, 12) + '1'.repeat(10) + '00');
    await drag([await slot('A', 20), await slot('A', 21)]);
    assert.equal((await state()).plant.drum.tracks.A, cut(0, 9).slice(0, 12) + '1'.repeat(8) + '0000');
    await drag([await slot('A', 0), await slot('A', 1)]); // the pattern the contract gave can be cut back too
    assert.equal((await state()).plant.drum.tracks.A, '00' + '1'.repeat(8) + '00' + '1'.repeat(8) + '0000');
  });

  await step('fixed parts do not move; the popover gives the furnace a coal slider', async () => {
    await drag([await cell(7, 8), await cell(3, 6)]);
    const { plant, selected } = await state();
    assert.deepEqual(plant.parts.find((p) => p.id === 'b1'), { id: 'b1', type: 'boiler', x: 6, y: 8 });
    assert.equal(selected, 'b1');
    await clickCell(7, 10);
    assert.ok(await page.isVisible('#popover input[name=stoker]'));
    const slider = await page.$eval('#popover input[name=stoker]', (i) => [i.min, i.max, i.step, i.value]);
    assert.deepEqual(slider, ['0', '300', '10', '250']);
    assert.equal(await page.textContent('#popover [data-out=stoker]'), '250 kg/h');
    assert.equal(await page.locator('#popover [data-act=delete]').count(), 0);
    await page.keyboard.press('Escape');
    assert.ok(await page.isHidden('#popover'));
  });

  await step('Play runs; drum and period edits stay live; a layout edit returns to editing', async () => {
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
    let st = await state();
    assert.ok(st.running && st.t > 0.2, `running, t=${st.t}`);
    await page.click('#drum [data-step="1"]');
    await drag([await slot('A', 20), await slot('A', 21)]);
    st = await state();
    assert.ok(st.running, 'still running after a drum edit');
    assert.equal(st.plant.drum.period, 9);
    assert.equal(st.plant.drum.tracks.A.slice(20, 22), '11');
    await shot('running');
    await drag([await cell(9, 6), await cell(9, 7), await cell(9, 8)], 'right');
    st = await state();
    assert.equal(st.running, false);
    assert.deepEqual(st.plant.pipes, { '8,7': 4, '10,7': 1 });
    assert.equal(count(st.plant, 'valve'), 0);
  });

  await step('undo and redo', async () => {
    await page.keyboard.press('Control+z');
    let st = await state();
    assert.deepEqual(st.plant.pipes, PIPE);
    assert.equal(count(st.plant, 'valve'), 1);
    await page.keyboard.press('Control+z'); // the slot-20 paint
    await page.keyboard.press('Control+z'); // the period
    assert.equal((await state()).plant.drum.period, 8);
    await page.keyboard.press('Control+Shift+z');
    assert.equal((await state()).plant.drum.period, 9);
  });

  await step('check valve: placed along the pipe, a click flips it', async () => {
    await tool('pipe');
    await drag([await cell(11, 6), await cell(11, 7), await cell(13, 7), await cell(13, 10)]);
    await tool('check');
    await clickCell(12, 7);
    let v = (await state()).plant.parts.find((p) => p.kind === 'check');
    assert.deepEqual([v.x, v.y, v.dir], [12, 7, 'E']);
    await clickCell(12, 7);
    v = (await state()).plant.parts.find((p) => p.kind === 'check');
    assert.equal(v.dir, 'W');
    await page.keyboard.press('Escape');
  });

  await step('no mask bit points at an empty cell; the save matches the plant', async () => {
    const { plant } = await state();
    assert.deepEqual(maskProblems(plant), []);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('caloric.v1')));
    assert.deepEqual(saved.plants.connect.plant, plant);
    assert.equal(saved.current, 'connect');
  });

  await step('contract 2: a given engine takes no edits, only a drum; start over blanks the drum', async () => {
    await tab(2);
    assert.ok(await page.isHidden('#palette'));
    assert.ok(await page.isVisible('#drum'));
    assert.ok(await page.isVisible('#over'));
    assert.equal(await rows(), 'AB');
    let st = await state();
    const start = await page.evaluate(() => window.caloric.app.contract.start());
    assert.deepEqual(st.plant, start);
    assert.deepEqual(st.plant.drum.tracks, {});
    await clickCell(7, 8); // the boiler: nothing to select without a palette
    await drag([await cell(9, 7), await cell(9, 3)]); // nor a valve to carry off
    await drag([await cell(9, 6), await cell(9, 7), await cell(9, 8)], 'right'); // nor a pipe to erase
    st = await state();
    assert.equal(st.selected, null);
    assert.ok(await page.isHidden('#popover'));
    assert.deepEqual(st.plant, start);
    await drag([await slot('A', 0), await slot('A', 3)]);
    await drag([await slot('B', 12), await slot('B', 14)]);
    assert.deepEqual((await state()).plant.drum.tracks, { A: cut(0, 3), B: cut(12, 14) });
    await shot('contract2');
    await page.click('#over [data-act=ask]');
    await page.click('#over [data-act=no]');
    assert.equal((await state()).plant.drum.tracks.A, cut(0, 3), 'No keeps the work');
    await page.click('#over [data-act=ask]');
    await page.click('#over [data-act=yes]');
    assert.deepEqual((await state()).plant, start);
  });

  await step('contract 7: big parts place once, move by drag, and erase', async () => {
    await tab(7);
    assert.equal(await page.locator('#palette [data-tool]').count(), 14);
    assert.deepEqual((await state()).plant.parts, []);
    // a big part is centred on the pointer cell, placed once, and left selected
    for (const [name, at, want] of [
      ['boiler', [7, 8], { id: 'b1', type: 'boiler', x: 6, y: 8 }],
      ['furnace', [7, 10], { id: 'f1', type: 'furnace', stoker: 250, x: 6, y: 10 }],
      ['cylinder-L', [10, 5], { id: 'c1', type: 'cylinder', size: 'L', x: 10, y: 4 }],
    ]) {
      await tool(name);
      await clickCell(...at);
      const st = await state();
      assert.deepEqual(st.plant.parts.find((p) => p.id === want.id), want);
      assert.deepEqual([st.tool, st.selected], [null, want.id]);
    }
    await tool('tank-M');
    await clickCell(17, 9);
    let st = await state();
    const t = st.plant.parts.find((p) => p.type === 'tank');
    assert.deepEqual([t.x, t.y, t.size, st.tool, st.selected], [17, 9, 'M', null, t.id]);
    await drag([await cell(17, 9), await cell(17, 6)]);
    st = await state();
    assert.deepEqual([st.plant.parts.find((p) => p.id === t.id).y], [6]);
    await tool('pipe');
    await drag([await cell(8, 8), await cell(8, 7), await cell(10, 7), await cell(10, 6)]);
    await tool('thermo');
    await clickCell(7, 8);  // on the boiler
    await clickCell(10, 7); // on a pipe cell
    st = await state();
    assert.equal(count(st.plant, 'thermo'), 2);
    assert.equal(st.tool, 'thermo', 'instruments keep the tool in hand');
    await shot('contract7');
    await tool('erase');
    await clickCell(17, 6);
    await clickCell(10, 7); // the pipe cell goes, and the thermometer that stood on it
    st = await state();
    assert.equal(count(st.plant, 'tank'), 0);
    assert.equal(count(st.plant, 'thermo'), 1);
    assert.deepEqual(maskProblems(st.plant), []);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z'); // the pipe cell and its thermometer come back
    st = await state();
    assert.deepEqual(st.plant.pipes, PIPE);
    assert.equal(count(st.plant, 'thermo'), 2);
  });

  await step('contract 7 on the mock: the heap runs out at the default stoker; turned down, it passes', async () => {
    await tool('pipe');
    await drag([await cell(13, 10), await cell(13, 6), await cell(11, 6)]);
    await tool('cam');
    await clickCell(9, 7);
    await clickCell(13, 8);
    await page.keyboard.press('Escape');
    let st = await state();
    assert.deepEqual(st.plant.parts.filter((p) => p.type === 'valve').map((v) => [v.x, v.y, v.track]), [[9, 7, 'A'], [13, 8, 'B']]);
    assert.deepEqual(st.plant.drum.tracks, { A: BLANK, B: BLANK }, 'a new valve gets a blank row');
    assert.deepEqual(maskProblems(st.plant), []);
    await drag([await slot('A', 0), await slot('A', 11)]);
    await drag([await slot('B', 12), await slot('B', 23)]);
    await page.click('#drum [data-step="-1"]');
    await page.click('#drum [data-step="-1"]');
    st = await state();
    assert.deepEqual(st.plant.drum, { period: 6, slots: 24, tracks: { A: cut(0, 11), B: cut(12, 23) } });

    st = await runTrial();
    assert.deepEqual([st.status, st.fault, st.why], ['fail', 'coal-out', 'coal ran out']);
    assert.ok(await page.isHidden('#bar .next'));

    await clickCell(7, 10);
    await page.locator('#popover input[name=stoker]').fill('40');
    assert.equal(await page.textContent('#popover [data-out=stoker]'), '40 kg/h');
    await page.keyboard.press('Escape');
    assert.equal((await state()).plant.parts.find((p) => p.id === 'f1').stoker, 40);
    st = await runTrial();
    assert.deepEqual([st.status, st.fault], ['pass', null]);
    assert.ok(await page.isHidden('#bar .next'), 'no Next on the last contract');
    assert.ok(await page.evaluate(() => document.querySelector('#tabs .tab[data-i="6"]').classList.contains('passed')));
    await shot('passed');
  });

  await step('start over asks once, then restores the contract start', async () => {
    await page.click('#over [data-act=ask]');
    await page.click('#over [data-act=yes]');
    let st = await state();
    assert.deepEqual(st.plant, await page.evaluate(() => window.caloric.app.contract.start()));
    assert.deepEqual(st.plant.parts, []);
    assert.equal(st.running, false, 'the finished run is cleared with the plant');
    await page.keyboard.press('Control+z');
    st = await state();
    assert.equal(count(st.plant, 'thermo'), 2);
    assert.equal(count(st.plant, 'valve'), 2);
    await page.keyboard.press('Control+Shift+z');
    assert.deepEqual((await state()).plant.parts, []);
  });

  await step('contract 1: no palette or drum; the first valve click starts the run', async () => {
    await tab(1);
    assert.ok(await page.isHidden('#palette'));
    assert.ok(await page.isHidden('#drum'));
    assert.ok(await page.isHidden('#over'));
    assert.equal((await state()).running, false);
    assert.deepEqual(await page.evaluate(() => [window.caloric.app.contract.hint, window.caloric.app.hinted]), ['vB', false]);
    await clickCell(9, 7);
    await page.waitForTimeout(300);
    const open = await page.evaluate(() => window.caloric.app.snap?.parts.vA.open);
    const st = await state();
    assert.ok(st.running && st.t > 0.1);
    assert.equal(open, 1);
    assert.equal(await page.evaluate(() => window.caloric.app.hinted), true);
    await clickCell(9, 7);
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.caloric.app.snap.parts.vA.open), 0);
    await shot('contract1');
    await page.click('#bar [data-act=reset]');
    assert.equal((await state()).running, false);
  });

  await step('the seven contracts open as listed', async () => {
    // [palette buttons (with move and erase), drum shown, start-over shown, coal heap in kg]
    const want = [[0, false, false, null], [0, true, true, null], [5, true, true, null], [11, true, true, null],
      [0, true, true, 20], [0, true, true, 10], [14, true, true, 10]];
    assert.equal(await page.locator('#tabs .tab').count(), want.length);
    for (let i = 0; i < want.length; i++) {
      await tab(i + 1);
      const got = [await page.locator('#palette [data-tool]').count(), await page.isVisible('#drum'), await page.isVisible('#over'),
        await page.evaluate(() => window.caloric.app.contract.trial.coal ?? null)];
      assert.deepEqual(got, want[i], `contract ${i + 1}`);
      assert.equal(await page.isVisible('#palette'), want[i][0] > 0, `contract ${i + 1} palette`);
    }
    // the untouched ones: an empty yard, a given engine with its drum cut, a given plant with three blank rows
    await tab(4);
    assert.deepEqual((await state()).plant, { parts: [], pipes: {}, drum: { period: 8, slots: 24, tracks: {} }, fixed: [] });
    await tab(5);
    let st = await state();
    assert.deepEqual([st.plant.drum.tracks, await rows(), st.plant.fixed.length], [GIVEN, 'AB', st.plant.parts.length]);
    await shot('contract5');
    await tab(6);
    st = await state();
    assert.deepEqual([st.plant.drum.tracks, await rows(), st.plant.fixed.length], [{}, 'ABC', st.plant.parts.length]);
    await shot('contract6');
  });

  await step('nothing overflows the window or is clipped by the palette', async () => {
    for (const [w, h] of [[1440, 900], [1920, 1080], [1280, 720]]) {
      await page.setViewportSize({ width: w, height: h });
      for (let i = 0; i < 7; i++) {
        await tab(i + 1);
        const o = await page.evaluate(() => {
          const out = [];
          const W = innerWidth, H = innerHeight;
          for (const el of document.querySelectorAll('#app *')) {
            if (el.closest('[hidden]') || el.closest('svg')) continue;
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            if (r.right > W + 0.5 || r.bottom > H + 0.5 || r.left < -0.5 || r.top < -0.5) out.push(`${el.tagName}.${el.className}`);
          }
          // the palette clips what does not fit: every button must lie inside it
          const pal = document.querySelector('#palette');
          if (!pal.hidden) {
            const box = pal.getBoundingClientRect();
            for (const b of pal.querySelectorAll('button')) {
              const r = b.getBoundingClientRect();
              if (r.bottom > box.bottom + 0.5 || r.right > box.right + 0.5) out.push(`palette clips "${b.textContent.trim()}"`);
            }
          }
          const st = document.querySelector('#stage').getBoundingClientRect();
          return { out, stage: (st.width * st.height) / (W * H) };
        });
        assert.deepEqual(o.out, [], `${w}x${h} contract ${i + 1}`);
        assert.ok(o.stage > 0.6, `${w}x${h} contract ${i + 1}: scene is ${Math.round(o.stage * 100)}% of the window`);
      }
      await shot(`size-${w}`);
    }
  });
}

// ---- full trials on the real engine -------------------------------------------
const realEngine = ({ page, step }) => step('the real engine is loaded (no mock badge)', async () => {
  await page.waitForFunction(() => document.querySelector('#bar .mock'));
  assert.ok(await page.isHidden('#bar .mock'));
});

async function coalBill(h) {
  const { page, state, setDrum, runTrial, shot, step } = h;
  await realEngine(h);
  await step('real engine, contract 5: the drum as given burns the whole heap (coal-out)', async () => {
    assert.deepEqual((await state()).plant.drum.tracks, GIVEN);
    const st = await runTrial();
    assert.deepEqual([st.status, st.fault, st.why], ['fail', 'coal-out', 'coal ran out']);
    assert.ok(st.t < 600, `stopped at once, t=${st.t}`);
    assert.ok(await page.isHidden('#bar .next'));
    await shot('real-5-coal-out');
  });
  await step('real engine, contract 5: A 0-3, B 12-14 passes at 64x', async () => {
    await setDrum({ A: cut(0, 3), B: cut(12, 14) });
    const st = await runTrial();
    assert.deepEqual([st.status, st.fault], ['pass', null]);
    assert.ok(st.t >= 600 - 1e-6, `a hold trial is judged at the end, t=${st.t}`);
    assert.ok(await page.isVisible('#bar .next'));
    assert.ok(await page.evaluate(() => document.querySelector('#tabs .tab[data-i="4"]').classList.contains('passed')));
    await shot('real-5-pass');
  });
}

async function coldVessel(h) {
  const { page, state, rows, setDrum, runTrial, shot, step } = h;
  await realEngine(h);
  await step('real engine, contract 6: A 0-3, B 12-19, C 12-13 passes at 64x', async () => {
    assert.deepEqual([(await state()).plant.drum.tracks, await rows()], [{}, 'ABC']);
    await setDrum({ A: cut(0, 3), B: cut(12, 19), C: cut(12, 13) });
    const st = await runTrial();
    assert.deepEqual([st.status, st.fault], ['pass', null]);
    assert.ok(await page.isVisible('#bar .next'));
    await shot('real-6-pass');
  });
}

async function firstStroke(h) {
  const { page, state, clickCell, shot, step } = h;
  await realEngine(h);
  await step('real engine, contract 1: working vB then vA by hand drains the pit', async () => {
    // waits are in simulated seconds, so a slow frame rate cannot spoil the rhythm
    const wait = async (dt) => {
      const until = (await page.evaluate(() => window.caloric.app.snap?.t ?? 0)) + dt;
      await page.waitForFunction((u) => { const a = window.caloric.app; return a.finished || (a.snap?.t ?? 0) >= u; }, until, { timeout: 30000 });
    };
    assert.equal((await state()).running, false);
    let strokes = 0;
    for (; strokes < 14 && !(await state()).finished; strokes++) {
      await clickCell(13, 8); await wait(1);   // injection open, then shut
      await clickCell(13, 8); await wait(1.2);
      await clickCell(9, 7); await wait(2.3);  // steam open, then shut
      await clickCell(9, 7);
    }
    const st = await state();
    assert.deepEqual([st.status, st.fault], ['pass', null], `after ${strokes} strokes, t=${st.t}`);
    assert.ok(st.t < 120, `a drain trial passes as soon as the pit is below the ledge, t=${st.t}`);
    assert.ok(await page.isVisible('#bar .next'));
    await shot('real-1-pass');
  });
}

// The mock session prints as it goes; the real-engine sessions run beside it and print after.
const held = [[], [], []];
const hold = (i) => (line) => held[i].push(line);
await Promise.all([
  session('index.html?mock#3', console.log, shell),
  session('index.html#5', hold(0), coalBill),
  session('index.html#6', hold(1), coldVessel),
  session('index.html#1', hold(2), firstStroke),
]);
for (const line of held.flat()) console.log(line);

console.log(failed ? `\n${failed} step(s) failed` : '\nall steps passed');
process.exit(failed ? 1 : 0);

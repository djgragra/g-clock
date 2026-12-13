#!/usr/bin/env node
// End-to-end check on the REAL app of (1) studio lights that follow a keyboard key (toggle, two keys, pulse) and the system
// shortcuts they register, and (2) the LED dial. Keys are sent over the DevTools protocol; "global" registration is checked
// through the key status the main process reports (a real press from another program cannot be simulated here). Linux as written.
//   node dev/e2e-keys.mjs [screenshot-folder]
import fs from 'node:fs';
import path from 'node:path';
import { launch, sleep } from './driver.mjs';

const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const app = await launch();
const { ev, send, errors } = app;
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`); if (!ok) failed++; };
const shot = async (name) => {
  if (!shots) return;
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.result.data, 'base64'));
};
const save = (patch) => ev(`GC.settingsUI.save(${JSON.stringify(patch)}).then(() => 1)`);
const on = () => ev(`JSON.stringify([...document.querySelectorAll('#lightsPanel .light')].map((e) => e.classList.contains('on')))`).then(JSON.parse);
const press = async (key, code, settle = 150) => {
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) });
  await sleep(settle);
};
// a key held down: the first press, a pause, the repeats of the auto-repeat, then the release
const held = async (key, code, ms) => {
  const base = { key, code, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(500);
  for (let t = 0; t < ms; t += 33) { await send('Input.dispatchKeyEvent', { type: 'keyDown', autoRepeat: true, ...base }); await sleep(33); }
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
};

try {
  await sleep(2500);
  check('page loaded, no errors', (await ev('typeof GC.lights === "object"')) && !errors.length, errors.join(' | '));

  // ---- lights that follow a key ----
  await save({ lights: { enabled: true, layout: 'beside', items: [
    { id: 'a', label: 'ON AIR', color: 'red', source: { type: 'key', accel: 'K', mode: 'toggle' } },
    { id: 'b', label: 'Mic', color: 'red', source: { type: 'key', accel: 'L', mode: 'two', offAccel: 'M' } },
    { id: 'c', label: 'Phone', color: 'green', source: { type: 'key', accel: 'N', mode: 'pulse', seconds: 2 } },
    { id: 'd', label: 'Global', color: 'amber', source: { type: 'key', accel: 'F13', mode: 'toggle' } },
    { id: 'e', label: 'Global 2', color: 'amber', source: { type: 'key', accel: 'Ctrl+Alt+F14', mode: 'two', offAccel: 'F15' } }
  ] } });
  await sleep(500);
  let s = await on();
  check('five lights, all off at the start', s.length === 5 && s.every((x) => !x), JSON.stringify(s));
  await press('k', 'KeyK', 800);
  check('toggle: a key press switches the light on', (await on())[0] === true);
  await press('k', 'KeyK', 800);
  check('toggle: the next press switches it off', (await on())[0] === false);
  await held('k', 'KeyK', 1500); // held down: the repeats must not flicker it
  await sleep(300);
  check('toggle: a key held down for two seconds switches it once (no flicker)', (await on())[0] === true);
  await sleep(800);
  await press('k', 'KeyK', 800);
  check('toggle: and the next press switches it off again', (await on())[0] === false);
  await press('l', 'KeyL');
  await press('l', 'KeyL');
  check('two keys: the first switches on (and stays on)', (await on())[1] === true);
  await press('m', 'KeyM');
  check('two keys: the other one switches off', (await on())[1] === false);
  await press('n', 'KeyN');
  check('pulse: on right after the press', (await on())[2] === true);
  await sleep(2400);
  check('pulse: goes out by itself after the seconds', (await on())[2] === false);

  // "on while held down": a light that follows a key held down, and a brief tap
  await save({ lights: { items: [{ id: 'h', label: 'Mic', color: 'red', source: { type: 'key', accel: 'H', mode: 'hold' } }] } });
  await sleep(400);
  await press('h', 'KeyH', 200);
  check('while held: a brief tap switches the light on', (await on())[0] === true);
  await sleep(1500);
  check('while held: and it goes out after about a second', (await on())[0] === false);
  const hp = held('h', 'KeyH', 2500);
  await sleep(1800);
  check('while held: it stays on as long as the key is held down', (await on())[0] === true);
  await hp;
  await sleep(500);
  check('while held: and goes out just after the key is released', (await on())[0] === false);
  await save({ lights: { items: [
    { id: 'a', label: 'ON AIR', color: 'red', source: { type: 'key', accel: 'K', mode: 'toggle' } },
    { id: 'b', label: 'Mic', color: 'red', source: { type: 'key', accel: 'L', mode: 'two', offAccel: 'M' } },
    { id: 'c', label: 'Phone', color: 'green', source: { type: 'key', accel: 'N', mode: 'pulse', seconds: 2 } },
    { id: 'd', label: 'Global', color: 'amber', source: { type: 'key', accel: 'F13', mode: 'toggle' } },
    { id: 'e', label: 'Global 2', color: 'amber', source: { type: 'key', accel: 'Ctrl+Alt+F14', mode: 'two', offAccel: 'F15' } }
  ] } });
  await sleep(400);

  // the system registered the function keys (global shortcuts: they work with the window behind other programs)
  const st = await ev('JSON.stringify(GC.state.keyStatus)').then(JSON.parse);
  check('F13, Ctrl+Alt+F14 and F15 are registered with the system, K is not (a plain letter stays a window key)', st.global.F13 === true && st.global['Ctrl+Alt+F14'] === true && st.global.F15 === true && !st.global.K, JSON.stringify(st));
  // a key that is global is not handled twice by the window
  await press('F13', 'F13');
  check('a global key pressed in the window is left to the system (no double switching)', (await on())[3] === false);
  // ---- settings page for a key source ----
  await ev('GC.settingsUI.open && GC.settingsUI.open("lights")');
  await sleep(300);
  const hasKeyUi = await ev(`(() => { const o = [...document.querySelectorAll('select option')].map((x) => x.value); return o.includes('key'); })()`);
  check('Settings → Lights offers "A key of the keyboard"', hasKeyUi);
  await ev('GC.settingsUI.close && GC.settingsUI.close()');

  // ---- Paul's tests of 11 December: "one button on, another off" can be selected, an icon while off, text that fills the box ----
  await save({ lights: { enabled: true, layout: 'only', items: [
    { id: 'g', label: 'Mic', color: 'red', icon: 'mic', source: { type: 'gamepad', pad: '', button: 3 } },
    { id: 'k', label: 'Key', color: 'red', icon: 'mic', source: { type: 'key', accel: 'K', mode: 'toggle' } }
  ] } });
  await ev('GC.settingsUI.open("lights")');
  await sleep(400);
  const pick = (idx, value) => ev(`(() => { const sel = [...document.querySelectorAll('select')].filter((s) => [...s.options].some((o) => o.value === ${JSON.stringify(value)})); const el = sel[${idx}]; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change')); return 1; })()`);
  const moreState = () => ev(`JSON.stringify([...document.querySelectorAll('.light-card .light-more')].map((d) => d.open))`).then(JSON.parse);
  check('Settings → Lights: "More options" is closed at first, one for each light', JSON.stringify(await moreState()) === '[false,false]', JSON.stringify(await moreState()));
  await ev(`document.querySelector('.light-card').scrollIntoView(); 1`);
  await sleep(150);
  await shot('lights-settings-closed');
  await ev(`(() => { const d = document.querySelector('.light-card .light-more'); d.open = true; d.dispatchEvent(new Event('toggle')); return 1; })()`);
  await sleep(200);
  await ev(`document.querySelector('.light-card').scrollIntoView(); 1`);
  await sleep(150);
  await shot('lights-settings-open');
  await ev(`(() => { const sel = [...document.querySelectorAll('.light-card .light-more select')].find((x) => [...x.options].some((o) => o.value === 'huge')); sel.value = 'huge'; sel.dispatchEvent(new Event('change')); return 1; })()`);
  await sleep(500);
  check('"More options" stays open after a change, and the change is saved', JSON.stringify(await moreState()) === '[true,false]' && (await ev(`GC.state.settings.lights.items[0].scale`)) === 'huge', JSON.stringify(await moreState()));
  await pick(0, 'two');
  await sleep(400);
  const src = (id) => ev(`JSON.stringify(GC.state.settings.lights.items.find((i) => i.id === '${id}').source)`).then(JSON.parse);
  let sg = await src('g');
  check('gamepad: choosing "one button on, another off" sticks, with a second button already filled in', sg.mode === 'two' && Number.isInteger(sg.offButton) && sg.offButton !== sg.button, JSON.stringify(sg));
  await ev('GC.settingsUI.close()');
  await save({ lights: { items: [
    { id: 'big1', label: 'Mic Live', color: 'red', icon: 'mic', offIcon: 'none', scale: 'fill', width: 'full', size: 'double', source: { type: 'key', accel: 'K', mode: 'toggle' } },
    { id: 'big2', label: 'On Air', color: 'green', scale: 'fill', width: 'full', size: 'double', source: { type: 'key', accel: 'L', mode: 'toggle' } }
  ] } });
  await sleep(600);
  const geo = () => ev(`JSON.stringify([...document.querySelectorAll('#lightsPanel .light')].map((e) => ({ fs: parseFloat(e.style.fontSize), h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width, tw: e.querySelector('.lt-text').scrollWidth, cw: e.querySelector('.lt-text').clientWidth, icon: [...e.querySelectorAll('.lt-icon')].filter((i) => getComputedStyle(i).display !== 'none').length })))`).then(JSON.parse);
  let gq = await geo();
  check('fill the box: the text is much larger than the standard size and stays inside its box', gq.every((x) => x.fs > 60 && x.tw <= x.cw + 1), JSON.stringify(gq));
  check('icon while off: an icon while on and none while off, with the same text', gq[0].icon === 0 && gq[1].icon === 0, JSON.stringify(gq.map((x) => x.icon)));
  await press('k', 'KeyK');
  gq = await geo();
  check('icon while off: it appears when the light is on', gq[0].icon === 1, JSON.stringify(gq.map((x) => x.icon)));
  await shot('fill-only');
  // full screen on an HD display: the text must follow the box (it was limited to 300 px)
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  const hd = await geo();
  check('fill the box on a 1920x1080 screen: the text is larger than on the small window', hd.every((x) => x.fs > 280 && x.tw <= x.cw + 1), JSON.stringify(hd.map((x) => x.fs)));
  await shot('fill-hd');
  await send('Emulation.clearDeviceMetricsOverride');
  await sleep(500);
  await press('k', 'KeyK');
  await save({ lights: { enabled: false } });

  // ---- the LED dial ----
  // ---- Paul's mail of 13 December: a small window, lights below/beside the dial, big text must not run over the next rows ----
  const paulItems = [
    { id: 'w', label: 'Welcome to Studio 1...', color: 'green', scale: 'fill', width: 'full', source: { type: 'none' } },
    { id: 'm', label: 'Mic Live', icon: 'mic', color: 'red', scale: 'fill', size: 'double', width: 'full', source: { type: 'key', accel: 'K', mode: 'toggle' } },
    { id: 'p1', label: 'Phone Line 1', color: 'green', source: { type: 'key', accel: 'L', mode: 'toggle' } },
    { id: 'p2', label: 'Phone Line 2', color: 'green', source: { type: 'key', accel: 'M', mode: 'toggle' } }
  ];
  for (const layout of ['below', 'beside']) {
    await save({ dialStyle: 'led', lights: { enabled: true, layout, items: paulItems } });
    await send('Emulation.setDeviceMetricsOverride', { width: 780, height: 430, deviceScaleFactor: 1, mobile: false });
    await sleep(900);
    const bad = await ev(`JSON.stringify([...document.querySelectorAll('#lightsPanel .light.lt-s-fill')].map((e) => ({ h: e.getBoundingClientRect().height, t: e.querySelector('.lt-text').getBoundingClientRect().height })).filter((x) => x.h + 1 < x.t))`).then(JSON.parse);
    check('small window, lights ' + layout + ': a big-text tile is never lower than its text', bad.length === 0, JSON.stringify(bad));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await save({ lights: { enabled: false }, dialStyle: 'led', led: { ring: 'green', marks: 'red', digits: 'green', fill: 'up' } });
  await sleep(800);
  const dots = () => ev(`JSON.stringify([...document.querySelectorAll('#dial .led-dot')].map((c) => ({ o: parseFloat(c.style.opacity), f: c.style.fill, r: parseFloat(c.getAttribute('r')) })))`).then(JSON.parse);
  let d = await dots();
  check('LED dial: 60 LEDs, every fifth one bigger', d.length === 60 && d.filter((x) => x.r > 12).length === 12, `n=${d.length}`);
  const sec = Number(await ev(`new Date().getSeconds()`));
  const lit = d.filter((x) => x.o === 1).length;
  check('LED dial: the top LED is second 0, so one more LED than the seconds is lit (fills up)', Math.abs(lit - (sec + 1)) <= 1 && d[0].o === 1, `lit ${lit} sec ${sec}`);
  check('LED dial: the markers have their own colour', d[0].f !== d[1].f && d[5].f === d[0].f, JSON.stringify([d[0].f, d[1].f]));
  check('LED dial: hours:minutes in the middle, the seconds as a number', /^\d{1,2}:\d\d$/.test(await ev('document.querySelector("#dial .hm").textContent')) && /^\d\d$/.test(await ev('document.querySelector("#dial .led-sec").textContent')));
  await shot('led-up');
  await save({ led: { fill: 'down', ring: 'cyan', marks: 'amber', digits: 'white' } });
  await sleep(1300);
  d = await dots();
  const lit2 = d.filter((x) => x.o === 1).length;
  const sec2 = Number(await ev(`new Date().getSeconds()`));
  check('LED dial, "empties": the LEDs not yet gone are lit, colours changed', Math.abs(lit2 - (60 - sec2)) <= 2 && d[1].f !== 'rgb(43, 255, 106)' && d[0].f !== d[1].f, `lit ${lit2} sec ${sec2} ${d[1].f}`);
  await shot('led-down');
  await save({ dialStyle: 'studio' });
  await sleep(600);
  check('back to the studio dial: no LEDs, the 60-minute ring is there', (await ev('document.querySelectorAll("#dial .led-dot").length')) === 0 && (await ev('document.querySelectorAll("#dial .dial-seg").length')) > 50);
  check('no errors at all in the page', !errors.length, errors.join(' | '));
} catch (err) {
  console.log('FAIL', err.message);
  failed++;
} finally {
  app.close();
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);

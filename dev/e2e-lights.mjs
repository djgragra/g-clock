#!/usr/bin/env node
// End-to-end check of the studio lights on the REAL app: starts Electron (under Xvfb when there is no display), drives the
// window over the DevTools protocol, and checks that the lights are OFF by default, that they follow a simulated gamepad
// (navigator.getGamepads is replaced: a test run has no gamepad), simulated MIDI (requestMIDIAccess is replaced), an inverted
// contact, the test button, the three layouts, the settings page and "press a button to choose it". Linux only as written.
//   node dev/e2e-lights.mjs [screenshot-folder]     needs: npm ci, xvfb-run (or a display)
// It uses a throw-away profile folder, never the user's settings.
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
const lights = (patch) => ev(`GC.settingsUI.save({ lights: ${JSON.stringify(patch)} }).then(() => 1)`);
const tiles = () => ev(`JSON.stringify([...document.querySelectorAll('#lightsPanel .light')].map((e) => ({ cls: e.className, on: e.classList.contains('on'), msg: e.classList.contains('lt-note'), text: e.querySelector('.lt-now').textContent, shown: e.getBoundingClientRect().width > 0 })))`).then(JSON.parse);
const cls = () => ev('document.body.className');

// a stand-in game controller and MIDI input: a test run has neither
await sleep(2500);
await ev(`window.__pad = { id: 'Fake   pad  (test)', connected: true, buttons: Array.from({ length: 8 }, () => ({ pressed: false, value: 0 })) };
  navigator.getGamepads = () => [window.__pad];
  window.__midiInput = { name: 'Fake MIDI in', onmidimessage: null };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['a', window.__midiInput]]), onstatechange: null });
  window.__press = (n, down) => { window.__pad.buttons[n] = { pressed: down, value: down ? 1 : 0 }; };
  window.__midi = (bytes) => window.__midiInput.onmidimessage && window.__midiInput.onmidimessage({ data: new Uint8Array(bytes) });
  1`);

try {
  check('page loaded, no errors', (await ev('typeof GC.lights === "object" && typeof GC.lightsSettings === "object"')) && !errors.length, errors.join(' | '));
  check('the lights are off by default: nothing on screen, no body class', (await ev('GC.state.settings.lights.enabled === false && document.getElementById("lightsPanel").hidden')) && !/lights-/.test(await cls()), await cls());

  await lights({
    enabled: true,
    layout: 'beside',
    items: [
      { id: 'onair', label: 'ON AIR', offLabel: 'Welcome to Studio 1', icon: 'dot', color: 'red', source: { type: 'gamepad', pad: '', button: 0 } },
      { id: 'mic', label: 'Mic Live', icon: 'mic', color: 'red', offColor: 'green', source: { type: 'gamepad', pad: 'Fake pad (test)', button: 1 } },
      { id: 'line1', label: 'Line 1', icon: 'phone', color: 'green', source: { type: 'midi', binding: { type: 'note', channel: 0, number: 60 } } },
      { id: 'door', label: 'Door bell', icon: 'bell', color: 'amber', invert: true, source: { type: 'gamepad', pad: '', button: 2 } },
      { id: 'fixed', label: 'Studio 2', color: 'blue', source: { type: 'none' } }
    ]
  });
  await sleep(500);
  let t = await tiles();
  check('beside the dial: five tiles drawn, in a body with lights-beside', t.length === 5 && /lights-beside/.test(await cls()) && t.every((x) => x.shown), JSON.stringify(t));
  check('all off at the start; the on-air light shows its off text', !t[0].on && t[0].text === 'Welcome to Studio 1' && t[0].msg && t[1].text === 'Mic Live' && !t[1].on, JSON.stringify(t));
  check('colour while off: Mic Live is green (its own off colour), the other lights keep their colour', /lt-green/.test(t[1].cls) && /lt-red/.test(t[0].cls) && /lt-green/.test(t[2].cls), JSON.stringify(t.map((x) => x.cls)));
  check('the headlines and weather step aside (beside the dial)', await ev('getComputedStyle(document.querySelector(".col-news")).display === "none" && getComputedStyle(document.querySelector(".col-info")).display === "none"'));
  check('an inverted contact is on while it is not pressed', t[3].on === true, JSON.stringify(t[3]));

  await ev('__press(0, true)');
  await sleep(250);
  t = await tiles();
  check('gamepad button 1 down: ON AIR on and shows its own text', t[0].on && t[0].text === 'ON AIR' && !t[0].msg && !t[1].on, JSON.stringify(t[0]));
  await shot('lights-beside');
  await ev('__press(0, false); __press(1, true); __press(2, true)');
  await sleep(250);
  t = await tiles();
  check('button released: back to the off text; Mic Live follows its own button; the inverted contact goes off when pressed', !t[0].on && t[0].text === 'Welcome to Studio 1' && t[1].on && !t[3].on, JSON.stringify(t));

  check('colour while on: Mic Live is red', /lt-red/.test(t[1].cls) && !/lt-green/.test(t[1].cls), t[1].cls);
  await ev('__midi([0x90, 60, 100])');
  await sleep(150);
  check('MIDI note on switches Line 1 on', (await tiles())[2].on);
  await ev('__midi([0x90, 61, 100])');
  await sleep(100);
  check('another note does nothing', (await tiles())[2].on);
  await ev('__midi([0x80, 60, 0])');
  await sleep(150);
  check('MIDI note off switches Line 1 off', !(await tiles())[2].on);
  await ev('__midi([0x90, 60, 0])');
  check('note on with velocity 0 stays off', !(await tiles())[2].on);

  await ev('GC.lights.test("line1")');
  await sleep(150);
  check('the Test button shows a light on for a moment, then lets go', (await tiles())[2].on);
  await sleep(2800);
  check('…and it returns to off by itself', !(await tiles())[2].on);

  // layouts
  await lights({ layout: 'below' });
  await sleep(400);
  check('below the dial: the panel sits in the clock column and the news column stays', (await ev('document.getElementById("lightsPanel").parentElement.classList.contains("col-clock") && getComputedStyle(document.querySelector(".col-news")).display !== "none"')) && /lights-below/.test(await cls()));
  await shot('lights-below');
  await lights({ layout: 'only' });
  await sleep(400);
  check('lights only: no dial, the lights fill the window', (await ev('getComputedStyle(document.querySelector(".col-clock")).display === "none"')) && (await ev('document.getElementById("lightsPanel").getBoundingClientRect().width > innerWidth * 0.9')));
  await shot('lights-only');
  await lights({ layout: 'beside' });
  await sleep(300);

  // switched off again: gone
  await lights({ enabled: false });
  await sleep(300);
  check('switched off: no panel, no body class', (await ev('document.getElementById("lightsPanel").hidden')) && !/lights-/.test(await cls()));
  await lights({ enabled: true });
  await sleep(300);

  // settings page
  await ev('GC.settingsUI.open("lights")');
  await sleep(500);
  check('Settings → Lights is there with a card for each light', (await ev('document.querySelectorAll(".light-card").length')) === 5 && (await ev('document.getElementById("settingsContent").textContent.includes("Gamepads found")')));
  await shot('lights-settings');
  await ev('document.getElementById("settingsContent").scrollTop = 560');
  await sleep(200);
  await shot('lights-settings-card');
  await ev('document.getElementById("settingsContent").scrollTop = 0');
  await ev('__press(1, true)');
  await sleep(300);
  check('Settings shows the state of each light live (the page covers the lights), also for a pad saved with its spaces collapsed', (await ev('[...document.querySelectorAll(".light-card .lt-live")].map((e) => e.classList.contains("on")).join()')) === 'false,true,false,false,false', await ev('[...document.querySelectorAll(".light-card .lt-live")].map((e) => e.className).join()'));
  await ev('__press(1, false)');
  // typing the button number instead of pressing Choose (counted from 1 on screen)
  await ev(`(() => { const n = document.querySelectorAll('.light-card')[0].querySelector('input[type=number]'); n.value = '8'; n.dispatchEvent(new Event('change')); })()`);
  await sleep(500);
  check('the button number can be typed: light 1 now follows button 8', (await ev('JSON.stringify(GC.state.settings.lights.items[0].source)')).includes('"button":7'), await ev('JSON.stringify(GC.state.settings.lights.items[0].source)'));

  // a new light: picking "A gamepad button" stays selected, listens to nothing yet, and the button number can be typed straight away
  await ev(`[...document.querySelectorAll('.light-card + div button, .settings-content button')].find((b) => b.textContent === 'Add a light').click()`);
  await sleep(500);
  const lastCard = `[...document.querySelectorAll('.light-card')].pop()`;
  await ev(`(() => { const card = ${lastCard}; const sel = [...card.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'gamepad')); sel.value = 'gamepad'; sel.dispatchEvent(new Event('change')); return 1; })()`);
  await sleep(500);
  check('a new light: "A gamepad button" stays selected, it is not listening, and the Choose button and the number box are there', (await ev(`[...${lastCard}.querySelectorAll('select')].some((x) => x.value === 'gamepad')`)) && !(await ev('GC.lights.isLearning()')) && (await ev(`!!${lastCard}.querySelector('input[type=number]') && [...${lastCard}.querySelectorAll('button')].some((b) => b.textContent === 'Choose')`)));
  await ev(`(() => { const n = ${lastCard}.querySelector('input[type=number]'); n.value = '6'; n.dispatchEvent(new Event('change')); })()`);
  await sleep(500);
  check('…typing the number is enough: button 6 is saved as its source', (await ev('JSON.stringify(GC.state.settings.lights.items.at(-1).source)')).includes('"button":5'), await ev('JSON.stringify(GC.state.settings.lights.items.at(-1).source)'));
  await ev(`[...${lastCard}.querySelectorAll('button')].find((b) => b.textContent === 'Choose').click()`);
  await sleep(300);
  await ev('__press(7, true)');
  await sleep(400);
  check('…and Choose + a button press still works', (await ev('JSON.stringify(GC.state.settings.lights.items.at(-1).source)')).includes('"button":7'), await ev('JSON.stringify(GC.state.settings.lights.items.at(-1).source)'));
  await ev('__press(7, false)');
  check('texts are shown as they are typed (no forced capitals), on and off', await ev(`[...document.querySelectorAll('#lightsPanel .light')].every((e) => getComputedStyle(e).textTransform === 'none')`));

  // "press a button to choose it"
  await ev('__press(0, false); __press(1, false); __press(2, false); __press(5, false)');
  await ev(`GC.lights.learnPad((r) => { window.__learned = r; }); 1`);
  await sleep(250);
  check('learning: nothing chosen while no button goes down', (await ev('window.__learned === undefined')) && (await ev('GC.lights.isLearning()')) === 'pad');
  await ev('__press(5, true)');
  await sleep(250);
  check('learning: the button that goes down is the one chosen (counted from 0 inside, 1 on screen)', await ev('window.__learned && window.__learned.button === 5 && window.__learned.pad === "Fake   pad  (test)"'), await ev('JSON.stringify(window.__learned)'));
  check('learning ends by itself once a button was chosen', (await ev('GC.lights.isLearning()')) === '');
  await ev('GC.settingsUI.close()');

  // an imported file with lights is checked like everything else
  const kept = await ev(`GC.settingsUI.save({ lights: { items: [{ label: 'x'.repeat(100), color: 'neon', icon: 'rocket', source: { type: 'gamepad', button: 999 } }] } }).then((p) => JSON.stringify(GC.state.settings.lights.items[0]))`);
  const it = JSON.parse(kept);
  check('a bad light is cleaned by the main process', it.label.length === 48 && it.color === 'red' && it.icon === 'none' && it.source.type === 'none', kept);
  // ---- layout: many lights, odd window sizes, steady tiles (Paul's second round) ----
  const size = async (w, h) => { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(500); };
  const nine = ['ON AIR', 'Mic Live', 'Phone Line 1', 'Phone Line 2', 'Doorbell', 'hello', 'xxxx', 'yyyy', 'zzzz'].map((label, i) => ({ id: `n${i}`, label, offLabel: i === 0 ? 'Welcome to Studio 1 (it is safe to talk!)' : '', icon: i === 5 ? 'none' : ['dot', 'mic', 'phone', 'phone', 'bell', 'none', 'dot', 'dot', 'dot'][i], color: i === 5 ? 'blue' : 'red', source: { type: 'gamepad', pad: '', button: i } }));
  await ev('__press(0, false); __press(1, false); __press(2, false); __press(3, false)');
  const fits = () => ev(`(() => { const p = document.getElementById('lightsPanel'); const r = p.getBoundingClientRect(); const px = parseFloat(p.style.fontSize); return JSON.stringify({ fits: p.scrollHeight <= p.clientHeight + 1, min: px <= 11.01, h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, px: Math.round(px) }); })()`).then(JSON.parse);
  const rects = () => ev(`JSON.stringify([...document.querySelectorAll('#lightsPanel .light')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), Math.round(r.width)]; }))`);
  for (const layout of ['beside', 'below', 'only']) {
    await lights({ enabled: true, layout, items: nine });
    for (const [w, h] of [[1280, 720], [820, 800], [1000, 520], [800, 480]]) {
      await size(w, h);
      const f = await fits();
      check(`${layout} ${w}x${h}, nine lights: all fit (text shrinks, nothing cropped)`, f.fits || f.min, JSON.stringify(f));
      if (layout === 'beside' && h === 800) {
        const tall = await ev(`JSON.stringify({ rows: getComputedStyle(document.getElementById('stage')).gridTemplateRows.split(' ').length, dial: document.getElementById('dial').getBoundingClientRect().bottom, panelTop: document.getElementById('lightsPanel').getBoundingClientRect().top, stageBottom: document.getElementById('stage').getBoundingClientRect().bottom, panelBottom: document.getElementById('lightsPanel').getBoundingClientRect().bottom })`).then(JSON.parse);
        check('beside, tall window: the lights go under the dial and use the room (no empty half)', tall.rows === 2 && tall.panelTop >= tall.dial - 2 && tall.panelBottom >= tall.stageBottom - 2, JSON.stringify(tall));
      }
    }
    await size(1280, 720);
    const before = await rects();
    await ev('__press(0, true); __press(1, true)');
    await sleep(300);
    check(`${layout}: switching lights on and off moves nothing and changes no size`, (await rects()) === before, `${before} -> ${await rects()}`);
    await ev('__press(0, false); __press(1, false)');
    await sleep(200);
  }
  await lights({ enabled: true, layout: 'beside', items: nine.slice(0, 3) });
  await size(1000, 700);
  await ev(`GC.settingsUI.save({ airMode: 'rec' }).then(() => 1)`);
  await size(820, 800);
  check('REC on a tall window: the timer area takes the whole height (one row)', (await ev(`getComputedStyle(document.getElementById('stage')).gridTemplateRows.split(' ').length`)) === 1);
  await ev(`GC.settingsUI.save({ airMode: 'onair' }).then(() => 1)`);
  await size(800, 480);
  check('a narrow window keeps the settings and full-screen buttons in view', await ev(`(() => { const a = document.getElementById('btnSettings').getBoundingClientRect(); const b = document.getElementById('btnFullscreen').getBoundingClientRect(); return a.left >= 0 && b.right <= innerWidth + 0.5 && a.width > 0 && b.width > 0; })()`));
  check('the ON AIR box on the dial is shown by default', await ev(`getComputedStyle(document.getElementById('clockBadge')).display !== 'none'`));
  await ev(`GC.settingsUI.save({ airBadge: false }).then(() => 1)`);
  check('…and can be switched off in Settings → General', (await ev(`getComputedStyle(document.getElementById('clockBadge')).display`)) === 'none' && (await ev('GC.state.settings.airBadge')) === false);
  await ev(`GC.settingsUI.save({ airBadge: true }).then(() => 1)`);
  await send('Emulation.clearDeviceMetricsOverride');

  // ---- size, outline, fixed text, flashing, hold, order, line of its own (Paul's wish list) ----
  await size(1280, 720);
  await lights({ enabled: true, layout: 'beside', items: [
    { id: 'w', label: 'Studio', offLabel: '', width: 'full', box: false, color: 'green', source: { type: 'none' } },
    { id: 'm', label: 'Mic Live', icon: 'mic', color: 'red', size: 'double', source: { type: 'gamepad', pad: '', button: 1 } },
    { id: 'p', label: 'Phone 1', icon: 'phone', color: 'green', flash: 'fast', source: { type: 'gamepad', pad: '', button: 2 } },
    { id: 'd', label: 'Door', icon: 'bell', color: 'amber', hold: 2, source: { type: 'gamepad', pad: '', button: 3 } },
    { id: 'b', label: '', box: false, source: { type: 'none' } },
    { id: 'n', label: 'Phone 2', icon: 'phone', color: 'green', box: false, source: { type: 'gamepad', pad: '', button: 4 } }
  ] });
  await sleep(500);
  const geo = () => ev(`JSON.stringify([...document.querySelectorAll('#lightsPanel .light')].map((e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return { h: Math.round(r.height), w: Math.round(r.width), x: Math.round(r.left), cls: e.className, border: c.borderTopColor, op: c.opacity }; }))`).then(JSON.parse);
  let g = await geo();
  const panelW = await ev(`Math.round(document.getElementById('lightsPanel').getBoundingClientRect().width)`);
  check('a light with width "full" is on a line of its own, across the whole panel', g[0].w > panelW * 0.85 && g[1].x !== g[0].x + 0 || g[0].w > panelW * 0.85, JSON.stringify(g[0]));
  check('a light of double height is about twice as tall as the smallest light', g[1].h > Math.min(...g.map((x) => x.h).filter((v) => v > 20)) * 1.7, JSON.stringify(g.map((x) => x.h)));
  check('a fixed text is at full brightness, not dimmed', g[0].op === '1', g[0].op);
  check('outline off: no visible border while off; outline on: a border', /0, 0, 0, 0\)|transparent/.test(g[5].border) && !/0, 0, 0, 0\)/.test(g[2].border), `${g[5].border} / ${g[2].border}`);
  check('an empty light without outline is an invisible space (nothing visible, but it keeps its place)', g[4].h > 20 && g[4].op !== '0' && /lt-off|off/.test(g[4].cls), JSON.stringify(g[4]));
  await ev('__press(2, true)');
  await sleep(250);
  check('flashing: a light set to flash while on carries the flashing class', (await geo())[2].cls.includes('lt-flash-fast'));
  await ev('__press(2, false); __press(3, true)');
  await sleep(250);
  await ev('__press(3, false)');
  await sleep(500);
  check('hold time: the door light is still on 0.5 s after a brief press', (await geo())[3].cls.includes(' on'), (await geo())[3].cls);
  await sleep(2200);
  check('…and is off once the hold time (2 s) has passed', !(await geo())[3].cls.includes(' on'), (await geo())[3].cls);
  // order: the second light moves up (Settings → Lights, "Move up"), and the first one cannot go further up
  await ev('GC.settingsUI.open("lights")');
  await sleep(500);
  check('Settings → Lights: the first light has no "Move up", each card has the new options', (await ev(`(() => { const c = document.querySelectorAll('.light-card'); const up = (i) => [...c[i].querySelectorAll('button')].find((b) => b.textContent.includes('Move up')); return up(0).disabled && !up(1).disabled && [...c[1].querySelectorAll('.field-label')].some((l) => l.textContent === 'Size'); })()`)));
  await ev(`[...document.querySelectorAll('.light-card')[1].querySelectorAll('button')].find((b) => b.textContent.includes('Move up')).click()`);
  await sleep(500);
  check('Move up: Mic Live is now the first light', (await ev('GC.state.settings.lights.items.map((x) => x.id).join()')) === 'm,w,p,d,b,n', await ev('GC.state.settings.lights.items.map((x) => x.id).join()'));
  await ev('GC.settingsUI.close && GC.settingsUI.close()').catch(() => 0);
  // ---- latching lights, details, text size and font ----
  await ev('document.getElementById("settingsContent") && GC.settingsUI.isOpen() && GC.settingsUI.close && GC.settingsUI.close()').catch(() => 0);
  await lights({ enabled: true, layout: 'below', items: [
    { id: 't', label: 'Toggle', color: 'green', source: { type: 'gamepad', pad: '', button: 0, mode: 'toggle' } },
    { id: 'u', label: 'Two', color: 'red', source: { type: 'gamepad', pad: '', button: 1, mode: 'two', offButton: 2 } },
    { id: 'i', label: 'studio@example.org', icon: 'mail', scale: 'small', font: 'mono', source: { type: 'none' } },
    { id: 'j', label: '01234 567890', icon: 'phone', scale: 'huge', font: 'text', source: { type: 'none' } }
  ] });
  await sleep(500);
  const st = () => ev(`JSON.stringify([...document.querySelectorAll('#lightsPanel .light')].map((e) => ({ on: e.classList.contains('on'), cls: e.className, fs: parseFloat(getComputedStyle(e).fontSize), ff: getComputedStyle(e).fontFamily, icon: !!e.querySelector('.lt-icon') })))`).then(JSON.parse);
  const tap = async (n) => { await ev(`__press(${n}, true)`); await sleep(200); await ev(`__press(${n}, false)`); await sleep(200); };
  let q = await st();
  check('latching lights start off', !q[0].on && !q[1].on);
  await tap(0);
  check('toggle: a brief press switches the light on and it stays on', (await st())[0].on);
  await tap(0);
  check('toggle: the next press switches it off', !(await st())[0].on);
  await tap(1);
  check('two buttons: the first switches on and stays on', (await st())[1].on);
  await tap(1);
  check('two buttons: pressing the first again changes nothing', (await st())[1].on);
  await tap(2);
  check('two buttons: the other one switches off', !(await st())[1].on);
  q = await st();
  check('a detail: small mono text with an envelope, and a very large plain one, are different sizes and fonts', q[2].fs < q[3].fs * 0.6 && q[2].icon && /lt-f-mono/.test(q[2].cls) && /lt-f-text/.test(q[3].cls) && q[2].ff !== q[3].ff, JSON.stringify(q.slice(2)));
  check('a fixed detail is shown in full (not cut at 24 characters)', (await ev(`[...document.querySelectorAll('#lightsPanel .lt-now')].some((e) => e.textContent === 'studio@example.org')`)));

  check('no errors at all in the page', !errors.length, errors.join(' | '));
} catch (err) {
  console.log('FAIL', err.message);
  failed++;
} finally {
  app.close();
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults, sanitizeSettings, parseImport, buildExport } from '../src/schema.js';
import {
  defaultsLights, sanitizeLights, normalizeSource, padButtonDown, snapshotPads, newlyPressed, midiState, lightOn, lightText, describePad, samePadId, latchStep, LIGHT_LIMITS, COLORS
} from '../src/lights.js';

const pads = [
  { id: 'Pad A (fictitious)', buttons: [false, true, false] },
  { id: 'Pad B (fictitious)', buttons: [true, false, false] }
];

test('the lights are off by default and the defaults survive their own validation', () => {
  const d = defaultsLights();
  assert.equal(d.enabled, false);
  assert.deepEqual(d.items, []);
  assert.deepEqual(sanitizeLights(d, d), d);
  assert.deepEqual(defaults().lights, d);
  const s = defaults();
  assert.deepEqual(sanitizeSettings(s, s), s);
});

test('a light is cleaned: text, icon, colour and source are checked', () => {
  const out = sanitizeLights({
    enabled: true,
    layout: 'sideways',
    dimPercent: 500,
    items: [
      { id: 'a', label: '  ON\u0000 AIR  ', offLabel: 'x'.repeat(200), icon: 'rocket', color: 'neon', source: { type: 'gamepad', pad: 'P', button: 3 } },
      'junk',
      null,
      { id: 'a', label: 'dup', source: { type: 'gamepad', button: 99 } }
    ]
  });
  assert.equal(out.enabled, true);
  assert.equal(out.layout, 'beside');
  assert.equal(out.dimPercent, LIGHT_LIMITS.dimPercent[1]);
  assert.equal(out.items.length, 2);
  assert.equal(out.items[0].label, 'ON AIR');
  assert.equal(out.items[0].offLabel.length, LIGHT_LIMITS.offLabel);
  assert.equal(out.items[0].icon, 'none');
  assert.equal(out.items[0].color, 'red');
  assert.deepEqual(out.items[0].source, { type: 'gamepad', pad: 'P', button: 3 });
  assert.notEqual(out.items[1].id, 'a'); // ids stay unique
  assert.deepEqual(out.items[1].source, { type: 'none' }); // a button number out of range is not a source
});

test('at most 12 lights', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ label: `L${i}` }));
  assert.equal(sanitizeLights({ items }).items.length, LIGHT_LIMITS.items);
});

test('sources: gamepad, MIDI (notes and controllers only), the MicTime level, or nothing', () => {
  assert.deepEqual(normalizeSource({ type: 'mic' }), { type: 'mic' });
  assert.deepEqual(normalizeSource({ type: 'bogus' }), { type: 'none' });
  assert.deepEqual(normalizeSource({ type: 'midi', binding: { type: 'note', channel: 1, number: 60 } }), { type: 'midi', binding: { type: 'note', channel: 1, number: 60 } });
  assert.deepEqual(normalizeSource({ type: 'midi', binding: { type: 'pc', channel: 1, number: 3 } }), { type: 'none' }); // a program change has no "off"
  assert.deepEqual(normalizeSource({ type: 'midi', binding: { type: 'note', channel: 1, number: 200 } }), { type: 'none' });
  assert.deepEqual(normalizeSource({ type: 'gamepad', button: -1 }), { type: 'none' });
  assert.deepEqual(normalizeSource({ type: 'gamepad', button: 0 }), { type: 'gamepad', pad: '', button: 0 });
});

test('gamepad: a button is read on any pad, or only on the pad that was chosen', () => {
  assert.equal(padButtonDown(pads, { type: 'gamepad', pad: '', button: 1 }), true);
  assert.equal(padButtonDown(pads, { type: 'gamepad', pad: '', button: 0 }), true);
  assert.equal(padButtonDown(pads, { type: 'gamepad', pad: 'Pad A (fictitious)', button: 0 }), false);
  assert.equal(padButtonDown(pads, { type: 'gamepad', pad: 'Pad B (fictitious)', button: 0 }), true);
  assert.equal(padButtonDown(pads, { type: 'gamepad', pad: '', button: 2 }), false);
  assert.equal(padButtonDown([], { type: 'gamepad', pad: '', button: 0 }), false);
  assert.equal(padButtonDown(pads, { type: 'mic' }), false);
});

test('gamepad snapshots keep only ids and pressed buttons, and skip disconnected pads', () => {
  const snap = snapshotPads([
    null,
    { id: 'Fake pad', connected: true, buttons: [{ pressed: true, value: 1 }, { pressed: false, value: 0 }, { pressed: false, value: 0.9 }] },
    { id: 'Gone', connected: false, buttons: [{ pressed: true }] }
  ]);
  assert.deepEqual(snap, [{ id: 'Fake pad', buttons: [true, false, true] }]);
  assert.deepEqual(snapshotPads(null), []);
});

test('"press a button to choose it" finds a button that went down, not one that was already down', () => {
  const before = [{ id: 'P', buttons: [true, false, false] }];
  assert.equal(newlyPressed(before, before), null);
  assert.deepEqual(newlyPressed(before, [{ id: 'P', buttons: [true, false, true] }]), { pad: 'P', button: 2 });
  assert.deepEqual(newlyPressed([], [{ id: 'Q', buttons: [false, true] }]), { pad: 'Q', button: 1 });
  assert.equal(newlyPressed(null, null), null);
});

test('MIDI: a note on switches the light on, a note off or velocity 0 switches it off, other messages do nothing', () => {
  const item = { source: { type: 'midi', binding: { type: 'note', channel: 0, number: 60 } } };
  assert.equal(midiState(item, { type: 'note', channel: 3, number: 60, value: 100, on: true }), true);
  assert.equal(midiState(item, { type: 'note', channel: 3, number: 60, value: 0, on: false }), false);
  assert.equal(midiState(item, { type: 'note', channel: 3, number: 61, value: 100, on: true }), null);
  assert.equal(midiState(item, { type: 'cc', channel: 3, number: 60, value: 100, on: true }), null);
  const ch = { source: { type: 'midi', binding: { type: 'cc', channel: 2, number: 7 } } };
  assert.equal(midiState(ch, { type: 'cc', channel: 1, number: 7, value: 99, on: true }), null);
  assert.equal(midiState(ch, { type: 'cc', channel: 2, number: 7, value: 99, on: true }), true);
  assert.equal(midiState({ source: { type: 'mic' } }, { type: 'note', channel: 1, number: 60, value: 1, on: true }), null);
});

test('an inverted contact turns the state round; the text follows the state', () => {
  assert.equal(lightOn({ invert: false }, true), true);
  assert.equal(lightOn({ invert: true }, true), false);
  assert.equal(lightOn({ invert: true }, false), true);
  const it = { label: 'ON AIR', offLabel: 'Welcome to Studio 1' };
  assert.equal(lightText(it, true), 'ON AIR');
  assert.equal(lightText(it, false), 'Welcome to Studio 1');
  assert.equal(lightText({ label: 'MIC LIVE', offLabel: '' }, false), 'MIC LIVE');
});

test('lights go through export and import with the other settings', () => {
  const s = sanitizeSettings({ lights: { enabled: true, layout: 'only', items: [{ id: 'x', label: 'MIC LIVE', icon: 'mic', color: 'red', source: { type: 'mic' } }] } });
  const back = parseImport(JSON.parse(JSON.stringify(buildExport(s))));
  assert.deepEqual(back.lights, s.lights);
  assert.equal(back.lights.layout, 'only');
});

test('describePad names the button as people count them (from 1)', () => {
  assert.equal(describePad({ type: 'gamepad', pad: '', button: 0 }, 'any'), 'any · 1');
  assert.equal(describePad({ type: 'gamepad', pad: 'Fake pad', button: 4 }), 'Fake pad · 5');
});

test('a gamepad whose name has double spaces (as Windows reports some) still drives its light after the setting was saved', () => {
  // the Windows product string keeps its spacing; a saved setting has it collapsed. They must still be the same pad.
  const raw = [{ id: 'Generic   USB  Joystick   (Vendor: 0079 Product: 0006)', connected: true, buttons: [{ pressed: true, value: 1 }, { pressed: false, value: 0 }] }];
  const live = snapshotPads(raw);
  const saved = sanitizeLights({ items: [{ label: 'X', source: { type: 'gamepad', pad: live[0].id, button: 0 } }] }).items[0].source;
  assert.equal(padButtonDown(live, saved), true);
  assert.equal(padButtonDown(live, { ...saved, button: 1 }), false);
  assert.equal(padButtonDown(live, { ...saved, pad: 'Another pad' }), false);
  assert.equal(samePadId('A  B ', ' A B'), true);
});

test('nine colours, and an optional colour for the off state', () => {
  const it = sanitizeLights({ items: [
    { label: 'A', color: 'orange', offColor: 'green' },
    { label: 'B', color: 'pink' },
    { label: 'C', color: 'purple', offColor: 'neon' },
    { label: 'D', color: 'cyan', offColor: 'white' }
  ] }).items;
  assert.deepEqual(it.map((x) => x.color), ['orange', 'pink', 'purple', 'cyan']);
  assert.deepEqual(it.map((x) => x.offColor), ['green', '', '', 'white']); // '' = the same colour, dimmed
  assert.equal(COLORS.length, 9);
});

test('size, outline, hold and flash: defaults, limits, and what an older saved light keeps', () => {
  const r = sanitizeLights({ items: [
    { id: 'a', label: 'A', source: { type: 'none' } },
    { id: 'b', label: 'B', offLabel: 'Welcome', source: { type: 'none' } },
    { id: 'c', label: 'C', box: false, size: 'double', hold: 99, flash: 'fast', source: { type: 'none' } },
    { id: 'd', label: 'D', box: 'yes', size: 'huge', width: 'full', hold: -3, flash: 'wild', source: { type: 'none' } }
  ] }).items;
  assert.deepEqual(r.map((x) => x.size), ['normal', 'normal', 'double', 'normal']);
  assert.deepEqual(r.map((x) => x.box), [true, false, false, true], 'an older light has an outline unless it had a text for off');
  assert.deepEqual(r.map((x) => x.width), ['normal', 'normal', 'normal', 'full']);
  assert.deepEqual(r.map((x) => x.hold), [0, 0, 30, 0]);
  assert.deepEqual(r.map((x) => x.flash), ['none', 'none', 'fast', 'none']);
});

test('latching lights: toggle, two buttons, and what a bad second button becomes', () => {
  const pad = (...down) => [{ id: 'p', buttons: Array.from({ length: 8 }, (_, i) => down.includes(i)) }];
  const toggle = { type: 'gamepad', pad: '', button: 1, mode: 'toggle' };
  let on = false;
  on = latchStep(on, toggle, pad(), pad(1)); assert.equal(on, true, 'a press switches on');
  on = latchStep(on, toggle, pad(1), pad(1)); assert.equal(on, true, 'holding changes nothing');
  on = latchStep(on, toggle, pad(1), pad()); assert.equal(on, true, 'letting go changes nothing');
  on = latchStep(on, toggle, pad(), pad(1)); assert.equal(on, false, 'the next press switches off');
  const two = { type: 'gamepad', pad: '', button: 2, mode: 'two', offButton: 3 };
  assert.equal(latchStep(false, two, pad(), pad(2)), true);
  assert.equal(latchStep(true, two, pad(), pad(3)), false);
  assert.equal(latchStep(true, two, pad(), pad(2)), true);
  assert.equal(latchStep(true, { type: 'gamepad', pad: '', button: 2 }, pad(), pad(2)), true, 'a plain light is not latched here');
  assert.deepEqual(sanitizeLights({ items: [{ id: 'a', source: { type: 'gamepad', button: 2, mode: 'two' } }] }).items[0].source, { type: 'gamepad', pad: '', button: 2, mode: 'toggle' }, 'two without a second button is a toggle');
  assert.deepEqual(sanitizeLights({ items: [{ id: 'a', source: { type: 'gamepad', button: 2, mode: 'two', offButton: 2 } }] }).items[0].source.mode, 'toggle');
  assert.deepEqual(sanitizeLights({ items: [{ id: 'a', source: { type: 'gamepad', button: 2, mode: 'two', offButton: 5 } }] }).items[0].source, { type: 'gamepad', pad: '', button: 2, mode: 'two', offButton: 5 });
  assert.deepEqual(sanitizeLights({ items: [{ id: 'a', scale: 'huge', font: 'mono', source: { type: 'none' } }, { id: 'b', scale: 'x', font: 'comic', source: { type: 'none' } }] }).items.map((x) => [x.scale, x.font]), [['huge', 'mono'], ['normal', 'display']]);
});

// ---- lights that follow a key ----
import { keyStep as _keyStep, keyOn as _keyOn, lightKeys as _lightKeys, normalizeSource as _norm, sanitizeLights as _san, KEY_MODES as _KM } from '../src/lights.js';

test('key source: normalised, with the mode and what it needs', () => {
  assert.deepEqual(_norm({ type: 'key', accel: 'f13' }), { type: 'key', accel: 'F13', mode: 'toggle' });
  assert.deepEqual(_norm({ type: 'key', accel: 'F13', mode: 'two', offAccel: 'f14' }), { type: 'key', accel: 'F13', mode: 'two', offAccel: 'F14' });
  // two keys without a different second key is a toggle
  assert.equal(_norm({ type: 'key', accel: 'F13', mode: 'two' }).mode, 'toggle');
  assert.equal(_norm({ type: 'key', accel: 'F13', mode: 'two', offAccel: 'F13' }).mode, 'toggle');
  assert.deepEqual(_norm({ type: 'key', accel: 'F15', mode: 'pulse', seconds: 99 }), { type: 'key', accel: 'F15', mode: 'pulse', seconds: 30 });
  assert.equal(_norm({ type: 'key', accel: 'F15', mode: 'pulse' }).seconds, 5);
  assert.equal(_norm({ type: 'key', accel: 'F15', mode: 'hold' }).mode, 'hold');
  assert.equal(_norm({ type: 'key', accel: 'F15', mode: 'nonsense' }).mode, 'toggle');
  assert.deepEqual(_norm({ type: 'key', accel: 'nonsense' }), { type: 'none' });
  assert.deepEqual(_norm({ type: 'key' }), { type: 'none' });
  assert.deepEqual(_KM, ['toggle', 'two', 'pulse', 'hold']);
});

test('keyStep: toggle, two keys and pulse', () => {
  const tg = _norm({ type: 'key', accel: 'F13' });
  let s = _keyStep(undefined, tg, 'F13', 0);
  assert.equal(_keyOn(s, tg, 0), true);
  s = _keyStep(s, tg, 'F14', 0); // another key: nothing
  assert.equal(_keyOn(s, tg, 0), true);
  s = _keyStep(s, tg, 'f13', 0);
  assert.equal(_keyOn(s, tg, 0), false);
  const two = _norm({ type: 'key', accel: 'F13', mode: 'two', offAccel: 'F14' });
  s = _keyStep(undefined, two, 'F13', 0);
  s = _keyStep(s, two, 'F13', 0); // a second press of the same key stays on
  assert.equal(_keyOn(s, two, 0), true);
  s = _keyStep(s, two, 'F14', 0);
  assert.equal(_keyOn(s, two, 0), false);
  const pu = _norm({ type: 'key', accel: 'F15', mode: 'pulse', seconds: 3 });
  s = _keyStep(undefined, pu, 'F15', 1000);
  assert.equal(_keyOn(s, pu, 1000), true);
  assert.equal(_keyOn(s, pu, 3999), true);
  assert.equal(_keyOn(s, pu, 4001), false);
  s = _keyStep(s, pu, 'F15', 3500); // a new press starts the time again
  assert.equal(_keyOn(s, pu, 6000), true);
  assert.equal(_keyOn(s, pu, 6501), false);
  // not a key source: unchanged
  assert.deepEqual(_keyStep({ on: true, until: 0 }, { type: 'none' }, 'F13', 0), { on: true, until: 0 });
});

test('lightKeys: every key the lights use, once', () => {
  const lights = _san({ enabled: true, items: [
    { label: 'a', source: { type: 'key', accel: 'F13', mode: 'two', offAccel: 'F14' } },
    { label: 'b', source: { type: 'key', accel: 'F13' } },
    { label: 'c', source: { type: 'gamepad', button: 1 } }
  ] });
  assert.deepEqual(_lightKeys(lights.items).sort(), ['F13', 'F14']);
  assert.deepEqual(_lightKeys([]), []);
});

test('icon while off and the "fill the box" size', () => {
  const l = sanitizeLights({ items: [
    { label: 'a', icon: 'mic', source: { type: 'none' } },
    { label: 'b', icon: 'mic', offLabel: 'Welcome', source: { type: 'none' } },
    { label: 'c', icon: 'mic', offIcon: 'none', source: { type: 'none' } },
    { label: 'd', icon: 'mic', offLabel: 'Welcome', offIcon: 'same', scale: 'fill', source: { type: 'none' } },
    { label: 'e', icon: 'mic', offIcon: 'nonsense', scale: 'huge', source: { type: 'none' } }
  ] });
  assert.deepEqual(l.items.map((x) => x.offIcon), ['same', 'none', 'none', 'same', 'same']); // a light saved earlier with a text for "off" keeps showing no icon
  assert.equal(l.items[3].scale, 'fill');
  assert.equal(l.items[4].scale, 'huge');
});

import { createRepeatGuard as _guard } from '../src/lights.js';

test('a key held down: "while held" follows the repeats, a toggle ignores them', () => {
  const hold = _norm({ type: 'key', accel: 'F13', mode: 'hold' });
  let s = _keyStep(undefined, hold, 'F13', 1000);
  assert.equal(_keyOn(s, hold, 1000), true);
  assert.equal(_keyOn(s, hold, 2000), true); // a brief tap: on for about a second
  assert.equal(_keyOn(s, hold, 2200), false);
  // a held key: first repeat after 500 ms, then one every 33 ms; the light stays on, and goes out just after the last one
  s = _keyStep(undefined, hold, 'F13', 1000);
  s = _keyStep(s, hold, 'F13', 1500);
  let t = 1500;
  for (let i = 0; i < 60; i++) { t += 33; s = _keyStep(s, hold, 'F13', t); assert.equal(_keyOn(s, hold, t + 1), true); }
  assert.equal(_keyOn(s, hold, t + 200), true);
  assert.equal(_keyOn(s, hold, t + 260), false);
});

test('repeat guard: one switch for a held key, and a real second tap still counts', () => {
  const timers = [];
  const guard = _guard({ setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; }, clearTimer: (t) => { t.live = false; } });
  const run = () => { for (const t of timers.splice(0)) if (t.live) t.fn(); };
  let fired = 0;
  const fire = () => { fired++; };
  // a held key: the first press at 0, repeats from 500 ms every 33 ms
  guard.press('F12', 0, fire);
  assert.equal(fired, 1);
  for (let t = 500; t < 3000; t += 33) guard.press('F12', t, fire);
  run();
  assert.equal(fired, 1, 'the repeats of a held key do nothing');
  // a real second tap 400 ms after the first one: it waits a moment, then acts
  guard.press('F12', 10000, fire);
  assert.equal(fired, 2);
  guard.press('F12', 10400, fire);
  assert.equal(fired, 2);
  run();
  assert.equal(fired, 3);
  // later, an ordinary press
  guard.press('F12', 20000, fire);
  assert.equal(fired, 4);
  // another key is not affected
  guard.press('F13', 20010, fire);
  assert.equal(fired, 5);
});

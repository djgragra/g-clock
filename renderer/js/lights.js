// Studio lights (Settings → Lights): lights on the Dashboard that follow a gamepad button, a MIDI note or controller,
// or the MicTime audio level. The rules (what is on, what a light shows) are in src/lights.js and unit tested; this
// file reads the browser APIs (Gamepad, Web MIDI) and draws the tiles. Off until switched on in Settings.
import { padButtonDown, snapshotPads, newlyPressed, midiState, lightOn, lightText, latchStep, keyStep, keyOn, createRepeatGuard } from '../../src/lights.js';
import { parseMessage, learnBinding, acceleratorFromEvent } from '../../src/trigger/index.js';

const GC = window.GC;
const { h, $ } = GC;

const POLL_MS = 60;
const TEST_MS = 2500;

let cfg = null; // the "lights" part of the settings
let timer = null;
let pads = []; // [{ id, buttons: [boolean] }], read at every poll
let tiles = new Map(); // light id -> { el, text, last }
const midiRaw = new Map(); // light id -> boolean (the last MIDI message for that light)
const latched = new Map(); // light id -> on / off, for the lights that keep their state between presses (toggle, two buttons)
const keyState = new Map(); // light id -> { on, until }, for the lights that follow a key
const lastOn = new Map(); // light id -> when it was last really on (for the hold time)
const testUntil = new Map(); // light id -> time (ms) until which the light is shown on, from the Test button
let learn = null; // { kind: 'pad'|'midi', before, cb, timer }
const midi = { access: null, error: '', inputs: [] };

// ---- icons (drawn with the DOM: the page allows no inline markup) ----
const NS = 'http://www.w3.org/2000/svg';
const ICON_PATHS = {
  mic: ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z', 'M5 11a7 7 0 0 0 14 0', 'M12 18v3', 'M9 21h6'],
  phone: ['M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z'],
  bell: ['M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z', 'M10 21h4'],
  mail: ['M3 6h18v12H3z', 'M3 7l9 6 9-6'],
  chat: ['M4 5h16v11H9l-5 4z'],
  pin: ['M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z', 'M12 8.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z'],
  info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 11v5', 'M12 8h.01'],
  dot: []
};
function icon(name, state) {
  if (!name || name === 'none') return null;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `lt-icon lt-icon-${state}`);
  svg.setAttribute('aria-hidden', 'true');
  if (name === 'dot') {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '6');
    c.setAttribute('fill', 'currentColor');
    svg.append(c);
  } else {
    for (const d of ICON_PATHS[name] || []) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    }
  }
  return svg;
}

// ---- layout: beside the dial, below it, or the lights alone ----
function place(layout) {
  const panel = $('lightsPanel');
  const clock = document.querySelector('.col-clock');
  const bar = $('eventBar');
  if (layout === 'below') {
    if (panel.parentElement !== clock) clock.insertBefore(panel, bar);
  } else if (panel.parentElement !== clock.parentElement) {
    clock.after(panel);
  }
}

function build() {
  const panel = $('lightsPanel');
  tiles = new Map();
  panel.replaceChildren(...cfg.items.map((it) => {
    // the text now, and (hidden) the text of the other state: the tile is as big as the longer one and never changes size
    const text = h('span', { class: 'lt-now' });
    const ghost = h('span', { class: 'lt-ghost', 'aria-hidden': 'true' });
    ghost.textContent = lightText(it, true).length >= lightText(it, false).length ? lightText(it, true) : lightText(it, false);
    // two icons, one for each state (a light may show an icon only while it is on, or another one while it is off)
    const iconOn = icon(it.icon, 'on');
    const offName = it.offIcon === 'same' ? it.icon : it.offIcon;
    const iconOff = icon(offName, 'off');
    const el = h('div', { class: `light lt-${it.offColor || it.color} off`, role: 'status' }, iconOn, iconOff, h('span', { class: 'lt-text' }, text, ghost));
    tiles.set(it.id, { el, text, last: null, hasOn: !!iconOn, hasOff: !!iconOff });
    return el;
  }));
  panel.style.setProperty('--lt-dim', String(cfg.dimPercent / 100));
  panel.className = `lights-panel lights-${cfg.layout}`;
  paint(true);
  fit();
}

function paint(force = false) {
  for (const it of cfg.items) {
    const tile = tiles.get(it.id);
    if (!tile) continue;
    const on = isOn(it);
    if (!force && tile.last === on) continue;
    tile.last = on;
    GC.lightsSettings?.live(it.id, on); // the Settings page shows the same state, since it covers the lights
    const shown = lightText(it, on);
    tile.text.textContent = shown;
    const note = !on && (!!it.offLabel || it.source.type === 'none'); // a text for "off", or a fixed text: shown at full brightness, not dimmed
    tile.el.className = `light lt-${on ? it.color : it.offColor || it.color} ${on ? 'on' : 'off'}${note ? ' lt-note' : ''}${shown ? '' : ' empty'}${(on ? tile.hasOn : tile.hasOff) ? ' has-icon' : tile.hasOn || tile.hasOff ? ' lt-pad' : ''}${it.box ? ' lt-box' : ''}${it.size === 'double' ? ' lt-tall' : ''}${it.scale !== 'normal' ? ` lt-s-${it.scale}` : ''}${it.font !== 'display' ? ` lt-f-${it.font}` : ''}${it.width === 'full' ? ' lt-wide' : ''}${on && it.flash !== 'none' ? ` lt-flash-${it.flash}` : ''}`;
    tile.el.setAttribute('aria-label', `${it.label}: ${on ? GC.t('lights.state.on') : GC.t('lights.state.off')}`);
  }
}

// Text size: as big as the layout allows, smaller when there are many lights for the room they have (so that none is cut),
// and only if even the smallest size does not fit the panel scrolls (CSS). Runs when the lights are built and when the window changes.
const FIT = { beside: [18, 2.6, 60], only: [20, 4.2, 90], below: [14, 1.5, 28] };
const MIN_PX = 11;
export function fit() {
  const panel = $('lightsPanel');
  if (!cfg?.enabled || panel.hidden || !FIT[cfg.layout]) return;
  const [lo, vw, hi] = FIT[cfg.layout];
  let px = Math.min(hi, Math.max(lo, (vw * window.innerWidth) / 100));
  panel.style.fontSize = `${px}px`;
  for (let i = 0; i < 40 && px > MIN_PX && panel.scrollHeight > panel.clientHeight + 1; i++) {
    px = Math.max(MIN_PX, px * 0.93);
    panel.style.fontSize = `${px}px`;
  }
  fitFill();
}
// "Fill the box": the text of a light with this size is as large as its box allows (one line if it fits, widest first). With lights
// only the boxes have a height of their own, so the text fills it; beside / below the dial only the width limits it.
function fitFill() {
  const panel = $('lightsPanel');
  const stack = cfg.layout === 'only' && cfg.items.some((it) => it.scale === 'fill');
  panel.classList.toggle('lt-fillrows', stack);
  panel.classList.toggle('lt-stack', stack && cfg.items.every((it) => it.width === 'full'));
  for (const it of cfg.items) {
    if (it.scale !== 'fill') continue;
    const tile = tiles.get(it.id);
    if (!tile || !tile.el.clientWidth) continue;
    const el = tile.el;
    const box = el.querySelector('.lt-text');
    const cs = getComputedStyle(el);
    const padH = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) * 2;
    const limitH = stack ? el.clientHeight - padH : Infinity;
    const cap = Math.min(900, stack ? limitH * 0.9 : panel.clientHeight * 0.6 || 300); // a full-screen HD tile is more than 300 px tall
    // the width of the longer of the two texts (its own size, not that of the box) and the room kept for an icon of the other state
    const range = document.createRange();
    range.selectNodeContents(box.querySelector('.lt-ghost'));
    const padEm = el.classList.contains('lt-pad') ? 1.6 : 0;
    const fits = (px) => { el.style.fontSize = `${px}px`; return range.getBoundingClientRect().width + padEm * px <= box.clientWidth + 1 && (!stack || el.scrollHeight <= el.clientHeight + 1); };
    let lo = 10;
    let hi = Math.max(lo, cap);
    if (!fits(lo)) { el.style.fontSize = `${lo}px`; continue; } // a very long text: the smallest size
    for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    el.style.fontSize = `${Math.floor(lo)}px`;
  }
}
let fitTimer = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(fitTimer); fitTimer = requestAnimationFrame(fit); });
document.fonts?.ready.then(fit);
if (typeof ResizeObserver === 'function') new ResizeObserver(() => { cancelAnimationFrame(fitTimer); fitTimer = requestAnimationFrame(fit); }).observe($('lightsPanel')); // also when it reappears after REC

// Is the light on now? A test (from Settings) forces it on for a moment; otherwise the source decides.
function isOn(it) {
  if ((testUntil.get(it.id) || 0) > performance.now()) return true;
  const s = it.source;
  let raw = false;
  if (s.type === 'gamepad') raw = s.mode ? latched.get(it.id) === true : padButtonDown(pads, s);
  else if (s.type === 'key') raw = keyOn(keyState.get(it.id), s, performance.now());
  else if (s.type === 'midi') raw = midiRaw.get(it.id) === true;
  else if (s.type === 'mic') raw = !!GC.talk?.signals?.audio?.open;
  else return false; // no source: a fixed message, always shown as "off"
  const on = lightOn(it, raw);
  // pulse stretching: a brief contact keeps the light on for a few seconds more
  const now = performance.now();
  if (on) lastOn.set(it.id, now);
  else if (it.hold > 0 && now - (lastOn.get(it.id) ?? -Infinity) < it.hold * 1000) return true;
  return on;
}

function poll() {
  const before = pads;
  pads = snapshotPads(navigator.getGamepads ? navigator.getGamepads() : []);
  if (learn?.kind === 'pad') {
    const hit = newlyPressed(learn.before ?? before, pads);
    learn.before = pads;
    if (hit) finishLearn(hit);
  }
  if (cfg?.enabled) {
    for (const it of cfg.items) if (it.source.mode) latched.set(it.id, latchStep(latched.get(it.id) === true, it.source, before, pads));
    paint();
  }
}

// ---- Web MIDI (opened only when a light uses it, or while a button is being learned) ----
async function startMidi() {
  if (midi.access) return;
  if (!navigator.requestMIDIAccess) { midi.error = 'unsupported'; return; }
  try {
    midi.access = await navigator.requestMIDIAccess({ sysex: false });
    midi.error = '';
    midi.access.onstatechange = attachMidi;
    window.api.app.log('info', `lights: MIDI access granted, ${midi.access.inputs.size} input(s)`);
  } catch (err) {
    midi.error = err?.name === 'NotAllowedError' ? 'denied' : 'failed';
    window.api.app.log('warn', `lights: MIDI access not available (${err?.name || 'error'})`);
  }
  attachMidi();
}
function attachMidi() {
  if (!midi.access) return;
  const all = [...midi.access.inputs.values()];
  midi.inputs = all.map((i) => i.name || 'MIDI input');
  for (const input of all) input.onmidimessage = onMidi;
}
const detachMidi = () => { if (midi.access) for (const input of midi.access.inputs.values()) input.onmidimessage = null; };
const wantsMidi = () => !!cfg?.enabled && cfg.items.some((it) => it.source.type === 'midi');

function onMidi(ev) {
  const msg = parseMessage(ev.data);
  if (!msg) return;
  if (learn?.kind === 'midi') {
    const b = learnBinding(msg);
    if (b && b.type !== 'pc') finishLearn(b);
    return;
  }
  if (!cfg?.enabled) return;
  for (const it of cfg.items) {
    const state = midiState(it, msg);
    if (state !== null) midiRaw.set(it.id, state);
  }
  paint();
}

// ---- "press a button to choose it" ----
function finishLearn(result) {
  const done = learn;
  cancelLearn();
  done?.cb(result);
}
function cancelLearn() {
  if (!learn) return;
  clearTimeout(learn.timer);
  learn = null;
  if (!cfg?.enabled && timer) { clearInterval(timer); timer = null; }
  GC.lightsSettings?.refresh();
}
function startLearn(kind, cb, ms = 15000) {
  cancelLearn();
  if (kind === 'midi' && !cfg?.enabled) { GC.lightsSettings?.refresh(); return; } // the system allows MIDI only while the lights are on
  learn = { kind, cb, before: kind === 'pad' ? snapshotPads(navigator.getGamepads ? navigator.getGamepads() : []) : null, timer: setTimeout(cancelLearn, ms) };
  if (kind === 'midi') { startMidi().then(attachMidi); }
}

// ---- keys: a macro keyboard sends F13-F24 (or any key), the system reports each press, even with G-Clock behind other programs ----
const repeatGuard = createRepeatGuard();
function onKey(accel) {
  if (!cfg?.enabled) return;
  applyKey(accel, (it) => it.source.mode !== 'toggle');
  // a light that switches at each press does not follow the repeats of a key held down
  repeatGuard.press(accel, performance.now(), () => applyKey(accel, (it) => it.source.mode === 'toggle'));
}
function applyKey(accel, wanted) {
  if (!cfg?.enabled) return;
  const now = performance.now();
  for (const it of cfg.items) {
    if (it.source.type !== 'key' || !wanted(it)) continue;
    const cur = keyState.get(it.id);
    const next = keyStep(cur, it.source, accel, now);
    if (next !== cur) keyState.set(it.id, next);
    if (next !== cur && (it.source.mode === 'pulse' || it.source.mode === 'hold')) setTimeout(paint, (it.source.mode === 'pulse' ? it.source.seconds * 1000 : 1100) + 60); // and then it goes out
    if (next !== cur && it.source.mode === 'hold') setTimeout(paint, 330); // after the end of a repeat chain
  }
  paint();
}
let keyCapture = null; // { cb, fn, timer }
function stopKeyCapture() {
  if (!keyCapture) return;
  clearTimeout(keyCapture.timer);
  document.removeEventListener('keydown', keyCapture.fn, true);
  keyCapture = null;
  window.api.keys.capture(false); // the system shortcuts come back
  GC.lightsSettings?.refresh();
}
function learnKey(cb) {
  stopKeyCapture();
  window.api.keys.capture(true); // while a key is chosen the system shortcuts are released, so the press reaches the page
  const fn = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') { stopKeyCapture(); return; }
    const accel = acceleratorFromEvent(e);
    if (!accel) return; // only a modifier so far
    stopKeyCapture();
    cb(accel);
  };
  document.addEventListener('keydown', fn, true);
  keyCapture = { cb, fn, timer: setTimeout(stopKeyCapture, 15000) };
  GC.lightsSettings?.refresh();
}
// a shortcut the system registered was pressed
window.api.on.signal((d) => { if (d?.source === 'key' && d.accel) onKey(d.accel); });
// a key pressed with the window in front (when the system did not register it: a plain letter, say)
document.addEventListener('keydown', (e) => {
  if (keyCapture || !cfg?.enabled) return; // a held key repeats: the lights decide what that means (a toggle ignores it, "while held" needs it)
  const tag = (e.target?.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  const accel = acceleratorFromEvent(e);
  if (!accel || GC.state.keyStatus?.global?.[accel]) return;
  if (cfg.items.some((it) => it.source.type === 'key' && (it.source.accel === accel || it.source.offAccel === accel))) onKey(accel);
});

// ---- apply the settings ----
function configure(settings) {
  cfg = settings.lights;
  const body = document.body;
  const on = !!cfg?.enabled;
  for (const l of ['beside', 'below', 'only']) body.classList.toggle(`lights-${l}`, on && cfg.layout === l);
  body.classList.toggle('lights-on', on);
  const panel = $('lightsPanel');
  panel.hidden = !on;
  const alive = new Set(cfg.items.map((i) => i.id));
  for (const id of [...midiRaw.keys()]) if (!alive.has(id)) midiRaw.delete(id);
  for (const id of [...keyState.keys()]) if (!alive.has(id)) keyState.delete(id);
  if (on) {
    place(cfg.layout);
    build();
    if (wantsMidi()) startMidi();
    attachMidi();
  }
  if (!on && !learn) detachMidi(); // switched off: nothing is listened to
  // the gamepads are read while the feature is on or while a button is being learned in Settings
  if ((on || learn) && !timer) timer = setInterval(poll, POLL_MS);
  if (!on && !learn && timer) { clearInterval(timer); timer = null; }
}

window.addEventListener('gamepadconnected', () => { if (cfg?.enabled) GC.lightsSettings?.refresh(); });
window.addEventListener('gamepaddisconnected', () => { if (cfg?.enabled) GC.lightsSettings?.refresh(); });

GC.lights = {
  configure,
  learnPad: (cb) => { startLearn('pad', cb); if (!timer) timer = setInterval(poll, POLL_MS); },
  learnMidi: (cb) => startLearn('midi', cb),
  learnKey,
  stopKeyCapture,
  isCapturingKey: () => !!keyCapture,
  cancelLearn,
  isLearning: () => learn?.kind || '',
  isOn: (id) => tiles.get(id)?.last === true,
  test(id) {
    testUntil.set(id, performance.now() + TEST_MS);
    paint();
    setTimeout(() => paint(), TEST_MS + 50);
  },
  status: () => ({ pads: snapshotPads(navigator.getGamepads ? navigator.getGamepads() : []).map((p) => p.id), midi: { error: midi.error, inputs: midi.inputs } }),
  startMidi
};

// the settings may already be there when this module has loaded (modules run after the classic scripts)
if (GC.state?.settings?.lights && $('lightsPanel')) configure(GC.state.settings);

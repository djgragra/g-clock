// Studio lights: settings, validation and the rule that turns an input into "on" or "off". Pure code (no Electron, no
// browser), unit tested. A light has a label, an optional text shown while it is off ("Welcome to Studio 1"), an icon, a
// colour and one source: a gamepad button (a USB "joystick buttons" interface shows up as a gamepad), a MIDI note or
// controller, the MicTime audio level, or nothing (a fixed message). The whole feature is off until it is switched on
// in Settings → Lights. Nothing here names a device: the user chooses what is plugged in.
import { normalizeBinding, matches } from './trigger/midi.js';
import { normalizeAccelerator } from './trigger/keys.js';

export const LIGHT_LIMITS = {
  items: 12,
  label: 48, // long enough for a fixed detail such as a phone number or an e-mail address
  offLabel: 60,
  dimPercent: [5, 60],
  button: [0, 63],
  hold: [0, 30], // seconds a light stays on after the input has gone
  keySeconds: [1, 30], // a key that lights the light for a few seconds
  padId: 200
};
export const LAYOUTS = ['beside', 'below', 'only'];
export const SOURCE_TYPES = ['none', 'gamepad', 'midi', 'key', 'mic'];
export const KEY_MODES = ['toggle', 'two', 'pulse', 'hold']; // each press switches | one key on, another off | on for a few seconds after a press | on while the key is held down
export const SIZES = ['normal', 'double']; // a light of double height takes two rows (the one that matters most)
export const WIDTHS = ['normal', 'full']; // full: the light is on a line of its own, across the whole width
export const FLASHES = ['none', 'slow', 'fast']; // while on: steady, or flashing (for a phone line that rings)
export const ICONS = ['none', 'dot', 'mic', 'phone', 'bell', 'mail', 'chat', 'pin', 'info'];
export const OFF_ICONS = ['same', ...ICONS]; // the icon while the light is off: the same one, another, or none
export const SCALES = ['small', 'normal', 'large', 'huge', 'fill']; // text size of one light, on top of the size the layout gives it; 'fill' = as large as the box allows
export const FONTS = ['display', 'text', 'mono']; // the three faces that come with the app (a font installed on one PC would look different on another)
export const PAD_MODES = ['hold', 'toggle', 'two']; // follow the button while it is down | each press switches | one button on, another off
export const COLORS = ['red', 'green', 'amber', 'blue', 'white', 'orange', 'purple', 'cyan', 'pink'];

export function defaultsLights() {
  return {
    enabled: false, // an option: nothing is listened to and nothing is shown until it is switched on
    layout: 'beside', // beside the dial | below the dial | only the lights (no dial: a small screen above a door)
    dimPercent: 25, // how bright a light is while it is off, in percent of the "on" brightness
    items: []
  };
}

const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const clampInt = (v, [lo, hi], fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
// eslint-disable-next-line no-control-regex
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function normalizeSource(s) {
  const type = oneOf(s?.type, SOURCE_TYPES, 'none');
  if (type === 'gamepad') {
    const button = Number(s.button);
    if (!Number.isInteger(button) || button < LIGHT_LIMITS.button[0] || button > LIGHT_LIMITS.button[1]) return { type: 'none' };
    const mode = oneOf(s.mode, PAD_MODES, 'hold');
    const off = Number(s.offButton);
    const offOk = Number.isInteger(off) && off >= LIGHT_LIMITS.button[0] && off <= LIGHT_LIMITS.button[1] && off !== button;
    // a latching light needs no more than one button ("toggle"); "two" needs the second one, otherwise it is a toggle
    const m = mode === 'two' && !offOk ? 'toggle' : mode;
    return { type, pad: text(s.pad, LIGHT_LIMITS.padId), button, ...(m === 'hold' ? {} : { mode: m }), ...(m === 'two' ? { offButton: off } : {}) }; // pad '' = any gamepad
  }
  if (type === 'key') {
    // a key reports only that it was pressed (never that it was released): no "while it is down"
    const accel = normalizeAccelerator(s.accel);
    if (!accel) return { type: 'none' };
    const mode = oneOf(s.mode, KEY_MODES, 'toggle');
    const off = normalizeAccelerator(s.offAccel);
    const m = mode === 'two' && (!off || off === accel) ? 'toggle' : mode;
    return { type, accel, mode: m, ...(m === 'two' ? { offAccel: off } : {}), ...(m === 'pulse' ? { seconds: clampInt(s.seconds, LIGHT_LIMITS.keySeconds, 5) } : {}) };
  }
  if (type === 'midi') {
    const binding = normalizeBinding(s.binding);
    // a program change has no "off": only notes and controllers can drive a light
    return binding && binding.type !== 'pc' ? { type, binding } : { type: 'none' };
  }
  return { type };
}

let counter = 0;
const newId = () => `l${Date.now().toString(36)}${(counter++).toString(36)}`;

export function sanitizeLights(input, cur = defaultsLights()) {
  const i = input && typeof input === 'object' ? input : {};
  const c = { ...defaultsLights(), ...(cur && typeof cur === 'object' ? cur : {}) };
  const pick = (k) => (Object.hasOwn(i, k) ? i[k] : c[k]);
  const rawItems = Array.isArray(pick('items')) ? pick('items').slice(0, LIGHT_LIMITS.items) : [];
  const used = new Set();
  const items = rawItems
    .filter((x) => x && typeof x === 'object')
    .map((x) => {
      let id = /^[a-z0-9-]{1,40}$/i.test(String(x.id ?? '')) ? String(x.id) : newId();
      while (used.has(id)) id = newId();
      used.add(id);
      return {
        id,
        label: text(x.label, LIGHT_LIMITS.label),
        offLabel: text(x.offLabel, LIGHT_LIMITS.offLabel),
        icon: oneOf(x.icon, ICONS, 'none'),
        // the icon while off; a light saved before this option keeps what it had: no icon when it has a text for "off"
        offIcon: oneOf(x.offIcon, OFF_ICONS, text(x.offLabel, LIGHT_LIMITS.offLabel) ? 'none' : 'same'),
        color: oneOf(x.color, COLORS, 'red'),
        offColor: oneOf(x.offColor, COLORS, ''), // the colour while the light is off; '' = the same colour, dimmed
        invert: bool(x.invert, false), // a contact that is closed while the light must be off
        size: oneOf(x.size, SIZES, 'normal'),
        scale: oneOf(x.scale, SCALES, 'normal'),
        font: oneOf(x.font, FONTS, 'display'),
        width: oneOf(x.width, WIDTHS, 'normal'),
        // the outline while the light is off; a light saved before this option keeps what it had: no outline when it has a text for "off"
        box: bool(x.box, !text(x.offLabel, LIGHT_LIMITS.offLabel)),
        hold: clampInt(x.hold, LIGHT_LIMITS.hold, 0), // stays on this many seconds after a brief contact ("pulse stretching")
        flash: oneOf(x.flash, FLASHES, 'none'),
        source: normalizeSource(x.source)
      };
    });
  return {
    enabled: bool(pick('enabled'), false),
    layout: oneOf(pick('layout'), LAYOUTS, 'beside'),
    dimPercent: clampInt(pick('dimPercent'), LIGHT_LIMITS.dimPercent, 25),
    items
  };
}

// ---- reading the inputs ------------------------------------------------------------------

// Is the button down on any connected gamepad (or on the one named in the source)? `pads` is what the browser reports,
// reduced to [{ id, buttons: [boolean] }].
export function padButtonDown(pads, source) {
  if (!source || source.type !== 'gamepad' || !Array.isArray(pads)) return false;
  return pads.some((p) => p && (!source.pad || samePadId(p.id, source.pad)) && p.buttons?.[source.button] === true);
}

// A light that keeps its state between presses (a macro key, a push button): `on` is the state until now, `before` and `after`
// two snapshots of the pads. "toggle": each press switches. "two": one button switches on, the other off.
export function latchStep(on, source, before, after) {
  if (!source || source.type !== 'gamepad' || !source.mode) return on;
  const pressed = (button) => padButtonDown(after, { ...source, button }) && !padButtonDown(before, { ...source, button });
  if (source.mode === 'toggle') return pressed(source.button) ? !on : on;
  if (source.mode === 'two') {
    if (pressed(source.button)) return true;
    if (pressed(source.offButton)) return false;
  }
  return on;
}

// A system shortcut reports only presses, and keeps reporting them while the key is held down (the keyboard's auto-repeat: a first one
// after about half a second, then one every 30 ms). "While held" is therefore worked out from the presses: the light stays on
// HOLD_FIRST_MS after a first press (a brief tap), and while presses keep coming it is on until HOLD_REPEAT_MS after the last one.
export const HOLD_FIRST_MS = 1100; // covers the delay before the auto-repeat starts (up to one second in Windows)
export const HOLD_REPEAT_MS = 250;
export const HOLD_CHAIN_MS = 400; // a press this soon after the last one is part of the same hold

// A light that follows a key. `state` is { on, until, last }: `on` for toggle and two keys, `until` (a time in ms) for a pulse or a hold.
// -> the new state after the key `accel` was pressed at `now`.
export function keyStep(state, source, accel, now) {
  const cur = state && typeof state === 'object' ? state : { on: false, until: 0 };
  if (!source || source.type !== 'key') return cur;
  const a = normalizeAccelerator(accel);
  if (!a) return cur;
  if (source.mode === 'toggle') return a === source.accel ? { ...cur, on: !cur.on } : cur;
  if (source.mode === 'two') {
    if (a === source.accel) return { ...cur, on: true };
    if (a === source.offAccel) return { ...cur, on: false };
    return cur;
  }
  if (source.mode === 'pulse' && a === source.accel) return { ...cur, until: now + source.seconds * 1000 };
  if (source.mode === 'hold' && a === source.accel) return { ...cur, last: now, until: now + (now - (cur.last ?? -Infinity) < HOLD_CHAIN_MS ? HOLD_REPEAT_MS : HOLD_FIRST_MS) };
  return cur;
}

// Is a light that follows a key on at `now`?
export const keyOn = (state, source, now) => (source?.mode === 'pulse' || source?.mode === 'hold' ? (state?.until || 0) > now : state?.on === true);

// A held key repeats its press. A light that switches at each press must not follow the repeats: the first press acts at once; a
// press soon after another one (a real second tap, or the first repeat of a held key) waits a moment and acts only if no more
// come; presses that follow each other quickly are the repeats of a held key and are dropped.
export function createRepeatGuard({ repeatMs = 150, windowMs = 700, settleMs = 60, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const keys = new Map();
  return {
    press(key, now, fire) {
      const s = keys.get(key) || { last: -Infinity, timer: null };
      keys.set(key, s);
      const gap = now - s.last;
      s.last = now;
      if (s.timer) { clearTimer(s.timer); s.timer = null; return; } // one was waiting and another came: a held key
      if (gap < repeatMs) return;
      if (gap < windowMs) { s.timer = setTimer(() => { s.timer = null; fire(); }, settleMs); return; }
      fire();
    }
  };
}

// The accelerators a list of lights wants (for the system to register as global shortcuts).
export function lightKeys(items) {
  const out = new Set();
  for (const it of items || []) {
    if (it?.source?.type !== 'key') continue;
    out.add(it.source.accel);
    if (it.source.offAccel) out.add(it.source.offAccel);
  }
  return [...out];
}

// Windows reports some devices with double spaces in the name ("Generic   USB  Joystick"), and a saved setting keeps the
// name with its spaces collapsed: two ids are the same when they are the same text apart from the spacing.
const squash = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
export const samePadId = (a, b) => squash(a) === squash(b);

// Reduce what navigator.getGamepads() returns to plain data: ids and which buttons are pressed.
export function snapshotPads(raw) {
  return Array.from(raw || [])
    .filter((p) => p && p.connected !== false)
    .map((p) => ({ id: String(p.id || '').slice(0, LIGHT_LIMITS.padId), buttons: Array.from(p.buttons || [], (b) => !!(b && (b.pressed || b.value > 0.5))) }));
}

// The first button that went from up to down between two snapshots (for "press a button to choose it") -> { pad, button } or null.
export function newlyPressed(before, after) {
  for (const p of after || []) {
    const old = (before || []).find((q) => q.id === p.id);
    for (let b = 0; b < p.buttons.length && b <= LIGHT_LIMITS.button[1]; b++) {
      if (p.buttons[b] && !old?.buttons?.[b]) return { pad: p.id, button: b };
    }
  }
  return null;
}

export function describePad(source, any = 'any gamepad') {
  return source?.type === 'gamepad' ? `${source.pad || any} · ${source.button + 1}` : '';
}

// Does this MIDI message drive this light? -> true (on), false (off) or null (not for this light).
export function midiState(item, msg) {
  const s = item?.source;
  if (!s || s.type !== 'midi' || !msg || msg.type === 'pc' || !matches(s.binding, msg)) return null;
  return !!msg.on;
}

// The final on/off of a light: its raw input state, turned round when the contact is inverted.
// `raw` is what the source says right now (true = the contact is closed / the key is down / the mic is open).
export const lightOn = (item, raw) => (item?.invert ? !raw : !!raw);

// What a light shows: the label while it is on, the "off" text (if there is one) while it is off.
export function lightText(item, on) {
  if (on) return item.label;
  return item.offLabel || item.label;
}

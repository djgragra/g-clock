// Settings → Lights: the switch, the layout, and the list of lights with the source of each (gamepad button, MIDI, the
// MicTime level or nothing). Built with the same small helpers as the other pages of the settings panel.
import { ICONS, OFF_ICONS, COLORS, SOURCE_TYPES, LAYOUTS, LIGHT_LIMITS, SIZES, WIDTHS, FLASHES, SCALES, FONTS, PAD_MODES, KEY_MODES, describePad } from '../../src/lights.js';
import { bindingLabel, globalAllowed } from '../../src/trigger/index.js';

const GC = window.GC;
const { h } = GC;
const t = (k, p) => GC.t(k, p);

const L = () => GC.state.settings.lights;
const save = (patch, rebuild = false) => GC.settingsUI.save({ lights: patch }, rebuild);
const saveItem = (id, patch, rebuild = false) => save({ items: L().items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }, rebuild);
const redraw = () => GC.settingsUI.render();

const row = (label, control, hint) => h('div', { class: 'field' }, h('div', { class: 'field-label', text: label }), h('div', { class: 'field-control' }, control, hint ? h('div', { class: 'hint', text: hint }) : null));
const check = (label, value, onchange) => {
  const input = h('input', { type: 'checkbox', checked: !!value });
  input.addEventListener('change', () => onchange(input.checked));
  return h('label', { class: 'switch' }, input, h('span', { class: 'switch-track' }), label ? h('span', { class: 'switch-text', text: label }) : null);
};
const select = (options, value, onchange) => {
  const el = h('select', {}, options.map(([v, l]) => h('option', { value: v, text: l, selected: v === value })));
  el.addEventListener('change', () => onchange(el.value));
  return el;
};
const textInput = (value, max, onchange, props = {}) => {
  const el = h('input', { type: 'text', value, maxLength: max, spellcheck: false, ...props });
  el.addEventListener('change', () => onchange(el.value.trim()));
  return el;
};
const btn = (label, onclick, extra = {}) => h('button', { class: 'btn small', type: 'button', text: label, onclick, ...extra });

// A gamepad or MIDI source is only complete once a button or message has been chosen. Until then the choice lives here, in
// the page, and the light keeps its saved source: the select shows what was picked and waits for the button.
const openMore = new Set(); // lights whose "More options" are open
const pendingKeyMode = new Map(); // light id -> 'two', while the second key is not chosen yet
let captureFor = ''; // the row of the key being chosen
const pending = new Map(); // light id -> 'gamepad' | 'midi'

// the source of one light
function sourceControls(it) {
  const s = it.source;
  const kind = s.type === 'none' && pending.has(it.id) ? pending.get(it.id) : s.type;
  const picker = select(SOURCE_TYPES.map((x) => [x, t('lights.src.' + x)]), kind, (v) => {
    GC.lights.cancelLearn();
    if (v === 'key') {
      pending.delete(it.id);
      GC.lights.stopKeyCapture();
      saveItem(it.id, { source: { type: 'none' } }); // nothing until a key is chosen
      pending.set(it.id, 'key');
      redraw();
      return;
    }
    if (v === 'gamepad' || v === 'midi') {
      pending.set(it.id, v);
      if (it.source.type !== 'none') saveItem(it.id, { source: { type: 'none' } }); // the old source stops driving the light
      // a gamepad: nothing is listened to yet, so the button can be typed straight away or chosen with the button; MIDI has no number, so it listens at once
      if (v === 'midi') learnMidi(it);
      else redraw();
      return;
    }
    pending.delete(it.id);
    saveItem(it.id, { source: { type: v } }, true);
  });
  const out = [row(t('lights.source'), picker)];
  if (kind === 'gamepad' || kind === 'midi') {
    const learning = GC.lights.isLearning();
    const what = s.type === 'none' ? t('lights.notChosen') : kind === 'gamepad' ? describePad(s, t('lights.pad.any')) : bindingLabel(s.binding, t('talk.midi.anyChannel'));
    out.push(row(t('lights.bound'), h('div', { class: 'inline-row' },
      h('span', { class: 'bind-val', text: what }),
      learning ? btn(t('lights.cancel'), () => { GC.lights.cancelLearn(); redraw(); }) : btn(t('lights.learn'), () => (kind === 'gamepad' ? learnPad(it) : learnMidi(it))),
      kind === 'gamepad' && s.pad ? btn(t('lights.pad.anyBtn'), () => saveItem(it.id, { source: { ...s, pad: '' } }, true)) : null),
    learning ? t(kind === 'gamepad' ? 'lights.pad.listening' : 'lights.midi.listening') : kind === 'midi' && !L().enabled ? t('lights.midi.enableFirst') : t(kind === 'gamepad' ? 'lights.pad.hint' : 'lights.midi.hint')));
  }
  if (kind === 'gamepad') {
    const chosen = s.type === 'gamepad';
    const num = h('input', { type: 'number', class: 'num', min: 1, max: LIGHT_LIMITS.button[1] + 1, step: 1, value: chosen ? s.button + 1 : '', 'aria-label': t('lights.buttonNumber') });
    num.addEventListener('change', () => {
      const n = Math.round(Number(num.value));
      if (Number.isFinite(n) && n >= 1 && n <= LIGHT_LIMITS.button[1] + 1) { GC.lights.cancelLearn(); pending.delete(it.id); saveItem(it.id, { source: { type: 'gamepad', pad: chosen ? s.pad : '', button: n - 1 } }, true); }
      else num.value = chosen ? s.button + 1 : '';
    });
    out.push(row(t('lights.buttonNumber'), num, t('lights.buttonNumberHint')));
    if (chosen) {
      // how the button drives the light: while it is down, each press switches, or one button on and another off (a macro key, a push button)
      out.push(row(t('lights.mode'), select(PAD_MODES.map((x) => [x, t('lights.mode.' + x)]), s.mode || 'hold', (v) => {
        const { mode, offButton, ...base } = s;
        // "one button on, another off" needs a second button: the next number (or the one before when this is the last), to be changed
        const other = s.button + 1 <= LIGHT_LIMITS.button[1] ? s.button + 1 : s.button - 1;
        saveItem(it.id, { source: v === 'hold' ? base : v === 'two' ? { ...base, mode: v, offButton: other } : { ...base, mode: v } }, true);
      }), t('lights.modeHint')));
      if (s.mode === 'two') {
        const off = h('input', { type: 'number', class: 'num', min: 1, max: LIGHT_LIMITS.button[1] + 1, step: 1, value: s.offButton + 1, 'aria-label': t('lights.offButton') });
        off.addEventListener('change', () => {
          const n = Math.round(Number(off.value));
          if (Number.isFinite(n) && n >= 1 && n <= LIGHT_LIMITS.button[1] + 1 && n - 1 !== s.button) saveItem(it.id, { source: { ...s, offButton: n - 1 } }, true);
          else off.value = s.offButton + 1;
        });
        out.push(row(t('lights.offButton'), off, t('lights.offButtonHint')));
      }
    }
  }
  if (kind === 'key') {
    const chosen = s.type === 'key';
    const capturing = GC.lights.isCapturingKey();
    const status = (accel) => {
      const st = GC.state.keyStatus || { global: {}, failed: [] };
      if (!accel) return '';
      if (!L().enabled) return '';
      return st.failed.includes(accel) ? t('lights.key.refused') : !globalAllowed(accel) ? t('lights.key.windowOnly') : st.global[accel] ? t('lights.key.isGlobal') : '';
    };
    const keyRow = (label, accel, onPick) => row(label, h('div', { class: 'inline-row' },
      h('span', { class: 'bind-val' + (accel ? '' : ' empty'), text: capturing && captureFor === label ? t('lights.key.press') : accel || t('lights.notChosen') }),
      capturing ? btn(t('lights.cancel'), () => { GC.lights.stopKeyCapture(); redraw(); }) : btn(t('lights.key.set'), () => { captureFor = label; GC.lights.learnKey((a) => { GC.lights.stopKeyCapture(); onPick(a); }); redraw(); })), accel ? status(accel) || t('lights.key.hint') : t('lights.key.hint'));
    out.push(keyRow(t('lights.key.key'), chosen ? s.accel : '', (a) => { pending.delete(it.id); saveItem(it.id, { source: { ...(chosen ? s : { mode: 'toggle' }), type: 'key', accel: a } }, true); }));
    if (chosen) {
      // "one key on, another off" is complete only when the second key is chosen: until then the choice waits in the page
      const shownMode = pendingKeyMode.get(it.id) || s.mode;
      out.push(row(t('lights.key.mode'), select(KEY_MODES.map((x) => [x, t('lights.key.mode.' + x)]), shownMode, (v) => {
        if (v === 'two' && !s.offAccel) { pendingKeyMode.set(it.id, 'two'); redraw(); return; }
        pendingKeyMode.delete(it.id);
        saveItem(it.id, { source: { type: 'key', accel: s.accel, mode: v, ...(v === 'two' ? { offAccel: s.offAccel } : {}) } }, true);
      }), t('lights.key.modeHint')));
      if (shownMode === 'two') out.push(keyRow(t('lights.key.off'), s.offAccel, (a) => { pendingKeyMode.delete(it.id); saveItem(it.id, { source: { type: 'key', accel: s.accel, mode: 'two', offAccel: a } }, true); }));
      if (s.mode === 'pulse') out.push(row(t('lights.key.seconds'), h('input', { type: 'number', class: 'num', min: LIGHT_LIMITS.keySeconds[0], max: LIGHT_LIMITS.keySeconds[1], step: 1, value: s.seconds, onchange: (e) => saveItem(it.id, { source: { ...s, seconds: Number(e.target.value) } }, true) }), t('lights.key.secondsHint')));
    }
  }
  if (kind === 'mic') out.push(row('', h('div', { class: 'hint', text: t('lights.mic.hint') })));
  if (kind !== 'none' && kind !== 'key' && !(s.type === 'gamepad' && s.mode)) out.push(row(t('lights.invert'), check('', it.invert, (v) => saveItem(it.id, { invert: v })), t('lights.invertHint')));
  return out;
}

function learnPad(it) {
  GC.lights.learnPad((r) => { pending.delete(it.id); saveItem(it.id, { source: { type: 'gamepad', pad: r.pad, button: r.button } }, true); });
  redraw();
}
function learnMidi(it) {
  GC.lights.learnMidi((b) => { pending.delete(it.id); saveItem(it.id, { source: { type: 'midi', binding: b } }, true); });
  redraw();
}

const chips = new Map(); // light id -> the "on / off" chip of its card, kept up to date while the page is open
function paintChip(chip, on) {
  chip.textContent = t(on ? 'lights.state.on' : 'lights.state.off');
  chip.classList.toggle('on', on);
}

// change the order of the lights (what you see first on the screen)
function move(id, by) {
  const items = [...L().items];
  const i = items.findIndex((x) => x.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
  save({ items }, true);
}

function lightCard(it, index) {
  const chip = h('span', { class: 'lt-live', role: 'status' });
  paintChip(chip, GC.lights.isOn(it.id));
  chips.set(it.id, chip);
  // the usual things are always in view; everything else is in "More options" (closed at first, and it stays as you left it)
  const more = h('details', { class: 'light-more', open: openMore.has(it.id) },
    h('summary', { text: t('lights.more') }),
    row(t('lights.offLabel'), textInput(it.offLabel, LIGHT_LIMITS.offLabel, (v) => saveItem(it.id, { offLabel: v })), t('lights.offLabelHint')),
    row(t('lights.offIcon'), select(OFF_ICONS.map((x) => [x, t('lights.icon.' + x)]), it.offIcon, (v) => saveItem(it.id, { offIcon: v }, true)), t('lights.offIconHint')),
    row(t('lights.offColor'), select([['', t('lights.offColor.same')], ...COLORS.map((x) => [x, t('lights.color.' + x)])], it.offColor, (v) => saveItem(it.id, { offColor: v })), t('lights.offColorHint')),
    row(t('lights.scale'), select(SCALES.map((x) => [x, t('lights.scale.' + x)]), it.scale, (v) => saveItem(it.id, { scale: v }, true)), t('lights.scaleHint')),
    row(t('lights.font'), select(FONTS.map((x) => [x, t('lights.font.' + x)]), it.font, (v) => saveItem(it.id, { font: v }, true))),
    row(t('lights.size'), select(SIZES.map((x) => [x, t('lights.size.' + x)]), it.size, (v) => saveItem(it.id, { size: v }, true)), t('lights.sizeHint')),
    row(t('lights.width'), select(WIDTHS.map((x) => [x, t('lights.width.' + x)]), it.width, (v) => saveItem(it.id, { width: v }, true)), t('lights.widthHint')),
    row(t('lights.box'), check('', it.box, (v) => saveItem(it.id, { box: v }, true)), t('lights.boxHint')),
    row(t('lights.flash'), select(FLASHES.map((x) => [x, t('lights.flash.' + x)]), it.flash, (v) => saveItem(it.id, { flash: v })), t('lights.flashHint')),
    row(t('lights.hold'), h('input', { type: 'number', class: 'num', min: LIGHT_LIMITS.hold[0], max: LIGHT_LIMITS.hold[1], step: 1, value: it.hold, onchange: (e) => saveItem(it.id, { hold: Math.min(LIGHT_LIMITS.hold[1], Math.max(LIGHT_LIMITS.hold[0], Math.round(Number(e.target.value)) || 0)) }, true) }), t('lights.holdHint')));
  more.addEventListener('toggle', () => { if (more.open) openMore.add(it.id); else openMore.delete(it.id); });
  return h('div', { class: 'talk-card light-card' },
    h('h3', {}, it.label || t('lights.unnamed', { n: index + 1 }), ' ', chip),
    row(t('lights.label'), textInput(it.label, LIGHT_LIMITS.label, (v) => saveItem(it.id, { label: v }, true), { placeholder: t('lights.labelPh') })),
    row(t('lights.icon'), select(ICONS.map((x) => [x, t('lights.icon.' + x)]), it.icon, (v) => saveItem(it.id, { icon: v }, true))),
    row(t('lights.color'), select(COLORS.map((x) => [x, t('lights.color.' + x)]), it.color, (v) => saveItem(it.id, { color: v }))),
    ...sourceControls(it),
    more,
    h('div', { class: 'inline-row' },
      btn('↑ ' + t('lights.up'), () => move(it.id, -1), { disabled: index === 0 }),
      btn('↓ ' + t('lights.down'), () => move(it.id, 1), { disabled: index === L().items.length - 1 }),
      btn(t('lights.test'), () => GC.lights.test(it.id)),
      btn(t('common.remove'), () => { GC.lights.cancelLearn(); pending.delete(it.id); save({ items: L().items.filter((x) => x.id !== it.id) }, true); })));
}

function build() {
  chips.clear();
  const s = L();
  const status = GC.lights.status();
  const padLine = status.pads.length ? t('lights.pad.detected', { n: status.pads.length }) + ': ' + status.pads.join(' · ') : t('lights.pad.none');
  return h('section', {},
    h('h2', { text: t('sec.lights') }),
    h('p', { class: 'intro', text: t('lights.intro') }),
    row(t('lights.enabled'), check('', s.enabled, (v) => save({ enabled: v }, true))),
    row(t('lights.layout'), select(LAYOUTS.map((x) => [x, t('lights.layout.' + x)]), s.layout, (v) => save({ layout: v })), t('lights.layoutHint')),
    row(t('lights.dim'), h('input', { type: 'number', class: 'num', min: LIGHT_LIMITS.dimPercent[0], max: LIGHT_LIMITS.dimPercent[1], step: 5, value: s.dimPercent, onchange: (e) => save({ dimPercent: Number(e.target.value) }, true) }), t('lights.dimHint')),
    row(t('lights.devices'), h('div', { class: 'hint', text: padLine }), t('lights.devicesHint')),
    h('h2', { class: 'sub', text: t('lights.items') }),
    ...(s.items.length ? s.items.map(lightCard) : [h('p', { class: 'hint', text: t('lights.empty') })]),
    s.items.length < LIGHT_LIMITS.items
      ? h('div', { class: 'inline-row' }, btn(t('lights.add'), () => save({ items: [...s.items, { label: '', color: 'red', icon: 'dot', source: { type: 'none' } }] }, true)))
      : h('p', { class: 'hint', text: t('lights.limit', { n: LIGHT_LIMITS.items }) }),
    h('p', { class: 'hint', text: t('lights.notValidated') }));
}

GC.lightsSettings = {
  build,
  live: (id, on) => { const chip = chips.get(id); if (chip?.isConnected) paintChip(chip, on); },
  refresh: () => { if (GC.settingsUI.isOpen() && GC.settingsUI.current() === 'lights') redraw(); },
  close: () => { GC.lights?.cancelLearn(); GC.lights?.stopKeyCapture(); }
};

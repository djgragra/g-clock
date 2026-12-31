'use strict';

// The studio dial of Studio Clock. 60 segments, one per minute, fill as the hour goes by
// (green → orange → red); the current minute fills second by second. Stopset markers (ad breaks,
// news, jingles at minutes you choose) are larger segments that turn red as they get close.
// In the centre: the date, the time, and how long to the next stopset (to the end of the hour
// when no stopsets are set). The header shows date and time too.
GC.clock = (() => {
  const M = GC.dialMath;
  const S = GC.schedMath;
  const NS = 'http://www.w3.org/2000/svg';

  // geometry, in viewBox units (700 x 700)
  const C = 350;
  const R_OUT = 318;
  const R_IN = 270;
  const RM_OUT = 346;
  const RM_IN = 250;
  const LABEL_R = 226;
  const GAP = 0.016;
  const NOW_SECONDS = 10; // how long "NOW" shows at the start of a stopset minute

  // the colours of the LED dial (same names as the lights)
  const LED_HEX = { red: '#ff3b2a', green: '#2bff6a', amber: '#ffb800', blue: '#4d8dff', white: '#f2f4f8', orange: '#ff7a1a', purple: '#b469ff', cyan: '#2ee6ff', pink: '#ff5fb0' };
  const LED_R = 318;

  const RED = '#e84a2b';
  const MARK_BLUE = '#3b82f6';

  let tz;
  let hour12 = false;
  let showSeconds = true;
  let style = 'studio';
  let led = { ring: 'green', marks: 'red', digits: 'green', fill: 'up' };
  let leds = [];
  let locale = 'en';
  let dateFmt;
  let dialDateFmt;
  let cfg = { enabled: true, marks: [0, 30], label: 'STOPSET', warnSec: 300, blinkSec: 60, grids: [] };
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let evCfg = { enabled: true, list: [] };
  let builtKey = null; // the stopset minutes the ring was drawn for; it is redrawn when a schedule changes them
  let dayFmt;

  let segs = [];
  let markers = [];
  let sweep;
  const el = {};
  const head = {};
  let last = {};

  const make = (tag, attrs = {}) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };

  // Day of the week and second of the day in the clock's time zone, for schedules and events.
  function zoned(date) {
    const p = {};
    for (const part of dayFmt.formatToParts(date)) p[part.type] = part.value;
    return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), secOfDay: (Number(p.hour) % 24) * 3600 + Number(p.minute) * 60 + Number(p.second) };
  }

  function build(marks) {
    builtKey = style + '|' + marks.join(',');
    const svg = GC.$('dial');
    svg.replaceChildren();
    svg.setAttribute('aria-label', GC.t('dial.aria'));
    segs = [];
    markers = [];
    leds = [];
    svg.classList.toggle('led-dial', style === 'led');
    if (style === 'led') { buildLed(svg); return; }

    const ring = make('g');
    for (let i = 0; i < 60; i++) {
      if (marks.includes(i)) {
        segs.push(null);
        continue;
      }
      const p = make('path', { d: M.arc(C, C, R_IN, R_OUT, M.angle(i) + GAP, M.angle(i + 1) - GAP), class: 'dial-seg' });
      ring.append(p);
      segs.push(p);
    }
    sweep = make('path', { d: '' });
    ring.append(sweep);
    svg.append(ring);

    for (const m of marks) {
      const path = make('path', { d: M.arc(C, C, RM_IN, RM_OUT, M.angle(m) + GAP / 2, M.angle(m + 1) - GAP / 2), fill: MARK_BLUE });
      const mid = M.angle(m) + M.SEG / 2;
      const label = make('text', { class: 'dial-mark', x: (C + LABEL_R * Math.cos(mid)).toFixed(1), y: (C + LABEL_R * Math.sin(mid)).toFixed(1), 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    label.style.fill = 'var(--mark-up)';
      label.textContent = ':' + GC.pad(m);
      svg.append(path, label);
      markers.push({ m, path, label, state: '' });
    }

    svg.classList.toggle('noseconds', !showSeconds);
    el.date = make('text', { class: 'dial-date', x: C, y: 200, 'text-anchor': 'middle' });
    el.time = make('text', { class: 'dial-time', x: C, y: 372, 'text-anchor': 'middle' });
    el.hm = make('tspan', { class: 'hm' });
    el.ss = make('tspan', { class: 'ss' });
    el.pm = make('tspan', { class: 'pm', dx: 10 });
    el.time.append(el.hm, el.ss, el.pm);
    el.label = make('text', { class: 'dial-label', x: C, y: 440, 'text-anchor': 'middle' });
    el.count = make('text', { class: 'dial-count', x: C, y: 512, 'text-anchor': 'middle' });
    svg.append(el.date, el.time, el.label, el.count);
    last = {};
  }

  // The LED dial: 60 dots for the seconds (every fifth one in the marker colour), hours:minutes in the middle, the seconds as a number.
  function buildLed(svg) {
    const ring = make('g');
    for (let i = 0; i < 60; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 60;
      const five = i % 5 === 0;
      const dot = make('circle', { cx: (C + LED_R * Math.cos(a)).toFixed(1), cy: (C + LED_R * Math.sin(a)).toFixed(1), r: five ? 15 : 10, class: 'led-dot' });
      ring.append(dot);
      leds.push({ dot, five, lit: null });
    }
    svg.append(ring);
    svg.classList.toggle('noseconds', !showSeconds);
    el.date = make('text', { class: 'dial-date led-date', x: C, y: 175, 'text-anchor': 'middle' });
    el.time = make('text', { class: 'dial-time led-time', x: C, y: 345, 'text-anchor': 'middle' });
    el.hm = make('tspan', { class: 'hm' });
    el.pm = make('tspan', { class: 'pm', dx: 10 });
    el.time.append(el.hm, el.pm);
    el.ss = make('text', { class: 'led-sec', x: C, y: 455, 'text-anchor': 'middle' });
    el.label = make('text', { class: 'dial-label led-label', x: C, y: 520, 'text-anchor': 'middle' });
    el.count = make('text', { class: 'dial-count led-count', x: C, y: 592, 'text-anchor': 'middle' });
    el.hm.style.fill = LED_HEX[led.digits];
    el.ss.style.fill = LED_HEX[led.digits];
    el.hm.style.filter = `drop-shadow(0 0 10px ${LED_HEX[led.digits]}88)`;
    svg.append(el.date, el.time, el.ss, el.label, el.count);
    last = {};
  }

  function renderLed(second) {
    // the LED at the top is second 0: it is lit from the start of the minute, so at :52 there are 53 LEDs on (0 to 52), and at :59 all 60;
    // counting down, the LEDs go out one by one: 60 at :00 and 1 at :59
    const shown = led.fill === 'down' ? (i) => i >= second : (i) => i <= second;
    for (let i = 0; i < 60; i++) {
      const d = leds[i];
      const lit = shown(i);
      if (d.lit === lit) continue;
      d.lit = lit;
      const colour = LED_HEX[d.five ? led.marks : led.ring];
      d.dot.style.fill = colour;
      d.dot.style.opacity = lit ? '1' : d.five ? '0.32' : '0.13';
      d.dot.style.filter = lit ? `drop-shadow(0 0 6px ${colour})` : 'none';
    }
  }

  function configure(settings, loc) {
    style = settings.dialStyle === 'led' ? 'led' : 'studio';
    led = { ...led, ...(settings.led || {}) };
    tz = settings.timeZone === 'system' ? undefined : settings.timeZone;
    hour12 = settings.hour12;
    showSeconds = settings.showSeconds;
    cfg = settings.breaks;
    evCfg = settings.events;
    locale = GC.latn(loc);
    dayFmt = GC.dtf('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    el.eventBar = GC.$('eventBar');
    for (const id of ['evLabel', 'evTime', 'evCount']) el[id] = GC.$(id);
    dateFmt = GC.dtf(locale, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' });
    dialDateFmt = GC.dtf(locale, { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });
    builtKey = null; // drawn by the next render
    last = {};
    for (const id of ['hTime', 'hDate']) head[id] = GC.$(id);
  }

  const setText = (node, key, text) => {
    if (last[key] !== text) {
      last[key] = text;
      node.textContent = text;
    }
  };

  // 18:00 or 6:00 PM, like the clock
  const eventTime = (min) => (hour12 ? `${Math.floor(min / 60) % 12 || 12}:${GC.pad(min % 60)} ${min < 720 ? 'AM' : 'PM'}` : S.hhmm(min));
  const weekdayName = (i) => GC.dtf(locale, { timeZone: 'UTC', weekday: 'short' }).format(new Date(Date.UTC(2024, 0, 7 + i)));

  // The next fixed event: name, time and a countdown; the one warning turns it red, then "NOW" for a few seconds.
  function renderEvent(z) {
    const active = evCfg.enabled ? S.activeEvent(evCfg, z.day, z.secOfDay, NOW_SECONDS) : null;
    const next = evCfg.enabled && !active ? S.nextEvent(evCfg, z.day, z.secOfDay) : null;
    const shown = active || next;
    if (el.eventBar.hidden === !shown && !shown) return;
    el.eventBar.hidden = !shown;
    if (!shown) return;
    let label;
    let time;
    let count;
    let state;
    if (active) {
      label = active.label;
      time = eventTime(active.time);
      count = GC.t('dial.now');
      state = 'now';
    } else {
      const ahead = Math.floor((z.secOfDay + next.remaining) / 86400); // days from today
      label = next.event.label;
      time = (ahead > 0 ? weekdayName((z.day + ahead) % 7) + ' ' : '') + eventTime(next.event.time);
      count = S.countdown(next.remaining);
      state = S.eventState(next.event, next.remaining);
    }
    setText(el.evLabel, 'evLabel', label);
    setText(el.evTime, 'evTime', time);
    setText(el.evCount, 'evCount', count);
    if (last.evState !== state) {
      last.evState = state;
      el.eventBar.className = 'event-bar ' + state;
    }
  }

  function render(date) {
    if (!dayFmt) return;
    const t = GC.timeText(date, locale, tz, hour12, true);
    const minute = Number(t.m);
    const second = Number(t.s);
    const sec = minute * 60 + second;
    const z = zoned(date);
    // the schedule that applies now decides which minutes are stopsets; the ring is redrawn when they change
    const marks = cfg.enabled ? S.activeMarks(cfg, z.day, z.secOfDay).marks : [];
    if (style + '|' + marks.join(',') !== builtKey) build(marks);
    const blink = second % 2 === 0;

    // header: time and date
    setText(head.hTime, 'hTime', (showSeconds ? t.text : `${t.h}:${t.m}`) + (t.period ? ' ' + t.period : ''));
    setText(head.hDate, 'hDate', dateFmt.format(date));

    // ring: whole minutes behind us
    if (style === 'led') {
      renderLed(second);
    } else if (last.minute !== minute) {
      last.minute = minute;
      for (let i = 0; i < 60; i++) {
        if (!segs[i]) continue;
        // the minutes behind us have their colour; the others keep the dim colour of the theme (class dial-seg)
        if (i < minute) segs[i].style.fill = M.colorFP((i + 1) / 60);
        else segs[i].style.removeProperty('fill');
      }
    }
    // the current minute fills second by second
    if (style !== 'led' && last.sweep !== sec) {
      last.sweep = sec;
      if (segs[minute] && second > 0) {
        const a0 = M.angle(minute) + GAP;
        const a1 = M.angle(minute + 1) - GAP;
        sweep.setAttribute('d', M.arc(C, C, R_IN, R_OUT, a0, a0 + (a1 - a0) * (second / 60)));
        sweep.setAttribute('fill', M.colorFP((minute + second / 60) / 60));
      } else {
        sweep.setAttribute('d', '');
      }
    }
    // stopset markers
    for (const mk of markers) {
      const state = M.markerState(mk.m, sec, cfg.warnSec);
      // the marker blinks in the last blinkSec seconds, like the countdown; steady with "reduce motion"
      const blinking = state === 'active' || (state === 'near' && !reduceMotion.matches && M.countdownState(M.untilMark(mk.m, sec), cfg.warnSec, cfg.blinkSec) === 'blink');
      const key = blinking ? state + (blink ? 'a' : 'b') : state;
      if (key === mk.state) continue;
      mk.state = key;
      const fill = state === 'passed' ? M.colorFP((mk.m + 1) / 60) : state === 'upcoming' ? MARK_BLUE : RED;
      mk.path.setAttribute('fill', fill);
      mk.path.setAttribute('opacity', key === 'activeb' || key === 'nearb' ? '0.3' : '1');
      mk.label.style.fill = state === 'upcoming' ? 'var(--mark-up)' : state === 'passed' ? 'var(--mark-past)' : '#ff6b35';
    }

    // centre: date, time, countdown
    setText(el.date, 'date', dialDateFmt.format(date));
    setText(el.hm, 'hm', `${t.h}:${t.m}`);
    setText(el.ss, 'ss', showSeconds ? (style === 'led' ? t.s : `:${t.s}`) : '');
    setText(el.pm, 'pm', t.period);

    let label;
    let value;
    let state = 'normal';
    if (marks.length) {
      label = cfg.label;
      if (M.flashing(sec, marks, NOW_SECONDS)) {
        value = GC.t('dial.now');
        state = 'now';
      } else {
        const next = M.nextStopset(sec, marks);
        value = GC.mmss(next.remaining);
        state = M.countdownState(next.remaining, cfg.warnSec, cfg.blinkSec);
      }
    } else {
      label = GC.t('dial.endOfHour');
      const left = 3600 - sec;
      value = GC.mmss(left);
      state = M.countdownState(left, cfg.warnSec, cfg.blinkSec);
    }
    setText(el.label, 'label', label);
    setText(el.count, 'count', value);
    renderEvent(z);
    if (last.state !== state) {
      last.state = state;
      el.count.setAttribute('class', 'dial-count ' + state);
    }
  }

  return { configure, render };
})();

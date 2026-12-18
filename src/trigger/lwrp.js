// garage-common: trigger 3
// GPIO input for the trigger module, read from a device that speaks the Livewire Routing Protocol (LWRP): a text
// protocol over TCP. The device answers "ADD GPI" / "ADD GPO" with a block of lines and then reports every change as
//   GPO 1 hHhlh      port number, then one letter per pin:
//                    h / l = steady high / low,  H / L = the pin has just changed (to high / to low)
// Contacts are active low: L = closed, H = open. Pure code (no sockets, no Electron), unit tested; the connection is in
// src/lwrp-client.js. Nothing is ever written to the device except the subscription.

export const GPIO_KINDS = ['GPI', 'GPO'];
export const GPIO_EDGES = ['closed', 'open']; // closed = pin changed to low (L), open = pin changed to high (H)
export const GPIO_PINS = 5;

// One line from the device -> { kind, port, pins } for "GPI 3 lhhHh" / "GPO 12 hhhhL", or null for anything else
// (BEGIN, END, errors, custom messages, malformed lines). Case of the command word is not important.
export function parseGpioLine(line) {
  const m = /^\s*(GP[IO])\s+(\d{1,3})\s+([lhLH]{1,8})\s*$/i.exec(typeof line === 'string' ? line : '');
  if (!m) return null;
  const port = Number(m[2]);
  if (port < 1) return null;
  return { kind: m[1].toUpperCase(), port, pins: m[3] };
}

// The pins that changed in a parsed line: [{ pin: 1-8, edge: 'closed'|'open' }]. Steady letters change nothing, so the
// state block sent after "ADD" never starts the timer.
export function changesOf(parsed) {
  if (!parsed) return [];
  const out = [];
  [...parsed.pins].forEach((c, i) => {
    if (c === 'L') out.push({ pin: i + 1, edge: 'closed' });
    else if (c === 'H') out.push({ pin: i + 1, edge: 'open' });
  });
  return out;
}

// Cuts the bytes of a TCP stream into lines (CR, LF or CRLF). Keeps the incomplete end for the next chunk and never
// grows without limit: a line longer than `max` characters is dropped.
export function createLineSplitter(max = 512) {
  let buf = '';
  return {
    push(chunk) {
      buf += String(chunk);
      const parts = buf.split(/\r\n|\r|\n/);
      buf = parts.pop();
      if (buf.length > max) buf = '';
      return parts.filter((p) => p.length > 0 && p.length <= max);
    },
    reset() { buf = ''; }
  };
}

// A binding is { pin: 1-5, edge: 'closed'|'open' } or null.
export function normalizeGpioBinding(b) {
  if (!b || typeof b !== 'object') return null;
  const pin = Number(b.pin);
  if (!Number.isInteger(pin) || pin < 1 || pin > GPIO_PINS || !GPIO_EDGES.includes(b.edge)) return null;
  return { pin, edge: b.edge };
}

export const sameGpioBinding = (a, b) => !!a && !!b && a.pin === b.pin && a.edge === b.edge;

// "Pin 2 closed" for the Settings screen; the words come from the caller so each language has its own.
export function gpioLabel(b, words = { pin: 'Pin', closed: 'closed', open: 'open' }) {
  const n = normalizeGpioBinding(b);
  return n ? `${words.pin} ${n.pin} · ${words[n.edge]}` : '';
}

// "Learn": the binding a change would create.
export const learnGpioBinding = (change) => normalizeGpioBinding(change);

// What a pin change means. `bindings` has one entry per action name (null = not assigned). A press that sends one
// change for "on" and another for "off" on the same pin (a gate) is two bindings: start = pin 1 closed, stop = pin 1 open.
// In mode 'toggle' only `toggle`, `reset` and the program actions count; in 'separate' `start`, `stop` and the same ones.
// -> { action, name } or null.
export function resolveGpio(mode, bindings, change) {
  if (!bindings || !change) return null;
  const hit = (name) => { const b = normalizeGpioBinding(bindings[name]); return !!b && b.pin === change.pin && b.edge === change.edge; };
  for (const name of ['reset', 'next', 'prev', 'restart']) if (hit(name)) return { action: name, name };
  if (mode === 'toggle') return hit('toggle') ? { action: 'toggle', name: 'toggle' } : null;
  if (hit('start')) return { action: 'start', name: 'start' };
  if (hit('stop')) return { action: 'stop', name: 'stop' };
  return null;
}

// A device address: an IPv4 address, an IPv6 address or a host name; nothing else (no scheme, no path, no port).
export function cleanHost(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length === 0 || s.length > 253) return '';
  if (/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(s)) return s;
  if (/^[0-9A-Fa-f:]+$/.test(s) && s.includes(':')) return s;
  return '';
}

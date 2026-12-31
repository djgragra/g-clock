// garage-common: trigger 4
// Channel state from a console on the network, read with the Livewire control protocol (LWCP): a text protocol over TCP
// (port 4010 on the consoles this was written for). MicTime asks "GET FaCH#1 ON_State" and the console answers
//   INDI FaCH#1 ON_State=ON      (or OFF)
// A channel opening (ON) or closing (OFF) is the signal. Pure code (no sockets, no Electron), unit tested; the
// connection is in src/lwcp-client.js. Nothing is ever written to the console except these read requests.
//
// Source of the message format: the working monitoring script that the user of an Axia Qor.16 with an iQ console
// shared with us (December 2026). No public manual was found: see docs/LWCP-SPEC.md.

export const LWCP_STATES = ['on', 'off'];
export const LWCP_CHANNELS = [1, 99];
export const LWCP_ACTIONS = ['toggle', 'start', 'stop', 'reset', 'next', 'prev', 'restart'];

// The request for the state of channel n (a fader).
export const lwcpGetCommand = (channel) => `GET FaCH#${Number(channel)} ON_State\r\n`;

// One line from the console -> { channel, state: 'on'|'off' } for "INDI FaCH#3 ON_State=ON", or null for anything else.
export function parseLwcpLine(line) {
  const m = /^\s*INDI\s+FaCH#(\d{1,3})\s+ON_State\s*=\s*(ON|OFF)\s*$/i.exec(typeof line === 'string' ? line : '');
  if (!m) return null;
  const channel = Number(m[1]);
  if (channel < LWCP_CHANNELS[0] || channel > LWCP_CHANNELS[1]) return null;
  return { channel, state: m[2].toLowerCase() };
}

// Remembers the last state of each channel. The first answer for a channel is only remembered (the timer must not start
// because the fader was already open when MicTime connected); after that every different answer is a change.
// -> { update(channel, state) -> null | { channel, state }, forget(channel), reset() }
export function createStateTracker() {
  const last = new Map();
  return {
    update(channel, state) {
      const before = last.get(channel);
      last.set(channel, state);
      return before !== undefined && before !== state ? { channel, state } : null;
    },
    forget(channel) { last.delete(channel); },
    reset() { last.clear(); },
    get(channel) { return last.get(channel); }
  };
}

// A binding is { channel: 1-99, state: 'on'|'off' } or null: "when channel N goes on (or off)".
export function normalizeLwcpBinding(b) {
  if (!b || typeof b !== 'object') return null;
  const channel = Number(b.channel);
  if (!Number.isInteger(channel) || channel < LWCP_CHANNELS[0] || channel > LWCP_CHANNELS[1] || !LWCP_STATES.includes(b.state)) return null;
  return { channel, state: b.state };
}

// "Channel 2 · on" for the Settings screen; the words come from the caller so each language has its own.
export function lwcpLabel(b, words = { channel: 'Channel', on: 'on', off: 'off' }) {
  const n = normalizeLwcpBinding(b);
  return n ? `${words.channel} ${n.channel} · ${words[n.state]}` : '';
}

// The channels the bindings need, without repeats, in order: the console is asked about these and no others.
export function channelsOf(bindings) {
  const set = new Set();
  for (const name of LWCP_ACTIONS) { const b = normalizeLwcpBinding(bindings?.[name]); if (b) set.add(b.channel); }
  return [...set].sort((a, b) => a - b);
}

// What a channel change means. Same rules as the pin changes of the GPIO: in mode 'toggle' only `toggle`, `reset` and
// the program actions count; in 'separate' `start`, `stop` and the same ones. A fader that stays open while someone
// speaks is `start` = channel N on and `stop` = channel N off. -> { action, name } or null.
export function resolveLwcp(mode, bindings, change) {
  if (!bindings || !change) return null;
  const hit = (name) => { const b = normalizeLwcpBinding(bindings[name]); return !!b && b.channel === change.channel && b.state === change.state; };
  for (const name of ['reset', 'next', 'prev', 'restart']) if (hit(name)) return { action: name, name };
  if (mode === 'toggle') return hit('toggle') ? { action: 'toggle', name: 'toggle' } : null;
  if (hit('start')) return { action: 'start', name: 'start' };
  if (hit('stop')) return { action: 'stop', name: 'stop' };
  return null;
}

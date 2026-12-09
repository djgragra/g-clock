# Changelog

## 26.12.2 — 2026-12-09

- **Studio lights, fixes after more tests:**
  - **Many lights, any window size.** The text of the lights now gets smaller when there are many of them for the room they have, so none is cut at the top or the bottom (it used to crop the first and the last); if even the smallest size does not fit, the lights scroll. With a window that is tall, the lights beside the dial now go **under the dial** and use the room, instead of leaving half of the window empty. The same empty half in **REC**, in **Clock only** and in **lights only** on a tall window is gone too.
  - **Lights no longer jump.** A light is as big as the longer of its two texts, so switching a light on or off no longer moves the others by a pixel, nor makes a row taller when a long text wraps (in the lights below the dial the clock no longer changes size either).
  - **A new light**: after picking "A gamepad button" you can type the button number straight away, or press *Choose*; before, you had to press a button of the gamepad first.
- **New for each light** (asked for by a user): **double height** (for the light that matters most, such as Mic Live; beside and below the dial: with *lights only* all rows have the same height), **a line of its own** across the whole width, **outline while off** yes or no (no outline and no text is an invisible space that keeps the lights in line), **flashing** while on (slow or fast, and never when the system asks for reduced motion), **stay on for N seconds** after a brief contact such as a door bell, and **Move up / Move down** to change the order.
- **Text size and font for each light** (small to very large; the app font, plain text or monospaced digits), and **details to show** such as a phone number, an e-mail address or a postcode: a light that follows nothing now has room for 48 characters and four new icons (envelope, speech bubble, place, information).
- **Latching lights** for a push button or a macro key that gives only a brief press: *each press switches on / off*, or *one button on, another off*. The light starts off every time G-Clock starts.
- **A fixed text** (a light that follows nothing) and a text for "off" are now shown at full brightness, as if on; before, a fixed text without a text for "off" looked dimmed.
- **ON AIR box on the dial**: *Settings → General → ON AIR box on the dial* switches it off. It shows the mode of the app (ON AIR / REC), not whether the studio is really on air, which is confusing next to a light of your own.
- **Narrow window**: the settings and full-screen buttons always stay in view; the date, the name and the shortcut buttons give way first.
- Thanks to Paul, for the careful testing.
- Tests: 158 unit tests, plus the end-to-end run on the real app, now also with nine lights in three layouts and four window sizes, steady tiles, a tall REC window and a narrow header.

## 26.12.1 — 2026-12-08

- **Studio lights** (Settings → Lights, **off by default**): lights on the Dashboard that follow a signal from the studio, such as ON AIR, Mic Live, phone lines or a door bell. Each light has a text, an optional **text shown while it is off** (for example "Welcome to Studio 1"), an icon, a colour (nine to choose from, and optionally another colour while the light is off), and one thing to follow: a **button of a gamepad** or of a USB "joystick buttons" interface (Windows shows these as a game controller; press *Choose*, then the button, or type the button number), a **MIDI note or controller**, the **MicTime audio level**, or nothing (a fixed message). A contact that is closed while the light must be off can be inverted. Up to 12 lights; the brightness of a light that is off is yours to set, so the screen shows which lights exist.
- **Three layouts**: beside the dial, below it, or **lights only** with no dial, for a small screen above a studio door. Beside the dial and lights only take the place of the headlines and the weather.
- A gamepad needs no system permission. MIDI is allowed only while the lights are on, and nothing is listened to while they are off.
- The lights are part of the backup and of the settings export.
- Light texts are shown exactly as you type them, in capitals or not.
- The Settings page shows the live on / off state of each light, since it covers the lights while you test.
- Thanks to Paul, who suggested the lights and described how his studio uses them.
- Tests: 159 unit tests, plus an end-to-end run on the real app with a simulated gamepad and MIDI input (`dev/e2e-lights.mjs`). A real gamepad or interface was not tried.

## 26.10.6 — 2026-10-24

- **Fix: macOS on Apple Silicon said the app was "damaged".** The Apple Silicon build had a signature that was no longer valid (macOS: "code has no resources but signature indicates they must be present"), and recent macOS versions refuse such an app instead of offering to open it. The app is now signed ad hoc during the build (no Apple account is needed) and the build checks the signature of the app inside each disk image. The first start still shows the usual "unidentified developer" notice: System Settings → Privacy & Security → Open Anyway. If you already downloaded an earlier version and it will not open, run in Terminal: `xattr -cr "/Applications/G-Clock.app" && codesign --force --deep -s - "/Applications/G-Clock.app"`.
- **Recording report as CSV.** The report window has a new **EXPORT .CSV** button next to *Export .TXT*: one row per block (program, date and time, number, block, planned, recorded, difference, takes), in seconds, and a final TOTAL row, for Excel, Numbers or LibreOffice. The file is UTF-8 with a byte-order mark, so accents and other alphabets read correctly; in a spreadsheet set to a language that uses the comma as decimal separator, open it with the import function (Data → From text/CSV) if it lands in one column.
- **Clock only.** Settings → General → *Clock only*, or the key **C** on the On Air screen: the dial alone, with no headlines, ticker, weather or feed status, for a wall screen in the studio. Your feeds, cities and buttons stay as they are and come back when you switch it off. It is saved with the settings and the backup.
- **Blink before a stopset.** Settings → Stopsets → *Blink when seconds left*: how long before a stopset the countdown **and the marker on the dial** blink. 60 s by default (the countdown already blinked in the last minute; now the marker does too); any value up to 1800 s, and 0 switches the blinking off. With "reduce motion" in the system nothing blinks and the colour stays steady.
- **Dependencies**: Electron 44.9.3 (the previous 44.9.0 carried a security advisory about compromised intermediate certificates, GHSA-jr5w-w6x2-84p9) and electron-builder 26.18; `npm audit` now reports no vulnerabilities.
- Tests: 142, plus the end-to-end run on the real app (clock only, blinking with and without "reduce motion", the other checks as before).

## 26.10.5 — 2026-10-17

- **Tip jar card** in Settings → Help & About (at the bottom): a small card with the tip jar of the site, one line and a **Tip jar** button (*Salvadanaio*, *Hucha*) that opens the site page in your browser, in the language of the app. It is only there: nothing in the main window, no pop-ups, no reminders, no counters.
- **Dependencies**: Electron 44.9, electron-store 12 (the settings file is read exactly as before: checked with a file written by the previous version) and the build tools; no known vulnerabilities in what ships with the app.
- Installers are now built on Node 22.
- Tests: 136, plus the end-to-end run on the real app.

## 26.10.4 — 2026-10-16

- **MicTime** (Settings → MicTime, **off by default**): the timer of the [MicTime](https://onairgarage.com/tools/mictime/) app, with the same options, inside G-Clock. The first signal starts the count, the next one stops it, the total stays on screen for a few seconds (or until the next start) and the timer returns to zero. It appears under the dial and, while recording, as a chip in the header. While it is off nothing is listened to: no MIDI, no key, no microphone, and the system permissions are refused.
- **Three kinds of signal**: a **MIDI message** (choose the input; start, stop, reset, next step, previous step and restart on a note, a controller or a program change, with MIDI learn and a monitor of the incoming messages), a **key** you choose (global, working with another program in front where the system allows it, or with the window in front) and the **level of an audio input** (threshold and hold time; only the level is measured, nothing is recorded; off by default). One signal for start and stop, or two. The MIDI message format and connection examples are in the MicTime MIDI specification.
- **Time limits, programs and colours**: a program is a list of steps with a name and a limit (for example Opening 00:45, News 01:00, Interview 03:00), and after every speech the next step is armed by itself; or a single time limit. The figures are grey at zero, change to a warning colour before the limit, to red past it and blink slowly when it is passed by a lot (a steady red frame with "reduce motion"). The four colours can be chosen.
- **Light theme** (Settings → General → Theme): dark (default), light or follow the system.
- **Backup** carries the MicTime settings too (MIDI messages, keys, audio and timer settings, programs, colours); *Add only the missing* adds the talk programs you do not have yet. Nothing about passwords: G-Clock still has none.
- The *Close and install* question now also covers a talk-timer count in progress.
- The signal code (`src/trigger`) is shared with the MicTime app; settings, texts and the end-to-end run are G-Clock's own.
- Thanks to Emanuele, who suggested the idea that became MicTime, first as its own app and now inside G-Clock.
- Tests: 135 (new ones for the MicTime settings, the signal code shared with MicTime, the limit colours, the backup, the theme and the texts in English/Italian/Spanish), plus an end-to-end run on the real app (`dev/e2e-talk.mjs`).

## 26.10.3 — 2026-10-13

- **Fixed events**: events at a time of day (news at 18:00, ad block at 18:20, a guest on air), each on the days you choose. Under the dial the clock shows the next one with a countdown, warns you once (the bar turns red at the number of seconds you set for that event, 60 by default) and says NOW for ten seconds when it is time. Settings → Events. Times are wall-clock times in the clock's time zone.
- **Stopset schedules by day and hour**: other sets of stopset minutes for certain days and hours (for example `0, 20, 40` on weekday afternoons, `15, 45` at the weekend). The first schedule that fits the time of the clock applies, the minutes you already had apply outside them, and the dial redraws itself when a schedule starts or ends. A schedule can run past midnight. Without schedules nothing changes.
- **New logo and look**: the studio dial as a logo (60 minute segments, the current minute lit, a blue stopset marker, the red On Air dot), drawn as SVG; the app icons for Windows, macOS and Linux are generated from it. The interface now has the family look of the other OnAir Garage apps: a header with the logo and a status pill (how many feeds answered), headlines and weather as cards, rounded controls, soft shadows, small transitions that are switched off when the system asks for less motion, and a welcome with the logo when there is no feed yet. Nothing changes in what the clock does.
- **Guided update, the same in every OnAir Garage app**: a thin strip under the header offers **Download and install**, **Remind me later** (24 hours), **Skip this version** and the release notes; a progress bar with a Cancel button; the installer is checked against the published SHA-256 sums. **Close and install** makes a **safety copy** of the settings first (the last 3 are kept), then on Windows closes the app and starts the installer, on macOS opens the disk image, on Linux shows the AppImage; it asks first if the recording timer is running. After the update a **What's new** window shows once. Settings → Updates shows the same states, the last check and **Check now**. The strip never covers the dial: it stays out of the way in full screen and while recording. Nothing is installed without a click.
- **No more `.part` leftovers**: an installer download that is cancelled, stalls, fails or does not match its checksum now always deletes its temporary `.part` file (the file is closed before it is deleted, which Windows requires), and a `.part` left by an earlier run, for example when the app was closed in the middle of a download, is removed at the next start and before the next download.
- **Backup like the other apps** (Settings → Backup): export or import the whole configuration as `g-clock-backup-YYYY-MM-DD.json`; on import you choose **Replace everything** or **Add only the missing items**. The file holds no passwords or keys (G-Clock uses none). Older settings files still import.
- **Signature of the OnAir Garage apps**: a **Help & About** tab with credits, links, **Copy support info** (version, system, language, last update check and last error; never settings, addresses or file names) and **Open logs folder**; Settings tabs in the standard order; daily log files of at most 5 MB, 7 days kept.
- `CLAUDE.md` is now part of the repository and points to the standard the app is built under.
- Tests: 92 (new ones for schedules and events, the backup, the guided update with a fake GitHub including the `.part` cases, the safety copy, the changelog in the package, the logs, the support info, the icon files and the same keys in English/Italian/Spanish).

## 26.10.2 — 2026-10-02

- The studio dial with stopset markers, headlines from the feeds you choose, optional weather, an On Air / Rec switch and the recording timer with programs, blocks and a 3·2·1 pre-roll.

const $ = (s) => document.querySelector(s);
const errorBox = $("#error"),
  settings = $("#settings"),
  keyboard = $("#keyboard");
document.title = $("h1").textContent = game.metadata.name || "Playdate game";
const screenArea = screen.parentElement;
const scaleControl = $("#scale");
scaleControl.value = game.defaultScale ?? "1";
if (game.touchScale && matchMedia("(pointer: coarse) and (hover: none)").matches) {
  scaleControl.value = game.touchScale;
}
const storageKey = "playdate:" + (game.metadata.bundleID || document.title) +
  ":";
const scaleKey = "player-scale:" + storageKey;
try {
  const saved = localStorage.getItem(scaleKey);
  if ([...scaleControl.options].some(option => option.value === saved)) {
    scaleControl.value = saved;
  }
} catch { /* Storage can be unavailable in an embed. */ }
function fitScreen() {
  const available = screenArea.getBoundingClientRect().width;
  const ratio = window.devicePixelRatio || 1;
  // Fractional CSS widths can land just below a whole device pixel in Firefox.
  const availablePixels = Math.round(available * ratio);
  const requested = scaleControl.value === "auto" ? Infinity : Number(scaleControl.value);
  const multiple = Math.min(requested, Math.floor(availablePixels / screen.width));
  screen.style.width = (multiple ? multiple * screen.width / ratio : available) + "px";
}
new ResizeObserver(fitScreen).observe(screenArea);
function applyDisplaySize() {
  const width = scaleControl.value === "auto" ? "100%" :
    Number(scaleControl.value) * screen.width / window.devicePixelRatio + "px";
  $("main").style.setProperty("--player-width", width);
  fitScreen();
}
scaleControl.onchange = () => {
  applyDisplaySize();
  try {
    localStorage.setItem(scaleKey, scaleControl.value);
  } catch { /* Session-only size. */ }
};
function trackPixelRatio() {
  applyDisplaySize();
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    .addEventListener("change", trackPixelRatio, { once: true });
}
trackPixelRatio();
let rate = 30,
  measured = 30,
  angle = 0,
  delta = 0,
  held = 0,
  pressed = 0,
  released = 0;
let editCallback, audio, masterGain, frame, failed = false;
const volumeControl = $("#volume");
const volumeKey = "player-volume:" + storageKey;
try {
  const saved = localStorage.getItem(volumeKey);
  if (saved !== null && /^\d{1,3}$/.test(saved) && Number(saved) <= 100) {
    volumeControl.value = saved;
  }
} catch { /* Storage can be unavailable in an embed. */ }
function showVolume() {
  const label = volumeControl.value + "%";
  $("#volume-level").value = label;
  volumeControl.setAttribute("aria-valuetext", label);
}
showVolume();
volumeControl.oninput = () => {
  showVolume();
  if (masterGain) {
    masterGain.gain.setTargetAtTime(
      volumeControl.valueAsNumber / 100,
      audio.currentTime,
      .005,
    );
  }
  try {
    localStorage.setItem(volumeKey, volumeControl.value);
  } catch { /* Session-only volume. */ }
};
const keys = {
  ArrowLeft: 1,
  ArrowRight: 2,
  ArrowUp: 4,
  ArrowDown: 8,
  KeyX: 16,
  KeyZ: 32,
};
const active = new Map();
const buttons = [...document.querySelectorAll("[data-key]")];
function showControls() {
  const codes = new Set(active.values());
  for (const button of buttons) {
    const code = button.dataset.key;
    button.classList.toggle("held", keys[code] ? Boolean(held & keys[code]) : codes.has(code));
  }
}
const bindingHints = new Map(
  [...document.querySelectorAll("[data-binding]")].map(
    (el) => [el.dataset.binding, el],
  ),
);
function showKeyLabel(code, value) {
  const hint = bindingHints.get(code);
  if (hint && value && [...value].length === 1) {
    const label = value.toUpperCase();
    hint.textContent = ["A", "B"].includes(label) && ["KeyQ", "KeyE"].includes(code)
      ? code.slice(-1)
      : value === " " ? "Space" : label;
  }
}
async function refreshKeyLabels() {
  try {
    const map = await navigator.keyboard?.getLayoutMap();
    if (map) {
      for (const code of bindingHints.keys()) {
        showKeyLabel(code, map.get(code));
      }
    }
  } catch {
    // Embedded players may only receive layout information through key events.
  }
}
refreshKeyLabels();
navigator.keyboard?.addEventListener?.("layoutchange", refreshKeyLabels);
window.addEventListener("focus", refreshKeyLabels);
function input(source, code, down) {
  const before = held;
  if (down && active.get(source) === code) return;
  if (!down && !active.has(source)) return;
  if (down) active.set(source, code);
  else active.delete(source);
  held = 0;
  for (const key of active.values()) held |= typeof key === "number" ? key : keys[key] || 0;
  pressed |= held & ~before;
  released |= before & ~held;
  showControls();
}
function reset() {
  active.clear();
  released |= held;
  held = 0;
  pressed = 0;
  delta = 0;
  showControls();
}
function rotate(d) {
  angle = (angle + d % 360 + 360) % 360;
  delta += d;
}
function report(err) {
  failed = true;
  errorBox.textContent = "Game stopped\n" + (err?.message || err);
  console.error(err);
}
function unlock() {
  if (!audio && window.AudioContext) {
    audio = new AudioContext();
    masterGain = audio.createGain();
    masterGain.gain.value = volumeControl.valueAsNumber / 100;
    masterGain.connect(audio.destination);
  }
  syncAudio();
  for (const note of pendingNotes.values()) playNote(note);
  pendingNotes.clear();
}
function syncAudio() {
  if (audio) (paused() ? audio.suspend() : audio.resume()).catch(console.warn);
}
function paused() {
  return settings.open || keyboard.open || document.hidden;
}
function openMenu() {
  reset();
  settings.showModal();
  syncAudio();
}
$("#menu").onclick = openMenu;
$("#resume").onclick = () => settings.close();
settings.onclose = () => { syncAudio(); screen.focus(); };
keyboard.onclose = () => {
  syncAudio();
  editCallback?.(
    keyboard.querySelector("input").value,
    keyboard.returnValue === "save",
  );
  editCallback = null;
  screen.focus();
};
const pad = $(".dpad");
function steer(e) {
  const rect = pad.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width - .5;
  const y = (e.clientY - rect.top) / rect.height - .5;
  const horizontal = x < -1/6 ? keys.ArrowLeft : x > 1/6 ? keys.ArrowRight : 0;
  const vertical = y < -1/6 ? keys.ArrowUp : y > 1/6 ? keys.ArrowDown : 0;
  input(e.pointerId, horizontal | vertical, true);
}
for (const el of [pad, ...buttons.filter(button => !pad.contains(button))]) {
  el.onpointerdown = (e) => {
    if (paused() || e.button !== 0) return;
    e.preventDefault();
    unlock();
    screen.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    if (el === pad) steer(e);
    else input(e.pointerId, el.dataset.key, true);
  };
  el.onpointerup = el.onpointercancel = el.onlostpointercapture =
    (e) => input(e.pointerId, null, false);
}
pad.onpointermove = (e) => {
  if (pad.hasPointerCapture(e.pointerId) && active.has(e.pointerId)) steer(e);
};
window.addEventListener("keydown", (e) => {
  if (paused() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "Escape") {
    openMenu();
    e.preventDefault();
    return;
  }
  const letter = e.key.toLowerCase();
  let code = e.code;
  if (letter === "a") code = "KeyZ";
  else if (letter === "b") code = "KeyX";
  else if (!(code in keys) && !["KeyQ", "KeyE"].includes(code)) {
    if (letter === "q") code = "KeyQ";
    else if (letter === "e") code = "KeyE";
    else return;
  }
  if (!e.shiftKey && !e.isComposing) showKeyLabel(e.code, e.key);
  e.preventDefault();
  unlock();
  input(e.code, code, true);
});
window.addEventListener("keyup", (e) => input(e.code, e.code, false));
window.addEventListener("blur", reset);
window.addEventListener("pointerdown", unlock);
window.addEventListener("keydown", unlock, { capture: true });
document.addEventListener("visibilitychange", () => { reset(); syncAudio(); });
screen.addEventListener("wheel", (e) => {
  if (!paused()) {
    e.preventDefault();
    rotate(Math.sign(e.deltaY) * 12);
  }
}, { passive: false });
// The simulator holds each noise value for 1/(16 * pitch) seconds.
function noiseSource(pitch, scale, glide, duration) {
  const hz = audio.sampleRate;
  const sweep = scale ? glide : 0;
  const seconds = Math.min(duration, sweep + 1);
  const buffer = audio.createBuffer(
    1,
    Math.max(1, Math.ceil(seconds * hz)),
    hz,
  );
  const samples = buffer.getChannelData(0);
  let phase = 1, word = Math.floor(Math.random() * 65536);
  for (let i = 0; i < samples.length; i++) {
    if (phase >= 1) {
      phase %= 1;
      word = (word >>> 1) | (Math.random() < 0.5 ? 32768 : 0);
    }
    samples[i] = (word < 32768 ? word : word - 65536) / 32768;
    const modulation = sweep > 0
      ? scale * Math.max(0, 1 - i / (hz * sweep))
      : 0;
    phase += Math.min(1, 16 * pitch * 2 ** modulation / hz);
  }
  const src = audio.createBufferSource();
  src.buffer = buffer;
  if (duration > seconds) {
    src.loop = true;
    src.loopStart = sweep;
    src.loopEnd = buffer.duration;
  }
  return src;
}

const voices = new Map();
const pendingNotes = new Map();
const loadingNotes = new Map();
function playNote(note, buffer) {
  const { id, wave, freq, volume, length, when, adsr, scale, glide, cutoff,
    resonance, stereoLeft, stereoRight, sampleKey } = note;
  if (!(freq > 0)) return false;
  if (!audio) {
    pendingNotes.set(id, note);
    return true;
  }
  loadingNotes.delete(id);
  if (sampleKey && !buffer) {
    loadingNotes.set(id, note);
    samples.decode(sampleKey).then(decoded => {
      if (loadingNotes.get(id) === note) playNote(note, decoded.buffer);
    }).catch(error => {
      if (loadingNotes.get(id) === note) loadingNotes.delete(id);
      console.warn("Could not decode " + sampleKey, error);
    });
    return true;
  }
  const start = Math.max(audio.currentTime, when ?? 0);
  const duration = length == null ? Infinity : Math.max(0, length);
  // Very short attack and release ramps soften the edges of zero-time gates,
  // as in the simulator capture. Keep the requested decay when a note ends early.
  const [a, d, s, r] = adsr;
  const attack = Math.max(.005, a), decay = Math.max(0, d);
  const sustain = Math.max(0, Math.min(1, s)), release = Math.max(.005, r);
  const peak = Math.min(1, Math.max(0, volume)) * .635;
  const gain = audio.createGain();
  const level = gain.gain;
  level.setValueAtTime(0, start);
  level.linearRampToValueAtTime(peak, start + attack);
  level.linearRampToValueAtTime(peak * sustain, start + attack + decay);
  const src = buffer ? audio.createBufferSource() : wave === "noise"
    ? noiseSource(freq, scale || 0, glide || 0, duration + release)
    : audio.createOscillator();
  if (buffer) {
    src.buffer = buffer;
    src.playbackRate.value = freq / (440 * 2 ** ((60 - 69) / 12));
  } else if (wave !== "noise") {
    src.type = wave;
    src.frequency.setValueAtTime(
      glide ? freq * 2 ** (scale || 0) : freq,
      start,
    );
    if (glide > 0) {
      src.frequency.exponentialRampToValueAtTime(freq, start + glide);
    }
  }
  if (cutoff) {
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    // Playdate exposes normalized resonance. Web Audio lowpass Q uses dB.
    filter.Q.value = -3 + 15 * Math.max(0, Math.min(1, resonance ?? 0));
    src.connect(filter).connect(gain);
  } else src.connect(gain);
  let stereo;
  if (stereoLeft != null) {
    stereo = stereoOutput(audio, masterGain);
    stereo.levels[0].value = stereoLeft;
    stereo.levels[1].value = stereoRight ?? stereoLeft;
  }
  gain.connect(stereo?.input ?? masterGain);
  let stopTime = Infinity;
  const voice = {
    stereo,
    stop(time) {
      if (time < stopTime) {
        src.stop(time);
        stopTime = time;
      }
    },
    release(time) {
      if (time <= start) { voice.stop(time); return; }
      if (time + release >= stopTime) return;
      // Preserve the attack/decay slope up to the exact note-off sample.
      const elapsed = Math.max(0, time - start);
      const gateLevel = elapsed < attack
        ? peak * elapsed / attack
        : decay > 0
        ? peak * (1 + (sustain - 1) * Math.min(1, (elapsed - attack) / decay))
        : peak * sustain;
      level.cancelScheduledValues(time);
      level.linearRampToValueAtTime(gateLevel, time);
      level.linearRampToValueAtTime(0, time + release);
      voice.stop(time + release);
    },
  };
  const live = voices.get(id) ?? new Set();
  for (const previous of live) previous.stop(start);
  live.add(voice);
  voices.set(id, live);
  src.onended = () => {
    gain.disconnect();
    stereo?.disconnect();
    live.delete(voice);
    if (!live.size) voices.delete(id);
  };
  src.start(start);
  if (Number.isFinite(duration)) voice.release(start + duration);
  return true;
}
const menuItems = [];
const samples = samplePlayback(game.audio, () => audio, () => masterGain);
const web = {
  hasAsset: (path) => {
    const key = path.replace(/\.[^.]+$/, "");
    if (path.endsWith(".png")) return Object.hasOwn(game.images,key);
    if (path.endsWith(".fnt")) return Object.hasOwn(game.fonts,key);
    return Object.hasOwn(game.audio,path) || Object.hasOwn(game.midi,path);
  },
  source: (key) =>
    Object.hasOwn(game.scripts, key)
      ? game.scripts[key].replace(/^\uFEFF/, "")
      : undefined,
  now: () => Math.floor(performance.now()),
  epoch: () => Date.now() - 946684800000,
  date: () => {
    const t = new Date();
    return {
      year: t.getFullYear(),
      month: t.getMonth() + 1,
      day: t.getDate(),
      hour: t.getHours(),
      minute: t.getMinutes(),
      second: t.getSeconds(),
      millisecond: t.getMilliseconds(),
      weekday: t.getDay() + 1,
    };
  },
  rate: (v) => {
    rate = v === 0 ? 60 : Math.min(60, Math.max(1, v));
  },
  refreshRate: () => rate,
  fps: () => Math.round(measured),
  decode: text => JSON.parse(text),
  encode: value => JSON.stringify(value),
  readFile: path => {
    const bundled = Object.hasOwn(game.files, path) ? game.files[path] : undefined;
    try {
      return localStorage.getItem("file:" + storageKey + path) ?? bundled;
    } catch { return bundled; }
  },
  writeFile: (path, text) => {
    try {
      localStorage.setItem("file:" + storageKey + path, text);
      return true;
    } catch { return false; }
  },
  read: (key = "data") => {
    try {
      return JSON.parse(localStorage.getItem(storageKey + (key || "data"))) ??
        undefined;
    } catch {
      return undefined;
    }
  },
  write: (value, key = "data") => {
    try {
      localStorage.setItem(storageKey + (key || "data"), JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  editing: () => keyboard.open,
  edit: (s, cb) => {
    reset();
    editCallback = cb;
    keyboard.returnValue = "cancel";
    keyboard.querySelector("input").value = s;
    keyboard.showModal();
    syncAudio();
  },
  menu: (name, options, value, callback) => {
    const label = document.createElement("label");
    let el;
    if (Array.isArray(options)) {
      el = document.createElement("select");
      for (const opt of options) el.add(new Option(opt, opt));
      el.value = value;
      el.onchange = () => callback(el.value);
    } else if (typeof value === "boolean") {
      el = document.createElement("input");
      el.type = "checkbox";
      el.checked = value;
      el.onchange = () => callback(el.checked);
    } else {
      el = document.createElement("button");
      el.textContent = name;
      el.onclick = () => {
        callback();
        settings.close();
      };
    }
    if (el.tagName !== "BUTTON") label.append(name);
    label.append(el);
    settings.querySelector("section").append(label);
    return menuItems.push(el) - 1;
  },
  menuValue: (id, v) => {
    const el = menuItems[id];
    if (el.type === "checkbox") el.checked = v;
    else el.value = v;
  },
  soundTime: () => audio?.currentTime ?? 0,
  voiceVolume: (id, left, right) => {
    for (const voice of voices.get(id) ?? []) {
      if (voice.stereo) {
        voice.stereo.levels[0].value = left;
        voice.stereo.levels[1].value = right;
      }
    }
    const queued = pendingNotes.get(id) ?? loadingNotes.get(id);
    if (queued) {
      queued.stereoLeft = left;
      queued.stereoRight = right;
    }
  },
  audioAsset: path => {
    const key = assetPath(game.audio, path, [".wav", ".aif", ".aiff"]);
    if (key) return { key, rate: game.audio[key].rate, length: game.audio[key].length };
  },
  samplePlayer: samples.player,
  midi: path => {
    const key = assetPath(game.midi, path, [".mid", ".midi"]);
    if (key) return parseMidi(Uint8Array.from(atob(game.midi[key]), c => c.charCodeAt(0)));
  },
  note: playNote,
  releaseNote: (id, when) => {
    pendingNotes.delete(id);
    loadingNotes.delete(id);
    for (const voice of voices.get(id) ?? []) voice.release(Math.max(audio.currentTime, when ?? 0));
  },
  stopNote: (id) => {
    pendingNotes.delete(id);
    loadingNotes.delete(id);
    for (const voice of voices.get(id) ?? []) voice.stop(audio.currentTime);
  },
};
try {
  await loadGraphics();
  const factory = new wasmoon.LuaFactory(wasmURL);
  if (game.bytecode) {
    for (const [name, encoded] of Object.entries(game.scripts)) {
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
      await factory.mountFile("/scripts/" + name + ".luac", bytes);
    }
  }
  const lua = await factory.createEngine({
    enableProxy: false,
  });
  lua.global.set("web", web);
  lua.global.set("compiledScripts", !!game.bytecode);
  lua.global.set("canvas", graphics);
  lua.global.set("metadata", game.metadata);
  await lua.doString(bootstrap.trimStart());
  frame = lua.global.get("runFrame");
  const soundTick = lua.global.get("updateSequences");
  let previous = 0, next = 0;
  function tick(t) {
    if (failed) return;
    try {
      if (!paused() && audio?.state === "running") {
        samples.tick();
        soundTick(audio.currentTime);
      }
      if (!paused() && t >= next) {
        const dt = Math.min(.1, (t - previous) / 1000);
        const codes = new Set(active.values());
        rotate(
          (Number(codes.has("KeyE")) - Number(codes.has("KeyQ"))) * 180 * dt,
        );
        frame(held, pressed, released, angle, delta);
        presentFrame();
        pressed = released = delta = 0;
        if (dt > 0) measured = measured * .9 + .1 / dt;
        previous = t;
        next = Math.max(next + 1000 / rate, t + 1);
        screen.dataset.ready = "true";
      }
      requestAnimationFrame(tick);
    } catch (err) {
      report(err);
    }
  }
  requestAnimationFrame(tick);
} catch (err) {
  report(err);
}

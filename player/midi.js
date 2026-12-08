export function assetPath(table, path, extensions) {
  const key = path.replace(/^(?:\.\/|\/)+/, "").replace(
    /\.[^.\/]+$/,
    (ext) => ext.toLowerCase(),
  );
  if (Object.hasOwn(table, key)) return key;
  // Dots in a basename are legal; preserve their case when appending an extension.
  const base = path.replace(/^(?:\.\/|\/)+/, "");
  return extensions.map((ext) => base + ext).find((candidate) =>
    Object.hasOwn(table, candidate)
  );
}

export function parseMidi(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0, limit = bytes.length;
  function take(n) {
    if (pos + n > limit) throw Error("Truncated MIDI chunk");
    pos += n;
    return pos - n;
  }
  const u8 = () => bytes[take(1)];
  const u16 = () => view.getUint16(take(2));
  const u32 = () => view.getUint32(take(4));
  const tag = () => String.fromCharCode(...bytes.subarray(take(4), pos));
  function vlq() {
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const b = u8();
      n = n * 128 + (b & 127);
      if (b < 128) return n;
    }
    throw Error("Invalid MIDI delta or length");
  }
  if (tag() !== "MThd") throw Error("Missing MIDI header");
  const header = u32(), format = u16();
  if (header < 6 || format > 1) throw Error("Expected Type 0 or Type 1 MIDI");
  const count = u16(), division = u16();
  if (!division || division >= 32768) {
    throw Error("Expected MIDI quarter-note division");
  }
  take(header - 6);
  const tracks = [], tempos = [{ step: 0, rate: division * 2 }];
  let chunks = 0;
  while (chunks < count) {
    const kind = tag(), size = u32(), end = take(size) + size;
    if (kind !== "MTrk") continue;
    pos -= size;
    limit = end;
    const active = new Map();
    if (!tracks[chunks]) tracks[chunks] = [];
    let step = 0, status = 0;
    while (pos < end) {
      step += vlq();
      if (bytes[pos] >= 128) status = u8();
      if (status === 255) {
        const type = u8(), len = vlq(), i = take(len);
        if (type === 81 && len === 3) {
          const micros = bytes[i] * 65536 + bytes[i + 1] * 256 + bytes[i + 2];
          if (micros) tempos.push({ step, rate: division * 1e6 / micros });
        }
        status = 0;
        if (type === 47) break;
      } else if (status === 240 || status === 247) {
        take(vlq());
        status = 0;
      } else {
        if (status < 128 || status >= 240) {
          throw Error("Invalid MIDI running status");
        }
        const event = status >> 4, note = u8();
        const value = event === 12 || event === 13 ? 0 : u8();
        const key = (status & 15) * 128 + note;
        if (event === 9 && value) {
          const entry = { step, note, length: 0, velocity: value / 127 };
          // A Type 0 chunk multiplexes instruments by channel. Keep channel
          // ten at Lua track ten so games can assign their percussion voices.
          const index = format === 0 ? status & 15 : chunks;
          while (tracks.length <= index) tracks.push([]);
          tracks[index].push(entry);
          if (!active.has(key)) active.set(key, []);
          active.get(key).push(entry);
        } else if (event === 8 || event === 9) {
          const entry = active.get(key)?.shift();
          if (entry) entry.length = step - entry.step;
        }
      }
    }
    for (const queue of active.values()) {
      for (const entry of queue) entry.length = step - entry.step;
    }
    chunks++;
    pos = end;
    limit = bytes.length;
  }
  return { tracks, tempos: tempos.sort((a, b) => a.step - b.step) };
}

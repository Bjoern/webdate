import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execPath, platform } from "node:process";
import { Buffer } from "node:buffer";
import wasmoon from "../player/vendor/index.cjs";
import { audioFormat, audioThreshold } from "../audio-export.mjs";
import { assetPath, parseMidi } from "../player/midi.js";
import { samplePlayback } from "../player/samples.js";

Deno.test("audio and MIDI resolve separately by source name", () => {
  for (const ext of [".wav", ".aif", ".aiff", ".mid", ".midi"]) {
    const table = { ["sfx/laser" + ext]: true };
    for (const path of ["./sfx/laser", "/sfx/laser" + ext.toUpperCase()]) {
      assert.equal(assetPath(table, path, [ext]), "sfx/laser" + ext);
    }
  }
});

Deno.test("audio encoding boundary, PCM override and missing encoder", () => {
  for (const ext of [".wav", ".aiff", ".aif"]) {
    assert.equal(audioFormat(ext, audioThreshold - 1, true, false), "wav");
    assert.equal(audioFormat(ext, audioThreshold, true, false), "m4a");
    assert.equal(audioFormat(ext, audioThreshold, true, true), "wav");
    assert.equal(
      audioFormat(ext, audioThreshold, false, false),
      ext === ".wav" ? "wav" : null,
    );
  }
});

function midiChunk(tag, data) {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([Buffer.from(tag), size, Buffer.from(data)]);
}
function midiFile(type) {
  const tempo = [0, 255, 81, 3, 7, 161, 32]; // 500000 us/quarter
  const change = [0x81, 0, 255, 81, 3, 15, 66, 64];
  const end = [0, 255, 47, 0];
  const notes = [0, 0x90, 60, 127, 0, 64, 64, 0x81, 0, 60, 0, 0, 0x80, 64, 0];
  const tracks = type
    ? [[...tempo, ...change, ...end], [...notes, ...end]]
    : [[...tempo, ...notes, ...change, ...end]];
  return Buffer.concat([
    midiChunk("MThd", [0, type, 0, tracks.length, 0, 96]),
    ...tracks.map((data) => midiChunk("MTrk", data)),
  ]);
}
for (const type of [0, 1]) {
  Deno.test(
    "SMF type " + type + " running status, VLQ, simultaneous notes and tempo",
    () => {
      const { tracks, tempos } = parseMidi(midiFile(type));
      assert.deepEqual(tracks.at(-1), [
        { step: 0, note: 60, length: 128, velocity: 1 },
        { step: 0, note: 64, length: 128, velocity: 64 / 127 },
      ]);
      assert.equal(tracks.length, type + 1);
      assert.deepEqual(tempos.at(-1), { step: type ? 128 : 256, rate: 96 });
      assert.equal(tempos[0].rate, 192);
      assert.throws(() => parseMidi(midiFile(type).subarray(0, -2)));
    },
  );
}

Deno.test("type 0 percussion stays on Playdate track ten", () => {
  const file = Buffer.concat([
    midiChunk("MThd", [0, 0, 0, 1, 0, 96]),
    midiChunk("MTrk", [0, 0x99, 36, 127, 24, 36, 0, 0, 255, 47, 0]),
  ]);
  const { tracks } = parseMidi(file);
  assert.equal(tracks.length, 10);
  assert.equal(tracks[9][0].length, 24);
  assert.deepEqual(tracks[0], []);
});

Deno.test("sample repeats use the audio clock; stop cancels pending decode", async () => {
  let source, decodes = 0, ctx = null;
  const node = () => ({
    connect() {},
    disconnect() {},
    gain: { cancelScheduledValues() {}, setValueAtTime() {} },
  });
  const context = {
    currentTime: 0,
    createGain: node,
    createChannelMerger: node,
    createChannelSplitter: node,
    decodeAudioData(bytes) {
      decodes++;
      assert.equal(bytes.byteLength, 1);
      return Promise.resolve({ duration: 1 });
    },
    createBufferSource() {
      return source = {
        ...node(),
        playbackRate: {},
        start() {},
        stop(time) {
          this.end = time;
        },
      };
    },
  };
  const assets = { tone: { data: "AA==", length: 1 } };
  const engine = samplePlayback(assets, () => ctx, node);
  const events = [];
  const callback = (ev) => events.push(ev);
  const p = engine.player(false);
  p.load("tone");
  p.play(1);
  assert.equal(source, undefined);
  ctx = context;
  engine.tick();
  p.stop();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(source, undefined);
  for (const count of [1, 2, 0]) {
    ctx.currentTime = 0;
    p.play(count, callback);
    assert.equal(source.loop, count !== 1);
    assert.equal(source.end, count || undefined);
    ctx.currentTime = count || 3.5;
    engine.tick();
    if (count) source.onended();
    else {
      assert.equal(p.offset(), .5);
      p.stop();
    }
  }
  assert.equal(decodes, 1);
  assert.deepEqual(events, [
    "finish",
    "loop",
    "finish",
    "loop",
    "loop",
    "loop",
  ]);
});

Deno.test("Lua sequences use the tempo map, allocate voices, loop, seek and stop", async () => {
  const factory = new wasmoon.LuaFactory(
    new URL("../player/vendor/glue.wasm", import.meta.url).href,
  );
  const lua = await factory.createEngine({ enableProxy: false });
  try {
    let calls = 0;
    lua.global.set("web", {
      midi: () => parseMidi(midiFile(1)),
      note: () => calls++,
    });
    await lua.doString(
      await readFile(new URL("../player/sound.lua", import.meta.url), "utf8"),
    );
    await lua.doString(`
      now = 0
      snd = {getCurrentTime=function() return now end, synth={new=function()
        return {playNote=function(...) web.note() end,stop=function() end} end}}
      installSound(snd)
      seq = snd.sequence.new("song")
      assert(seq:getTrackCount()==2 and seq:getLength()==128 and seq:getTempo()==192)
      track = seq:getTrackAtIndex(2)
      assert(track:getPolyphony()==2 and #track:getNotes(0)==2)
      seq:setTempo(128)
      seq:setLoops(0,128,2)
      finished=0
      seq:play(function() finished=finished+1 end)
      function tick(t) now=t; updateSequences(now) end
      tick(.1); tick(1); tick(1.1); tick(2)
      assert(finished==1 and not seq:isPlaying())
    `);
    assert.equal(calls, 4);
    await lua.doString(`
      seq:setLoops(0,128)
      seq:play()
      tick(2.1); tick(3.1)
      assert(seq:isPlaying() and seq:getCurrentStep()==12)
      seq:goToStep(64); assert(seq:getCurrentStep()==64)
      seq:stop(); tick(10); assert(finished==1)
      seq = snd.sequence.new("song")
      seq:getTrackAtIndex(2):addNote(128, 69, 96)
      seq:play(function() finished=finished+1 end)
      tick(10.75)
      assert(seq:getTempo()==96 and seq:getCurrentStep()==136)
      seq:stop(); seq:stop()
      assert(finished==2)
    `);
  } finally {
    lua.global.close();
  }
});

function pcmWave(frames) {
  const b = Buffer.alloc(44 + frames * 2);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(22050, 24);
  b.writeUInt32LE(44100, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(frames * 2, 40);
  return b;
}

Deno.test("HTML and itch.io ZIP embed original names, source frame units and MIDI bytes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "webdate-bundle-test-"));
  try {
    const source = join(dir, "Source");
    await mkdir(source);
    await writeFile(join(source, "main.lua"), "function playdate.update() end");
    await writeFile(join(source, "Title.WAV"), pcmWave(60000));
    await writeFile(join(source, "Title.MIDI"), midiFile(0));
    const exportGame = (path, ...args) =>
      execFileSync(execPath, [
        "run",
        "-A",
        "export.mjs",
        source,
        path,
        ...args,
      ]);
    const html = join(dir, "game.html"), zip = join(dir, "game.zip");
    exportGame(html, "--source", "--no-compress-audio");
    exportGame(zip);
    const zipped = platform === "win32"
      ? execFileSync("tar.exe", ["-xOf", zip, "index.html"])
      : execFileSync("unzip", ["-p", zip, "index.html"], { maxBuffer: 8e6 });
    for (
      const [page, lossless] of [[await readFile(html, "utf8"), true], [
        zipped.toString(),
        false,
      ]]
    ) {
      const game = JSON.parse(page.match(/id="data">([^<]+)<\/script>/)[1]);
      const audio = game.audio["Title.wav"];
      assert.equal(audio.rate, 22050);
      assert.equal(audio.length, 60000 / 22050);
      assert.deepEqual(
        Buffer.from(game.midi["Title.midi"], "base64"),
        midiFile(0),
      );
      const bytes = Buffer.from(audio.data, "base64");
      if (lossless || audio.mime === "audio/wav") {
        assert.deepEqual(bytes, pcmWave(60000));
      } else {
        assert.equal(audio.mime, "audio/mp4");
        assert.equal(bytes.toString("ascii", 4, 8), "ftyp");
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

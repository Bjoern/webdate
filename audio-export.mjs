import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const audioThreshold = 100 * 1024;

export function audioFormat(ext, size, ffmpeg, lossless) {
  if (ext !== ".wav" && !ffmpeg) return null;
  return ffmpeg && !lossless && size >= audioThreshold ? "m4a" : "wav";
}

// Preserve source frame units: decodeAudioData resamples to the device rate.
function metadata(bytes, wav) {
  let rate = 0, frames = 0, align = 0, data = 0, codec;
  for (let i = 12; i + 8 <= bytes.length;) {
    const tag = bytes.toString("ascii", i, i + 4);
    const size = wav ? bytes.readUInt32LE(i + 4) : bytes.readUInt32BE(i + 4);
    i += 8;
    if (size > bytes.length - i) break;
    if (wav && tag === "fmt " && size >= 16) {
      codec = bytes.readUInt16LE(i);
      if (codec === 0xfffe && size >= 40) codec = bytes.readUInt16LE(i + 24);
      rate = bytes.readUInt32LE(i + 4);
      align = bytes.readUInt16LE(i + 12);
    } else if (wav && tag === "data") data = size;
    else if (wav && tag === "fact" && size >= 4) frames = bytes.readUInt32LE(i);
    else if (!wav && tag === "COMM" && size >= 18) {
      frames = bytes.readUInt32BE(i + 2);
      rate = Number(bytes.readBigUInt64BE(i + 10)) *
        2 ** (bytes.readUInt16BE(i + 8) - 16383 - 63);
    }
    i += size + (size % 2);
  }
  return {
    rate,
    length: rate ? (frames || data / (align || 1)) / rate : 0,
    codec,
  };
}

export function createAudioBundler(lossless) {
  const available =
    spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
  let tipped = false;
  return async function bundle(path, ext) {
    const source = await readFile(path);
    const { rate, length, codec } = metadata(source, ext === ".wav");
    let bytes = source;
    let format = audioFormat(ext, bytes.length, available, lossless);
    if (!format) {
      console.warn(
        `Skipping ${path}: AIFF playback requires ffmpeg at export time or conversion to WAV.`,
      );
      return;
    }
    if (
      format === "m4a" || ext !== ".wav" ||
      (available && codec !== 1 && codec !== 3)
    ) {
      const dir = await mkdtemp(join(tmpdir(), "webdate-audio-"));
      try {
        const out = join(dir, "audio." + format);
        const codec = format === "wav"
          ? ["-c:a", "pcm_s16le"]
          : ["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"];
        execFileSync("ffmpeg", [
          "-nostdin",
          "-loglevel",
          "error",
          "-i",
          path,
          "-vn",
          ...codec,
          out,
        ]);
        bytes = await readFile(out);
      } catch (error) {
        if (ext !== ".wav") throw error;
        console.warn(
          `Audio conversion failed for ${path}. Bundling the original WAV.`,
        );
        format = "wav";
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    } else if (
      !available && !lossless && !tipped && bytes.length >= audioThreshold
    ) {
      console.warn("Tip: install ffmpeg for smaller audio exports.");
      tipped = true;
    }
    return {
      rate,
      length,
      mime: format === "wav" ? "audio/wav" : "audio/mp4",
      data: bytes.toString("base64"),
    };
  };
}

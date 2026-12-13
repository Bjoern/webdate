import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { env, execPath } from "node:process";
import { fileURLToPath } from "node:url";
import { runPage } from "./browser.mjs";

// Keep exercising known gaps. Only the specific missing API is expected.
// Export errors, timeouts, browser crashes and unrelated Lua failures always fail.
const knownGaps = new Map([
  ["DrumMachine", "field 'overdrive'"],
  ["Networking/Playdate", "upvalue 'net'"],
  ["Pathfinder", "field 'pathfinder'"],
  ["synth", "method 'setParameter'"],
  ["wavetable", "method 'setWavetable'"],
]);
const sdk = env.PLAYDATE_SDK_PATH;
const root = fileURLToPath(new URL("../", import.meta.url));

// The player sets data-ready after each successful frame, even on a static screen.
async function play(minFrames) {
  const screen = document.querySelector("canvas");
  const error = document.querySelector("#error");
  const inputs = [
    "ArrowRight",
    "KeyZ",
    "KeyX",
    "KeyE",
    "ArrowDown",
    "ArrowLeft",
    "ArrowUp",
    "KeyQ",
    "KeyZ",
  ];
  let frames = 0;
  const observer = new MutationObserver(() => {
    const code = inputs[Math.floor(frames / 4)];
    if (code && frames % 2 === 0) {
      globalThis.dispatchEvent(
        new KeyboardEvent(frames % 4 === 0 ? "keydown" : "keyup", {
          code,
          key: code.replace("Key", "").toLowerCase(),
        }),
      );
    }
    frames++;
  });
  observer.observe(screen, { attributes: true, attributeFilter: ["data-ready"] });
  const deadline = performance.now() + 18000;
  while (!error.textContent && frames < minFrames && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  observer.disconnect();
  return { frames, error: error.textContent || (frames < minFrames ? "Frame timeout" : "") };
}

async function* projects(dir, temp) {
  const single = join(dir, "Single File Examples");
  for (const path of (await readdir(dir, { recursive: true })).sort()) {
    if (basename(path) !== "main.lua") continue;
    const source = dirname(join(dir, path));
    if (source !== single) {
      yield [relative(dir, dirname(source)).replaceAll("\\", "/"), source];
      continue;
    }
    // The SDK's main.lua is a launcher with commented-out imports.
    const stage = join(temp, "Source");
    await mkdir(stage);
    await cp(join(single, "assets"), join(stage, "assets"), { recursive: true });
    for (const file of (await readdir(single)).sort()) {
      if (!file.endsWith(".lua") || file === "main.lua") continue;
      const script = await readFile(join(single, file), "utf8");
      if (!script.includes("playdate.update")) continue;
      await writeFile(join(stage, "main.lua"), script);
      yield [basename(file, ".lua"), stage];
    }
  }
}

Deno.test({
  name: "Official Playdate SDK examples run in Chrome",
  ignore: !sdk,
  async fn() {
    const temp = await mkdtemp(join(tmpdir(), "webdate-sdk-"));
    const output = join(temp, "game.html");
    const failures = [];
    let passed = 0, expected = 0;
    try {
      for await (const [name, source] of projects(join(sdk, "Examples"), temp)) {
        try {
          execFileSync(execPath, [
            "run",
            "-A",
            "export.mjs",
            source,
            output,
            "--source",
            "--no-compress-audio",
          ], { cwd: root, stdio: "pipe", timeout: 60000 });
          const result = await runPage(await readFile(output, "utf8"), temp, play, 40);
          const gap = knownGaps.get(name);
          const error = result.error.replace("Game stopped\n", "").split("\n")[0];
          if (gap && error.endsWith("a nil value (" + gap + ")")) {
            console.log("KNOWN GAP", name, error);
            expected++;
            continue;
          }
          if (result.error) throw Error(error || result.error);
          if (gap) throw Error("Now passes. Remove the known gap for " + name);
          console.log("PASS", name);
          passed++;
        } catch (error) {
          const message = (error.stderr?.toString() || error.message).split(/\r?\n/)[0];
          failures.push(name + " " + message);
          console.log("FAIL", name, message);
        }
      }
      console.log(passed, "passed,", expected, "known gaps,", failures.length, "unexpected failures");
      assert.ok(passed > 0, "No SDK examples completed");
      const version = await readFile(join(sdk, "VERSION.txt"), "utf8").catch(() => "");
      if (version.trim() === "3.1.2") {
        assert.equal(passed + expected + failures.length, 44, "SDK 3.1.2 example discovery changed");
      }
      assert.equal(failures.length, 0, failures.join("\n"));
    } finally {
      await rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
    }
  },
});

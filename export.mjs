import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { argv, env, platform } from "node:process";
import { parseArgs } from "node:util";
import { createAudioBundler } from "./audio-export.mjs";

const { positionals, values } = parseArgs({
  args: argv.slice(2),
  allowPositionals: true,
  options: {
    scale: { type: "string", default: "1" },
    "touch-scale": { type: "string" },
    bytecode: { type: "boolean" },
    source: { type: "boolean" },
    "no-compress-audio": { type: "boolean" },
  },
});
const [input, output] = positionals;
const format = extname(output ?? "").toLowerCase();
if (positionals.length !== 2 || ![".html", ".zip"].includes(format)) {
  throw Error('Usage: deno run -A export.mjs "game/Source" "game.html|game.zip" [--scale 1|2|3|auto] [--touch-scale 1|2|3|auto] [--source | --bytecode] [--no-compress-audio]');
}
if (values.source && values.bytecode) {
  throw Error("Choose either --source or --bytecode.");
}
for (const option of ["scale", "touch-scale"]) {
  if (values[option] !== undefined && !["1", "2", "3", "auto"].includes(values[option])) {
    throw Error(`--${option} must be 1, 2, 3, or auto.`);
  }
}
const root = resolve(input);
const template = (name) =>
  readFile(new URL("player/" + name, import.meta.url), "utf8");
const game = { defaultScale: values.scale, scripts: {}, images: {}, fonts: {}, audio: {}, midi: {}, metadata: {} };
const bundleAudio = createAudioBundler(values["no-compress-audio"]);
if (values["touch-scale"]) game.touchScale = values["touch-scale"];
async function collect(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.name.startsWith(".")) continue;
    if (item.isDirectory()) {
      await collect(path);
      continue;
    }
    if (!item.isFile()) continue;
    const key = relative(root, path).split(sep).join("/");
    const ext = extname(key).toLowerCase();
    const assetKey = key.slice(0, key.length - ext.length) + ext;
    if ([".wav", ".aif", ".aiff"].includes(ext)) {
      const asset = await bundleAudio(path, ext);
      if (asset) game.audio[assetKey] = asset;
    }
    if ([".mid", ".midi"].includes(ext)) {
      game.midi[assetKey] = (await readFile(path)).toString("base64");
    }
    if (key.endsWith(".lua")) {
      game.scripts[key.slice(0, -4)] = await readFile(path, "utf8");
    }
    if (key.endsWith(".png")) {
      game.images[key.slice(0, -4)] = (await readFile(path)).toString("base64");
    }
    if (key.endsWith(".fnt")) {
      game.fonts[key.slice(0, -4)] = await readFile(path, "utf8");
    }
    if (key === "pdxinfo") {
      for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
        const i = line.indexOf("=");
        if (i > 0) {
          game.metadata[line.slice(0, i).trim()] = line.slice(i + 1).trim();
        }
      }
    }
  }
}
await collect(root);
if (!Object.hasOwn(game.scripts, "main")) {
  throw Error("Select the source folder containing main.lua.");
}
const wasm = await readFile(
  new URL("player/vendor/glue.wasm", import.meta.url),
);
if (!values.source) {
  const { default: wasmoon } = await import("./player/vendor/index.cjs");
  const factory = new wasmoon.LuaFactory(new URL("player/vendor/glue.wasm", import.meta.url).href);
  const lua = await factory.createEngine();
  try {
    const compile = lua.doStringSync(`
      return function(source, name)
        local chunk = assert(load(source, name, "t"))
        local file = assert(io.open("/compiled", "wb"))
        assert(file:write(string.dump(chunk, true)))
        assert(file:close())
      end
    `);
    const { module } = await factory.getLuaModule();
    for (const [name, source] of Object.entries(game.scripts)) {
      compile(source.replace(/^\uFEFF/, ""), "@" + name + ".lua");
      game.scripts[name] = Buffer.from(module.FS.readFile("/compiled")).toString("base64");
    }
    game.bytecode = true;
  } finally {
    lua.global.close();
  }
}
const parts = {
  GAME: JSON.stringify(game).replaceAll("<", "\\u003c"),
  LUA: JSON.stringify((await Promise.all(["sprites.lua", "sound.lua", "sdk.lua"].map(template))).join("\n")).replaceAll("<", "\\u003c"),
  WASM: wasm.toString("base64"),
  ENGINE: await template("vendor/index.cjs"),
  GRAPHICS: await template("graphics.js"),
  PLAYER: (await Promise.all(["midi.js", "samples.js", "player.js"].map(template))).join("\n"),
  LICENSE: await template("vendor/LICENSE"),
};
const html = (await template("index.html")).replace(
  /@@(\w+)@@/g,
  (_, key) => parts[key],
);
if (format === ".zip") {
  const staging = await mkdtemp(join(dirname(resolve(output)), ".playdate-export-"));
  try {
    await writeFile(join(staging, "index.html"), html);
    if (platform === "win32") {
      // Windows' own bsdtar writes zips; Git Bash's GNU tar.exe, earlier on its PATH, writes a tar instead
      const tar = join(env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
      execFileSync(tar, ["-acf", "game.zip", "index.html"], { cwd: staging });
    } else {
      execFileSync("zip", ["-q", "game.zip", "index.html"], { cwd: staging });
    }
    await rename(join(staging, "game.zip"), output);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
} else {
  await writeFile(output, html);
}
console.log(`Exported ${game.metadata.name || "Playdate game"} to ${output}`);

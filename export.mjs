import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { argv, platform } from "node:process";
import { parseArgs } from "node:util";

const { positionals, values } = parseArgs({
  args: argv.slice(2),
  allowPositionals: true,
  options: { scale: { type: "string", default: "1" } },
});
const [input, output] = positionals;
const format = extname(output ?? "").toLowerCase();
if (positionals.length !== 2 || ![".html", ".zip"].includes(format)) {
  throw Error('Usage: deno run -A export.mjs "game/Source" "game.html|game.zip" [--scale 1|2|3|auto]');
}
if (!["1", "2", "3", "auto"].includes(values.scale)) {
  throw Error("--scale must be 1, 2, 3, or auto.");
}
const root = resolve(input);
const template = (name) =>
  readFile(new URL("player/" + name, import.meta.url), "utf8");
const game = { defaultScale: values.scale, scripts: {}, images: {}, fonts: {}, metadata: {} };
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
const parts = {
  GAME: JSON.stringify(game).replaceAll("<", "\\u003c"),
  LUA: JSON.stringify(await template("sdk.lua")).replaceAll("<", "\\u003c"),
  WASM: wasm.toString("base64"),
  ENGINE: await template("vendor/index.js"),
  GRAPHICS: await template("graphics.js"),
  PLAYER: await template("player.js"),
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
      execFileSync("tar.exe", ["-acf", "game.zip", "index.html"], { cwd: staging });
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

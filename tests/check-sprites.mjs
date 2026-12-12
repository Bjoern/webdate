import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env, execPath, platform } from "node:process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const chrome = env.CHROME_BIN || ({
  win32: join(
    env.ProgramFiles || "C:/Program Files",
    "Google/Chrome/Application/chrome.exe",
  ),
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  linux: "google-chrome",
})[platform];

async function check(source, flags, demo, temp) {
  const output = join(temp, "game.html");
  const runtimeArgs = globalThis.Deno ? ["run", "-A"] : [];
  execFileSync(execPath, [
    ...runtimeArgs,
    "export.mjs",
    source,
    output,
    ...flags,
  ], { cwd: root });
  const html = await readFile(output, "utf8");

  // Wait for completed game frames before sampling the exported canvas.
  const probe = async function (demo) {
    const canvas = document.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    let previous;
    const deadline = performance.now() + 15000;
    while (performance.now() < deadline) {
      const error = document.querySelector("#error").textContent;
      if (error) return { error };
      if (canvas.dataset.ready) {
        if (!demo) {
          return {
            pixels: [[22, 22], [30, 30], [10, 10], [5, 5], [61,11], [65,11],
              [86,17], [88,17], [101,12], [111,12]].map(([x, y]) =>
              ctx.getImageData(x, y, 1, 1).data[0]
            ),
          };
        }
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        if (previous && frame.some((value, i) => value !== previous[i])) {
          return { animated: true };
        }
        previous = frame;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return { error: "Timed out waiting for the game to render" };
  };
  const page = html.replace("</body>", () =>
    `<script>(${probe})(${demo})
    .then(result => fetch("/result", {method:"POST",body:JSON.stringify(result)}))
    </script></body>`);
  const { promise, resolve, reject } = Promise.withResolvers();
  const server = createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(
        page,
      );
    } else if (req.method === "POST" && req.url === "/result") {
      try {
        let body = "";
        for await (const chunk of req) body += chunk;
        const result = JSON.parse(body);
        res.end();
        resolve(result);
      } catch (error) {
        reject(error);
      }
    } else res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const profile = await mkdtemp(join(temp, "profile-"));
  const child = spawn(chrome, [
    "--headless",
    "--no-first-run",
    "--disable-gpu",
    "--user-data-dir=" + profile,
    "http://127.0.0.1:" + server.address().port,
  ], { stdio: "ignore" });
  const closed = new Promise((done) => child.once("close", done));
  child.once("error", reject);
  child.once(
    "exit",
    (code) =>
      reject(new Error("Chrome exited before reporting a result: " + code)),
  );
  const timeout = setTimeout(
    () => reject(new Error("Chrome did not report a result")),
    30000,
  );
  try {
    const result = await promise;
    assert.ok(!result.error, result.error);
    if (demo) assert.equal(result.animated, true);
    else assert.deepEqual(result.pixels, [0, 255, 255, 0, 255, 0, 0, 255, 255, 0]);
    console.log("PASS", source, flags.includes("--source") ? "source" : "bytecode");
  } finally {
    clearTimeout(timeout);
    server.close();
    server.closeAllConnections();
    child.kill();
    await closed;
  }
}

const temp = await mkdtemp(join(tmpdir(), "webdate-sprites-"));
try {
  for (const flags of [[], ["--source"]]) {
    await check("tests/sprites", flags, false, temp);
  }
  if (env.PLAYDATE_SDK_PATH) {
    const example = join(
      env.PLAYDATE_SDK_PATH,
      "Examples",
      "SpriteCollisionMasks",
      "Source",
    );
    assert.ok(
      existsSync(join(example, "main.lua")),
      "SDK example missing at " + example,
    );
    await check(example, [], true, temp);
    const sdkFixture = join(temp,"sdk-fixture");
    await mkdir(sdkFixture);
    await copyFile(join(env.PLAYDATE_SDK_PATH,"Examples","Single File Examples","assets",
      "link","tiles-table-16-16.png"),join(sdkFixture,"tiles-table-16-16.png"));
    const fixture = await readFile(join(root,"tests/sprites/main.lua"),"utf8");
    await writeFile(join(sdkFixture,"main.lua"), `
      import "CoreLibs/math"
      import("CoreLibs/logic.lua")
      import 'CoreLibs/assets/crank/crank-notice-bubble-1x.png'
      assert(playdate.graphics.image.new("CoreLibs/assets/crank/crank-notice-bubble-1x"))
      local prefix = "CoreLibs/"
      import(prefix .. "easing")
      assert(playdate.math.lerp(1,5,0.5) == 3)
      assert(playdate.math.logic.xor(true,false))
      assert(playdate.easingFunctions.linear(1,0,10,2) == 5)
      local sheet = playdate.graphics.imagetable.new("tiles")
      local columns,rows = sheet:getSize()
      assert(columns > 1 and rows > 1 and #sheet == columns*rows)
      assert(sheet[#sheet]:getSize() == 16 and sheet:getImage(columns,rows) == sheet[#sheet])
    ` + fixture);
    for (const flags of [[], ["--source"]]) {
      await check(sdkFixture,[...flags,"--sdk-lib","CoreLibs/easing"],false,temp);
    }
  }
} finally {
  await rm(temp, {
    recursive: true,
    force: true,
    maxRetries: 8,
    retryDelay: 200,
  });
}

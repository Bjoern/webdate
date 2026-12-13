import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env, execPath } from "node:process";
import wasmoon from "../player/vendor/index.cjs";
import { preprocessLua } from "../lua-export.mjs";

function luaFactory() {
  return new wasmoon.LuaFactory(new URL("../player/vendor/glue.wasm", import.meta.url).href);
}

Deno.test("Lua strings and comments remain byte-for-byte intact", () => {
  const input = [
    "local a = 'it\\'s += \"CoreLibs/foo\"'",
    'local b = "escaped \\" -= import \'CoreLibs/foo\'"',
    "local c = [[ *= import 'CoreLibs/foo' ]]",
    "local d = [==[ ]] /= import 'CoreLibs/foo' ]==]",
    "-- x += import 'CoreLibs/foo'",
    "--[[ x *= 1",
    "import 'CoreLibs/foo' ]]",
    "--[=[ ]] x /= 2 ]=]",
  ].join("\r\n");
  const { source, imports } = preprocessLua(input + "\r\nx += 2 -- x -= 1");
  assert.ok(source.startsWith(input + "\r\nx = x + ("));
  assert.ok(source.endsWith(") -- x -= 1"));
  assert.equal(imports.size, 0);
});

Deno.test("Lua 5.4 evaluates compound expressions once and preserves debug lines", async () => {
  const input = [
    "local x, a, b = 3, 4, 6",
    "x *= a + b; x /= 1 + 2",
    "local self = {vx = 20}",
    "if true then self.vx -= (x)end",
    "local calls, grid = 0, {{2}}",
    "local function nextIdx() calls += 1 return 1 end",
    "grid[nextIdx()][ -- keep this",
    "  nextIdx()",
    "] += -- and this",
    "  math.max(a, b)",
    "  + (function() local n=1 n *= 2 return n end)()",
    "assert(x == 10 and self.vx == 10 and calls == 2 and grid[1][1] == 10)",
    "assert(debug.getinfo(1, 'l').currentline == 13)",
    "local function moveTo(a,b) assert(a==12 and b==7) end",
    "moveTo(x += 2, self.vx -= 3)",
    "assert(x==12 and self.vx==7)",
  ].join("\r\n");
  const { source } = preprocessLua(input);
  assert.deepEqual(source.match(/[\r\n]+/g), input.match(/[\r\n]+/g));
  const lua = await luaFactory().createEngine();
  try {
    assert.equal(lua.doStringSync("return _VERSION"), "Lua 5.4");
    lua.doStringSync(source);
  } finally {
    lua.global.close();
  }
});

for (const mode of ["--source", "--bytecode"]) {
  Deno.test("export and run normalized imports " + mode, async () => {
    const dir = await mkdtemp(join(tmpdir(), "webdate-lua-"));
    const root = join(dir, "Source"), html = join(dir, "game.html");
    try {
      await mkdir(join(root, "foo"), { recursive: true });
      await mkdir(join(dir, "CoreLibs"));
      await writeFile(
        join(root, "main.lua"),
        `
        count = 0
        import "foo/bar"
        import 'foo/bar.lua'
        import("./foo/bar")
        import('/foo/bar.lua')
        import "./CoreLibs/object.lua"
        import -- comment
          ("/CoreLibs/example.lua")
        import './CoreLibs/example'
        assert(count == 7)
        local ok, err = pcall(import, "./CoreLibs/missing.lua")
        assert(not ok and err:find("CoreLibs/missing", 1, true))
        function playdate.update() end
      `,
      );
      await writeFile(join(root, "foo", "bar.lua"), 'count += 1 import "/main.lua"');
      await writeFile(join(dir, "CoreLibs", "example.lua"), "count += 2 import('./CoreLibs/extra.lua')");
      await writeFile(join(dir, "CoreLibs", "extra.lua"), "count += 4");
      execFileSync(execPath, ["run", "-A", "export.mjs", root, html, mode], {
        env: { ...env, PLAYDATE_SDK_PATH: dir },
      });
      const page = await readFile(html, "utf8");
      const game = JSON.parse(page.match(/id="data">([^<]+)<\/script>/)[1]);
      const factory = luaFactory();
      assert.equal(!!game.bytecode, mode === "--bytecode");
      if (game.bytecode) {
        for (const [name, data] of Object.entries(game.scripts)) {
          await factory.mountFile("/scripts/" + name + ".luac", Buffer.from(data, "base64"));
        }
      }
      const lua = await factory.createEngine({ enableProxy: false });
      try {
        lua.global.set("compiledScripts", !!game.bytecode);
        lua.global.set("web", { now: () => 0, source: (name) => game.scripts[name] });
        lua.doStringSync("canvas={} function installSprites() end function installSound() end");
        lua.doStringSync(await readFile(new URL("../player/sdk.lua", import.meta.url), "utf8"));
      } finally {
        lua.global.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

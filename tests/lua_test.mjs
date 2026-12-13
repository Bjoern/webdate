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
    "-- x %= import 'CoreLibs/foo'",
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
    "grid[nextIdx()][1] %= a + b - 3",
    "assert(calls == 3 and grid[1][1] == 3)",
    "local bits=21 bits //= 2 + 1 assert(bits==7)",
    "bits <<= 2 bits >>= 1 assert(bits==14)",
    "bits &= 6 bits |= 1 assert(bits==7)",
    "bits ^= 1 + 1 assert(bits==49)",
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
        count %= 3 + 2
        assert(count == 2)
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

Deno.test("Webdate timers, input dispatch, geometry and text streams", async () => {
  const lua = await luaFactory().createEngine({ enableProxy: false });
  try {
    const bootstrap = await Promise.all(
      ["geometry", "tilemap", "sprites", "sound", "sdk"].map((name) =>
        readFile(new URL("../player/" + name + ".lua", import.meta.url), "utf8")
      ),
    );
    lua.doStringSync(`
      local clock, files = 0, {}
      web = {
        source=function() return "function playdate.update() end" end,
        now=function() return clock end,
        writeFile=function(path,s) files[path]=s return true end,
        readFile=function(path) return files[path] end,
      }
      canvas = {}
      ${bootstrap.join("\n")}

      local original=table.create(2,0)
      original[1],original[2]={},original
      local clone=table.deepcopy(original)
      assert(clone[2]==clone and clone[1]~=original[1])
      assert(table.indexOfElement(table.shallowcopy(original),original)==2)
      local synth=playdate.sound.synth.new()
      synth:setWaveform(playdate.sound.kWaveSawtooth)
      synth:setVolume(.25)
      web.note=function(note) assert(note.wave=="sawtooth" and note.volume==.25) end
      synth:playNote(220)
      assert(synth:getVolume()==.25)
      local timer=playdate.timer
      local tween=timer.new(100,10,30)
      tween.delay=10
      tween.reverses=true
      local ended=0
      tween.timerEndedCallback=function(t) assert(t==tween) ended=ended+1 end
      clock=60 timer.updateTimers()
      assert(tween.value==20 and tween.timeLeft==50)
      tween:pause()
      clock=80 timer.updateTimers()
      assert(tween.value==20)
      tween:start()
      clock=130 timer.updateTimers()
      assert(tween.value==30 and ended==0)
      clock=230 timer.updateTimers()
      assert(tween.value==10 and ended==1 and #timer.allTimers()==0)
      local ticks=0
      local repeatKey=timer.keyRepeatTimerWithDelay(30,10,function(n) ticks=ticks+n end,2)
      assert(ticks==2)
      clock=260 timer.updateTimers()
      clock=270 timer.updateTimers()
      repeatKey:remove()
      clock=300 timer.updateTimers()
      assert(ticks==6)

      local hits,frames=0,0
      function playdate.update() frames=frames+1 end
      function playdate.AButtonDown() hits=hits+1 end
      playdate.wait(20)
      playdate.inputHandlers.push({rightButtonDown=function() hits=hits+10 end})
      runFrame(34,34,0,0,0)
      assert(playdate.buttonIsPressed("right") and playdate.buttonJustPressed("A"))
      assert(frames==0 and hits==11)
      playdate.inputHandlers.push({},true)
      clock=320 runFrame(32,32,0,0,0)
      assert(frames==1 and hits==11)
      playdate.inputHandlers.pop()
      playdate.inputHandlers.pop()

      local geo=playdate.geometry
      local path=geo.polygon.new(0,0,3,0,3,4)
      assert(path:length()==7 and path:pointOnPolygon(5).y==2)
      local transform=geo.affineTransform.new()
      transform:rotate(90)
      transform:translate(6,1)
      local p=(path*transform):getPointAt(3)
      assert(math.abs(p.x-2)<1e-6 and math.abs(p.y-4)<1e-6)
      local arc=geo.arc.new(3,4,10,0,90)
      assert(math.abs(arc:pointOnArc(arc:length()).x-13)<1e-6)

      local file=playdate.file
      local out=file.open("x",file.kFileWrite)
      out:write("a\\rb\\nc\\r\\nd")
      assert(out:close())
      local input=file.open("./x")
      for _,s in ipairs({"a","b","c","d"}) do assert(input:readline()==s) end
      assert(input:readline()==nil)
      input:close()
    `);
  } finally {
    lua.global.close();
  }
});

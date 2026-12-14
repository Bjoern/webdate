# Webdate

Run a Playdate Lua game in a browser and upload it to itch.io. The exporter bundles your game scripts, PNG images, bitmap fonts, a Lua 5.4 WebAssembly runtime, and a browser implementation of the supported SDK calls into one HTML file. The file opens directly in Chrome and works offline.

## Try Webdate in your browser

See Webdate in action on itch.io with [Lelem’s Lair](https://tichy.itch.io/lelemslair) and [I Ching: Book of Changes](https://tichy.itch.io/i-ching).

## Set up Webdate

**Tested on Windows. Webdate is untested on macOS and Linux.** The export and test commands use syntax shared by PowerShell, Bash and Zsh unless labeled for a specific shell.

For a basic HTML export, you only need [Deno 2](https://docs.deno.com/runtime/getting_started/installation/). Pick the installation command for your platform.

- **Windows with WinGet** — `winget install DenoLand.Deno`
- **macOS with Homebrew** — `brew install deno`
- **Linux** — `curl -fsSL https://deno.land/install.sh | sh`

Open a new terminal in this repository and run `deno --version` to check the installation. Create the local build directory once with `mkdir target`. Git ignores everything inside it.

| Task | Additional tools |
| --- | --- |
| Export a ZIP | Windows uses the built-in `tar.exe`. On macOS and Linux, put `zip` on your `PATH`. |
| Convert AIFF or compress large WAV files | Install `ffmpeg`. See [Audio assets](#audio-assets) for details. |
| Bundle additional CoreLibs or run official examples | Install the [Playdate SDK](https://play.date/dev/) and [set the SDK path](#set-the-sdk-path). |
| Run the tests | The ZIP test also needs `unzip` on macOS and Linux. Browser tests require Chrome. |

## Export a game

Pass the game source folder containing `main.lua` as the first argument and the output filename as the second. Include `pdxinfo` to supply the game title and bundle ID.

```sh
deno run -A export.mjs "../My Game/Source" "target/my-game.html"
```

Open the resulting HTML file to play. Re-run the command after changing the game. By default, Webdate compiles every game script to stripped Lua bytecode for both HTML and ZIP exports. Existing commands that specify `--bytecode` still work. Players can inspect the bytecode, string constants, images, and fonts. For a limited demo, export from a folder containing only the demo content.

Add `--source` to include readable Lua and comments, for example when publishing the source or debugging with line numbers.

```sh
deno run -A export.mjs "../My Game/Source" "target/my-game.html" --source
```

## Put it on itch.io

Export directly to a ZIP and choose its starting display size with `--scale`:

```sh
deno run -A export.mjs "../My Game/Source" "target/my-game.zip" --scale 1 --touch-scale 2
```

Choose `1` (default), `2`, `3`, or `auto` for the largest whole multiple that fits. The optional `--touch-scale` sets a separate starting size for devices whose primary input is coarse and cannot hover, such as most phones and tablets. The example starts at 1× on a desktop with a mouse and 2× on a phone. Both options also work for HTML output. A player's saved menu preference takes priority. ZIP creation uses the built-in Windows `tar.exe` or the `zip` command on macOS and Linux.

Edit your game's page, choose **HTML** under **Kind of project**, and upload the generated HTML file or the generated ZIP. Mark the web upload **This file will be played in the browser**. Your device build can be a separate downloadable upload. For an in-page player, start with an **800 × 600** embed and preview the page. A ZIP needs the HTML file named `index.html` at its root. [itch.io HTML5 upload guide](https://itch.io/docs/creators/html5)

After testing the game on a phone, enable **Mobile friendly** under **Embed options** on the itch.io project page. This setting removes itch.io’s mobile compatibility warning. The `--touch-scale` flag controls the display size once the game starts.

## Controls

| Playdate | Browser |
| --- | --- |
| D-pad | Arrow keys or on-screen arrows |
| A / B | Press the letters A / B, or use Z / X on QWERTY (Y / X on German QWERTZ). |
| Crank | Hold Q / E or the curved-arrow buttons, or scroll over the screen |
| System menu | Escape or Menu |

On a phone, slide one thumb around the D-pad to steer. Corners give diagonal movement and the center is neutral. Use the other thumb for A and B. Turn the phone sideways to put the controls on either side of the screen.

The footer shows the alternate button keys and crank keys for the active layout when the browser provides a keyboard layout map. Otherwise, labels update as you press the keys. On standard French AZERTY, W / X are the alternate buttons and Q / E turn the crank.

At 1×, each game pixel occupies one device pixel (400 × 240). Under **Menu → Display size**, choose 1×, 2×, 3×, or **Largest that fits**. The player remembers your choice per game when storage is available. If your chosen size is too wide, the player uses the largest whole multiple that fits. It scales fractionally only when even 1× is too wide.

Open **Menu → Volume** to adjust all game audio from 0% (mute) to 100%. The browser remembers the setting per game when local storage is available.

Click inside the embed to give it keyboard focus. Sound starts after the first interaction. Opening the menu pauses the game. Saves use browser local storage keyed by the game's bundle ID and datastore filename. Storage availability in an embedded page depends on the browser's privacy settings.

## Compatibility

**39 of 44 official Playdate SDK 3.1.2 examples passed** the [browser smoke test](#run-the-tests). Each passing example completed 40 player frames in headless Chrome with simulated button and crank input. This checks startup and early runtime behavior. Full gameplay, visual fidelity and audio quality still need manual testing.

The ratings apply to the features named in each row. See [Currently supported](#currently-supported) for implementation details and [Run the tests](#run-the-tests) for the five failing examples.

| Feature | Status | What to expect in Webdate |
| --- | --- | --- |
| Lua source and imports | ✅ Supported | Lua 5.4, all 11 Playdate compound assignments and once-only imports relative to `Source/`. |
| Game loop and timers | ✅ Supported | Frame updates, delayed callbacks, interpolation, repeats, reversals and key repeat. |
| Sprites and tilemaps | ✅ Supported | Image transforms, layers, rectangular collisions, overlap queries and tilemap walls. |
| CoreLibs and animation | 🟡 Partial | Five libraries are built in. Other modules, including `CoreLibs/animator`, need the installed SDK at export time and may depend on missing APIs. |
| Buttons, crank and keyboard | 🟡 Partial | Buttons and crank rotation work. The crank always reports undocked. The browser keyboard ignores capitalization settings. |
| Graphics, text and geometry | 🟡 Partial | Drawing, image transforms, text layout and basic geometry work. Browser fonts, sampled drawing, noise and dithering can differ from hardware. |
| Audio and MIDI | 🟡 Partial | Sample playback, basic synths and MIDI work. Overdrive, wavetable synthesis and some synth parameters are missing. |
| Files and saved games | 🟡 Partial | Bundled JSON, text streams and browser-backed saves work. Binary file access and directory operations are missing. |
| Networking and pathfinding | ❌ Unsupported | The `playdate.network` and `playdate.pathfinder` APIs are unavailable. |
| Video, microphone and motion | ❌ Unsupported | No SDK video playback or microphone capture. The accelerometer always returns `(0, 0, 1)`. |
| Compiled or native games | ❌ Unsupported | Webdate requires Lua source. It cannot load compiled `.pdx` bundles, native C extensions or Pulp projects. |

### Audio assets

Place PCM WAV samples and music in the game's `Source` folder. Both HTML and ZIP exports embed the audio. WAVs under 100 KiB stay in their original format for gapless effects. With `ffmpeg` on your PATH, the exporter encodes larger files as 128 kbps AAC in M4A. Without it, large WAVs are bundled unchanged. AIFF (`.aif` or `.aiff`) needs ffmpeg at export time, or you can convert it to WAV beforehand.

Use `--no-compress-audio` to keep WAVs and convert AIFF to PCM WAV. For example:

```sh
deno run -A export.mjs "../My Game/Source" "target/my-game.zip" --no-compress-audio
```

Lua can use the original path with or without its extension. For example, `playdate.sound.fileplayer.new("music/title")` loads `Source/music/title.aiff` even after transcoding. The browser decodes each used file into memory, so long music tracks can need substantially more RAM than their export size.

A Playdate Lua project can use the same source folder for two builds:

| Where you want to play | What to build |
| --- | --- |
| Playdate console or Panic’s Playdate Simulator | Use the Playdate SDK compiler (`pdc`) to build a `.pdx` bundle. [Playdate SDK guide](https://sdk.play.date/3.1.1/) |
| Web browser, including an itch.io embed | Run Webdate on the folder containing `main.lua`. It packages the game, its assets, and a browser player as HTML or an itch.io ZIP. |

The browser needs its own build because it needs a Lua runtime and an implementation of the Playdate API. Your game still calls the same functions. For example, `playdate.graphics.drawLine(...)` draws on the console through the Playdate SDK. In the browser, Webdate handles that call by drawing on an HTML canvas.

Webdate takes Lua source as input and runs standard Lua 5.4, including `<const>`.

### Currently supported

- Playdate compound assignments (`+=`, `-=`, `*=`, `/=`, `//=`, `%=`, `<<=`, `>>=`, `&=`, `|=`, `^=`) on variables, fields and indexed values. The exporter preserves source line numbers and evaluates each index once.
- Playdate `import` with single or double quotes and optional parentheses. Paths resolve from `Source/`. For example, `import "foo/bar"`, `import './foo/bar.lua'` and `import("/foo/bar")` load the same module once. Webdate provides `CoreLibs/object`, `graphics`, `keyboard`, `sprites` and `timer` directly.
- Game update loop, button and crank callbacks, stacked input handlers, game menus, display scaling and inversion. Timers support delays, interpolation, pausing, repeating, reversing and key repeat.
- Aligned and wrapped text, centered and anchored images, rotation, scaling, tiling, sampled drawing, image masks, stencils, blur, fades and Perlin noise.
- Arcs, polygon paths, basic affine transforms, sprite animators and overlapping sprite pairs. Import `CoreLibs/animator` with the SDK installed to construct animators.
- Basic drawing, clipping, patterns, offscreen images, bitmap font atlases, and PNG image tables supplied as individual frames or a packed `name-table-width-height.png` sheet.
- Tilemaps support drawing and editing tiles, drawing a source rectangle, attaching a map to a sprite, and generating collision rectangles or wall sprites.
- Image sprites support independent horizontal and vertical scale, clockwise rotation, center anchors, and z-order. Custom draw and background callbacks receive the damaged area. Call `sprite:markDirty()` when custom drawing or the contents of an attached image change, or use `gfx.sprite.setAlwaysRedraw(true)` for a continuously redrawn scene.
- Rectangular sprite hitboxes, collision groups and masks, and per-sprite collision responses. `checkCollisions` and `moveWithCollisions` check the path to the destination and support slide, bounce, freeze, and overlap.
- Query hitboxes by point, rectangle, or line segment. Detailed line queries return entry and exit points and their fractional distances along the segment. Collision points, vectors, and rectangles support coordinate access and geometry methods such as `:unpack()` and `:copy()`.
- CoreLibs object declarations with `class(...).extends(...)`, superclass initialization, and `:isa()`, including sprite subclasses.
- With `PLAYDATE_SDK_PATH` set at export time, literal imports such as `import "CoreLibs/math"` bundle the installed Lua module and its literal CoreLibs dependencies. For a computed import path, pass `--sdk-lib CoreLibs/name` for each additional module. The exported game runs offline. SDK modules go through the same Lua preprocessor as game scripts and still depend on the browser player's API coverage.
- Basic synth sounds, note entry, and JSON-compatible datastore tables.
- The exporter embeds **all `.json` files in the game source folder**. Keep private data outside that folder. Games can read them with `playdate.file.open` and `json.decode`. Text writes and appends use browser storage scoped to the game. Binary files and directory operations are unsupported.
- Sample and file players with stereo volume, rate, offsets, playback ranges, finite or endless looping, and callbacks.
- Synth-driven Type 0 and Type 1 MIDI sequences (`.mid` and `.midi`) with quarter-note timing, tempo changes, editable tracks, and polyphonic instruments.

### Not yet supported

- Compiled `.pdx` bundles, native C extensions, and Pulp projects.
- Libraries that depend on missing native APIs, SDK-specific Lua syntax, or unsupported asset formats need porting.
- Motion input. The accelerometer always returns a stationary reading.

System fonts fall back to a browser font. Text layout, sampled drawing, noise, dithering, audio envelopes and keyboard layout can differ from hardware. Some dither modes use a Bayer approximation. Unsupported SDK calls surface as Lua errors in the player.

## Set the SDK path

Skip this step if your game only uses Webdate’s built-in libraries and you don't need the official examples. Panic provides [SDK downloads for Windows, macOS and Linux](https://play.date/dev/).

Set `PLAYDATE_SDK_PATH` to the SDK folder containing `CoreLibs` and `Examples`. Replace the example path with your installation directory. The setting applies to the current terminal session. The second command exports Panic’s `SpriteCollisionMasks` example so you can check the setup.

**Windows (PowerShell)**

```powershell
$env:PLAYDATE_SDK_PATH = "$HOME\Documents\PlaydateSDK"
deno run -A export.mjs "$env:PLAYDATE_SDK_PATH/Examples/SpriteCollisionMasks/Source" "target/sprite-masks.html"
```

**macOS and Linux (Bash or Zsh)**

```sh
export PLAYDATE_SDK_PATH="/path/to/PlaydateSDK"
deno run -A export.mjs "$PLAYDATE_SDK_PATH/Examples/SpriteCollisionMasks/Source" "target/sprite-masks.html"
```

Open `target/sprite-masks.html` in Chrome. You should see sprites moving and bouncing off walls.

Use `player/sdk.lua` for Lua-side SDK behavior, `player/sprites.lua` for sprites and collisions, `player/graphics.js` for Canvas rendering, and `player/player.js` for the update loop, input, sound, storage, and browser UI.

## Run the tests

```sh
deno test -A tests
deno run -A tests/check-sprites.mjs
```

With [the SDK path set](#set-the-sdk-path), the standard Deno test command includes the [official example smoke test](tests/sdk_test.mjs). Without that variable Deno marks the SDK test as ignored.

The browser tests look for Chrome in the standard installation location on Windows and macOS, and for `google-chrome` on the Linux `PATH`. To override this, set `CHROME_BIN` to the browser executable before running the tests. Use `$env:CHROME_BIN = "C:\path\to\chrome.exe"` in PowerShell or `export CHROME_BIN="/path/to/chrome"` in Bash or Zsh.

The SDK test discovers projects in `Examples/` and stages each runnable single-file demo with its assets in a temporary directory. It leaves the installed SDK unchanged. Each source export runs in headless Chrome for 40 player frames with simulated directional, A, B and crank input. This catches startup and early runtime errors. It cannot verify complete gameplay, graphics fidelity or audio quality.

For SDK 3.1.2 the suite covers 44 examples. It runs these five known failures and checks for the specific missing API. Any other error, timeout or unexpected success fails the test. Remove the corresponding entry from `knownGaps` when support lands.

| Example | First missing API |
| --- | --- |
| DrumMachine | `playdate.sound.overdrive` |
| Networking/Playdate | `playdate.network` |
| Pathfinder | `playdate.pathfinder` |
| synth | `synth:setParameter()` |
| wavetable | `synth:setWavetable()` |

The separate sprite runner exports the [sprite fixture](tests/sprites/main.lua) as both bytecode and source. It checks collisions, geometry, line queries, redraw callbacks, and canvas pixels in headless Chrome. With `PLAYDATE_SDK_PATH` set, it also checks the SDK’s packed tile sheet, CoreLibs imports, and animation in the unmodified `SpriteCollisionMasks` example.

The bundled runtime is [Wasmoon 1.16.0](https://github.com/ceifa/wasmoon) with its MIT license in `player/vendor/LICENSE`. Its WebAssembly module includes [Lua](https://www.lua.org/license.html). Webdate is distributed under the [MIT license](LICENSE).

*Webdate is an independent, unofficial open-source project and is not affiliated with, endorsed by, or sponsored by Panic Inc. "Playdate" is a trademark of Panic Inc.*

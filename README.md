# Webdate

Run a Playdate Lua game in a browser and upload it to itch.io. The exporter bundles your game scripts, PNG images, bitmap fonts, a Lua 5.4 WebAssembly runtime, and a browser implementation of the supported SDK calls into one HTML file. The file opens directly in Chrome and works offline.

## Export a game

Install Deno 2 and open a terminal in this repository. Pass the game source folder containing `main.lua` as the first argument and the output filename as the second. Create the local build directory once with `mkdir target`. Git ignores everything inside it. Include `pdxinfo` to supply the game title and bundle ID.

```powershell
deno run -A export.mjs "../My Game/Source" "target/my-game.html"
```

Open the resulting HTML file to play. Re-run the command after changing the game. By default, Webdate compiles every game script to stripped Lua bytecode for both HTML and ZIP exports. Existing commands that specify `--bytecode` still work. Players can inspect the bytecode, string constants, images, and fonts. For a limited demo, export from a folder containing only the demo content.

Add `--source` to include readable Lua and comments, for example when publishing the source or debugging with line numbers.

```powershell
deno run -A export.mjs "../My Game/Source" "target/my-game.html" --source
```

## Put it on itch.io

Export directly to a ZIP and choose its starting display size with `--scale`:

```powershell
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

A Playdate Lua project can use the same source folder for two builds:

| Where you want to play | What to build |
| --- | --- |
| Playdate console or Panic’s Playdate Simulator | Use the Playdate SDK compiler (`pdc`) to build a `.pdx` bundle. [Playdate SDK guide](https://sdk.play.date/3.1.1/) |
| Web browser, including an itch.io embed | Run Webdate on the folder containing `main.lua`. It packages the game, its assets, and a browser player as HTML or an itch.io ZIP. |

The browser needs its own build because it needs a Lua runtime and an implementation of the Playdate API. Your game still calls the same functions. For example, `playdate.graphics.drawLine(...)` draws on the console through the Playdate SDK. In the browser, Webdate handles that call by drawing on an HTML canvas.

Webdate requires Lua source as input. Compiled `.pdx` bundles, native C extensions, and Pulp projects are unsupported. The browser runtime uses standard Lua 5.4, including `<const>`. Games that use Playdate-specific syntax or unsupported SDK calls may need source changes.

The supported SDK features include the update loop, input, crank, basic drawing, clipping, patterns, offscreen images, individual PNG image-table frames, bitmap font atlases, basic synth sounds, delayed callbacks, game menus, note entry, and JSON-compatible datastore tables. Fonts fall back to a browser font where game code requests a system font. Canvas rasterization, audio envelopes, and keyboard layout differ from hardware. The accelerometer returns a stationary reading. Sprite and collision systems, general CoreLibs class support, sample playback, and arbitrary SDK libraries are outside the current implementation. Unsupported calls surface as Lua errors in the player.

Use `player/sdk.lua` for Lua-side SDK behavior, `player/graphics.js` for Canvas rendering, and `player/player.js` for the update loop, input, sound, storage, and browser UI.

The bundled runtime is [Wasmoon 1.16.0](https://github.com/ceifa/wasmoon) with its MIT license in `player/vendor/LICENSE`. Its WebAssembly module includes [Lua](https://www.lua.org/license.html). Webdate is distributed under the [MIT license](LICENSE).

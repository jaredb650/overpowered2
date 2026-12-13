# OP2 demo performance

Run `npm run perf:report` on the owner's computer for the last 24 hours, or `npm run perf:report -- 2` for two hours. Use `npm run --silent perf:report -- 48 --json` to read individual windows. The maximum is 720 hours. The read key lives outside the checkout at `~/.config/op2/performance.key`. Never put it in a URL, a Vite variable, a screenshot or the game.

Each visit starts when the game finishes initialization. Loading a new map or refreshing creates a new ID. This is a count of reporting page loads, including menu-only visits, and cannot identify people or tell whether they came from Discord. A boot failure, an opt-out, an ad blocker or a lost upload can leave gaps. Public submissions can be spoofed.

The first gameplay window covers 10 seconds, then 30 seconds each. A pause, hidden tab or exit ends the window and attempts to send at least two seconds of play. Very short windows are discarded. Each page sends at most 240 reports. Hardware and settings are browser-reported, with zero or unknown for unavailable device fields. Screen size is in CSS pixels. GPU names are reduced to recognized models or families. Memory is the approximate deviceMemory hint in GiB. The graphics preset and actual internal render size are sampled at the end of the window.

- The first table identifies each visit by a short random prefix. Times are Puerto Rico time at the end of the selected window.
- The second table puts the lowest window FPS first. Average FPS is total frames divided by total sampled time for that visit. Other figures show the window with the lowest FPS. The 1% low is 1000 divided by mean frame time in the slowest 1% of frames, rounded up to at least one frame.
- Frame times use visible animation callbacks. CPU ms is mean elapsed game-loop work, including render submission and any stalls. It cannot isolate GPU time. Spikes count intervals of at least 50 ms. Draws are averaged and enemies are the peak alive count. Ping uses the latest round trip for a guest or PvP client, or the slowest connected guest for a host.
- Compare the same scene and hardware across presets. If average FPS looks fine, inspect raw windows for bad lows or high ping.

## Deployment

The demo sends text/plain POSTs to the dedicated op2-performance Worker only on the game domain. The loading notice and Settings → Privacy let players switch it off. The initial choice respects an existing error-report opt-out, Do Not Track, Global Privacy Control and unavailable storage. No persistent visitor ID, raw user agent, lobby, player name, location or IP is written to reports. Cloudflare processes the connection and the Worker uses a minute-scoped digest for rate limiting. PR and unknown countries are skipped before storage. Cloudflare's own traffic analytics are separate.

The Worker uses a private R2 bucket named op2-performance with a 30-day delete lifecycle rule, public access disabled and Worker logs disabled. Every object stores a validated sample in custom metadata for paged reads. The read endpoint also excludes expired samples. The game does not have read credentials. Re-deploy from the repo root with an authenticated Wrangler using `wrangler deploy --config tools/performance/wrangler.jsonc`. Provision READ_KEY with `wrangler secret put READ_KEY --config tools/performance/wrangler.jsonc < ~/.config/op2/performance.key`. Keep the map and contract allowlists in worker.js current when releasing new content. Run `npx vitest run --no-fs-module-cache tools/performance` before deploying either side.

## Cross-browser checks

Build with `OP2_DEMO_BUILD=1 npm run build`, then use `npm run perf:browsers` with Playwright Chromium, Firefox and WebKit installed. Run a subset with `npm run perf:browsers -- chromium firefox`. Use a display or Xvfb and `OP2_HEADED=1` when Firefox cannot create a WebGL 2 context headlessly. The runner uses fresh profiles and intercepts game requests against local files. No demo reports are sent.

For Opera GX, Chrome Stable or Microsoft Edge, supply dedicated test executables in `OP2_GX_BIN`, `OP2_CHROME_BIN` or `OP2_EDGE_BIN` and use the names `gx chrome edge`. Avoid personal browser installations. `OP2_WEBKIT_BIN`, `OP2_FIREFOX_BIN` and `OP2_CHROMIUM_BIN` can also override Playwright paths. WebKit on Linux is an engine check only. Its reported platform and GPU may be masked.

Each browser runs the seeded Crucible scenario for 20 seconds. Set `OP2_SECONDS`, `OP2_WIDTH`, `OP2_HEIGHT`, `OP2_QUALITY` (0–3) or `OP2_DIST` to compare the same conditions. Omit quality to test startup selection. Dynamic resolution is enabled. Record external load, run in both orders and compare frame times alongside render scale and peak enemy count. `spikes` counts frame intervals of at least 50 ms, and `low` is the 1% low. Boot time includes local asset delivery and shader compilation. The runner fails on boot or game errors, lost rendering context, frame timeout or a missed optional `OP2_MIN_FPS` threshold.

Check the reported renderer before comparing. For controlled Linux tests only, `OP2_ANGLE=gl-egl` requests the host GPU through EGL and `OP2_ANGLE=swiftshader` forces software rendering in Chromium-based engines. These flags override normal graphics selection. Test with default settings on native systems too.

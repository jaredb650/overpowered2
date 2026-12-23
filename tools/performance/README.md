# OP2 demo performance

Run `npm run perf:report` on the owner's computer for the last 24 hours, or `npm run perf:report -- 2` for two hours. Use `npm run --silent perf:report -- 48 --json` to read individual windows. The maximum is 720 hours. The read key lives outside the checkout at `~/.config/op2/performance.key`. Never put it in a URL, a Vite variable, a screenshot or the game.

Use Settings → Performance to read the eight-character visit ID while performance reporting is on. The ID changes with each page load. Find your own visit with `npm run perf:report -- 24 --visit=1234abcd`. No region or player identity is stored.

Use `npm run perf:report -- 48 --systems` to compare sessions grouped by build, OS, browser version, GPU, thread count, memory hint, role, contract, map and graphics preset. FPS uses total frames divided by elapsed play. Average megapixels use the time-weighted render sizes. Hitches per minute count frames of at least 50 ms. Worst low is the lowest window's 1% low. Check sample sizes and resolutions before attributing a difference to hardware.

Use `npm run perf:report -- 24 --windows` for the timeline. Detailed windows include median, 95th and 99th percentile frame intervals in ms, peak game-loop time, average triangles per frame, minimum resolution scale, and the texture and geometry counts and mission beat at the end. These counts cannot establish VRAM use. Older builds only provide the original counters. Performance reports cover visible gameplay on the published demo with reporting enabled. Local development and sandbox pages are excluded.

Each visit starts when the game finishes initialization. Loading a new map or refreshing creates a new ID. This is a count of reporting page loads, including menu-only visits, and cannot identify people or tell whether they came from Discord. A boot failure, an opt-out, an ad blocker or a lost upload can leave gaps. Public submissions can be spoofed.

The first gameplay window covers 10 seconds, then 30 seconds each. A pause, hidden tab or exit ends the window and attempts to send at least two seconds of play. Very short windows are discarded. Each page sends at most 240 reports. Hardware and settings are browser-reported, with zero or unknown for unavailable device fields. Screen size is in CSS pixels. GPU names are reduced to recognized models or families. Memory is the approximate deviceMemory hint in GiB. The graphics preset and actual internal render size are sampled at the end of the window.

- The first table identifies each visit by a short random prefix. Times are Puerto Rico time at the end of the selected window.
- The second table puts the lowest window FPS first. Average FPS is total frames divided by total sampled time for that visit. Other figures show the window with the lowest FPS. The 1% low is 1000 divided by mean frame time in the slowest 1% of frames, rounded up to at least one frame.
- Frame times use visible animation callbacks. CPU ms is mean elapsed game-loop work, including render submission and any stalls. It cannot isolate GPU time. Spikes count intervals of at least 50 ms. Draws are averaged and enemies are the peak alive count. Ping uses the latest round trip for a guest or PvP client, or the slowest connected guest for a host.
- Compare the same scene and hardware across presets. If average FPS looks fine, inspect raw windows for bad lows or high ping.

## Deployment

The demo sends text/plain POSTs to the dedicated op2-performance Worker only on the game domain. The loading notice and Settings → Privacy let players switch it off. The initial choice respects an existing error-report opt-out, Do Not Track, Global Privacy Control and unavailable storage. No persistent visitor ID, raw user agent, lobby, player name, location or IP is written to reports. Cloudflare processes the connection and the Worker uses a minute-scoped digest for rate limiting. All regions including Puerto Rico are accepted, even when the country is unknown. Cloudflare's own traffic analytics are separate.

The Worker uses a private R2 bucket named op2-performance with a 30-day delete lifecycle rule, public access disabled and Worker logs disabled. Every object stores a validated sample in custom metadata for paged reads. The read endpoint also excludes expired samples. The game does not have read credentials. Re-deploy from the repo root with an authenticated Wrangler using `wrangler deploy --config tools/performance/wrangler.jsonc`. Provision READ_KEY with `wrangler secret put READ_KEY --config tools/performance/wrangler.jsonc < ~/.config/op2/performance.key`. Keep the map and contract allowlists in worker.js current when releasing new content. Run `npx vitest run --no-fs-module-cache tools/performance` before deploying either side.

## Cross-browser checks

Build with `OP2_DEMO_BUILD=1 npm run build`, then use `npm run perf:browsers` with Playwright Chromium, Firefox and WebKit installed. Run a subset with `npm run perf:browsers -- chromium firefox`. Use a display or Xvfb and `OP2_HEADED=1` when Firefox cannot create a WebGL 2 context headlessly. The runner uses fresh profiles and intercepts game requests against local files. No demo reports are sent.

For Opera GX, Chrome Stable or Microsoft Edge, supply dedicated test executables in `OP2_GX_BIN`, `OP2_CHROME_BIN` or `OP2_EDGE_BIN` and use the names `gx chrome edge`. Avoid personal browser installations. `OP2_WEBKIT_BIN`, `OP2_FIREFOX_BIN` and `OP2_CHROMIUM_BIN` can also override Playwright paths. WebKit on Linux is an engine check only. Its reported platform and GPU may be masked.

Each browser runs the seeded Crucible scenario for 20 seconds. Set `OP2_SECONDS`, `OP2_WIDTH`, `OP2_HEIGHT`, `OP2_QUALITY` (0–3) or `OP2_DIST` to compare the same conditions. Omit quality to test startup selection. Dynamic resolution is enabled. Record external load, run in both orders and compare frame times alongside render scale and peak enemy count. `spikes` counts frame intervals of at least 50 ms, and `low` is the 1% low. Boot time includes local asset delivery and shader compilation. The runner fails on boot or game errors, lost rendering context, frame timeout or a missed optional `OP2_MIN_FPS` threshold.

Check the reported renderer before comparing. For controlled Linux tests only, `OP2_ANGLE=gl-egl` requests the host GPU through EGL and `OP2_ANGLE=swiftshader` forces software rendering in Chromium-based engines. These flags override normal graphics selection. Test with default settings on native systems too.

## Diagnosing a slow session

Open **Settings → Performance** after playing for at least seven seconds. **Copy performance summary** copies a short, local description for the player to paste if they choose. Settings changed after the sample are labeled separately. Copying never sends a report. The panel works offline and with performance reports disabled. It adds no fields to the Cloudflare payload.

Auto uses the active WebGL renderer and cautious hints about available threads and memory. It never assumes a specific amount of VRAM, and it never picks Ultra. Known software rasterizers start on Low. Recognized integrated or mobile graphics, or both a low thread count and low reported memory, start on Medium, with Low for combinations of these limits. Unknown hardware starts on High unless both resource hints are low. Older saves with numeric quality stay manual. Select Auto in the graphics row to opt back in. Manual effects settings stay separate.

**Adaptive optimization is off by default**, including for players who already use Auto. Auto chooses a starting preset. Resolution and effect budgets then stay fixed unless the player enables adaptive optimization in Settings → Performance or accepts the one-time offer. Turning it off restores the preset’s full resolution and effect budgets. Manual presets stay selected.

The local monitor skips the first 2.5 seconds of visible play after starting or resuming. It looks at adjacent four-second windows. Two windows with the same sustained local slowdown or repeated stalls can qualify for an offer at the next solo pause, end screen or main menu. An isolated hitch, a steady frame cap or high ping alone cannot trigger it. No active fight or live multiplayer pause is interrupted. The game records the offer as declined before displaying it, so dismissing, reloading or restoring Defaults cannot bring it back. Only Enable opts in. The choice is separate from graphics and reporting preferences in browser storage under `op2.adaptive.v1`. Clearing site data or using a new profile starts fresh. When storage is blocked the prompt is skipped and the switch still works for that page.

**With adaptive optimization enabled**, Auto can step down one preset on a solo pause or return to the menu if both windows stay below 46 FPS, at least 45% of frames exceed 22 ms, and internal resolution is at or below 78% for at least 70% of frames. Heavy game-loop work and steady 30 FPS pacing get separate advice. Hidden tabs, menu frames and long suspensions break the sequence. Shader-changing Auto decisions never run mid-fight or during a live multiplayer pause. Dynamic resolution and the physics governor can respond during play. Auto steps last for the current page. A fresh load checks the device again.

| Symptom | Check first |
| --- | --- |
| Very low FPS everywhere | Check the reported adapter. For Software, enable browser graphics acceleration and relaunch. In Opera check WebGL 2 and the renderer in `opera://gpu`. If WebGL fails entirely the game may never reach the panel. Check the graphics driver, remote desktop and browser restrictions. |
| A gaming PC reports Intel UHD or another integrated chip | If another GPU is installed, select the browser in [Windows graphics settings](https://support.microsoft.com/en-us/windows/hardware/display-graphics/optimizations-for-windowed-games-in-windows-11), pick High performance and reopen the browser. |
| Low FPS with a short game-loop time and reduced render size | Compare the same scene on Medium and High. Ultra uses four-sample MSAA and heavier reflections. Inspect the actual render size before blaming monitor resolution. Browser zoom, display scale and fullscreen can change pixel demand. |
| Steady frame cap or intermittent slowdown | Check refresh and frame limits, energy saving, power mode, temperature, [GX Control](https://www.opera.com/gx/features/gx-control) CPU and RAM limits, busy tabs, streaming, screen recording and overlays. Compare a clean profile and the same scene in another browser. The game cannot see these switches or diagnose throttling directly. |
| Crowds, impacts or later waves get slower | Use **Reduce effects**. It lowers physical bodies, persistent mess and gore without increasing an already lighter setting. Check wide FOV, enemy count and whether the player is hosting. Compare the same map and wave. |
| Good average FPS, poor 1% low or long worst frames | Repeat once after assets and shaders have warmed. Check whether the hitches follow a first effect, entering an area, increasing memory use or moving the mouse. For mouse-only trouble compare raw movement and a lower polling rate. |
| Smooth frames but delayed hits or rubber-banding | Check ping, packet loss, host load, Wi-Fi, VPNs, downloads and network limits. Two readings of 150 ms or more trigger a warning. Host ping shows the slowest guest. Ping alone cannot rule out jitter or lost packets. Compare solo and multiplayer. |
| Slow initial load only | Check asset requests and music fetches separately from gameplay. Compare a second load and confirm the build ID. Startup failures can precede any telemetry. |

Hardware details are browser hints. [WebGL renderer information](https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_debug_renderer_info) can be masked, [memory](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/deviceMemory) is approximate, and [hardware concurrency](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/hardwareConcurrency) can be limited. The frame classifications help choose the next test. A slow frame by itself cannot identify a specific browser setting.

## Playtest diagnostics

Deploy the updated Worker before Pages. The previous validator rejects new startup stages and longer stacks. Keep the existing private bucket, read key, write limiter and 30-day bucket lifecycle. Verify the lifecycle covers the whole bucket, including the new `diagnostics/` prefix. The old performance routes and their data remain unchanged. Use an authenticated Wrangler from the repository root.

```sh
npx vitest run --no-fs-module-cache tools/performance
npx wrangler deploy --config tools/performance/wrangler.jsonc
npm run perf:issues -- 1
```

A successful read can return zero visits. A 404 means the new Worker route is absent. Then publish the demo through the existing Pages workflow. The inline recorder runs only in a built demo on the two production origins, outside sandboxes. To exercise the actual bundle without sending a single live event, use `OP2_DIST=<demo-build-directory> npm run perf:recovery`. It routes all requests locally, blocks the entry module, tests F8 with an image, forces WebGL context loss at the first GPU wait and during gameplay, tests safe retry, and breaks a real fragment shader. With local private maps it also verifies the call chain reaches the texture baker.

### Triage

- `npm run perf:issues -- 48` shows 48 hours of counts by build, issue groups, affected visits and feedback. The default is 24 hours and the maximum is 720. The IDs match the performance report. Each page load generates a new ID.
- `npm run --silent perf:issues -- 48 --html > "$HOME/op2-issues.html"` creates a searchable offline dashboard. Expand a visit to inspect the timeline. Times are UTC and `ms` is elapsed page time. `--json` exports the full records. Keep exports private and outside the web root. Treat notes and images as untrusted player submissions. Local exports are outside the bucket retention policy.
- The startup table separates visits that reached the menu or gameplay, reported incidents, exits and silent starts. After three minutes without a new record, a claimed game tab with no outcome appears under likely incomplete starts, grouped by build and last milestone. A launch alone is unconfirmed because another tab may be running the game. A checkpoint marks the start of work. It cannot prove which operation caused a later reset.
- For a shader failure, inspect the build, shader ID, stage, compiler and linker results and up to 32 game bundle locations. Logs are filtered and limited to 1,536 characters each. Shader IDs include a hash of the program sources. The game never uploads the shader sources or hooks the browser console. The last 100 milestones and selected warning and error codes give context for failures.
- Check fatal errors first. Loading checkpoints identify the last observed stage even if the tab died before it could upload an exception. A visible load with no progress for over a minute can send a stall event if the event loop still runs. An interrupted visit is an uncleared checkpoint seen at the next game start. This can also be a browser exit. No fatal recorded is not proof of success. Missing events, blocked uploads, time-window boundaries and spoofed submissions can affect counts.
- F8 sends the player's note only when they press Send. The optional preview comes from the game canvas after a draw. It excludes the surrounding desktop and DOM overlays. Automatic events never include screenshots, typed notes, raw exception messages, query strings or arbitrary stack text. Both demo report settings must be on. Disabling either clears the crash retry and active checkpoint. The client saves the first shader failure, first ordinary startup error, stall and fatal separately before sending. An unsent record gets one retry after five seconds and can be retried on a later launch within 24 hours. The event ID stays the same. Checkpoints have a separate rate limit so repeated starts leave capacity for errors. Both routes accept visits from all regions.

### Source maps

The Pages job moves hidden JS maps outside the web root before packaging and fails if any maps remain. Set a strong random GitHub Actions secret named `OP2_MAP_KEY` to retain an encrypted debug artifact for 30 days. Without the secret no map artifact is uploaded. Keep the matching key outside the repository. For the matching release, download the debug artifact and use a private directory. OpenSSL prompts for the key.

```sh
mkdir -m 700 "$HOME/op2-maps"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in maps.enc | tar xz -C "$HOME/op2-maps"
OP2_MAPS="$HOME/op2-maps" npm run --silent perf:issues -- 48 --html > "$HOME/op2-issues.html"
```

The report resolves matching hashed JS locations to files and lines locally. Unmatched frames retain their bundle coordinates. For a local verification build set `OP2_PRIVATE_MAPS=1 OP2_DEMO_BUILD=1` and point `OP2_MAPS` at its assets directory. Never publish that directory with the maps present.

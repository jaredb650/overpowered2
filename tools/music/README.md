# Outpost soundtrack

The four source MP3s live in the ignored `soundtrack/` directory, outside Vite's public tree. Keep a backup separately. A fresh clone can run without music.

## Update a playlist

1. Put the level MP3s in `soundtrack/outpost/` and exactly one boss MP3 in `soundtrack/commander/`. Use filenames containing letters, digits, underscores and hyphens followed by `.mp3`. The HUD uses the embedded title if present.
2. Run `npm run music:prepare` with FFmpeg's `ffprobe` on PATH. This creates the ignored local manifest. Play `?contract=campaign&autostart=1&beat=insertion` or `?contract=campaign&autostart=1&beat=rooftop` with `npm run dev`.
3. With Wrangler authenticated for the game's account, run `npm run music:publish`. It writes only those two folders' tracks to private R2 using SHA-256 filenames. It replaces the playlist after every upload succeeds. Players get the new playlist on their next page load. Old objects are retained for existing sessions.

On the owner's machine, remote publishing reads the account ID and API token from `~/.config/op2/music-cloudflare.json` (mode 600). Setting either `CLOUDFLARE_ACCOUNT_ID` or `CLOUDFLARE_API_TOKEN` in the environment bypasses that file. Local preparation and emulation never read it.

The generated menu tracks and local placeholder library have separate manifests. Neither goes through this uploader.

## Hosting

The Worker in `worker/` reads the private `op2-music` bucket. Keep public bucket access disabled. Only the Worker URL goes into the GitHub Actions repository variable `VITE_MUSIC_BASE_URL`. The Pages build reads that variable, and ships no campaign music files or track list. If the variable is empty the public build stays silent.

For a new Cloudflare account, enable R2 and configure the allowed game origins in `worker/wrangler.jsonc`. Select the account with `CLOUDFLARE_ACCOUNT_ID` if necessary. Run these commands from the repo root with Wrangler authenticated.

```sh
npx --yes wrangler@4.173.1 r2 bucket create op2-music
npm run music:publish
npx --yes wrangler@4.173.1 deploy --config tools/music/worker/wrangler.jsonc
openssl rand -hex 32 | npx --yes wrangler@4.173.1 secret put SIGNING_KEY --config tools/music/worker/wrangler.jsonc
```

The Worker refuses playback until it has the signing key. Keep that key and Cloudflare credentials out of Vite variables. Subsequent Worker deployments preserve the key. Changing the key immediately invalidates existing playback links.

The game requests a one-hour stream prefix on the first gameplay cue. It refreshes after 45 minutes of wall time while playing. Only an allowed Origin can request a session and use its signed URLs. This discourages browser hotlinking. A client can imitate the Origin header and players can capture delivered audio. There is no user authentication or DRM.

## Local R2 check

Run `npm run music:local` to populate Wrangler's local R2 storage, then run these in separate terminals. The example key is only for the local emulator.

```sh
npx --yes wrangler@4.173.1 dev --local --config tools/music/worker/wrangler.jsonc --port 19671 --var GAME_ORIGINS:http://127.0.0.1:16573 --var SIGNING_KEY:local-test-only
VITE_MUSIC_BASE_URL=http://127.0.0.1:19671 npm run dev -- --host 127.0.0.1 --port 16573 --strictPort
```

Use `http://127.0.0.1:16573` for the game. A direct browser navigation to the Worker has no game Origin and should return 403.

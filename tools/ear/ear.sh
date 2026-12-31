#!/bin/bash
# Let Astra HEAR local sounds. Given only a path it measures the file and never hears it; this hands over the audio itself.
#   tools/ear/ear.sh "<question>" <clip.wav|mp3|mp4> [more clips]      (a video's sound is taken out first; up to 20 min a clip)
# Uses the ChatGPT login of the codex CLI. The clips are sent to OpenAI.
D=$(cd "$(dirname "$0")" && pwd); Q=$1; shift; T=$(mktemp -d); trap 'rm -r "$T"' EXIT; L=
for f in "$@"; do o=$T/$(basename "${f%.*}").mp3; ffmpeg -nostdin -v error -y -i "$f" -vn -ac 1 -b:a 160k -map_metadata -1 "$o" && L="$L $o"; done
cd "$T" && codex exec -m gpt-6.3-astra --skip-git-repo-check --ephemeral -s read-only -c 'approval_policy="never"' \
  -c "mcp_servers.ear.command=\"$(which node)\"" -c "mcp_servers.ear.args=[\"$D/server.mjs\"]" -c 'mcp_servers.ear.default_tools_approval_mode="approve"' -o "$T/out.md" \
  "Hear these clips with the MCP tool ear.listen, one at a time:$L . Judge by ear only: no shell, no measuring. If a clip does not reach you as sound, say NOT HEARD for it and do not guess. $Q" </dev/null >"$T/log" 2>&1 || tail -20 "$T/log"
cat "$T/out.md"

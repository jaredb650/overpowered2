# OVERPOWERED 2 PVP dedicated server (docs/proposals/pvp.md, section 8.2).
#
# Build from the repository root, so `src/` (the maps and the headless kit) is in reach:
#   docker build -f server/Dockerfile -t overpowered2-pvp .
#   docker run --init --rm -p 8080:8080 overpowered2-pvp
#
# Only package.json, the lockfile, tsconfig.json, src/ and server/ go into the image. Nothing under public/ does:
# the server draws nothing and plays nothing, and the music there must never ship.
FROM node:22-alpine

WORKDIR /app

# Dependencies first, so a change to the game's code does not reinstall them.
# The dev dependencies are wanted: `tsx` is one, and it is what runs the server.
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund && npm cache clean --force

COPY tsconfig.json ./
COPY src ./src
COPY server ./server

ENV NODE_ENV=production \
    PVP_MAP=killhouse \
    PVP_MODE=tdm \
    PVP_MAX_PLAYERS=16 \
    PVP_NAME="OVERPOWERED 2 Arbitration" \
    PVP_ADVERTISE_URL=""

USER node
EXPOSE 8080

# /health answers 200 with { ok, uptimeSec, clients, maxClients } (server/net/wsServer.ts).
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/health || exit 1

CMD ["npx", "tsx", "server/index.ts", "--host", "0.0.0.0", "--port", "8080"]

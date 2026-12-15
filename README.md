# Moth Hour

It is midnight in an old library. Enchanted stationery defends the books from
paper-eating pests. Moth Hour is a lane-defense strategy game that runs in the
browser and is served entirely by Docker.

## Run it

You need Docker Engine with the Compose plugin (`docker compose`). You do not
need Node.js on the host.

```bash
git clone https://github.com/pietjuu/Moth-Hour.git moth-hour
```

```bash
cd moth-hour
```

```bash
docker compose up --build
```

Open <http://localhost:8080>, or `http://<machine-ip>:8080` from another device.

### Raspberry Pi 4

The stack is built for 64-bit ARM. Use the 64-bit Raspberry Pi OS (the default
for a Pi 4 in Raspberry Pi Imager); `uname -m` must print `aarch64`. Current
Node.js LTS images are not published for 32-bit ARM.

Install Docker with its official script, then log out and back in:

```bash
curl -fsSL https://get.docker.com | sh
```

```bash
sudo usermod -aG docker "$USER"
```

## Development

```bash
docker compose -f compose.dev.yaml up --build
```

Open <http://localhost:5173>. The client and API folders are bind-mounted:
Vite hot-reloads the game and the API restarts when its files change.

## Tests

Run the tests inside Docker:

```bash
docker build --target test ./client
```

```bash
docker build --target test ./api
```

Check a running production stack:

```bash
./scripts/smoke-test.sh
```

## Layout

```
client/        Phaser 3 + TypeScript game, built by Vite, served by nginx
  src/scenes   Phaser scenes
  src/ui       layout and UI helpers
  src/net      API client
  nginx/       nginx config: static files and the /api proxy
api/           Fastify leaderboard API on Node LTS with SQLite (node:sqlite)
compose.yaml       production stack (port 8080)
compose.dev.yaml   development stack with hot reload (port 5173)
.env.example       optional settings
```

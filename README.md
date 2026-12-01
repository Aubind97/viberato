# viberato

Learn piano from MIDI files. Local-first PWA, no account, built for an Android tablet in landscape.

**Live app:** https://aubind97.github.io/viberato/

## Self-host (shared library)

The Docker image serves the same app plus a tiny API that keeps the library in SQLite, so every device that
opens it shares the same pieces (put it behind a VPN: the library needs no login). Settings, calibration and
practice progress stay per device. On GitHub Pages there is no API, and the app stays purely local.

Optional accounts (Settings → Account, open sign-up) record practice time and Play along scores per user, shown
on the Stats page. Without an account, or on GitHub Pages, the score is shown while playing but not saved.
There is no password reset: delete the user from the `users` table.

```sh
docker run -d --name viberato -p 3000:3000 -v viberato-data:/data --restart unless-stopped ghcr.io/aubind97/viberato
```

Or with compose:

```yaml
services:
  viberato:
    image: ghcr.io/aubind97/viberato:latest
    ports: ['3000:3000']
    volumes: ['viberato-data:/data']
    restart: unless-stopped
volumes:
  viberato-data:
```

Serve it over HTTPS (WebMIDI and offline mode need a secure context), e.g. `tailscale serve 3000` or a reverse
proxy. Back up by copying `/data/viberato.db`, or use Settings → Export library. Devices sync every 10 s
while open; the last edit of a piece wins.

Build it yourself with `docker build -t viberato .` The image is published on every push to `main`
(`.github/workflows/docker.yml`).

## Develop

```sh
bun install
bun run dev      # app + self-hosted API (watch mode, SQLite in ./data): open https://<your-ip>:5173
bun run dev:standalone  # app only, no API (like GitHub Pages)
bun run test     # core unit tests (vitest via Vite+)
bun run test:server  # self-hosted API tests (bun test)
bun run check    # svelte-check + vp check (oxlint, oxfmt, types)
bun run fix      # format + autofix lint
bun run build    # static site in build/ (base path /viberato)
```

WebMIDI and the piano sample cache need a secure context, hence HTTPS in dev. Using the LAN keeps the
tablet's USB port free for the keyboard. In development, a perf overlay shows fps, frame time and visible notes.

## Layout

- `src/lib/core/`: instrument-agnostic logic with no DOM: score model, tempo map, gzip column codec,
  MIDI import/export, clock, wait-mode matcher, library merge, editor operations. Unit tested.
- `src/lib/engine.svelte.ts`: the single rAF loop: clock → practice rules → audio scheduling → renderer.
- `src/lib/renderers/falling-notes.ts`: PixiJS renderer (practice and editor piano roll).
- `src/lib/inputs/`, `src/lib/audio.svelte.ts`: webmidi.js devices, smplr piano.
- `src/lib/sync.svelte.ts`, `server/index.ts`: optional shared library (self-hosted only).
- `src/lib/i18n/en.ts`: every UI string. `src/app.css`: every colour, as theme tokens.

Deploys to GitHub Pages on push to `main` (`.github/workflows/deploy.yml`).

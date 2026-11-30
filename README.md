# viberato

Learn piano from MIDI files. Local-first PWA, no account, built for an Android tablet in landscape.

**Live app:** https://aubind97.github.io/viberato/

## Develop

```sh
bun install
bun run dev      # https on the LAN (self-signed): open https://<your-ip>:5173 on the tablet
bun run test     # core unit tests (vitest via Vite+)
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
- `src/lib/i18n/en.ts`: every UI string. `src/app.css`: every colour, as theme tokens.

Deploys to GitHub Pages on push to `main` (`.github/workflows/deploy.yml`).

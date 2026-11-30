# Dots N Boxes AI

Play the classic dots and boxes game against a built-in engine or your own AI. Join neighbouring dots on a 5 × 5 grid, close the fourth side of a box to claim it and move again — every AI edge is checked against the edges still open before it is drawn.

**Live:** https://jctansg.github.io/dotsnboxes-ai/

## Features
- Built-in local engine as a zero-setup fallback — fully playable offline
- Optional AI opponent on any OpenAI-compatible endpoint (BYOK), with configurable model, temperature and API key
- Automatic edge validation: illegal AI moves are refused and the model is re-asked (up to 3 attempts)
- Choose your colour (Ember / Tide) and who draws the first edge
- Score panel, undo, new game, first-move picker, end-of-game summary
- Works as a PWA — installable and cached for offline play
- Twelve languages, picked from the language selector in the topbar

## Languages

English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt — pick a language in the topbar.

## Play

- Works instantly against the built-in local engine — no setup needed
- Optional AI opponent: OpenAI-compatible endpoint in settings; every AI edge is validated against the edges still open (drawn or impossible edges are refused and the model re-asked)
- Key stays in this browser's localStorage (`dotsnboxes-ai.v1`)

## Run locally

Any static server from the repo root or this folder:

```bash
python3 -m http.server 8000
# → http://localhost:8000/dotsnboxes-ai/index.html
```

## Structure

```
dotsnboxes-ai/
├── index.html … vn.html   # one page per language
├── style.css              # all styles
├── app.js                 # game engine + AI logic (ES module)
├── i18n.js                # dictionaries + t()/applyStaticI18n()
├── sw.js                  # service worker (PWA offline cache)
├── manifest.webmanifest   # PWA manifest
└── icon.svg / og-image.png
```

## License

MIT

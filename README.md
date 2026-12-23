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

## Requirements
- Node.js `>=22.23.4`
- npm

## Commands
Run these from the project root:

```sh
npm install
npm run dev       # local dev server at localhost:4321/dotsnboxes-ai/
npm run build     # production build into dist/
npm run preview   # preview dist/ locally
npm run astro ... # run Astro CLI commands
```

The deployable site is the `dist/` directory. It is deployed at `https://jctansg.github.io/dotsnboxes-ai/`, so `astro.config.mjs` sets `site` and `base`.

The contact endpoint only accepts requests from the GitHub Pages origin, so contact delivery works on the deployed site; local previews show the endpoint error by design.

## Project structure
```text
src/
├── pageComponents/   Page body (DotsNBoxes.astro)
├── layouts/          Base HTML document and head metadata
├── lib/              i18n dictionaries, locale helpers, SEO, sitemap
├── pages/            Routes (/ and /[locale]/), 404 and sitemap.xml endpoint
├── scripts/          Game engine and AI logic (app.js)
├── styles/           Global CSS
├── data/             Per-language head copy and JSON-LD metadata
└── content.js        Site identity and canonical URL
public/
├── icon.svg
├── og-image.png
├── manifest.webmanifest
└── sw.js             Service worker (PWA offline cache)
```

All twelve routes share one page component, one stylesheet and the same two ES modules; changing game logic or a translation is a single-file edit that takes effect on every language.

## Updating content
- Site identity and canonical URL: `SITE` in `src/content.js`
- Languages and URL prefixes: `src/lib/locales.js`
- Translations: `STR` in `src/lib/i18n.js`
- Per-language head copy and JSON-LD metadata: `SEO` and `JSONLD` in `src/data/seo.js`
- Page copy and markup: `src/pageComponents/DotsNBoxes.astro`
- Game logic, engine and prompts: `src/scripts/app.js`

## Deployment
1. Run `npm run build`.
2. Upload the contents of `dist/` to the static host.
3. Confirm `SITE.url` in `src/content.js` and `base` in `astro.config.mjs` match the final public URL.

---
## License

MIT

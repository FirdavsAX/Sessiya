<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

<!-- END:nextjs-agent-rules -->

## Sessiya web

- UI is implemented from the Figma design only. Do not invent screens or styles.
- The browser calls the API through `/api/*`, which `next.config.ts` rewrites to `API_ORIGIN`
  (same-site cookies for the refresh token). Never call the Render URL directly from the browser.

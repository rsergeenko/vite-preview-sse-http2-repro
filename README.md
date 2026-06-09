# vite preview SSE over HTTP/2 — concurrent fetches stall

Minimal reproduction of: `vite preview` with HTTPS (HTTP/2) and `@polka/compression` middleware causing concurrent `fetch` calls to hang when a long-lived `text/event-stream` response is open on the same connection.

The bundled `@polka/compression` wraps `res.writeHead`/`write`/`end`/`on` for every response with `Accept-Encoding: gzip`, even ones it can't actually compress (chunked SSE has no `Content-Length`, fails polka's threshold check). On HTTP/2, that wrapping corrupts the stream lifecycle when the SSE stream is aborted client-side, stalling other streams on the same connection.

## Run

```bash
npm install
npm run build
npm run preview
```

Open `https://localhost:4173/` in Chrome (accept the self-signed cert prompt).

## Reproduce

1. Click **Open SSE** — opens a long-lived `text/event-stream` connection via `fetch`
2. Wait ~2 seconds (a few events stream — you'll see "SSE event N" lines in the log)
3. Click **Fetch /data** — issues a concurrent `GET /data` (simple JSON response)
4. Open DevTools → Network → observe `/data` sits **`pending` for 10–30 seconds** before resolving
5. Expected: `/data` resolves in **single-digit ms** (verified with the workaround below)

## Confirm the cause

Uncomment the `workaround` plugin block in `vite.config.ts`:

```ts
const workaround = (): Plugin => ({
  name: "skip-compression-for-sse",
  configurePreviewServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url === "/sse") delete req.headers["accept-encoding"];
      next();
    });
  },
});

// ...
plugins: [reproEndpoints(), workaround()],
```

Stripping `Accept-Encoding` for the SSE path triggers polka's early-return `if (!encoding) return next();` and skips installing the response wrappers entirely. Re-run preview and the `/data` fetch resolves in ms regardless of SSE state.

## Where this surfaces

Any SSE consumer using `fetch` (rather than `EventSource`, which uses its own dedicated connection) over an HTTP/2 preview server. First encountered via SvelteKit 2.63.1+ which switched `query.live` to `text/event-stream` ([sveltejs/kit#15957](https://github.com/sveltejs/kit/pull/15957)). Production deployments via `adapter-node` are unaffected — they don't go through Vite's preview middleware.

## Related

- [vitejs/vite#15987](https://github.com/vitejs/vite/discussions/15987) — same code path, different symptom (`ERR_HTTP2_INVALID_STREAM`), still open
- [lukeed/polka#221](https://github.com/lukeed/polka/pull/221) — community-contributed Polka patch, unmerged since 2025-05

## Environment

- Vite 8.0.16
- Node 22.x
- macOS, Chromium 148
- `@polka/compression@1.0.0-next.25` (bundled with Vite)

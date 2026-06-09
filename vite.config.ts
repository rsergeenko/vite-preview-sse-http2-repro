import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";

// Adds two middleware endpoints to vite preview:
//   GET /sse  → long-lived text/event-stream
//   GET /data → simple JSON response
// The bug only shows up when both are hit on the same HTTP/2 connection.
const reproEndpoints = (): Plugin => ({
	name: "sse-repro-endpoints",
	configurePreviewServer(server) {
		server.middlewares.use((req, res, next) => {
			if (req.url === "/sse") {
				res.writeHead(200, {
					"content-type": "text/event-stream",
					"cache-control": "private, no-store",
				});
				res.write(`data: ${JSON.stringify({ tick: 0 })}\n\n`);
				const interval = setInterval(() => {
					res.write(`data: ${JSON.stringify({ tick: Date.now() })}\n\n`);
				}, 1000);
				req.on("close", () => clearInterval(interval));
				return;
			}
			if (req.url === "/data") {
				res.writeHead(200, { "content-type": "application/json" });
				res.end(JSON.stringify({ ok: true, t: Date.now() }));
				return;
			}
			next();
		});
	},
});

// Uncomment to apply the workaround:
//   strips Accept-Encoding for /sse so @polka/compression takes its
//   `if (!encoding) return next();` early-return and skips wrapping res.
// const workaround = (): Plugin => ({
// 	name: "skip-compression-for-sse",
// 	configurePreviewServer(server) {
// 		server.middlewares.use((req, _res, next) => {
// 			if (req.url === "/sse") delete req.headers["accept-encoding"];
// 			next();
// 		});
// 	},
// });

export default defineConfig({
	preview: {
		port: 4173,
		host: "localhost",
		https: {
			key: readFileSync("./certs/key.pem"),
			cert: readFileSync("./certs/cert.pem"),
		},
	},
	plugins: [reproEndpoints() /*, workaround() */],
});

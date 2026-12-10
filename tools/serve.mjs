// Local preview of dist/ with Vercel-style clean URLs. Usage: node tools/serve.mjs [port]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".xml": "application/xml", ".txt": "text/plain" };
const port = +process.argv[2] || 8080;
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/+$/, "") || "/";
  const tries = p === "/" ? ["index.html"] : [p.slice(1), p.slice(1) + ".html", p.slice(1) + "/index.html"];
  for (const t of tries) { const f = path.join(DIST, t); if (f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); return fs.createReadStream(f).pipe(res); } }
  res.writeHead(404, { "content-type": TYPES[".html"] }); fs.createReadStream(path.join(DIST, "404.html")).pipe(res);
}).listen(port, "127.0.0.1", () => console.log("Serving dist/ at http://localhost:" + port));

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { handleComments, type CommentsSettings } from "./worker/comments";

async function previewCommentsSettings(): Promise<CommentsSettings> {
  const file = join(homedir(), '.config', 'factchat', 'project.env');
  const saved = await readFile(file, 'utf8').then(parseEnv, () => ({} as NodeJS.Dict<string>));
  return {
    GAS_WEB_APP_URL: saved.GAS_WEB_APP_URL ?? process.env.GAS_WEB_APP_URL,
    GAS_SHARED_TOKEN: saved.GAS_SHARED_TOKEN ?? process.env.GAS_SHARED_TOKEN,
  };
}

// 미리보기는 샌드박스 밖에서 열린다: 0.0.0.0 에 붙고 모든 호스트를 받는다.
export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'guestbook-preview',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== '/api/comments') return next();
        try {
          let body: Buffer | undefined;
          if (req.method === 'POST') {
            const chunks: Buffer[] = [];
            let length = 0;
            for await (const chunk of req.iterator({ destroyOnReturn: false })) {
              length += chunk.length;
              if (length > 2048) {
                req.resume();
                res.writeHead(413, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end('{"error":"bad_comment"}');
                return;
              }
              chunks.push(chunk);
            }
            body = Buffer.concat(chunks);
          }
          const request = new Request('http://preview.invalid/api/comments', {
            method: req.method,
            headers: { 'Content-Type': req.headers['content-type'] ?? '' },
            body: body?.toString('utf8'),
          });
          const payload = await handleComments(request, await previewCommentsSettings());
          res.writeHead(payload.status, Object.fromEntries(payload.headers));
          res.end(await payload.text());
        } catch {
          res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end('{"error":"unavailable"}');
        }
      });
    },
  }],
  server: { host: "0.0.0.0", port: 5173, allowedHosts: true },
});

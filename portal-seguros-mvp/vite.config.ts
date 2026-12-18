import react from '@vitejs/plugin-react';
import 'dotenv/config';
import type { IncomingMessage } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

/**
 * Desarrollo sin Netlify CLI (`npm run dev:web`): sirve /api/* con el mismo
 * router de la función `api`. Las tareas programadas no corren en este modo.
 */
function apiLocal(): Plugin {
  return {
    name: 'api-local',
    apply: 'serve',
    configureServer(server) {
      process.env.ADJUNTOS_DIR ??= '.adjuntos';
      server.middlewares.use(async (req: IncomingMessage, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        const { manejar } = await server.ssrLoadModule('/server/router.ts');
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const request = new Request(`http://${req.headers.host}${req.url}`, {
          method: req.method,
          headers,
          body: ['GET', 'HEAD'].includes(req.method ?? 'GET') ? undefined : Buffer.concat(chunks),
        });
        const r: Response = await manejar(request);
        res.statusCode = r.status;
        r.headers.forEach((v, k) => {
          if (k !== 'set-cookie') res.setHeader(k, v);
        });
        const cookies = r.headers.getSetCookie();
        if (cookies.length) res.setHeader('set-cookie', cookies);
        res.end(Buffer.from(await r.arrayBuffer()));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), apiLocal()],
  build: { outDir: 'dist', sourcemap: true },
});

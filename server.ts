import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import {createServer as createViteServer} from 'vite';
import {apiRouter} from './src/server/routes.ts';
import {setupWebSocketServer} from './src/server/ws.ts';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({limit: '4mb'}));

  const uploadsPath = path.resolve(process.cwd(), 'uploads');
  app.use('/uploads', express.static(uploadsPath, {maxAge: '7d', etag: true}));

  app.use('/api', apiRouter);

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (req.path.startsWith('/api')) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Connection terminated') || msg.includes('ECONNRESET')) {
          console.warn('Interception reconnexion BD temporaire:', msg);
        } else {
          console.error('Erreur API interceptée:', err);
        }
        if (!res.headersSent) {
          res.status(503).json({
            error: 'Service temporairement indisponible. Réessayez dans un instant.',
          });
        }
        return;
      }
      next(err);
    },
  );

  const server = http.createServer(app);
  setupWebSocketServer(server);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server,
          path: '/vite-hmr',
        },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Weshbien2 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Weshbien2 server:', err);
  process.exit(1);
});

import fs from 'fs';
import path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { openDatabase } from './db';
import { ensureInitialSeed } from './seed';
import { createApiRouter } from './routes';

export interface StartBackendOptions {
  port?: number;
  host?: string;
  isProd?: boolean;
  distDir?: string;
  dataDir?: string;
}

export interface RunningBackendServer {
  app: express.Express;
  server: Server;
  port: number;
  url: string;
  dataDir: string;
  close: () => Promise<void>;
}

/** Start Express API + static frontend (or Vite dev middleware when !isProd). */
export async function startBackendServer(options: StartBackendOptions = {}): Promise<RunningBackendServer> {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'display-capture=(self), camera=(self), microphone=(self)');
    next();
  });
  app.use(express.json({ limit: '50mb' }));

  const { db, dataDir } = openDatabase(options.dataDir);
  ensureInitialSeed(db, dataDir);

  app.use('/api', createApiRouter(db, dataDir));

  const isProd = options.isProd ?? process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = options.distDir ?? path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      const assetsDir = path.join(distDir, 'assets');
      if (fs.existsSync(assetsDir)) {
        app.use('/assets', express.static(assetsDir, { maxAge: '365d', immutable: true }));
      }
      app.use(express.static(distDir, { maxAge: 0 }));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const host = options.host ?? '0.0.0.0';
  const requestedPort = options.port ?? Number(process.env.PORT || 3000);

  const server = await new Promise<Server>((resolve, reject) => {
    const srv = app.listen(requestedPort, host, () => resolve(srv));
    srv.on('error', reject);
  });

  const addr = server.address() as AddressInfo | null;
  const boundPort = addr?.port ?? requestedPort;
  const displayHost = host === '0.0.0.0' ? '127.0.0.1' : host;

  return {
    app,
    server,
    port: boundPort,
    url: `http://${displayHost}:${boundPort}`,
    dataDir,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          try {
            db.close();
          } catch {
            // Ignore already-closed db
          }
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}

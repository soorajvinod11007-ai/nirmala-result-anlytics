/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import express from 'express';
import { createPersistenceRuntime } from './routes/helpers.ts';
import { createDbRouter } from './routes/dbRoutes.ts';
import { createIngestRouter } from './routes/ingestRoutes.ts';
import { createReportRouter } from './routes/reportRoutes.ts';
import { createAdminRouter } from './routes/adminRoutes.ts';
import { createVerificationRouter } from './routes/verificationRoutes.ts';
import { createExportRouter } from './routes/exportRoutes.ts';

export interface BackendServerOptions {
  dataDir?: string;
  mountFrontend?: boolean;
}

export async function createBackendApp(options: BackendServerOptions = {}) {
  const app = express();
  app.set('trust proxy', 1);

  const runtime = createPersistenceRuntime(
    options.dataDir || process.env.KTU_DATA_DIR || 'data'
  );

  // Security headers on API endpoints
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Raw binary parsers BEFORE express.json() so binary PDF & spreadsheet uploads pass through untouched
  app.use(
    '/api/ingest/pdf',
    express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '50mb' })
  );
  app.use(
    '/api/ingest/student-list/parse',
    express.raw({
      type: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
        'text/csv',
        'application/octet-stream',
      ],
      limit: '25mb',
    })
  );
  app.use('/api', express.json({ limit: '50mb' }));

  // Mount modular API routers
  app.use('/api', createDbRouter(runtime));
  app.use('/api', createIngestRouter(runtime));
  app.use('/api', createReportRouter());
  app.use('/api', createAdminRouter(runtime));
  app.use('/api', createVerificationRouter(runtime));
  app.use('/api', createExportRouter());

  if (options.mountFrontend !== false) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        plugins: [
          {
            name: 'disable-hmr-client-websocket',
            enforce: 'post',
            transform(code, id) {
              if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
                return {
                  code: code.replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR WebSocket connection disabled in middleware mode */'
                  ),
                  map: null,
                };
              }
            },
          },
        ],
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

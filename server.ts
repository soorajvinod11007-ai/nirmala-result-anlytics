/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Register tsx ESM loader so `node server.ts` can resolve extensionless/TS imports in server/* and shared/*
const { register } = await import('tsx/esm/api');
register();

const { createBackendApp } = await import('./server/app.ts');
export type { BackendServerOptions } from './server/app.ts';
export { createBackendApp };

const isEntryPoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  const port = Number(process.env.PORT) || 3000;
  const app = await createBackendApp({ mountFrontend: true });
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
}

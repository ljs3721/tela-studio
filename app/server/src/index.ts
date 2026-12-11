import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { DATA_DIR, loadConfig } from './config.js';
import { jobStore } from './jobs.js';
import { registerRoutes } from './routes.js';
import { serveManager } from './serve-manager.js';

export async function createServer(onShutdown?: () => Promise<void>) {
  const app = Fastify({
    logger: { level: 'warn' },
    bodyLimit: 20 * 1024 * 1024,
  });

  await app.register(multipart, {
    limits: {
      fileSize: 2 * 1024 * 1024 * 1024, // Up to 2GB video/audio reference uploads
      files: 1,
    },
  });

  await registerRoutes(app, onShutdown);

  // Serve built frontend static assets
  const webDist = resolve(import.meta.dirname, '..', '..', 'web', 'dist');
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      wildcard: true,
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/assets/')) {
        return reply.code(404).send({ error: '资源不存在' });
      }
      return reply.sendFile('index.html', webDist);
    });
  }

  return app;
}

async function main() {
  const config = await loadConfig();
  await jobStore.init();

  let shuttingDown = false;
  let appRef: Awaited<ReturnType<typeof createServer>> | null = null;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await jobStore.cancelAllActive().catch(() => undefined);
    await serveManager.stop().catch(() => undefined);
    await rm(join(DATA_DIR, 'studio.pid'), { force: true }).catch(() => undefined);
    if (appRef) await appRef.close().catch(() => undefined);
    process.exit(0);
  };

  const app = await createServer(shutdown);
  appRef = app;

  const port = Number(process.env.TELA_STUDIO_PORT || config.port || 3876);
  const host = process.env.TELA_STUDIO_HOST || '127.0.0.1';

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  await app.listen({ port, host });
  console.log(`TELA Studio running at http://${host}:${port}`);
  console.log(`  Models: ${config.modelsDir}`);
  console.log(`  Input : ${config.inputDir}`);
  console.log(`  Output: ${config.outputDir}`);
  console.log(`  Web   : ${join(resolve(import.meta.dirname, '..', '..', 'web', 'dist'))}`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isMain) {
  main().catch(err => {
    console.error('Failed to start TELA Studio:', err);
    process.exit(1);
  });
}

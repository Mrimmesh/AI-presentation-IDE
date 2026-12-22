#!/usr/bin/env node
import { resolve } from 'node:path';
import { createServer } from '../server/app.js';

async function main(args: string[]): Promise<void> {
  const [command, projectPath, ...rest] = args;
  if (!projectPath || rest.length > 0 || (command !== 'serve' && command !== 'mcp')) {
    throw new Error('Usage: slideforge serve|mcp <projectPath>');
  }
  if (command === 'mcp') {
    const { createSlideForgeMcp } = await import('../mcp/server.js');
    const context = await createSlideForgeMcp(projectPath);
    const shutdown = (): void => {
      void context.close().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'MCP shutdown failed.';
        process.stderr.write(`${message}\n`);
        process.exitCode = 1;
      });
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    return;
  }

  const port = Number(process.env.SLIDEFORGE_PORT ?? 4317);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('SLIDEFORGE_PORT must be an integer between 1 and 65535.');
  }
  const host = process.env.SLIDEFORGE_HOST ?? '127.0.0.1';
  const app = await createServer({ projectPath: resolve(projectPath) });
  const address = await app.listen({ host, port });
  process.stderr.write(`SlideForge backend listening at ${address}\n`);

  const close = async (): Promise<void> => {
    await app.close();
  };
  const shutdown = (): void => {
    void close().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Backend shutdown failed.';
      process.stderr.write(`${message}\n`);
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Backend startup failed.';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});

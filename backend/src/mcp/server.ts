import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { resolve } from 'node:path';
import { createMcpContext } from './handlers.js';

export async function createSlideForgeMcp(projectPath: string): Promise<{
  server: McpServer;
  close(): Promise<void>;
}> {
  const server = new McpServer({
    name: 'slideforge',
    version: '1.0.3',
  });
  const context = await createMcpContext(resolve(projectPath), server);
  await server.connect(new StdioServerTransport());
  return {
    server,
    close: context.close,
  };
}

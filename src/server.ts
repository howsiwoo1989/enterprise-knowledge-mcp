import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { MockJsonStore } from './adapters/mock-json/mock-json-store.js';
import { createMcpServer } from './tools/mcp-server.js';

async function main() {
  const store = await MockJsonStore.load(new URL('../data/mock/knowledge.json', import.meta.url));
  const server = createMcpServer(store);
  await server.connect(new StdioServerTransport());
  for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal, () => {
    void server.close().then(() => { process.exitCode = 0; }).catch(() => { process.exitCode = 1; });
  });
}
main().catch(() => { process.stderr.write('DATA_UNAVAILABLE: MCP server could not start.\n'); process.exitCode = 1; });

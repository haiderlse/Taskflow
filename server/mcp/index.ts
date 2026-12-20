import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { apiOptionsFrom, createApi } from './client';
import { createTaskflowServer } from './server';

/**
 * Taskflow's connector for AI agents: an MCP server on stdio that calls the
 * HTTP API with one app's key. See server/mcp/README.md for how to register it.
 * Nothing is written to stdout except the protocol itself.
 */
async function main(): Promise<void> {
  const server = createTaskflowServer(createApi(apiOptionsFrom(process.env)));
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  process.stderr.write(`taskflow-mcp: ${error instanceof Error ? error.message : 'could not start'}\n`);
  process.exit(1);
});

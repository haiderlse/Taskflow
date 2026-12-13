import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { apiOptionsFrom, createApi } from './client';
import { registerTools } from './tools';

/**
 * Taskflow's connector for AI agents: an MCP server on stdio that calls the
 * HTTP API with one app's key. See server/mcp/README.md for how to register it.
 * Nothing is written to stdout except the protocol itself.
 */
async function main(): Promise<void> {
  const server = new McpServer(
    { name: 'taskflow', version: '1.0.0' },
    {
      instructions:
        "Taskflow is Ali's record of every project he is working on. Read get_portfolio first, then get_project_brief for the project in question. " +
        'Creating items and adding updates happens at once; closing tasks, moving dates and other decisions wait for his approval and answer "Waiting for Ali\'s approval".',
    }
  );
  registerTools(server, createApi(apiOptionsFrom(process.env)));
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  process.stderr.write(`taskflow-mcp: ${error instanceof Error ? error.message : 'could not start'}\n`);
  process.exit(1);
});

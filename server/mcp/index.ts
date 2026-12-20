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
        "Taskflow is Ali's record of every project he is working on, and his one list of things to do. Read get_portfolio first, then get_project_brief for the project in question. " +
        'An ask from mail, a message or a meeting goes in through capture, with its source: it lands in his inbox and he decides the rest. ' +
        'To plan a project from a handoff: list_projects and search first and reuse what exists; then create_project, create_milestone in order (definitionOfDone is its acceptance criteria), create_task with acceptanceCriteria and blockedBy, and record progress, decisions, blockers (kind risk) and test results with add_update. ' +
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

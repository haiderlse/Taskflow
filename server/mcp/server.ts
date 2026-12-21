import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Api } from './client';
import { registerTools } from './tools';

export const INSTRUCTIONS =
  "Taskflow is Ali's record of every project he is working on, and his one list of things to do. Read get_portfolio first, then get_project_brief for the project in question. " +
  'An ask from mail, a message or a meeting goes in through capture, with its source: it lands in his inbox and he decides the rest. ' +
  'To plan a project from a handoff: list_projects and search first and reuse what exists; then create_project, create_milestone in order (definitionOfDone is its acceptance criteria), create_task with acceptanceCriteria and blockedBy, and record progress, decisions, blockers (kind risk) and test results with add_update. ' +
  'The people he works with are in list_people and get_person, each with what they asked for and what is waiting on them; upsert_person adds one or fills in what is known. ' +
  'A decision, a meeting or a reference that belongs to no single project is kept with add_note, linked to the tasks, people and projects it is about. ' +
  'What the projects are for is in list_goals and get_goal: objectives with a period and progress, each linked to the projects that work towards it; upsert_goal adds one or changes it. ' +
  'Creating items and adding updates happens at once; closing tasks, moving dates and other decisions wait for his approval and answer "Waiting for Ali\'s approval".';

/** The Taskflow connector, the same whichever way a client reaches it (stdio on this machine, HTTP from elsewhere). */
export function createTaskflowServer(api: Api): McpServer {
  const server = new McpServer({ name: 'taskflow', version: '1.0.0' }, { instructions: INSTRUCTIONS });
  registerTools(server, api);
  return server;
}

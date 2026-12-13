import { readFileSync } from 'node:fs';
import { ZodError } from 'zod';
import { createApi, DEFAULT_API_URL, type Api } from '../../mcp/client';
import { asanaExportSchema } from './asanaSchema';
import { describePlan, planImport } from './asanaMap';
import { patient, readExisting, runImport } from './asanaRun';

export const USAGE = [
  'Usage: npm run import:asana -- <export.json> --dry-run',
  '       npm run import:asana -- <export.json> --run',
  '',
  '--dry-run prints what would be created and writes nothing.',
  '--run creates it, through the API, with the key in TASKFLOW_API_KEY (name the key "import:asana", scope write).',
  'TASKFLOW_API_URL defaults to the API on this machine.',
].join('\n');

export type CliIo = {
  env: Record<string, string | undefined>;
  readFile: (path: string) => string;
  out: (text: string) => void;
  /** Builds the API client; replaced in tests. */
  connect?: (baseUrl: string, apiKey: string) => Api;
};

const defaultIo: CliIo = { env: process.env, readFile: (path) => readFileSync(path, 'utf8'), out: (text) => process.stdout.write(`${text}\n`) };

/** Answers the process exit code: 0 done, 1 failed, 2 called wrongly. */
export async function importAsana(argv: string[], io: CliIo = defaultIo): Promise<number> {
  const flags = argv.filter((arg) => arg.startsWith('--'));
  const files = argv.filter((arg) => !arg.startsWith('--'));
  const dryRun = flags.includes('--dry-run');
  const run = flags.includes('--run');
  if (files.length !== 1 || dryRun === run || flags.some((flag) => flag !== '--dry-run' && flag !== '--run')) {
    io.out(USAGE);
    return 2;
  }
  const apiKey = io.env.TASKFLOW_API_KEY?.trim() ?? '';
  if (run && !apiKey) {
    io.out('TASKFLOW_API_KEY is not set. Create a key named "import:asana" with the write scope under Settings → API keys.');
    return 2;
  }
  try {
    const source = asanaExportSchema.parse(JSON.parse(io.readFile(files[0])));
    const plan = planImport(source);
    const baseUrl = (io.env.TASKFLOW_API_URL?.trim() || DEFAULT_API_URL).replace(/\/+$/, '');
    const api = patient((io.connect ?? ((url, key) => createApi({ baseUrl: url, apiKey: key })))(baseUrl, apiKey));
    const existing = await readExisting(api);
    io.out(describePlan(plan, existing));
    if (dryRun) {
      io.out('Dry run: nothing was written.');
      return 0;
    }
    const counts = await runImport(api, plan, existing);
    io.out(
      `Imported: projects ${counts.projects}, milestones ${counts.milestones}, tasks ${counts.tasks}. ` +
        `Already there and left alone: projects ${counts.skippedProjects}, tasks ${counts.skippedTasks}.`
    );
    return 0;
  } catch (error) {
    if (error instanceof ZodError) {
      io.out(`The export is not in the expected shape:\n${error.issues.slice(0, 10).map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`).join('\n')}`);
    } else if (error instanceof SyntaxError) {
      io.out('The export is not valid JSON.');
    } else {
      io.out(error instanceof Error ? error.message : 'The import failed.');
    }
    return 1;
  }
}

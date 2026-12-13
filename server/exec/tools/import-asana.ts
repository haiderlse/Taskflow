import { importAsana } from '../import/cli';

/** The one-time Asana import. `npm run import:asana -- <export.json> --dry-run` (see the README). */
importAsana(process.argv.slice(2)).then(
  (code) => process.exit(code),
  () => process.exit(1)
);

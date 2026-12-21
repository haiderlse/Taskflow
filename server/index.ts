import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createApp } from './app';
import { API_HOST, apiPort, calendarConfig, execDbPath } from './config';
import { nowIso } from './exec/clock';
import { startRepeatRoller } from './exec/tasks/repeat';
import { startCalendarImporter } from './exec/calendar/run';

const PORT = apiPort(process.env); // validate config before touching the filesystem
const CALENDAR = calendarConfig(process.env); // undefined: the calendar import is off

mkdirSync('data', { recursive: true });
// EXEC_DB_PATH may point outside data/; better-sqlite3 does not create parent directories.
mkdirSync(dirname(execDbPath(process.env)), { recursive: true });

const app = createApp();
// Two things run on a timer: an overdue repeating task moves to its next day,
// and, only when a calendar link is set, the calendar's coming events are filed into the inbox.
const stopRoller = startRepeatRoller(app.locals.execDb, nowIso);
const stopCalendar = startCalendarImporter(app.locals.execDb, CALENDAR, nowIso);
const server = app.listen(PORT, API_HOST, () => {
  console.log(`TaskFlow API listening on http://${API_HOST}:${PORT}`);
});

const shutdown = () => {
  stopRoller();
  stopCalendar();
  server.close(() => {
    app.locals.closeDatabases();
    process.exit(0);
  });
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

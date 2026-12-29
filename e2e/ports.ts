// Another program may already hold a port (Paperclip uses 3100 too): name a free one for the run.
export const API_PORT = Number(process.env.TASKFLOW_E2E_API_PORT ?? 4150);
export const WEB_PORT = Number(process.env.TASKFLOW_E2E_WEB_PORT ?? 3100);
export const BASE_URL = `http://127.0.0.1:${WEB_PORT}`;

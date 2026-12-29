/** Every query key prefix in one place, so hooks can refresh each other without import cycles. */
export const tasksKey = ['exec', 'tasks'] as const;
/** Under the tasks key: a person's page lists tasks, so any task write refreshes it. */
export const peopleKey = [...tasksKey, 'people'] as const;
export const notesKey = ['exec', 'notes'] as const;
export const areasKey = ['exec', 'areas'] as const;
export const canvasesKey = ['exec', 'canvas'] as const;
export const canvasGlancesKey = [...canvasesKey, 'glances'] as const;
/** A project's or an area's canvas, or the one that belongs to nothing. */
export const canvasKey = (canvasId: string | null) => [...canvasesKey, 'one', canvasId] as const;
export const settingsKey = ['exec', 'settings'] as const;
export const projectsKey = ['exec', 'projects'] as const;
/** Under the projects key: a goal's progress is counted from its projects, so any write to the record refreshes it. */
export const goalsKey = [...projectsKey, 'goals'] as const;
export const weeksKey = ['exec', 'weeks'] as const;
export const mustShipsKey = ['exec', 'mustShips'] as const;
export const daysKey = ['exec', 'days'] as const;
export const deepWorkKey = ['exec', 'deepWork'] as const;
export const proposalsKey = ['exec', 'proposals'] as const;
export const apiKeysKey = ['exec', 'apiKeys'] as const;
export const signInKey = ['exec', 'signIn'] as const;
export const scoreboardKey =['exec', 'scoreboard'] as const;

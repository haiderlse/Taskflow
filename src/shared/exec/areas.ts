import { z } from 'zod';
import { AREAS, areaSchema, type Area } from './schemas';

/** What each area is called until Ali gives it a name of his own. */
export const AREA_LABELS: Record<Area, string> = {
  job: 'Job',
  business: 'Business',
  partner: 'Partner',
  future: 'Future',
  build: 'Build',
  personal: 'Personal',
};
export const AREA_NAME_MAX = 40;

/** An area and what it is called now. The area itself, which projects and tasks are kept under, never changes. */
export const namedAreaSchema = z.object({ area: areaSchema, name: z.string() });
export type NamedArea = z.infer<typeof namedAreaSchema>;

export const areaPatchSchema = z.strictObject({ name: z.string().trim().max(AREA_NAME_MAX, 'the name is too long') });

export const withNames = (named: readonly NamedArea[]): Record<Area, string> => ({ ...AREA_LABELS, ...Object.fromEntries(named.map(({ area, name }) => [area, name])) });
export const allNamed = (names: ReadonlyMap<string, string>): NamedArea[] => AREAS.map((area) => ({ area, name: names.get(area) ?? AREA_LABELS[area] }));

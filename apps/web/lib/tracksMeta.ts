/** Shared (client + server) labels for Phase 4 tracks. */
export const SAT_GROUPS = { stations: 'Space stations', weather: 'Weather', resource: 'Earth resources' } as const;
export type SatGroup = keyof typeof SAT_GROUPS;

const BASINS: Record<string, string> = { NA: 'North Atlantic', EP: 'Eastern North Pacific', WP: 'Western North Pacific', NI: 'North Indian', SI: 'South Indian', SP: 'South Pacific', SA: 'South Atlantic', MM: 'Unknown' };
export const basinName = (b: string) => BASINS[b] ?? b;

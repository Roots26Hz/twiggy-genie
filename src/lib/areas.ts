import { CITIES } from "@/server/domain/geo";

/** City names and their areas, without coordinates, for the address forms. */
export const AREAS: Record<string, string[]> = Object.fromEntries(
  Object.entries(CITIES).map(([city, areas]) => [city, areas.map((a) => a.name)]),
);

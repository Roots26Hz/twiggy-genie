/** Delivery areas per city. The first entry is the default for users who only give a city. */
export const CITIES = {
  Bengaluru: [
    { name: "City centre", lat: 12.968, lng: 77.587 },
    { name: "Indiranagar", lat: 12.9784, lng: 77.6408 },
    { name: "Koramangala", lat: 12.9352, lng: 77.6245 },
    { name: "Jayanagar", lat: 12.9299, lng: 77.5826 },
    { name: "Malleshwaram", lat: 13.0031, lng: 77.5643 },
    { name: "Hebbal", lat: 13.0358, lng: 77.597 },
  ],
  Mumbai: [
    { name: "City centre", lat: 19.059, lng: 72.878 },
    { name: "Bandra West", lat: 19.0596, lng: 72.8295 },
    { name: "Andheri East", lat: 19.1136, lng: 72.8697 },
    { name: "Powai", lat: 19.1176, lng: 72.906 },
    { name: "Lower Parel", lat: 18.9977, lng: 72.8376 },
    { name: "Chembur", lat: 19.0522, lng: 72.9005 },
  ],
  Delhi: [
    { name: "City centre", lat: 28.622, lng: 77.215 },
    { name: "Connaught Place", lat: 28.6315, lng: 77.2167 },
    { name: "Hauz Khas", lat: 28.5494, lng: 77.2001 },
    { name: "Karol Bagh", lat: 28.6519, lng: 77.1909 },
    { name: "Lajpat Nagar", lat: 28.5677, lng: 77.2433 },
    { name: "Civil Lines", lat: 28.6814, lng: 77.2227 },
  ],
  Hyderabad: [
    { name: "City centre", lat: 17.389, lng: 78.48 },
    { name: "Banjara Hills", lat: 17.4126, lng: 78.4482 },
    { name: "Jubilee Hills", lat: 17.4326, lng: 78.4071 },
    { name: "Begumpet", lat: 17.4447, lng: 78.4664 },
    { name: "Secunderabad", lat: 17.4399, lng: 78.4983 },
    { name: "Charminar", lat: 17.3616, lng: 78.4747 },
  ],
  Chennai: [
    { name: "City centre", lat: 13.069, lng: 80.275 },
    { name: "T. Nagar", lat: 13.0418, lng: 80.2341 },
    { name: "Adyar", lat: 13.0012, lng: 80.2565 },
    { name: "Anna Nagar", lat: 13.085, lng: 80.2101 },
    { name: "Mylapore", lat: 13.0368, lng: 80.2676 },
    { name: "Egmore", lat: 13.0732, lng: 80.2609 },
  ],
  Pune: [
    { name: "City centre", lat: 18.512, lng: 73.875 },
    { name: "Koregaon Park", lat: 18.5362, lng: 73.894 },
    { name: "Shivajinagar", lat: 18.5308, lng: 73.8475 },
    { name: "Kothrud", lat: 18.5074, lng: 73.8077 },
    { name: "Viman Nagar", lat: 18.5679, lng: 73.9143 },
    { name: "Hadapsar", lat: 18.5089, lng: 73.926 },
  ],
} as const;

export type City = keyof typeof CITIES;
export const CITY_NAMES = Object.keys(CITIES) as [City, ...City[]];

const ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bengaluru: "Bengaluru",
  bombay: "Mumbai",
  mumbai: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  poona: "Pune",
};

export function parseCity(input: string): City | null {
  return ALIASES[input.trim().toLowerCase()] ?? null;
}

export function findArea(city: City, area?: string | null) {
  return CITIES[city].find((a) => a.name === area) ?? CITIES[city][0];
}

const EARTH_RADIUS_KM = 6371;
/** City roads are longer than the straight line between two points. */
const ROAD_FACTOR = 1.3;
/** Average two-wheeler speed in Indian city traffic. */
const SPEED_KMH = 25;

const rad = (deg: number) => (deg * Math.PI) / 180;

interface Point {
  lat: number;
  lng: number;
}

export function roadDistanceKm(a: Point, b: Point): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h)) * ROAD_FACTOR;
}

export interface Eta {
  prepMinutes: number;
  travelMinutes: number;
  totalMinutes: number;
  distanceKm: number;
}

/** ETA = slowest dish's prep time + travel time. Dishes in one order cook in parallel. */
export function estimateEta(from: Point, to: Point, prepMinutes: readonly number[]): Eta {
  const distance = roadDistanceKm(from, to);
  const travelMinutes = Math.ceil((distance / SPEED_KMH) * 60);
  const prep = Math.max(...prepMinutes);
  return {
    prepMinutes: prep,
    travelMinutes,
    totalMinutes: prep + travelMinutes,
    distanceKm: Math.round(distance * 10) / 10,
  };
}

import type { GuidePoi } from "./guide/types";

const EARTH_RADIUS_M = 6371008.8;

export interface LatLng {
  lat: number;
  lng: number;
}

export function haversineMeters(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return "";
  if (meters < 10) return `${Math.round(meters)}m`;
  if (meters < 1000) return `${Math.round(meters / 10) * 10}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

export interface PoiWithDistance {
  poi: GuidePoi;
  distanceM: number | null;
}

/** POIs sorted by distance when a position exists; otherwise by author order. */
export function sortPoisByDistance(
  pois: GuidePoi[],
  position: LatLng | null,
): PoiWithDistance[] {
  const rows = pois.map((poi) => ({
    poi,
    distanceM:
      position && poi.gps
        ? haversineMeters(position, { lat: poi.gps.lat, lng: poi.gps.lng })
        : null,
  }));
  rows.sort((a, b) => {
    if (a.distanceM !== null && b.distanceM !== null) {
      return a.distanceM - b.distanceM;
    }
    if (a.distanceM !== null) return -1;
    if (b.distanceM !== null) return 1;
    return a.poi.order - b.poi.order;
  });
  return rows;
}

export function nearbyPois(
  pois: GuidePoi[],
  position: LatLng | null,
): { poi: GuidePoi; distanceM: number }[] {
  if (!position) return [];
  const rows: { poi: GuidePoi; distanceM: number }[] = [];
  for (const poi of pois) {
    if (!poi.gps) continue;
    const distanceM = haversineMeters(position, { lat: poi.gps.lat, lng: poi.gps.lng });
    if (distanceM <= poi.gps.radiusM) rows.push({ poi, distanceM });
  }
  rows.sort((a, b) => a.distanceM - b.distanceM);
  return rows;
}

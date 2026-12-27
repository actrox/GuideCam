import { describe, expect, it } from "vitest";
import { formatDistance, haversineMeters, nearbyPois, sortPoisByDistance } from "../../src/lib/geo";
import type { GuidePoi } from "../../src/lib/guide/types";

const pois: GuidePoi[] = [
  { id: "a", name: "A", anchorIds: [], order: 2 },
  { id: "b", name: "B", anchorIds: [], order: 1, gps: { lat: 31.2304, lng: 121.4737, radiusM: 60 } },
  { id: "c", name: "C", anchorIds: [], order: 3, gps: { lat: 31.2321, lng: 121.4761, radiusM: 60 } },
];

describe("geo", () => {
  it("computes haversine distance in metres", () => {
    const d = haversineMeters({ lat: 31.2304, lng: 121.4737 }, { lat: 31.2321, lng: 121.4761 });
    expect(d).toBeGreaterThan(200);
    expect(d).toBeLessThan(400);
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 0 })).toBe(0);
  });

  it("sorts by distance when located and by author order otherwise", () => {
    const sorted = sortPoisByDistance(pois, { lat: 31.2304, lng: 121.4737 });
    expect(sorted.map((row) => row.poi.id)).toEqual(["b", "c", "a"]);
    expect(sorted[0].distanceM).toBeCloseTo(0, 3);
    const noGps = sortPoisByDistance(pois, null);
    expect(noGps.map((row) => row.poi.id)).toEqual(["b", "a", "c"]);
  });

  it("lists only POIs inside their radius", () => {
    const near = nearbyPois(pois, { lat: 31.2304, lng: 121.4737 });
    expect(near.map((row) => row.poi.id)).toEqual(["b"]);
    expect(nearbyPois(pois, null)).toEqual([]);
  });

  it("formats distances for UI", () => {
    expect(formatDistance(7)).toBe("7m");
    expect(formatDistance(36)).toBe("40m");
    expect(formatDistance(1234)).toBe("1.2km");
  });
});

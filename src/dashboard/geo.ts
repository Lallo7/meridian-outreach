import fs from "node:fs";
import path from "node:path";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import { ROOT_DIR } from "../config.js";

export interface GlobalCity {
  name: string;
  country: string;
  iso2: string;
  lat: number;
  lon: number;
}

export interface WorldVectorData {
  borders: number[][][];
  land: number[][][];
}

const COUNTRY_OVERRIDES: Record<string, string> = {
  GB: "UK",
  US: "USA",
  AE: "UAE",
  KR: "South Korea",
  TW: "Taiwan",
  CZ: "Czechia",
};

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

function resolveCountryName(iso2: string): string {
  const code = iso2.toUpperCase();
  if (COUNTRY_OVERRIDES[code]) return COUNTRY_OVERRIDES[code]!;
  try {
    return regionNames.of(code) || code;
  } catch {
    return code;
  }
}

let cachedCities: GlobalCity[] | null = null;
let cachedWorld: WorldVectorData | null = null;

export function getGlobalCities(): GlobalCity[] {
  if (cachedCities) return cachedCities;
  const rawPath = path.join(ROOT_DIR, "node_modules", "cities.json", "cities.json");
  const raw = JSON.parse(fs.readFileSync(rawPath, "utf-8")) as Array<{
    name: string;
    lat: string;
    lng: string;
    country: string;
  }>;

  const isoCache = new Map<string, string>();
  const out: GlobalCity[] = new Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]!;
    const iso2 = item.country || "";
    let cn = isoCache.get(iso2);
    if (!cn) {
      cn = resolveCountryName(iso2);
      isoCache.set(iso2, cn);
    }
    out[i] = {
      name: item.name,
      country: cn,
      iso2,
      lat: Number(item.lat),
      lon: Number(item.lng),
    };
  }
  cachedCities = out;
  return out;
}

function roundCoords(ring: number[][]): number[][] {
  return ring.map(([lon, lat]) => [
    Math.round((lon ?? 0) * 100) / 100,
    Math.round((lat ?? 0) * 100) / 100,
  ]);
}

function extractRingsFromGeometry(geom: { type: string; coordinates: unknown } | null, out: number[][][]): void {
  if (!geom) return;
  if (geom.type === "Polygon") {
    const rings = geom.coordinates as number[][][];
    if (rings[0]) out.push(roundCoords(rings[0]));
  } else if (geom.type === "MultiPolygon") {
    const polys = geom.coordinates as number[][][][];
    for (const poly of polys) {
      if (poly[0]) out.push(roundCoords(poly[0]));
    }
  }
}

export function getWorldVectors(): WorldVectorData {
  if (cachedWorld) return cachedWorld;
  const topoPath = path.join(ROOT_DIR, "node_modules", "world-atlas", "countries-110m.json");
  const topo = JSON.parse(fs.readFileSync(topoPath, "utf-8")) as Topology;
  const objects = topo.objects as Record<string, unknown>;

  const borders: number[][][] = [];
  const land: number[][][] = [];

  if (objects.countries) {
    const fc = feature(topo, objects.countries as Parameters<typeof feature>[1]);
    if (fc.type === "FeatureCollection") {
      for (const f of fc.features) {
        extractRingsFromGeometry(f.geometry as { type: string; coordinates: unknown } | null, borders);
      }
    }
  }
  if (objects.land) {
    const lfc = feature(topo, objects.land as Parameters<typeof feature>[1]);
    if (lfc.type === "FeatureCollection") {
      for (const f of lfc.features) {
        extractRingsFromGeometry(f.geometry as { type: string; coordinates: unknown } | null, land);
      }
    } else if (lfc.type === "Feature") {
      extractRingsFromGeometry(lfc.geometry as { type: string; coordinates: unknown } | null, land);
    }
  }

  cachedWorld = { borders, land: land.length ? land : borders };
  return cachedWorld;
}

export function searchGlobalCities(query: string, limit = 12): GlobalCity[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const cities = getGlobalCities();
  const exact: GlobalCity[] = [];
  const prefix: GlobalCity[] = [];
  const partial: GlobalCity[] = [];

  for (let i = 0; i < cities.length; i++) {
    const c = cities[i]!;
    const nl = c.name.toLowerCase();
    const cl = c.country.toLowerCase();
    if (nl === q || `${nl}, ${cl}` === q) {
      exact.push(c);
    } else if (nl.startsWith(q)) {
      prefix.push(c);
    } else if (nl.includes(q) || cl.includes(q)) {
      partial.push(c);
    }
    if (exact.length + prefix.length >= limit * 4) break;
  }

  return [...exact, ...prefix, ...partial].slice(0, limit);
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function reverseLookupCity(lat: number, lon: number): {
  city: string;
  country: string;
  iso2: string;
  lat: number;
  lon: number;
  distanceKm: number;
} | null {
  const cities = getGlobalCities();
  let best: GlobalCity | null = null;
  let bestScore = Infinity;

  // Coarse Euclidean bounding check first for speed across 172k cities
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i]!;
    const dLat = c.lat - lat;
    if (Math.abs(dLat) > 12) continue;
    let dLon = c.lon - lon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    const approx = dLat * dLat + (dLon * cosLat) * (dLon * cosLat);
    if (approx < bestScore) {
      bestScore = approx;
      best = c;
    }
  }

  if (!best) {
    // Fallback global scan for remote ocean/island clicks
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      const d = haversineKm(lat, lon, c.lat, c.lon);
      if (d < bestScore) {
        bestScore = d;
        best = c;
      }
    }
    if (!best) return null;
    return {
      city: best.name,
      country: best.country,
      iso2: best.iso2,
      lat: best.lat,
      lon: best.lon,
      distanceKm: Math.round(bestScore),
    };
  }

  return {
    city: best.name,
    country: best.country,
    iso2: best.iso2,
    lat: best.lat,
    lon: best.lon,
    distanceKm: Math.round(haversineKm(lat, lon, best.lat, best.lon)),
  };
}

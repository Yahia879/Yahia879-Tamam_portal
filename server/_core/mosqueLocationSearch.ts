import { TRPCError } from "@trpc/server";
import { z } from "zod";

const photonResponse = z.object({ features: z.array(z.unknown()) });
const photonPlace = z.object({
  geometry: z.object({
    type: z.literal("Point"),
    coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]),
  }),
  properties: z.object({
    name: z.string().optional(),
    street: z.string().optional(),
    district: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    countrycode: z.string().optional(),
  }),
});

type Location = { label: string; lat: number; lng: number };
const cache = new Map<string, { results: Location[]; expiresAt: number }>();
let nextRequestAt = 0;

export async function searchMosqueLocations(query: string): Promise<Location[]> {
  const text = query.replace(/\s+/g, " ");
  const key = text.toLowerCase();
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now) return cached.results;
  if (now < nextRequestAt) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "انتظر لحظة ثم أعد البحث عن الموقع." });
  }
  nextRequestAt = now + 1000;

  try {
    const url = new URL(process.env.MOSQUE_PHOTON_URL || "https://photon.komoot.io/api/");
    url.searchParams.set("q", text);
    url.searchParams.set("countrycode", "SA");
    url.searchParams.set("limit", "5");
    const response = await fetch(url, {
      headers: { "Accept-Language": "ar", "User-Agent": "ManaraPortal/1.0 (+https://tamamgate.manarah.org.sa/)" },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) throw new Error(`Photon returned ${response.status}`);
    const { features } = photonResponse.parse(await response.json());
    const results = features.slice(0, 5).flatMap(feature => {
      const place = photonPlace.safeParse(feature);
      if (!place.success) return [];
      const { geometry: { coordinates: [lng, lat] }, properties } = place.data;
      if (properties.countrycode?.toUpperCase() !== "SA" || !lat || !lng) return [];
      const parts = [properties.name, properties.street, properties.district, properties.city, properties.state];
      const label = Array.from(new Set(parts.filter(Boolean))).join("، ");
      return label ? [{ label, lat, lng }] : [];
    });
    cache.delete(key);
    if (cache.size >= 300) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(key, { results, expiresAt: now + (results.length ? 15 * 60_000 : 60_000) });
    return results;
  } catch {
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "تعذّر البحث عن الموقع. حاول مرة أخرى." });
  }
}

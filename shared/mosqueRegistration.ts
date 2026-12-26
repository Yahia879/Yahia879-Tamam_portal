export const MOSQUE_TYPES = [
  { value: "jami", label: "جامع" },
  { value: "masjid", label: "مسجد" },
  { value: "musalla", label: "مصلى" },
] as const;

export function readMosqueMapPoint(value: unknown) {
  if (typeof value !== "string") return;
  const parts = value.split(",");
  if (parts.length !== 2 || parts.some(part => !part.trim())) return;
  const [lat, lng] = parts.map(Number);
  // The mosque API stores zero coordinates as missing. Match the map bounds used on mobile.
  if (lat !== 0 && lng !== 0 && Math.abs(lat) <= 85.05112878 && Math.abs(lng) <= 180) return { lat, lng };
}

/**
 * City configuration mirror for the frontend.
 * Must stay in sync with api/app/city.py (verified by api/tests/test_city_config.py).
 */

export interface CityBBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface CityConfig {
  slug: string;
  name: string;
  nameHi: string;
  state: string;
  countryCode: string;
  centerLat: number;
  centerLon: number;
  defaultZoom: number;
  bbox: CityBBox;
  timezone: string;
  phoneCountryCode: string;
  monsoonMonths: readonly number[];
  h3Resolution: number;
  municipalBody: string;
  priorityWaterways: readonly string[];
}

export const INDORE_CONFIG: CityConfig = {
  slug: "indore",
  name: "Indore",
  nameHi: "इंदौर",
  state: "Madhya Pradesh",
  countryCode: "IN",
  centerLat: 22.7196,
  centerLon: 75.8577,
  defaultZoom: 12.0,
  bbox: {
    south: 22.6,
    west: 75.7,
    north: 22.85,
    east: 76.0,
  },
  timezone: "Asia/Kolkata",
  phoneCountryCode: "+91",
  monsoonMonths: [6, 7, 8, 9],
  h3Resolution: 8,
  municipalBody: "Indore Municipal Corporation (IMC)",
  priorityWaterways: ["Khan", "Kanh", "Saraswati"],
};

export const CITIES: Record<string, CityConfig> = {
  [INDORE_CONFIG.slug]: INDORE_CONFIG,
};

export function getActiveCity(): CityConfig {
  const slug = process.env.NEXT_PUBLIC_CITY_SLUG || "indore";
  return CITIES[slug] ?? INDORE_CONFIG;
}

export type CategoryCode = "PTH" | "GAR" | "WTR" | "LGT" | "INF";

export interface CategoryMeta {
  code: CategoryCode;
  labelEn: string;
  labelHi: string;
  primaryShowcase?: boolean;
}

export const INCIDENT_CATEGORIES: readonly CategoryMeta[] = [
  { code: "WTR", labelEn: "Waterlogging", labelHi: "जलभराव", primaryShowcase: true },
  { code: "PTH", labelEn: "Pothole", labelHi: "गड्ढा" },
  { code: "GAR", labelEn: "Garbage accumulation", labelHi: "कचरा जमाव" },
  { code: "LGT", labelEn: "Broken streetlight", labelHi: "खराब स्ट्रीटलाइट" },
  { code: "INF", labelEn: "Damaged infrastructure", labelHi: "क्षतिग्रस्त ढांचा" },
];

/** Format an ISO UTC timestamp in the active city's timezone (IST, 24-hour). */
export function formatCityTime(iso: string | Date, includeDate = true): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return "--";
  const city = getActiveCity();
  const opts: Intl.DateTimeFormatOptions = includeDate
    ? {
        timeZone: city.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }
    : {
        timeZone: city.timezone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      };
  return new Intl.DateTimeFormat("en-GB", opts).format(date) + " IST";
}

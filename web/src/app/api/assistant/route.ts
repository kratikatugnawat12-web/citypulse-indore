import { NextRequest, NextResponse } from "next/server";
import { INCIDENT_CATEGORIES, type CategoryCode } from "@/config/city.config";
import type {
  AssistantChart,
  AssistantMapHighlight,
  AssistantReplyPayload,
  AssistantRole,
  AssistantTable,
} from "@/lib/assistant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface BackendUser {
  id: string;
  role: "citizen" | "field_officer" | "admin";
  full_name: string;
}

interface BackendPriority {
  total_score: number;
  band: "critical" | "high" | "medium" | "low";
  riskcast_available: boolean;
  factors: Array<{ key: string; label: string; raw_value: string; contribution: number }>;
}

interface BackendIncident {
  id: string;
  short_code: string;
  category: CategoryCode;
  status: string;
  moderation_status: string;
  description: string | null;
  address_hint: string | null;
  lat: number;
  lon: number;
  h3_index: string | null;
  reporter_count: number;
  assigned_to_name: string | null;
  priority: BackendPriority | null;
  created_at: string;
}

interface BackendIncidentList {
  items: BackendIncident[];
  stats: {
    total: number;
    open_count: number;
    resolved_count: number;
    pending_review_count: number;
    by_category: Record<string, number>;
    by_status: Record<string, number>;
    median_resolve_minutes: number | null;
  };
}

interface BackendHotspots {
  dbscan_clusters: Array<{
    cluster_id: number;
    category: string;
    incident_count: number;
    center_lat: number;
    center_lon: number;
    radius_m: number;
  }>;
  h3_geojson: {
    type: "FeatureCollection";
    features: Array<{
      properties?: { h3_index?: string; incident_count?: number; top_category?: string };
    }>;
  };
}

interface BackendRiskCast {
  status: "trained" | "not_trained";
  category: CategoryCode;
  horizon_hours: number;
  is_baseline: boolean;
  total_hexes: number;
  high_risk_hex_count: number;
  message: string;
  geojson: {
    type: "FeatureCollection";
    features: Array<{
      properties?: {
        h3_index?: string;
        probability?: number;
        risk_band?: string;
        top_factors?: Array<{ label: string; shap_value: number; direction: string }>;
      };
      geometry?: {
        type: string;
        coordinates?: number[][][];
      };
    }>;
  };
}

interface BackendDataSource {
  source_key: string;
  source_name: string;
  status: string;
  record_count: number;
  last_updated_at: string | null;
}

interface BackendWeather {
  rain_24h_mm: number | null;
  rain_72h_mm: number | null;
  forecast_48h_mm: number | null;
  is_monsoon_season: boolean;
  source_name: string;
  last_updated_at: string | null;
}

interface BackendWardFeature {
  properties?: { name?: string; ward_name?: string; ward_no?: string | number; id?: string };
  geometry?: { type: string; coordinates: unknown };
}

interface BackendWardsGeoJson {
  type: "FeatureCollection";
  features: BackendWardFeature[];
}

interface BackendAdminModels {
  models: Array<{
    module: string;
    name: string;
    status: string;
    is_baseline: boolean;
    version: string | null;
    message: string;
    metrics?: { macro_f1?: number; accuracy?: number; mean_roc_auc?: number; eval_samples?: number };
  }>;
}

const CATEGORY_MAP = Object.fromEntries(
  INCIDENT_CATEGORIES.map((c) => [c.code, c.labelEn]),
) as Record<CategoryCode, string>;

function getApiBase(): string {
  return (process.env.API_INTERNAL_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
}

async function fetchBackend<T>(
  path: string,
  cookieHeader: string,
  timeoutMs = 12_000,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getApiBase()}${path}`, {
      method: "GET",
      headers: cookieHeader ? { cookie: cookieHeader } : {},
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Ray-casting point-in-ring check for real GeoJSON ward polygons. */
function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ptI = ring[i];
    const ptJ = ring[j];
    if (!ptI || !ptJ) continue;
    const xi = ptI[0] ?? 0;
    const yi = ptI[1] ?? 0;
    const xj = ptJ[0] ?? 0;
    const yj = ptJ[1] ?? 0;
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findWardForPoint(
  lon: number,
  lat: number,
  wards: BackendWardsGeoJson | null,
): string | null {
  if (!wards || !Array.isArray(wards.features) || wards.features.length === 0) return null;
  for (const feat of wards.features) {
    const geom = feat.geometry;
    if (!geom) continue;
    const label =
      feat.properties?.name ||
      feat.properties?.ward_name ||
      (feat.properties?.ward_no !== undefined ? `Ward ${feat.properties.ward_no}` : null);
    if (!label) continue;
    if (geom.type === "Polygon") {
      const rings = geom.coordinates as number[][][];
      if (rings[0] && pointInRing(lon, lat, rings[0])) return label;
    } else if (geom.type === "MultiPolygon") {
      const polys = geom.coordinates as number[][][][];
      for (const poly of polys) {
        if (poly[0] && pointInRing(lon, lat, poly[0])) return label;
      }
    }
  }
  return null;
}

function areaLabelForIncident(inc: BackendIncident, wards: BackendWardsGeoJson | null): string {
  const ward = findWardForPoint(inc.lon, inc.lat, wards);
  if (ward) return ward;
  const hint = inc.address_hint?.trim();
  if (hint) {
    // Normalise long landmarks cleanly to area/locality phrasing
    return hint.length > 42 ? `${hint.slice(0, 39)}...` : hint;
  }
  if (inc.h3_index) {
    return `H3 Zone ${inc.h3_index.slice(-6)} (${inc.lat.toFixed(3)}N, ${inc.lon.toFixed(3)}E)`;
  }
  return `${inc.lat.toFixed(4)}N, ${inc.lon.toFixed(4)}E`;
}

function detectRequestedCategory(q: string): CategoryCode | null {
  if (/\b(gar|garbage|waste|trash|sanitation|dump|litter|kachra|sweeping)\b/i.test(q)) return "GAR";
  if (/\b(wtr|waterlog|flood|flooding|standing water|stagnant|drain|drainage|nullah|nala)\b/i.test(q)) return "WTR";
  if (/\b(pth|pothole|road damage|crater|asphalt|broken road)\b/i.test(q)) return "PTH";
  if (/\b(lgt|streetlight|street light|lamp|dark street|lighting|pole light)\b/i.test(q)) return "LGT";
  if (/\b(inf|footpath|pavement|infrastructure|signage|manhole|damaged)\b/i.test(q)) return "INF";
  return null;
}

function formatRoleLabel(role: AssistantRole): string {
  if (role === "admin") return "Municipal Administrator";
  if (role === "field_officer") return "Field Officer";
  if (role === "citizen") return "Verified Citizen";
  return "Public Visitor";
}

function formatTimeMinutes(mins: number | null): string {
  if (mins === null) return "Not yet available (no resolved cases)";
  if (mins < 60) return `${Math.round(mins)} minutes`;
  const hrs = mins / 60;
  return hrs < 48 ? `${hrs.toFixed(1)} hours` : `${(hrs / 24).toFixed(1)} days`;
}

async function maybeRefineWithGemini(
  question: string,
  role: AssistantRole,
  groundedFacts: string,
  draftAnswer: string,
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return draftAnswer;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash";
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: [
                    "You are PulseAI, the Urban Intelligence Assistant for CityPulse Indore.",
                    `User role: ${formatRoleLabel(role)}.`,
                    "STRICT RULES:",
                    "- Use ONLY the verified live CityPulse facts below. NEVER invent statistics, ward names, complaints, or predictions.",
                    "- Never use emojis.",
                    "- Never reveal private citizen emails or phone numbers.",
                    "- Be concise, editorial, structured in clean Markdown, and directly answer the user's question.",
                    "",
                    "VERIFIED LIVE CITYPULSE FACTS:",
                    groundedFacts,
                    "",
                    `USER QUESTION: ${question}`,
                  ].join("\n"),
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 550,
          },
        }),
      },
    );
    clearTimeout(timer);
    if (!resp.ok) return draftAnswer;
    const json = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
    return text || draftAnswer;
  } catch {
    return draftAnswer;
  }
}

export async function POST(request: NextRequest) {
  let body: { message?: unknown; history?: unknown };
  try {
    body = (await request.json()) as { message?: unknown; history?: unknown };
  } catch {
    return NextResponse.json(
      { detail: { code: "invalid_json", message: "Invalid JSON request body." } },
      { status: 400 },
    );
  }

  const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
  if (!rawMessage) {
    return NextResponse.json(
      { detail: { code: "empty_message", message: "Please enter a question for PulseAI." } },
      { status: 400 },
    );
  }
  if (rawMessage.length > 1000) {
    return NextResponse.json(
      { detail: { code: "message_too_long", message: "Question must be under 1,000 characters." } },
      { status: 400 },
    );
  }

  const cookieHeader = request.headers.get("cookie") || "";
  const q = rawMessage.toLowerCase();
  const requestedCategory = detectRequestedCategory(rawMessage);

  // 1. Verify caller role strictly server-side via existing /api/auth/me
  const user = await fetchBackend<BackendUser>("/api/auth/me", cookieHeader, 6000);
  const role: AssistantRole = user?.role ?? "anonymous";

  // 2. Fetch live CityPulse operational data in parallel (never invented)
  const riskCat: CategoryCode = requestedCategory ?? "WTR";
  const [incidentsRes, hotspotsRes, riskRes, sourcesRes, weatherRes, wardsRes, mineRes, modelsRes] =
    await Promise.all([
      fetchBackend<BackendIncidentList>("/api/incidents?sort=priority", cookieHeader),
      fetchBackend<BackendHotspots>("/api/geopulse/hotspots", cookieHeader),
      fetchBackend<BackendRiskCast>(
        `/api/riskcast/hexes?category=${riskCat}&horizon_hours=48`,
        cookieHeader,
      ),
      fetchBackend<BackendDataSource[]>("/api/layers/sources", cookieHeader),
      fetchBackend<BackendWeather>("/api/layers/weather", cookieHeader),
      fetchBackend<BackendWardsGeoJson>("/api/layers/wards", cookieHeader),
      user ? fetchBackend<BackendIncident[]>("/api/incidents/mine", cookieHeader) : Promise.resolve(null),
      role === "admin"
        ? fetchBackend<BackendAdminModels>("/api/admin/models", cookieHeader)
        : Promise.resolve(null),
    ]);

  if (!incidentsRes && !sourcesRes && !riskRes) {
    return NextResponse.json(
      {
        detail: {
          code: "backend_unavailable",
          message:
            "CityPulse live data services are temporarily unreachable (the Render instance may be waking up). Please retry in a few seconds.",
        },
      },
      { status: 503 },
    );
  }

  const allIncidents = incidentsRes?.items ?? [];
  const stats = incidentsRes?.stats;
  const hasWardPolygons = Boolean(wardsRes && wardsRes.features.length > 0);
  const sourcesUsed: string[] = [];
  if (incidentsRes) sourcesUsed.push("/api/incidents");
  if (hotspotsRes) sourcesUsed.push("/api/geopulse/hotspots");
  if (riskRes) sourcesUsed.push(`/api/riskcast/hexes (${riskCat} 48h)`);
  if (sourcesRes) sourcesUsed.push("/api/layers/sources");
  if (weatherRes?.last_updated_at) sourcesUsed.push("/api/layers/weather");
  if (hasWardPolygons) sourcesUsed.push("/api/layers/wards");
  if (mineRes) sourcesUsed.push("/api/incidents/mine");
  if (modelsRes) sourcesUsed.push("/api/admin/models");

  let chart: AssistantChart | null = null;
  let table: AssistantTable | null = null;
  let mapHighlight: AssistantMapHighlight | null = null;
  let draftAnswer = "";
  let followUps: string[] = [];

  // Intent classification
  const asksMyReports = /\b(my report|my complaint|my issue|my submission|i reported)\b/i.test(q);
  const asksPrioritise =
    /\b(priorit|urgent|unresolved|triage|officer|dispatch|critical|first|action|backlog)\b/i.test(q);
  const asksPredict =
    /\b(predict|forecast|riskcast|ml|machine learning|model|limitation|shap|urbaneye|civicsense|48h|7d|future)\b/i.test(
      q,
    );
  const asksHotspots = /\b(hotspot|cluster|dbscan|recurring|concentration|density)\b/i.test(q);
  const asksWardOrArea =
    /\b(which area|which ward|ward|area|highest|most|top|pattern|where|locality|zone|neighbourhood|neighborhood)\b/i.test(
      q,
    );
  const asksWeather = /\b(weather|rain|rainfall|monsoon|forecast|drainage|waterlog)\b/i.test(q);

  // ---- INTENT A: Personal Reports (role-aware) ----
  if (asksMyReports) {
    if (!user) {
      draftAnswer = [
        "### Personal Reports Require Sign-In",
        "",
        "You are currently browsing in **Public Mode**, so PulseAI cannot access personal complaint histories.",
        "",
        "Sign in at `/login` to ask about your submitted reports, live status transitions, and officer updates.",
      ].join("\n");
      followUps = [
        "Which areas have the highest garbage complaints?",
        "Summarise all current Indore civic complaints",
        "Explain the 48h RiskCast ML predictions",
      ];
    } else {
      const mine = mineRes ?? [];
      if (mine.length === 0) {
        draftAnswer = [
          `### Your Reports (${formatRoleLabel(role)})`,
          "",
          "You have **0 submitted civic reports** on your account so far.",
          "",
          "You can file a geotagged incident with optional photo evidence on `/report`.",
        ].join("\n");
      } else {
        const openMine = mine.filter((i) => i.status !== "resolved").length;
        draftAnswer = [
          `### Your Submitted Reports (${mine.length} total · ${openMine} open)`,
          "",
          `Here is the live status of your recorded CityPulse submissions in Indore:`,
        ].join("\n");
        table = {
          title: "Your Civic Submissions",
          columns: ["Code", "Category", "Status", "Moderation", "Location"],
          rows: mine.slice(0, 8).map((i) => [
            i.short_code,
            `${i.category} (${CATEGORY_MAP[i.category] ?? i.category})`,
            i.status.replace("_", " "),
            i.moderation_status.replace("_", " "),
            areaLabelForIncident(i, wardsRes),
          ]),
        };
        mapHighlight = {
          title: "Your Reported Locations",
          subtitle: `${mine.length} submission(s) mapped across Indore`,
          mapHref: "/my-reports",
          points: mine.slice(0, 12).map((i) => ({
            id: i.id,
            short_code: i.short_code,
            label: areaLabelForIncident(i, wardsRes),
            category: i.category,
            status: i.status,
            lat: i.lat,
            lon: i.lon,
            reporter_count: i.reporter_count,
          })),
        };
      }
      followUps = [
        "Which areas have the highest garbage complaints?",
        "Where are the active urban hotspots in Indore?",
        "Explain how civic complaint statuses work",
      ];
    }
  }
  // ---- INTENT B: Area / Ward / Garbage & Category Ranking (Special Interaction!) ----
  else if (
    (asksWardOrArea && (requestedCategory || /\b(complaint|incident|issue|report)\b/i.test(q))) ||
    (requestedCategory === "GAR" && !asksPredict && !asksPrioritise)
  ) {
    const filtered = requestedCategory
      ? allIncidents.filter((i) => i.category === requestedCategory)
      : allIncidents;
    const catName = requestedCategory
      ? `${CATEGORY_MAP[requestedCategory]} (${requestedCategory})`
      : "all civic categories";

    if (filtered.length === 0) {
      const otherSummary = stats
        ? Object.entries(stats.by_category)
            .filter(([, cnt]) => cnt > 0)
            .map(([code, cnt]) => `**${code}**: ${cnt}`)
            .join(" · ")
        : "";
      draftAnswer = [
        `### Area Ranking — ${catName}`,
        "",
        `There are currently **0 recorded ${catName} complaints** in the live CityPulse Indore database.`,
        "",
        otherSummary
          ? `Currently recorded complaints across other categories: ${otherSummary} (**${stats?.total ?? 0} total**).`
          : "No civic complaints have been recorded in the live Indore database yet.",
        "",
        hasWardPolygons
          ? `Ward boundary polygons are loaded (${wardsRes?.features.length ?? 0} wards) and will automatically group incoming reports.`
          : "Note: Official Indore ward boundary polygons are not yet imported in `/admin`, so CityPulse groups locations by verified area hints and H3 resolution-8 spatial cells.",
      ].join("\n");
      followUps = [
        "Summarise all recorded civic complaints and statuses",
        "Where are the active urban hotspots in Indore?",
        "Explain the 48h RiskCast ML predictions and limitations",
      ];
    } else {
      // Group by real ward polygon (if imported) or area hint / H3 zone
      const groups = new Map<
        string,
        { count: number; reporters: number; open: number; sample: BackendIncident }
      >();
      for (const inc of filtered) {
        const label = areaLabelForIncident(inc, wardsRes);
        const cur = groups.get(label);
        if (cur) {
          cur.count += 1;
          cur.reporters += inc.reporter_count;
          if (inc.status !== "resolved") cur.open += 1;
        } else {
          groups.set(label, {
            count: 1,
            reporters: inc.reporter_count,
            open: inc.status !== "resolved" ? 1 : 0,
            sample: inc,
          });
        }
      }

      const ranked = Array.from(groups.entries()).sort(
        (a, b) => b[1].count - a[1].count || b[1].reporters - a[1].reporters,
      );
      const groupingMethod = hasWardPolygons
        ? "official Indore ward boundaries"
        : "reported area hints & H3 resolution-8 spatial cells (official ward polygons are not yet uploaded in `/admin`)";

      const topLines = ranked
        .slice(0, 5)
        .map(
          ([area, info], idx) =>
            `${idx + 1}. **${area}** — **${info.count}** complaint(s) (${info.open} open, ${info.reporters} reporter signal(s))`,
        );

      draftAnswer = [
        `### Ranked Areas for ${catName}`,
        "",
        `Found **${filtered.length}** recorded ${catName} complaint(s) across **${ranked.length}** area(s), grouped using ${groupingMethod}:`,
        "",
        ...topLines,
        "",
        role === "field_officer" || role === "admin"
          ? "As a municipal operator, you can open these cases directly in `/officer` sorted by PriorityAI score to dispatch field crews."
          : "You can inspect each location directly on the CityTwin map below or submit corroborating evidence on `/report`.",
      ].join("\n");

      chart = {
        title: `Complaints by Area — ${catName}`,
        subtitle: hasWardPolygons ? "Grouped by Indore ward" : "Grouped by area hint / H3 cell",
        unit: "complaints",
        bars: ranked.slice(0, 6).map(([area, info], idx) => ({
          label: area,
          value: info.count,
          detail: `${info.open} open · ${info.reporters} rep`,
          accent: idx === 0 ? "terracotta" : idx === 1 ? "gold" : "forest",
        })),
      };

      table = {
        title: `Ranked ${catName} Breakdown`,
        columns: ["Rank", hasWardPolygons ? "Ward" : "Area / H3 Zone", "Complaints", "Open", "Reporters"],
        rows: ranked.slice(0, 8).map(([area, info], idx) => [
          `#${idx + 1}`,
          area,
          String(info.count),
          String(info.open),
          String(info.reporters),
        ]),
      };

      mapHighlight = {
        title: `Highlighted ${catName} Locations`,
        subtitle: `${filtered.length} recorded location(s) plotted in Indore`,
        mapHref: requestedCategory ? `/?category=${requestedCategory}` : "/",
        category: requestedCategory ?? undefined,
        points: filtered.slice(0, 20).map((i) => ({
          id: i.id,
          short_code: i.short_code,
          label: areaLabelForIncident(i, wardsRes),
          category: i.category,
          status: i.status,
          lat: i.lat,
          lon: i.lon,
          reporter_count: i.reporter_count,
        })),
      };

      followUps = [
        "Which unresolved cases should officers prioritise first?",
        "Where are the active urban hotspots in Indore?",
        `Explain RiskCast 48h predictions for ${requestedCategory ?? "GAR"}`,
      ];
    }
  }
  // ---- INTENT C: Officer Prioritisation & Unresolved Case Triage ----
  else if (asksPrioritise) {
    const unresolved = allIncidents.filter((i) => i.status !== "resolved");
    const sorted = [...unresolved].sort(
      (a, b) => (b.priority?.total_score ?? -1) - (a.priority?.total_score ?? -1),
    );

    if (sorted.length === 0) {
      draftAnswer = [
        "### PriorityAI Unresolved Triage Queue",
        "",
        "There are currently **0 unresolved incidents** in the Indore database.",
        "",
        stats && stats.resolved_count > 0
          ? `All **${stats.resolved_count}** recorded incident(s) have already been resolved.`
          : "Once citizens or officers file incidents, PriorityAI automatically ranks them on a 0–100 scale using severity, reporter count, OpenStreetMap critical-facility proximity, open age, and 48-hour RiskCast hex risk.",
      ].join("\n");
    } else {
      const top = sorted.slice(0, 6);
      const officerNote =
        role === "field_officer" || role === "admin"
          ? "**Operator Guidance:** Focus first on `CRITICAL` and `HIGH` band cases in `/officer`, verify field evidence, and attach before/after photos when transitioning to `in_progress` and `resolved`."
          : "**How Prioritisation Works:** CityPulse ranks open complaints transparently using 5 weighted factors — severity, corroborating reporters, proximity to schools/hospitals/arterials, open duration, and 48-hour RiskCast hex risk. Municipal officers manage dispatch in the Officer Queue.";

      draftAnswer = [
        `### PriorityAI Triage — ${unresolved.length} Unresolved Case(s)`,
        "",
        "Ranked using live **PriorityAI** multi-factor scores from the CityPulse backend:",
        "",
        ...top.slice(0, 4).map((i, idx) => {
          const scoreTxt = i.priority
            ? `**${i.priority.total_score.toFixed(1)}/100** (${i.priority.band.toUpperCase()})`
            : "Score pending";
          return `${idx + 1}. **${i.short_code}** · ${i.category} (${CATEGORY_MAP[i.category]}) — ${scoreTxt} · ${areaLabelForIncident(i, wardsRes)} · status \`${i.status}\``;
        }),
        "",
        officerNote,
      ].join("\n");

      chart = {
        title: "Top Unresolved Cases by PriorityAI Score",
        subtitle: "0–100 transparent urgency scale",
        unit: "pts",
        bars: top.map((i) => ({
          label: `${i.short_code} · ${i.category}`,
          value: Number((i.priority?.total_score ?? 0).toFixed(1)),
          detail: i.priority?.band.toUpperCase() ?? i.status,
          accent:
            i.priority?.band === "critical"
              ? "crimson"
              : i.priority?.band === "high"
                ? "terracotta"
                : "gold",
        })),
      };

      table = {
        title: "Unresolved Case Priority Ledger",
        columns: ["Code", "Category", "PriorityAI", "Status", "Area / Location"],
        rows: top.map((i) => [
          i.short_code,
          i.category,
          i.priority
            ? `${i.priority.total_score.toFixed(1)} (${i.priority.band})`
            : "--",
          i.status.replace("_", " "),
          areaLabelForIncident(i, wardsRes),
        ]),
      };

      mapHighlight = {
        title: "Highest-Priority Unresolved Locations",
        subtitle: `${top.length} highest-ranked open case(s) in Indore`,
        mapHref: role === "field_officer" || role === "admin" ? "/officer" : "/",
        points: top.map((i) => ({
          id: i.id,
          short_code: i.short_code,
          label: areaLabelForIncident(i, wardsRes),
          category: i.category,
          status: i.status,
          lat: i.lat,
          lon: i.lon,
          reporter_count: i.reporter_count,
        })),
      };
    }

    followUps = [
      "Which areas have the highest garbage complaints?",
      "Where are the active urban hotspots in Indore?",
      "Explain the 48h RiskCast ML predictions and limitations",
    ];
  }
  // ---- INTENT D: Machine Learning Predictions, RiskCast & Limitations ----
  else if (asksPredict) {
    const riskFeatures = riskRes?.geojson?.features ?? [];
    const topHexes = [...riskFeatures]
      .sort((a, b) => (b.properties?.probability ?? 0) - (a.properties?.probability ?? 0))
      .slice(0, 5);

    const modelLines: string[] = [];
    if (modelsRes?.models) {
      for (const m of modelsRes.models) {
        const metricTxt =
          m.metrics?.macro_f1 !== undefined
            ? `Macro F1 ${(m.metrics.macro_f1 * 100).toFixed(1)}%`
            : m.metrics?.mean_roc_auc !== undefined
              ? `Spatial CV ROC-AUC ${m.metrics.mean_roc_auc.toFixed(3)}`
              : "No held-out metric";
        modelLines.push(
          `- **${m.name}** (\`${m.status}\`${m.is_baseline ? ", baseline" : ""}): ${metricTxt} — ${m.message}`,
        );
      }
    } else {
      modelLines.push(
        "- **CivicSense**: Multilingual English, Devanagari Hindi, and Hinglish complaint classifier + severity cue extractor.",
        "- **UrbanEye**: Image-based infrastructure classifier with confidence gating; when unavailable or uncertain, reports automatically route to human moderator review.",
        `- **RiskCast (${riskCat}, 48h)**: \`${riskRes?.status ?? "unavailable"}\`${riskRes?.is_baseline ? " (baseline trained on public 311 data until local Indore volume reaches threshold)" : ""}.`,
      );
    }

    const riskSummary =
      riskRes && riskRes.status === "trained" && riskRes.total_hexes > 0
        ? `RiskCast currently has **${riskRes.total_hexes}** scored H3 resolution-8 hexagons for **${CATEGORY_MAP[riskCat]} (${riskCat}, 48h horizon)**, with **${riskRes.high_risk_hex_count}** elevated-risk hexagon(s).`
        : riskRes?.message ||
          "RiskCast predictions have not been scored into the database yet (an admin can run **Run RiskCast scoring** on `/admin`).";

    draftAnswer = [
      `### Machine Learning Predictions & Limitations (${CATEGORY_MAP[riskCat]})`,
      "",
      riskSummary,
      "",
      "**Active CityPulse ML Pipeline:**",
      ...modelLines,
      "",
      "**Important Limitations (Honesty Notice):**",
      "- Baseline RiskCast models transferred from public 311 datasets capture general rainfall, terrain, and clustering patterns, not Indore-specific historical seasonality — accuracy improves as verified Indore reports accumulate.",
      "- Predictions represent **relative spatial risk indicators** with TreeSHAP explanations, not certainties, and should guide — never replace — field verification.",
    ].join("\n");

    if (topHexes.length > 0) {
      chart = {
        title: `Highest RiskCast 48h Probabilities (${riskCat})`,
        subtitle: riskRes?.is_baseline
          ? "Baseline spatial risk model · H3 Res-8"
          : "Local Indore RiskCast model · H3 Res-8",
        unit: "%",
        bars: topHexes.map((h) => ({
          label: `H3 …${(h.properties?.h3_index ?? "").slice(-6)}`,
          value: Number(((h.properties?.probability ?? 0) * 100).toFixed(1)),
          detail: h.properties?.risk_band?.toUpperCase() ?? "",
          accent: (h.properties?.probability ?? 0) >= 0.5 ? "terracotta" : "gold",
        })),
      };
      table = {
        title: `Top RiskCast Hexagons (${riskCat} · 48h)`,
        columns: ["H3 Cell", "Probability", "Band", "Top SHAP Driver"],
        rows: topHexes.map((h) => [
          h.properties?.h3_index ?? "--",
          `${((h.properties?.probability ?? 0) * 100).toFixed(1)}%`,
          (h.properties?.risk_band ?? "--").toUpperCase(),
          h.properties?.top_factors?.[0]?.label ?? "Terrain & recent activity",
        ]),
      };
      mapHighlight = {
        title: `RiskCast 48h Heatmap (${riskCat})`,
        subtitle: `${riskRes?.high_risk_hex_count ?? 0} elevated hex(es) across ${riskRes?.total_hexes ?? 0} scored Indore cells`,
        mapHref: `/?layer=riskcast&risk_cat=${riskCat}`,
        showRiskCast: true,
        riskCategory: riskCat,
        points: allIncidents
          .filter((i) => i.category === riskCat)
          .slice(0, 10)
          .map((i) => ({
            id: i.id,
            short_code: i.short_code,
            label: areaLabelForIncident(i, wardsRes),
            category: i.category,
            status: i.status,
            lat: i.lat,
            lon: i.lon,
          })),
      };
    }

    followUps = [
      "Which areas have the highest garbage complaints?",
      "Which unresolved cases should officers prioritise first?",
      "Where are the active urban hotspots in Indore?",
    ];
  }
  // ---- INTENT E: Geographic Hotspots (GeoPulse DBSCAN + H3) ----
  else if (asksHotspots) {
    const clusters = hotspotsRes?.dbscan_clusters ?? [];
    const h3Cells = hotspotsRes?.h3_geojson?.features ?? [];

    if (clusters.length === 0 && h3Cells.length === 0) {
      draftAnswer = [
        "### Geographic Hotspots (GeoPulse)",
        "",
        "There are currently **0 active DBSCAN hotspot clusters** detected in Indore.",
        "",
        "GeoPulse automatically identifies a hotspot cluster when multiple incidents occur within close spatial proximity in the same neighbourhood.",
      ].join("\n");
    } else {
      draftAnswer = [
        `### Geographic Hotspots — ${clusters.length} DBSCAN Cluster(s) Active`,
        "",
        `GeoPulse spatial analysis currently detects **${clusters.length}** dense cluster(s) and **${h3Cells.length}** active H3 resolution-8 cell(s) across Indore:`,
        "",
        ...clusters.slice(0, 5).map(
          (c, idx) =>
            `${idx + 1}. **Cluster #${c.cluster_id}** (${c.category}) — **${c.incident_count}** incidents within ~${Math.round(c.radius_m)} m near \`${c.center_lat.toFixed(4)}N, ${c.center_lon.toFixed(4)}E\``,
        ),
        "",
        "You can toggle the **Hotspots** overlay on the CityTwin map to inspect every affected H3 cell.",
      ].join("\n");

      if (clusters.length > 0) {
        table = {
          title: "Active GeoPulse DBSCAN Clusters",
          columns: ["Cluster", "Category", "Incidents", "Radius", "Center Coordinates"],
          rows: clusters.slice(0, 8).map((c) => [
            `#${c.cluster_id}`,
            c.category,
            String(c.incident_count),
            `${Math.round(c.radius_m)} m`,
            `${c.center_lat.toFixed(4)}N, ${c.center_lon.toFixed(4)}E`,
          ]),
        };
      }

      mapHighlight = {
        title: "Active Indore Hotspot Zones",
        subtitle: `${clusters.length} DBSCAN cluster(s) & ${allIncidents.length} mapped incident(s)`,
        mapHref: "/?layer=hotspots",
        showHotspots: true,
        points: allIncidents.slice(0, 15).map((i) => ({
          id: i.id,
          short_code: i.short_code,
          label: areaLabelForIncident(i, wardsRes),
          category: i.category,
          status: i.status,
          lat: i.lat,
          lon: i.lon,
          reporter_count: i.reporter_count,
        })),
      };
    }

    followUps = [
      "Which areas have the highest garbage complaints?",
      "Which unresolved cases should officers prioritise first?",
      "Explain the 48h RiskCast ML predictions and limitations",
    ];
  }
  // ---- INTENT F: Weather & Monsoon Context ----
  else if (asksWeather && !asksWardOrArea) {
    if (!weatherRes || !weatherRes.last_updated_at) {
      draftAnswer = [
        "### Indore Weather & Monsoon Telemetry",
        "",
        "Live Open-Meteo weather data has **not been ingested yet** into the current cloud database.",
        "",
        role === "admin"
          ? "As an Admin, open `/admin` and click **Refresh all feeds** to ingest live Indore weather, OpenStreetMap features, and Copernicus elevation."
          : "An administrator can refresh the live Open-Meteo feed from `/admin` to populate rainfall and monsoon indicators.",
      ].join("\n");
    } else {
      draftAnswer = [
        "### Indore Weather & Monsoon Telemetry (Open-Meteo)",
        "",
        `- **Season status:** ${weatherRes.is_monsoon_season ? "Monsoon season active (Jun–Sep)" : "Outside peak monsoon window"}`,
        `- **Past 24h rainfall:** ${weatherRes.rain_24h_mm ?? 0} mm`,
        `- **Past 72h rainfall:** ${weatherRes.rain_72h_mm ?? 0} mm`,
        `- **48h rainfall forecast:** ${weatherRes.forecast_48h_mm ?? 0} mm`,
        "",
        "Rainfall telemetry directly feeds CityPulse's **RiskCast** waterlogging (`WTR`) and road-damage (`PTH`) models alongside Copernicus 90m elevation.",
      ].join("\n");
    }
    followUps = [
      "Explain the 48h RiskCast ML predictions and limitations",
      "Which areas have the highest waterlogging complaints?",
      "Summarise all current Indore civic complaints",
    ];
  }
  // ---- INTENT G: General Municipal Summary & Civic Statuses ----
  else {
    const total = stats?.total ?? allIncidents.length;
    const open = stats?.open_count ?? 0;
    const resolved = stats?.resolved_count ?? 0;
    const pendingMod = stats?.pending_review_count ?? 0;
    const activeFeeds = (sourcesRes ?? []).filter((s) => s.status === "ok").length;

    const categoryBars = INCIDENT_CATEGORIES.map((c) => ({
      label: `${c.code} · ${c.labelEn}`,
      code: c.code,
      value: stats?.by_category?.[c.code] ?? 0,
      accent: c.code === "GAR" || c.code === "WTR" ? ("terracotta" as const) : ("forest" as const),
    })).sort((a, b) => b.value - a.value);

    draftAnswer = [
      "### Live CityPulse Indore Summary",
      "",
      `Signed-in view: **${formatRoleLabel(role)}** · Active spatial feeds: **${activeFeeds}/${sourcesRes?.length ?? 4}**`,
      "",
      `- **Total recorded complaints:** ${total} (**${open}** open · **${resolved}** resolved · **${pendingMod}** pending moderation review)`,
      `- **Median resolution time:** ${formatTimeMinutes(stats?.median_resolve_minutes ?? null)}`,
      `- **Active GeoPulse hotspots:** ${hotspotsRes?.dbscan_clusters.length ?? 0} DBSCAN cluster(s)`,
      `- **RiskCast 48h (${riskCat}):** ${
        riskRes?.status === "trained" && riskRes.total_hexes > 0
          ? `${riskRes.high_risk_hex_count} elevated-risk hex(es) across ${riskRes.total_hexes} scored cells`
          : "Not yet scored in this database"
      }`,
      "",
      "**Complaint lifecycle statuses in CityPulse:** `reported` -> `verified` -> `assigned` -> `in_progress` -> `resolved`.",
      "",
      "**Navigate CityPulse Intelligence Suite:** `/cleanliness` (Cleanliness Intelligence), `/intelligence` (Explainable AI & Duplicate Review), `/time-travel` (Historical Time-Travel Map), `/digital-twin` (Urban Digital Twin), `/reports` (Printable Municipal Reports).",
    ].join("\n");

    if (total > 0) {
      chart = {
        title: "Indore Civic Complaints by Category",
        subtitle: `${total} total recorded incident(s)`,
        unit: "cases",
        bars: categoryBars,
      };
      table = {
        title: "Status Breakdown",
        columns: ["Status", "Count"],
        rows: Object.entries(stats?.by_status ?? {}).map(([st, cnt]) => [
          st.replace("_", " "),
          String(cnt),
        ]),
      };
      mapHighlight = {
        title: "Live Indore Incident Footprint",
        subtitle: `${allIncidents.length} recorded complaint(s) across Indore`,
        mapHref: "/",
        points: allIncidents.slice(0, 15).map((i) => ({
          id: i.id,
          short_code: i.short_code,
          label: areaLabelForIncident(i, wardsRes),
          category: i.category,
          status: i.status,
          lat: i.lat,
          lon: i.lon,
          reporter_count: i.reporter_count,
        })),
      };
    }

    followUps =
      role === "field_officer" || role === "admin"
        ? [
            "Which unresolved cases should officers prioritise first?",
            "Which areas have the highest garbage complaints?",
            "Explain the 48h RiskCast ML predictions and limitations",
          ]
        : [
            "Which areas have the highest garbage complaints?",
            "Where are the active urban hotspots in Indore?",
            "Explain the 48h RiskCast ML predictions and limitations",
          ];
  }

  // Optional secure server-side Gemini synthesis strictly grounded in our computed facts
  const groundedFactsSummary = JSON.stringify({
    role: formatRoleLabel(role),
    stats: stats ?? null,
    chart,
    table,
    hotspots_count: hotspotsRes?.dbscan_clusters.length ?? 0,
    riskcast: riskRes
      ? {
          status: riskRes.status,
          category: riskRes.category,
          is_baseline: riskRes.is_baseline,
          total_hexes: riskRes.total_hexes,
          high_risk_hex_count: riskRes.high_risk_hex_count,
        }
      : null,
    ward_polygons_loaded: hasWardPolygons,
    draft_summary: draftAnswer,
  });

  const finalAnswer = await maybeRefineWithGemini(
    rawMessage,
    role,
    groundedFactsSummary,
    draftAnswer,
  );

  const payload: AssistantReplyPayload = {
    answer: finalAnswer,
    role,
    generated_at: new Date().toISOString(),
    sources_used: sourcesUsed,
    chart,
    table,
    map_highlight: mapHighlight,
    follow_ups: followUps,
  };

  return NextResponse.json(payload);
}

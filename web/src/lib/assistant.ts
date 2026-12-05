import type { CategoryCode } from "@/config/city.config";

export type AssistantRole = "anonymous" | "citizen" | "field_officer" | "admin";

export interface AssistantChartBar {
  label: string;
  value: number;
  code?: string;
  detail?: string;
  accent?: "forest" | "terracotta" | "gold" | "crimson";
}

export interface AssistantChart {
  title: string;
  subtitle?: string;
  unit: string;
  bars: AssistantChartBar[];
}

export interface AssistantTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface AssistantMapPoint {
  id?: string;
  short_code: string;
  label: string;
  category: CategoryCode;
  status: string;
  lat: number;
  lon: number;
  reporter_count?: number;
}

export interface AssistantMapHighlight {
  title: string;
  subtitle: string;
  mapHref: string;
  category?: CategoryCode;
  showHotspots?: boolean;
  showRiskCast?: boolean;
  riskCategory?: CategoryCode;
  points: AssistantMapPoint[];
}

export interface AssistantReplyPayload {
  answer: string;
  role: AssistantRole;
  generated_at: string;
  sources_used: string[];
  chart?: AssistantChart | null;
  table?: AssistantTable | null;
  map_highlight?: AssistantMapHighlight | null;
  follow_ups?: string[];
}

export interface AssistantMessage {
  id: string;
  sender: "user" | "assistant";
  content: string;
  timestamp: string;
  role?: AssistantRole;
  sources_used?: string[];
  chart?: AssistantChart | null;
  table?: AssistantTable | null;
  map_highlight?: AssistantMapHighlight | null;
  follow_ups?: string[];
  error?: boolean;
}

export const ASSISTANT_STORAGE_KEY = "citypulse_pulseai_messages_v1";

export function loadStoredMessages(): AssistantMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ASSISTANT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-40) as AssistantMessage[];
  } catch {
    return [];
  }
}

export function saveStoredMessages(messages: AssistantMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ASSISTANT_STORAGE_KEY, JSON.stringify(messages.slice(-40)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearStoredMessages(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ASSISTANT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function askPulseAI(
  message: string,
  history: Array<{ sender: "user" | "assistant"; content: string }>,
): Promise<AssistantReplyPayload> {
  const res = await fetch("/api/assistant", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message,
      history: history.slice(-6),
    }),
  });

  if (!res.ok) {
    let detailMsg = "PulseAI could not reach CityPulse services right now. Please retry.";
    try {
      const errJson = (await res.json()) as { detail?: { message?: string } | string };
      if (typeof errJson.detail === "string") detailMsg = errJson.detail;
      else if (errJson.detail?.message) detailMsg = errJson.detail.message;
    } catch {
      // keep default
    }
    throw new Error(detailMsg);
  }

  return (await res.json()) as AssistantReplyPayload;
}

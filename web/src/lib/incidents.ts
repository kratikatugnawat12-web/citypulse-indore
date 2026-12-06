"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CategoryCode } from "@/config/city.config";
import { apiFetch } from "@/lib/api";

export type IncidentStatus = "reported" | "verified" | "assigned" | "in_progress" | "resolved";
export type ModerationStatus = "pending_review" | "approved" | "rejected";
export type LocationSource = "exif" | "gps" | "pin";
export type PhotoKind = "evidence" | "before" | "after";

export interface PhotoInspectResponse {
  width: number;
  height: number;
  content_type: string;
  exif_lat: number | null;
  exif_lon: number | null;
  exif_taken_at: string | null;
  within_city_bbox: boolean;
  faces_blurred: number;
  plates_blurred: number;
}

export interface IncidentPhoto {
  id: string;
  kind: PhotoKind;
  url: string;
  content_type: string;
  width: number | null;
  height: number | null;
  exif_lat: number | null;
  exif_lon: number | null;
  faces_blurred: number;
  plates_blurred: number;
  created_at: string;
}

export interface StatusEvent {
  id: number;
  from_status: IncidentStatus | null;
  to_status: IncidentStatus;
  changed_by_name: string | null;
  changed_by_role: string | null;
  note: string | null;
  created_at: string;
}

export interface IncidentAiSeverityCues {
  script?: string;
  matched_cues?: string[];
  severity_hint?: number | null;
  cue_source?: string;
  civicsense_status?: string;
  civicsense_category?: string | null;
  civicsense_confidence?: number | null;
}

export interface PriorityFactor {
  key: string;
  label: string;
  raw_value: string;
  normalized: number | null;
  weight: number;
  contribution: number;
  detail: string;
}

export interface PriorityScore {
  total_score: number;
  band: "critical" | "high" | "medium" | "low";
  riskcast_available: boolean;
  weights_used: Record<string, number>;
  factors: PriorityFactor[];
}

export interface IncidentSummary {
  id: string;
  short_code: string;
  city_slug: string;
  category: CategoryCode;
  status: IncidentStatus;
  moderation_status: ModerationStatus;
  moderated_at: string | null;
  moderation_note: string | null;
  ai_suggested_category: string | null;
  ai_confidence: number | null;
  ai_model_status: string;
  ai_severity_cues: IncidentAiSeverityCues | null;
  ai_boxes: Array<Record<string, unknown>> | null;
  severity: number | null;
  description: string | null;
  address_hint: string | null;
  lat: number;
  lon: number;
  h3_index: string | null;
  location_source: LocationSource;
  reporter_count: number;
  assigned_to_id: string | null;
  assigned_to_name: string | null;
  thumbnail_url: string | null;
  photo_count: number;
  priority: PriorityScore | null;
  department?: string | null;
  work_order_ref?: string | null;
  sla_due_at?: string | null;
  inspection_notes?: string | null;
  closure_verified_at?: string | null;
  is_overdue?: boolean;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IncidentDetail extends IncidentSummary {
  photos: IncidentPhoto[];
  status_history: StatusEvent[];
}

export interface IncidentStats {
  total: number;
  open_count: number;
  resolved_count: number;
  pending_review_count: number;
  by_category: Record<CategoryCode, number>;
  by_status: Record<IncidentStatus, number>;
  median_resolve_minutes: number | null;
}

export interface IncidentListResponse {
  items: IncidentSummary[];
  stats: IncidentStats;
}

export interface CreateIncidentResponse {
  incident: IncidentDetail;
  merged_into_existing: boolean;
  merge_distance_m?: number | null;
  merge_similarity?: number | null;
}

export const INCIDENT_STATUSES: readonly IncidentStatus[] = [
  "reported",
  "verified",
  "assigned",
  "in_progress",
  "resolved",
];

export const ALLOWED_NEXT_STATUSES: Record<IncidentStatus, readonly IncidentStatus[]> = {
  reported: ["verified", "assigned", "in_progress", "resolved"],
  verified: ["assigned", "in_progress", "resolved"],
  assigned: ["in_progress", "resolved", "verified"],
  in_progress: ["resolved", "assigned"],
  resolved: ["in_progress"],
};

export const STATUS_COLORS: Record<IncidentStatus, string> = {
  reported: "#B86F50",
  verified: "#A68A55",
  assigned: "#2D6E5C",
  in_progress: "#A63D33",
  resolved: "#1E6B52",
};

export interface IncidentFilterParams {
  categories?: CategoryCode[];
  statuses?: IncidentStatus[];
  moderation?: ModerationStatus;
  sort?: "newest" | "priority";
  since?: string | null;
}

export function useIncidents(filters: IncidentFilterParams = {}) {
  const qs = new URLSearchParams();
  if (filters.categories && filters.categories.length > 0) {
    qs.set("category", filters.categories.join(","));
  }
  if (filters.statuses && filters.statuses.length > 0) {
    qs.set("status", filters.statuses.join(","));
  }
  if (filters.moderation) {
    qs.set("moderation", filters.moderation);
  }
  if (filters.sort) {
    qs.set("sort", filters.sort);
  }
  if (filters.since) {
    qs.set("since", filters.since);
  }
  const queryStr = qs.toString();

  return useQuery<IncidentListResponse>({
    queryKey: ["incidents", "list", queryStr],
    queryFn: () =>
      apiFetch<IncidentListResponse>(`/api/incidents${queryStr ? `?${queryStr}` : ""}`, {
        skipRefresh: true,
      }),
    refetchInterval: 30_000,
  });
}

export function useIncidentDetail(id: string | null) {
  return useQuery<IncidentDetail>({
    queryKey: ["incidents", "detail", id],
    queryFn: () => apiFetch<IncidentDetail>(`/api/incidents/${id}`, { skipRefresh: true }),
    enabled: Boolean(id),
  });
}

export function useMyIncidents() {
  return useQuery<IncidentDetail[]>({
    queryKey: ["incidents", "mine"],
    queryFn: () => apiFetch<IncidentDetail[]>("/api/incidents/mine"),
  });
}

export function useInspectPhoto() {
  return useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("photo", file);
      return apiFetch<PhotoInspectResponse>("/api/incidents/inspect-photo", {
        method: "POST",
        body: fd,
      });
    },
  });
}

export function useCreateIncident() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fd: FormData) =>
      apiFetch<CreateIncidentResponse>("/api/incidents", {
        method: "POST",
        body: fd,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["incidents"] });
    },
  });
}

export function useTransitionStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ incidentId, formData }: { incidentId: string; formData: FormData }) =>
      apiFetch<IncidentDetail>(`/api/incidents/${incidentId}/status`, {
        method: "POST",
        body: formData,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["incidents", "detail", updated.id], updated);
      qc.invalidateQueries({ queryKey: ["incidents", "list"] });
      qc.invalidateQueries({ queryKey: ["incidents", "mine"] });
    },
  });
}

export function formatMinutesCompact(minutes: number | null): string {
  if (minutes === null) return "--";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = minutes / 60;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

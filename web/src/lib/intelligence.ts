"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CategoryCode } from "@/config/city.config";
import type { OptionalGeoJson } from "@/components/indore-map-canvas";
import { apiFetch } from "@/lib/api";

export interface DuplicateSignals {
  geographic_proximity: number;
  category_match: number;
  text_similarity: number;
  image_similarity: number | null;
  time_proximity: number;
}

export interface DuplicateIncidentBrief {
  id: string;
  short_code: string;
  category: CategoryCode;
  status: string;
  area: string;
  description: string | null;
  created_at: string;
}

export interface DuplicatePairCandidate {
  pair_id: string;
  incident_a: DuplicateIncidentBrief;
  incident_b: DuplicateIncidentBrief;
  overall_score: number;
  distance_m: number;
  hours_apart: number;
  signals: DuplicateSignals;
}

export interface DuplicateReviewResponse {
  city: string;
  evaluated_incidents: number;
  wards_loaded: boolean;
  policy: string;
  candidates: DuplicatePairCandidate[];
}

export interface DraftDuplicateMatch {
  id: string;
  short_code: string;
  category: CategoryCode;
  status: string;
  area: string;
  description: string | null;
  reporter_count: number;
  created_at: string;
  overall_score: number;
  distance_m: number;
  hours_apart: number;
  signals: DuplicateSignals;
}

export interface DraftDuplicateCheckResponse {
  has_possible_duplicates: boolean;
  matches: DraftDuplicateMatch[];
  note: string;
}

export interface XaiFeatureImportance {
  feature: string;
  label: string;
  mean_abs_shap: number;
  mean_signed_shap: number;
  direction: "increases_risk" | "reduces_risk";
  occurrences: number;
}

export interface XaiHistoricalVsPredicted {
  category: CategoryCode;
  label: string;
  historical_incidents: number;
  scored_hexes: number;
  elevated_hexes: number;
  mean_probability: number | null;
  max_probability: number | null;
}

export interface XaiOverviewResponse {
  city: string;
  horizon_hours: number;
  predictions_available: boolean;
  scored_prediction_rows: number;
  last_scored_at: string | null;
  global_feature_importance: XaiFeatureImportance[];
  historical_vs_predicted: XaiHistoricalVsPredicted[];
  models: Array<{
    module: string;
    name: string;
    status: string;
    is_baseline: boolean;
    version: string | null;
    trained_at: string | null;
    message: string;
    metrics?: Record<string, number>;
  }>;
  data_freshness: Array<{
    source_key: string;
    source_name: string;
    status: string;
    record_count: number;
    last_updated_at: string | null;
  }>;
  limitations: string[];
}

export interface CleanlinessZone {
  zone: string;
  indicator_score: number;
  band: string;
  total_gar: number;
  open_gar: number;
  verified_gar: number;
  resolved_gar: number;
  total_reporters: number;
  sample_lat: number;
  sample_lon: number;
}

export interface CleanlinessHotspot {
  h3_index: string;
  area: string;
  incident_count: number;
  open_count: number;
  reporter_signals: number;
  lat: number;
  lon: number;
}

export interface CleanlinessResponse {
  city: string;
  wards_loaded: boolean;
  grouping_basis: string;
  methodology: {
    formula: string;
    disclaimer: string;
  };
  summary: {
    total_gar: number;
    open_gar: number;
    verified_gar: number;
    pending_review_gar: number;
    resolved_gar: number;
    last_7d_gar: number;
    prev_7d_gar: number;
    delta_7d: number;
  };
  zone_indicators: CleanlinessZone[];
  recurring_hotspots: CleanlinessHotspot[];
  trend: Array<{ date: string; count: number }>;
  heatmap_geojson: OptionalGeoJson;
}

export interface TimelineBucket {
  period: string;
  total: number;
  open: number;
  resolved: number;
  by_category: Record<string, number>;
  top_areas: Array<{ area: string; count: number }>;
  incidents: Array<{
    id: string;
    short_code: string;
    category: CategoryCode;
    status: string;
    area: string;
    lat: number;
    lon: number;
    h3_index: string | null;
    reporter_count: number;
    created_at: string;
  }>;
}

export interface TimelineResponse {
  city: string;
  granularity: "month" | "day";
  wards_loaded: boolean;
  total_incidents: number;
  periods: string[];
  buckets: TimelineBucket[];
  comparison: {
    period_a: string;
    period_b: string;
    total_a: number;
    total_b: number;
    delta_total: number;
    category_deltas: Array<{
      category: CategoryCode;
      label: string;
      count_a: number;
      count_b: number;
      delta: number;
    }>;
  } | null;
  honesty_note: string;
}

export type MunicipalReportType =
  | "city_overview"
  | "ward_analysis"
  | "complaint_statistics"
  | "cleanliness_assessment"
  | "risk_assessment"
  | "prediction_summary"
  | "department_performance";

export interface MunicipalReportResponse {
  report_type: MunicipalReportType;
  title: string;
  city: string;
  generated_at: string;
  kpis: Array<{ label: string; value: string }>;
  narrative: string[];
  tables: Array<{ title: string; columns: string[]; rows: string[][] }>;
  data_freshness: Array<{
    source: string;
    status: string;
    records: number;
    updated_at: string | null;
  }>;
  integrity_notice: string;
}

export interface OverdueWorkflowResponse {
  departments: string[];
  total_open: number;
  overdue_count: number;
  on_track_sla_count: number;
  overdue_items: Array<{
    id: string;
    short_code: string;
    category: CategoryCode;
    status: string;
    department: string | null;
    work_order_ref: string | null;
    sla_due_at: string | null;
  }>;
}

export function useCleanlinessIntelligence() {
  return useQuery<CleanlinessResponse>({
    queryKey: ["intelligence", "cleanliness"],
    queryFn: () => apiFetch<CleanlinessResponse>("/api/intelligence/cleanliness", { skipRefresh: true }),
  });
}

export function useXaiOverview(horizonHours: 48 | 168 = 48) {
  return useQuery<XaiOverviewResponse>({
    queryKey: ["intelligence", "xai", horizonHours],
    queryFn: () =>
      apiFetch<XaiOverviewResponse>(`/api/intelligence/xai?horizon_hours=${horizonHours}`, {
        skipRefresh: true,
      }),
  });
}

export function useDuplicateCandidates(enabled: boolean) {
  return useQuery<DuplicateReviewResponse>({
    queryKey: ["intelligence", "duplicates"],
    queryFn: () => apiFetch<DuplicateReviewResponse>("/api/intelligence/duplicates"),
    enabled,
  });
}

export function useCheckDraftDuplicates() {
  return useMutation({
    mutationFn: (payload: {
      category: CategoryCode;
      lat: number;
      lon: number;
      description?: string;
      address_hint?: string;
    }) =>
      apiFetch<DraftDuplicateCheckResponse>("/api/intelligence/duplicates/check", {
        method: "POST",
        body: payload,
      }),
  });
}

export function useTimelineIntelligence(periodA?: string, periodB?: string) {
  const qs = new URLSearchParams();
  if (periodA) qs.set("period_a", periodA);
  if (periodB) qs.set("period_b", periodB);
  const queryStr = qs.toString();
  return useQuery<TimelineResponse>({
    queryKey: ["intelligence", "timeline", queryStr],
    queryFn: () =>
      apiFetch<TimelineResponse>(`/api/intelligence/timeline${queryStr ? `?${queryStr}` : ""}`, {
        skipRefresh: true,
      }),
  });
}

export function useMunicipalReport(reportType: MunicipalReportType) {
  return useQuery<MunicipalReportResponse>({
    queryKey: ["intelligence", "report", reportType],
    queryFn: () =>
      apiFetch<MunicipalReportResponse>(`/api/intelligence/report?report_type=${reportType}`, {
        skipRefresh: true,
      }),
  });
}

export function useOverdueWorkflow(enabled: boolean) {
  return useQuery<OverdueWorkflowResponse>({
    queryKey: ["workflow", "overdue"],
    queryFn: () => apiFetch<OverdueWorkflowResponse>("/api/workflow/overdue"),
    enabled,
  });
}

export function useUpdateWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      incidentId,
      payload,
    }: {
      incidentId: string;
      payload: {
        department?: string | null;
        work_order_ref?: string | null;
        sla_due_at?: string | null;
        inspection_notes?: string | null;
        verify_closure?: boolean | null;
      };
    }) =>
      apiFetch(`/api/workflow/incidents/${incidentId}`, {
        method: "PATCH",
        body: payload,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["incidents"] });
      qc.invalidateQueries({ queryKey: ["workflow"] });
    },
  });
}

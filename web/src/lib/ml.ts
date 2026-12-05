"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CategoryCode } from "@/config/city.config";
import { apiFetch } from "@/lib/api";
import type { IncidentDetail, ModerationStatus } from "@/lib/incidents";

export interface UrbanEyePreview {
  status: string;
  category: CategoryCode | null;
  confidence: number | null;
  probabilities: Record<string, number>;
  boxes: Array<Record<string, unknown>>;
  route_to_moderator: boolean;
  threshold: number;
  model_version: string | null;
  message: string;
}

export interface CivicSensePreview {
  status: string;
  script: string;
  category: CategoryCode | null;
  confidence: number | null;
  probabilities: Record<string, number>;
  matched_cues: string[];
  severity_hint: number | null;
  cue_source: string;
  model_version: string | null;
  message: string;
}

export interface AnalyzeDraftResponse {
  urbaneye: UrbanEyePreview;
  civicsense: CivicSensePreview;
  faces_blurred: number;
  plates_blurred: number;
}

export interface TrainingImageItem {
  id: string;
  source: "bulk_upload" | "officer_correction" | "moderator_verified";
  incident_id: string | null;
  url: string;
  label: CategoryCode;
  previous_ai_label: string | null;
  notes: string | null;
  width: number | null;
  height: number | null;
  faces_blurred: number;
  plates_blurred: number;
  labelled_by_name: string | null;
  created_at: string;
}

export interface TrainingDatasetStats {
  total: number;
  by_class: Record<CategoryCode, number>;
  by_source: Record<string, number>;
  recent: TrainingImageItem[];
}

export interface ModelMetricsPerClass {
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface ModelStatusItem {
  module: string;
  name: string;
  status: string;
  version: string | null;
  trained_at: string | null;
  dataset_name: string | null;
  is_baseline: boolean;
  artifact_path: string | null;
  artifact_present: boolean;
  confidence_threshold: number | null;
  metrics: {
    accuracy?: number;
    macro_f1?: number;
    eval_samples?: number;
    per_class?: Record<string, ModelMetricsPerClass>;
  } | null;
  model_card_path: string | null;
  message: string;
}

export interface AdminModelsResponse {
  models: ModelStatusItem[];
  local_training: TrainingDatasetStats;
  pending_moderation_count: number;
}

export interface CorrectLabelResponse {
  incident: IncidentDetail;
  training_images_recorded: number;
}

export function useAnalyzeDraft() {
  return useMutation({
    mutationFn: ({ photo, text }: { photo?: File | null; text?: string }) => {
      const fd = new FormData();
      if (photo) fd.append("photo", photo);
      if (text && text.trim()) fd.append("text", text.trim());
      return apiFetch<AnalyzeDraftResponse>("/api/ml/analyze", {
        method: "POST",
        body: fd,
      });
    },
  });
}

export function useModerationQueue(statusFilter: ModerationStatus | "all" = "pending_review") {
  return useQuery<IncidentDetail[]>({
    queryKey: ["admin", "moderation", statusFilter],
    queryFn: () =>
      apiFetch<IncidentDetail[]>(`/api/admin/moderation?status=${encodeURIComponent(statusFilter)}`),
    refetchInterval: 30_000,
  });
}

export function useModerateIncident() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      incidentId,
      decision,
      correctedCategory,
      note,
    }: {
      incidentId: string;
      decision: "approved" | "rejected";
      correctedCategory?: CategoryCode;
      note?: string;
    }) =>
      apiFetch<IncidentDetail>(`/api/admin/moderation/${incidentId}`, {
        method: "POST",
        body: {
          decision,
          corrected_category: correctedCategory ?? null,
          note: note?.trim() || null,
        },
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["incidents", "detail", updated.id], updated);
      qc.invalidateQueries({ queryKey: ["admin", "moderation"] });
      qc.invalidateQueries({ queryKey: ["admin", "models"] });
      qc.invalidateQueries({ queryKey: ["incidents", "list"] });
    },
  });
}

export function useCorrectIncidentLabel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      incidentId,
      category,
      note,
    }: {
      incidentId: string;
      category: CategoryCode;
      note?: string;
    }) =>
      apiFetch<CorrectLabelResponse>(`/api/officer/incidents/${incidentId}/correct-label`, {
        method: "POST",
        body: { category, note: note?.trim() || null },
      }),
    onSuccess: (res) => {
      qc.setQueryData(["incidents", "detail", res.incident.id], res.incident);
      qc.invalidateQueries({ queryKey: ["incidents", "list"] });
      qc.invalidateQueries({ queryKey: ["officer", "training-stats"] });
      qc.invalidateQueries({ queryKey: ["admin", "models"] });
    },
  });
}

export function useTrainingImageStats() {
  return useQuery<TrainingDatasetStats>({
    queryKey: ["officer", "training-stats"],
    queryFn: () => apiFetch<TrainingDatasetStats>("/api/officer/training-images/stats"),
  });
}

export function useUploadTrainingImages() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fd: FormData) =>
      apiFetch<TrainingImageItem[]>("/api/officer/training-images", {
        method: "POST",
        body: fd,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["officer", "training-stats"] });
      qc.invalidateQueries({ queryKey: ["admin", "models"] });
    },
  });
}

export function useAdminModels() {
  return useQuery<AdminModelsResponse>({
    queryKey: ["admin", "models"],
    queryFn: () => apiFetch<AdminModelsResponse>("/api/admin/models"),
  });
}

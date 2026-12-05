"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CategoryCode } from "@/config/city.config";
import type { OptionalGeoJson } from "@/components/indore-map-canvas";
import { apiFetch } from "@/lib/api";

export interface ShapFactor {
  feature: string;
  label: string;
  shap_value: number;
  direction: "up" | "down";
  value: number;
}

export interface SelectedRiskHex {
  h3_index: string;
  category: CategoryCode;
  horizon_hours: number;
  probability: number;
  risk_band: string;
  is_baseline: boolean;
  model_version: string;
  top_factors: ShapFactor[];
}

export interface RiskCastLayerResponse {
  status: string;
  is_baseline: boolean;
  model_version: string | null;
  category: CategoryCode;
  horizon_hours: number;
  computed_at: string | null;
  total_hexes: number;
  high_risk_hex_count: number;
  message: string;
  geojson: OptionalGeoJson;
}

export interface RiskCastRunResponse {
  status: string;
  cells_scored: number;
  models_scored: string[];
  model_version: string | null;
  is_baseline: boolean;
  computed_at: string | null;
  message: string;
}

export interface PriorityWeights {
  city_slug: string;
  severity: number;
  reporters: number;
  criticality: number;
  age: number;
  hex_risk: number;
  updated_at: string;
}

export function useRiskCastHexes(
  category: CategoryCode = "WTR",
  horizonHours: 48 | 168 = 48,
  enabled = true,
) {
  return useQuery<RiskCastLayerResponse>({
    queryKey: ["riskcast", "hexes", category, horizonHours],
    queryFn: () =>
      apiFetch<RiskCastLayerResponse>(
        `/api/riskcast/hexes?category=${encodeURIComponent(category)}&horizon_hours=${horizonHours}`,
        { skipRefresh: true },
      ),
    enabled,
    staleTime: 60_000,
  });
}

export function useTriggerRiskCastRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<RiskCastRunResponse>("/api/admin/riskcast/run", {
        method: "POST",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["riskcast"] });
      qc.invalidateQueries({ queryKey: ["incidents"] });
      qc.invalidateQueries({ queryKey: ["admin", "models"] });
    },
  });
}

export function usePriorityWeights(enabled = true) {
  return useQuery<PriorityWeights>({
    queryKey: ["priority", "weights"],
    queryFn: () => apiFetch<PriorityWeights>("/api/priority/weights"),
    enabled,
  });
}

export function useUpdatePriorityWeights() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      severity: number;
      reporters: number;
      criticality: number;
      age: number;
      hex_risk: number;
    }) =>
      apiFetch<PriorityWeights>("/api/admin/priority/weights", {
        method: "PUT",
        body: payload,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["priority", "weights"], updated);
      qc.invalidateQueries({ queryKey: ["incidents"] });
    },
  });
}

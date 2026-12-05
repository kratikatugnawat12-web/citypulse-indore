"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

export interface DataSourceItem {
  source_key: "osm_overpass" | "open_meteo" | "elevation_dem" | "wards_indore" | string;
  source_name: string;
  status: "never_run" | "running" | "ok" | "error" | string;
  last_updated_at: string | null;
  record_count: number;
  detail: Record<string, unknown> | null;
  error_message: string | null;
}

export interface WeatherLayerResponse {
  source_name: string;
  last_updated_at: string | null;
  is_monsoon_season: boolean;
  rain_24h_mm: number | null;
  rain_72h_mm: number | null;
  forecast_48h_mm: number | null;
  temperature_c: number | null;
  humidity_pct: number | null;
}

export interface GeoJsonLayerResponse {
  source_name: string;
  last_updated_at: string | null;
  type: "FeatureCollection";
  features: unknown[];
  imported?: boolean;
  import_instruction?: string;
}

export interface DbscanCluster {
  cluster_id: number;
  center_lat: number;
  center_lon: number;
  radius_m: number;
  incident_count: number;
  reporter_count: number;
  dominant_category: string;
  incident_ids: string[];
}

export interface HotspotsResponse {
  city: string;
  open_incident_count: number;
  eps_meters: number;
  min_samples: number;
  dbscan_clusters: DbscanCluster[];
  h3_geojson: {
    type: "FeatureCollection";
    features: unknown[];
  };
  clip_status: {
    model: string;
    loaded: boolean;
    error: string | null;
  };
}

export function useDataSources() {
  return useQuery<DataSourceItem[]>({
    queryKey: ["layers", "sources"],
    queryFn: () => apiFetch<DataSourceItem[]>("/api/layers/sources", { skipRefresh: true }),
    refetchInterval: 60_000,
  });
}

export function useWeatherLayer() {
  return useQuery<WeatherLayerResponse>({
    queryKey: ["layers", "weather"],
    queryFn: () => apiFetch<WeatherLayerResponse>("/api/layers/weather", { skipRefresh: true }),
    refetchInterval: 120_000,
  });
}

export function useWaterwaysLayer(enabled: boolean) {
  return useQuery<GeoJsonLayerResponse>({
    queryKey: ["layers", "waterways"],
    queryFn: () => apiFetch<GeoJsonLayerResponse>("/api/layers/waterways", { skipRefresh: true }),
    enabled,
    staleTime: 300_000,
  });
}

export function useLowLyingLayer(enabled: boolean) {
  return useQuery<GeoJsonLayerResponse>({
    queryKey: ["layers", "low-lying"],
    queryFn: () => apiFetch<GeoJsonLayerResponse>("/api/layers/low-lying", { skipRefresh: true }),
    enabled,
    staleTime: 300_000,
  });
}

export function useWardsLayer(enabled: boolean) {
  return useQuery<GeoJsonLayerResponse>({
    queryKey: ["layers", "wards"],
    queryFn: () => apiFetch<GeoJsonLayerResponse>("/api/layers/wards", { skipRefresh: true }),
    enabled,
    staleTime: 300_000,
  });
}

export function useHotspots(enabled: boolean) {
  return useQuery<HotspotsResponse>({
    queryKey: ["geopulse", "hotspots"],
    queryFn: () => apiFetch<HotspotsResponse>("/api/geopulse/hotspots", { skipRefresh: true }),
    enabled,
    refetchInterval: 60_000,
  });
}

export function useTriggerIngest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sourceKey: string) =>
      apiFetch<DataSourceItem[]>(`/api/admin/ingest/${sourceKey}`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["layers"] });
    },
  });
}

export function useUploadWards() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return apiFetch<DataSourceItem>("/api/admin/wards/import", { method: "POST", body: fd });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["layers"] });
    },
  });
}

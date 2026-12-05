"use client";

import {
  AlertTriangle,
  CloudRain,
  Database,
  FilePlus2,
  Filter,
  Flame,
  Layers,
  MapPin,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { IncidentDetailPanel } from "@/components/incident-detail-panel";
import {
  formatCityTime,
  INCIDENT_CATEGORIES,
  type CategoryCode,
} from "@/config/city.config";
import { useCurrentUser } from "@/lib/auth";
import {
  formatMinutesCompact,
  INCIDENT_STATUSES,
  STATUS_COLORS,
  useIncidents,
  type IncidentStatus,
  type ModerationStatus,
} from "@/lib/incidents";
import {
  useDataSources,
  useHotspots,
  useLowLyingLayer,
  useWardsLayer,
  useWaterwaysLayer,
  useWeatherLayer,
} from "@/lib/layers";
import { useRiskCastHexes, type SelectedRiskHex } from "@/lib/risk";

type TimeWindow = "24h" | "7d" | "30d" | "all";
const TIME_WINDOWS: readonly TimeWindow[] = ["24h", "7d", "30d", "all"];

function sinceForWindow(win: TimeWindow): string | null {
  const now = Date.now();
  if (win === "24h") return new Date(now - 24 * 3600 * 1000).toISOString();
  if (win === "7d") return new Date(now - 7 * 24 * 3600 * 1000).toISOString();
  if (win === "30d") return new Date(now - 30 * 24 * 3600 * 1000).toISOString();
  return null;
}

function CityTwinWorkspace() {
  const t = useTranslations();
  const locale = useLocale();
  const { data: user } = useCurrentUser();
  const searchParams = useSearchParams();
  const denied = searchParams.get("denied");
  const initialIncidentParam = searchParams.get("incident");

  const [selectedCategories, setSelectedCategories] = useState<CategoryCode[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<IncidentStatus | "ALL">("ALL");
  const [selectedModeration, setSelectedModeration] = useState<ModerationStatus | "ALL">("ALL");
  const [timeWindowIdx, setTimeWindowIdx] = useState<number>(3);
  const [showIncidentsLayer, setShowIncidentsLayer] = useState(true);
  const [showHotspotsLayer, setShowHotspotsLayer] = useState(false);
  const [showWaterwaysLayer, setShowWaterwaysLayer] = useState(true);
  const [showLowLyingLayer, setShowLowLyingLayer] = useState(false);
  const [showWardsLayer, setShowWardsLayer] = useState(false);
  const [showRiskLayer, setShowRiskLayer] = useState(false);
  const [riskCategory, setRiskCategory] = useState<CategoryCode>("WTR");
  const [riskHorizon, setRiskHorizon] = useState<48 | 168>(48);
  const [selectedRiskHex, setSelectedRiskHex] = useState<SelectedRiskHex | null>(null);
  const [showBoundaryLayer, setShowBoundaryLayer] = useState(true);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(initialIncidentParam);

  const timeWindow = TIME_WINDOWS[timeWindowIdx] ?? "all";
  const sinceIso = useMemo(() => sinceForWindow(timeWindow), [timeWindow]);

  const { data, isLoading } = useIncidents({
    categories: selectedCategories.length > 0 ? selectedCategories : undefined,
    statuses: selectedStatus === "ALL" ? undefined : [selectedStatus],
    moderation: selectedModeration === "ALL" ? undefined : selectedModeration,
    since: sinceIso,
  });

  const { data: sources } = useDataSources();
  const { data: weather } = useWeatherLayer();
  const { data: waterways } = useWaterwaysLayer(showWaterwaysLayer);
  const { data: lowLying } = useLowLyingLayer(showLowLyingLayer);
  const { data: wards } = useWardsLayer(showWardsLayer);
  const { data: hotspots } = useHotspots(true);
  const { data: riskcast } = useRiskCastHexes(riskCategory, riskHorizon, true);

  const items = data?.items ?? [];
  const stats = data?.stats;
  const wardSource = sources?.find((s) => s.source_key === "wards_indore");

  function toggleCategory(code: CategoryCode) {
    setSelectedCategories((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  }

  const mapOverlay = (
    <div className="pointer-events-auto absolute left-3 top-3 z-10 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-1.5 rounded-sm border border-line-subtle bg-surface-raised/95 px-2.5 py-1.5 text-[11px]">
      <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-ink-muted">
        <Filter className="h-3 w-3" strokeWidth={1.5} />
      </span>

      {INCIDENT_CATEGORIES.map((cat) => {
        const active = selectedCategories.includes(cat.code);
        return (
          <button
            key={cat.code}
            type="button"
            onClick={() => toggleCategory(cat.code)}
            className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
              active
                ? "border-signal bg-signal-muted text-ink-primary"
                : "border-line-subtle bg-surface-base text-ink-secondary hover:border-line-strong"
            }`}
          >
            {cat.code}
          </button>
        );
      })}

      <span className="h-3.5 w-px bg-line-subtle" aria-hidden="true" />

      <select
        aria-label="Status filter"
        value={selectedStatus}
        onChange={(e) => setSelectedStatus(e.target.value as IncidentStatus | "ALL")}
        className="h-6 rounded-sm border border-line-subtle bg-surface-base px-1.5 font-mono text-[10px] text-ink-secondary"
      >
        <option value="ALL">{t("incidents.allStatuses")}</option>
        {INCIDENT_STATUSES.map((st) => (
          <option key={st} value={st}>
            {t(`incidents.statuses.${st}` as never)}
          </option>
        ))}
      </select>

      <select
        aria-label="Moderation filter"
        value={selectedModeration}
        onChange={(e) => setSelectedModeration(e.target.value as ModerationStatus | "ALL")}
        className="h-6 rounded-sm border border-line-subtle bg-surface-base px-1.5 font-mono text-[10px] text-ink-secondary"
      >
        <option value="ALL">{t("incidents.allModeration")}</option>
        <option value="approved">{t("incidents.approvedOnly")}</option>
        <option value="pending_review">{t("incidents.pendingOnly")}</option>
      </select>

      <span className="h-3.5 w-px bg-line-subtle" aria-hidden="true" />

      <label className="inline-flex items-center gap-1.5 font-mono text-[10px] text-ink-muted">
        <span>{t("incidents.timeRangeLabel")}:</span>
        <input
          type="range"
          min={0}
          max={3}
          step={1}
          value={timeWindowIdx}
          onChange={(e) => setTimeWindowIdx(Number(e.target.value))}
          aria-label={t("incidents.timeRangeLabel")}
          className="h-1 w-14 accent-signal"
        />
        <span className="w-8 tabular-nums text-ink-primary">
          {t(`incidents.timeRanges.${timeWindow}` as never)}
        </span>
      </label>

      <span className="h-3.5 w-px bg-line-subtle" aria-hidden="true" />

      {/* Operational layer toggles */}
      {[
        {
          key: "incidents",
          label: t("incidents.layerIncidents"),
          checked: showIncidentsLayer,
          set: setShowIncidentsLayer,
        },
        {
          key: "hotspots",
          label: t("incidents.layerHotspots"),
          checked: showHotspotsLayer,
          set: setShowHotspotsLayer,
        },
        {
          key: "waterways",
          label: t("incidents.layerWaterways"),
          checked: showWaterwaysLayer,
          set: setShowWaterwaysLayer,
        },
        {
          key: "lowlying",
          label: t("incidents.layerLowLying"),
          checked: showLowLyingLayer,
          set: setShowLowLyingLayer,
        },
        {
          key: "wards",
          label: t("incidents.layerWards"),
          checked: showWardsLayer,
          set: setShowWardsLayer,
        },
        {
          key: "riskcast",
          label: t("incidents.layerRiskCast"),
          checked: showRiskLayer,
          set: setShowRiskLayer,
        },
        {
          key: "bbox",
          label: t("incidents.layerBoundary"),
          checked: showBoundaryLayer,
          set: setShowBoundaryLayer,
        },
      ].map((layer) => (
        <label
          key={layer.key}
          className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] text-ink-secondary"
        >
          <input
            type="checkbox"
            checked={layer.checked}
            onChange={(e) => layer.set(e.target.checked)}
            className="accent-signal"
          />
          <span>{layer.label}</span>
        </label>
      ))}

      {showRiskLayer && (
        <>
          <span className="h-3.5 w-px bg-line-subtle" aria-hidden="true" />
          <select
            aria-label="RiskCast category"
            value={riskCategory}
            onChange={(e) => setRiskCategory(e.target.value as CategoryCode)}
            className="h-6 rounded-sm border border-line-subtle bg-surface-base px-1.5 font-mono text-[10px] text-signal"
          >
            {INCIDENT_CATEGORIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
          <select
            aria-label="RiskCast horizon"
            value={riskHorizon}
            onChange={(e) => setRiskHorizon(Number(e.target.value) as 48 | 168)}
            className="h-6 rounded-sm border border-line-subtle bg-surface-base px-1.5 font-mono text-[10px] text-ink-primary"
          >
            <option value={48}>48h</option>
            <option value={168}>7d</option>
          </select>
        </>
      )}
    </div>
  );

  return (
    <CommandShell
      showMapBase
      mapIncidents={items}
      selectedIncidentId={selectedIncidentId}
      onSelectIncident={(id) => setSelectedIncidentId(id)}
      showIncidentsLayer={showIncidentsLayer}
      showBoundaryLayer={showBoundaryLayer}
      showWaterwaysLayer={showWaterwaysLayer}
      showLowLyingLayer={showLowLyingLayer}
      showHotspotsLayer={showHotspotsLayer}
      showWardsLayer={showWardsLayer}
      showRiskLayer={showRiskLayer}
      waterwaysGeoJson={waterways}
      lowLyingGeoJson={lowLying}
      hotspotsGeoJson={hotspots?.h3_geojson}
      wardsGeoJson={wards}
      riskGeoJson={riskcast?.geojson}
      onSelectRiskHex={(hex) => {
        setSelectedIncidentId(null);
        setSelectedRiskHex(hex);
      }}
      mapOverlayTop={mapOverlay}
    >
      {selectedIncidentId ? (
        <IncidentDetailPanel
          incidentId={selectedIncidentId}
          onClose={() => setSelectedIncidentId(null)}
        />
      ) : (
        <div className="flex flex-1 flex-col divide-y divide-line-subtle text-xs">
          {denied && (
            <div
              role="alert"
              data-testid="role-denied-banner"
              className="flex items-start gap-2 bg-sev-critical/10 px-4 py-3 text-ink-primary"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical"
                strokeWidth={1.5}
              />
              <span>
                Access to the <span className="font-mono">{denied}</span> workspace requires an
                elevated role.
              </span>
            </div>
          )}

          {/* Real DB KPI strip */}
          <section className="grid grid-cols-3 divide-x divide-line-subtle bg-surface-panel">
            <div className="p-3">
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">
                {t("workspace.openIncidents")}
              </div>
              <div
                data-testid="kpi-open-incidents"
                className="mt-1 font-mono text-base tabular-nums text-ink-primary"
              >
                {stats ? stats.open_count : "--"}
              </div>
            </div>
            <div className="p-3">
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">
                {t("workspace.hexRisk48h")}
              </div>
              <div
                data-testid="kpi-hex-risk"
                className="mt-1 font-mono text-base tabular-nums text-ink-primary"
              >
                {riskcast && riskcast.status === "trained" && riskcast.total_hexes > 0
                  ? riskcast.high_risk_hex_count
                  : "--"}
              </div>
            </div>
            <div className="p-3">
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">
                {t("workspace.medianResolve")}
              </div>
              <div className="mt-1 font-mono text-base tabular-nums text-ink-primary">
                {stats ? formatMinutesCompact(stats.median_resolve_minutes) : "--"}
              </div>
            </div>
          </section>

          {/* RiskCast status & selected H3 hex SHAP explanation */}
          {(showRiskLayer || selectedRiskHex) && riskcast && (
            <section
              data-testid="riskcast-status-panel"
              className="bg-surface-panel/50 p-3.5 font-mono text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-signal">
                  RiskCast {riskCategory} ({riskHorizon === 48 ? "48h" : "7d"})
                </span>
                <span className="rounded-sm border border-line-subtle bg-surface-base px-1.5 py-0.5 text-[10px] text-ink-secondary">
                  {riskcast.status === "trained"
                    ? riskcast.is_baseline
                      ? "BASELINE 311"
                      : "LOCAL INDORE"
                    : "NOT TRAINED"}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-secondary">
                {riskcast.message}
              </p>

              {selectedRiskHex && (
                <div
                  data-testid="riskcast-shap-card"
                  className="mt-2.5 rounded-sm border border-line-strong bg-surface-base p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[10px] text-ink-muted">
                      H3: {selectedRiskHex.h3_index}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedRiskHex(null)}
                      className="text-[10px] text-ink-muted hover:text-ink-primary"
                    >
                      Close
                    </button>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-sm font-semibold tabular-nums text-signal">
                      {(selectedRiskHex.probability * 100).toFixed(1)}% probability
                    </span>
                    <span className="text-[10px] uppercase text-ink-secondary">
                      {selectedRiskHex.risk_band}
                    </span>
                  </div>
                  {selectedRiskHex.top_factors.length > 0 && (
                    <ul className="mt-2 space-y-1 border-t border-line-subtle pt-2 text-[10px]">
                      {selectedRiskHex.top_factors.map((f) => (
                        <li key={f.feature} className="flex items-start justify-between gap-2">
                          <span className="text-ink-primary">{f.label}</span>
                          <span
                            className={`shrink-0 tabular-nums ${
                              f.direction === "up" ? "text-sev-high" : "text-sev-ok"
                            }`}
                          >
                            {f.shap_value >= 0 ? "+" : ""}
                            {f.shap_value.toFixed(2)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Live Indore Weather & Monsoon Telemetry (Open-Meteo) */}
          {weather && weather.last_updated_at && (
            <section data-testid="indore-weather-card" className="bg-surface-base/40 p-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  <CloudRain className="h-3.5 w-3.5 text-signal" strokeWidth={1.5} />
                  <span>{t("incidents.weatherTitle")}</span>
                </div>
                <span className="rounded-sm border border-line-subtle bg-surface-base px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                  {weather.is_monsoon_season
                    ? t("incidents.monsoonActive")
                    : t("incidents.monsoonOff")}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                <div className="rounded-sm border border-line-subtle bg-surface-base px-2 py-1.5">
                  <div className="text-[10px] text-ink-muted">{t("incidents.rain24h")}</div>
                  <div className="mt-0.5 text-ink-primary">
                    {weather.rain_24h_mm !== null ? `${weather.rain_24h_mm} mm` : "--"}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-base px-2 py-1.5">
                  <div className="text-[10px] text-ink-muted">{t("incidents.rain72h")}</div>
                  <div className="mt-0.5 text-ink-primary">
                    {weather.rain_72h_mm !== null ? `${weather.rain_72h_mm} mm` : "--"}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-base px-2 py-1.5">
                  <div className="text-[10px] text-ink-muted">{t("incidents.forecast48h")}</div>
                  <div className="mt-0.5 text-ink-primary">
                    {weather.forecast_48h_mm !== null ? `${weather.forecast_48h_mm} mm` : "--"}
                  </div>
                </div>
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-ink-muted">
                <span>{weather.source_name}</span>
                <span className="tabular-nums">{formatCityTime(weather.last_updated_at)}</span>
              </div>
            </section>
          )}

          {/* Active DBSCAN Hotspots indicator when clusters exist */}
          {hotspots && hotspots.dbscan_clusters.length > 0 && (
            <section className="flex items-center justify-between bg-signal-muted/50 px-4 py-2.5 font-mono text-[11px] text-ink-primary">
              <span className="inline-flex items-center gap-1.5">
                <Flame className="h-3.5 w-3.5 text-signal" strokeWidth={1.5} />
                <span>
                  {t("incidents.hotspotsDetected", { count: hotspots.dbscan_clusters.length })}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setShowHotspotsLayer((v) => !v)}
                className="text-[10px] text-signal underline-offset-2 hover:underline"
              >
                {showHotspotsLayer ? "Hide" : "Show"}
              </button>
            </section>
          )}

          {/* Incident feed OR designed empty state */}
          {isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-sm bg-surface-panel" />
              ))}
            </div>
          ) : stats && stats.total === 0 ? (
            <section className="p-4">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-signal">
                <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>{t("workspace.noDataYet")}</span>
              </div>
              <h1 className="mt-2 text-sm font-semibold text-ink-primary">
                {t("workspace.emptyMapTitle")}
              </h1>
              <p className="mt-1.5 leading-relaxed text-ink-secondary">
                {t("workspace.emptyMapBody")}
              </p>
              <div className="mt-4">
                <Link
                  href={user ? "/report" : "/login?next=/report"}
                  className="inline-flex h-8 items-center gap-2 rounded-sm bg-signal px-3 text-xs font-medium text-surface-base hover:bg-signal-hover"
                >
                  <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>
                    {user ? t("workspace.emptyMapAction") : t("workspace.emptyMapActionAnon")}
                  </span>
                </Link>
              </div>
            </section>
          ) : items.length === 0 ? (
            <section className="p-4">
              <h2 className="text-sm font-semibold text-ink-primary">
                {t("incidents.noMatchesTitle")}
              </h2>
              <p className="mt-1 text-xs text-ink-secondary">{t("incidents.noMatchesBody")}</p>
            </section>
          ) : (
            <section className="flex-1">
              <div className="flex items-center justify-between border-b border-line-subtle px-4 py-2 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                <span>
                  {items.length} / {stats?.total ?? items.length}
                </span>
                <Link
                  href={user ? "/report" : "/login?next=/report"}
                  className="text-signal hover:underline"
                >
                  + {t("nav.reportIssue")}
                </Link>
              </div>
              <ul data-testid="citytwin-incident-list" className="divide-y divide-line-subtle">
                {items.map((inc) => (
                  <li key={inc.id}>
                    <button
                      type="button"
                      data-testid={`map-list-${inc.short_code}`}
                      onClick={() => setSelectedIncidentId(inc.id)}
                      className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-surface-hover"
                    >
                      {inc.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={inc.thumbnail_url}
                          alt={inc.short_code}
                          className="h-11 w-14 shrink-0 rounded-sm border border-line-subtle object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-14 shrink-0 items-center justify-center rounded-sm border border-line-subtle bg-surface-base font-mono text-[10px] text-ink-muted">
                          {inc.category}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-ink-primary">
                              {inc.short_code}
                            </span>
                            <span className="rounded-sm border border-line-strong bg-surface-panel px-1 py-0.5 font-mono text-[10px] text-signal">
                              {inc.category}
                            </span>
                            {inc.moderation_status === "pending_review" && (
                              <span className="rounded-sm border border-sev-high/40 bg-sev-high/10 px-1 py-0.5 font-mono text-[9px] text-signal">
                                {t("incidents.moderationStates.pending_review")}
                              </span>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-ink-secondary">
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: STATUS_COLORS[inc.status] }}
                            />
                            <span>{t(`incidents.statuses.${inc.status}` as never)}</span>
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-ink-secondary">
                          {inc.address_hint ||
                            inc.description ||
                            `${inc.lat.toFixed(4)}N, ${inc.lon.toFixed(4)}E`}
                        </p>
                        <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-ink-muted">
                          <span>{formatCityTime(inc.created_at)}</span>
                          <span>{t("incidents.reportersCount", { count: inc.reporter_count })}</span>
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Category short codes with real DB counts */}
          <section className="p-4">
            <h2 className="mb-2.5 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              <Layers className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{t("workspace.categoryCodes")}</span>
            </h2>
            <div className="space-y-1.5">
              {INCIDENT_CATEGORIES.map((cat) => (
                <button
                  key={cat.code}
                  type="button"
                  onClick={() => toggleCategory(cat.code)}
                  className={`flex w-full items-center justify-between rounded-sm border px-2.5 py-1.5 text-left transition-colors ${
                    selectedCategories.includes(cat.code)
                      ? "border-signal bg-signal-muted"
                      : "border-line-subtle bg-surface-base hover:border-line-strong"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="rounded-sm border border-line-strong bg-surface-panel px-1.5 py-0.5 font-mono text-[11px] font-medium text-signal">
                      {cat.code}
                    </span>
                    <span className="text-ink-primary">
                      {locale === "hi" ? cat.labelHi : cat.labelEn}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-ink-secondary">
                    {stats ? (stats.by_category[cat.code] ?? 0) : 0}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Real External Data Layers with source name & IST last-updated */}
          <section data-testid="data-sources-panel" className="p-4">
            <h2 className="mb-2.5 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              <Database className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{t("workspace.dataSourcesTitle")}</span>
            </h2>
            <div className="space-y-2 font-mono text-[11px]">
              {(sources ?? []).map((src) => (
                <div
                  key={src.source_key}
                  className="border-b border-line-subtle/60 pb-2 last:border-0 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-primary">{src.source_name}</span>
                    <span
                      className={
                        src.status === "ok"
                          ? "tabular-nums text-sev-ok"
                          : src.status === "error"
                            ? "text-sev-critical"
                            : "text-ink-muted"
                      }
                    >
                      {src.status === "ok" ? `${src.record_count} rec` : t("workspace.dataSourcePending")}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] tabular-nums text-ink-muted">
                    {src.last_updated_at
                      ? `Updated: ${formatCityTime(src.last_updated_at)}`
                      : t("workspace.dataSourcePending")}
                  </div>
                </div>
              ))}
            </div>
            {(!wardSource || wardSource.record_count === 0) && (
              <p className="mt-2.5 text-[11px] leading-relaxed text-ink-muted">
                {t("workspace.wardLayerEmpty")}
              </p>
            )}
          </section>
        </div>
      )}
    </CommandShell>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface-base" />}>
      <CityTwinWorkspace />
    </Suspense>
  );
}

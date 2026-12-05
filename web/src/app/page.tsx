"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  CloudRain,
  Compass,
  Database,
  FilePlus2,
  Filter,
  Flame,
  Layers,
  MapPin,
  Sparkles,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { TopographicContours } from "@/components/editorial-visuals";
import { IncidentDetailPanel } from "@/components/incident-detail-panel";
import {
  EditorialImageReveal,
  EditorialReveal,
  StaggerGroup,
  StaggerItem,
  SurfaceFade,
} from "@/components/motion-primitives";
import {
  formatCityTime,
  getActiveCity,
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
  const city = getActiveCity();
  const { data: user } = useCurrentUser();
  const searchParams = useSearchParams();
  const denied = searchParams.get("denied");
  const initialIncidentParam = searchParams.get("incident");
  const initialCategoryParam = searchParams.get("category") as CategoryCode | null;
  const initialLayerParam = searchParams.get("layer");
  const initialRiskCatParam = searchParams.get("risk_cat") as CategoryCode | null;
  const validCodes = new Set<string>(INCIDENT_CATEGORIES.map((c) => c.code));
  const hasMapDeepLink = Boolean(initialIncidentParam || initialCategoryParam || initialLayerParam);

  const [showHero, setShowHero] = useState(!hasMapDeepLink);
  const [selectedCategories, setSelectedCategories] = useState<CategoryCode[]>(
    initialCategoryParam && validCodes.has(initialCategoryParam) ? [initialCategoryParam] : [],
  );
  const [selectedStatus, setSelectedStatus] = useState<IncidentStatus | "ALL">("ALL");
  const [selectedModeration, setSelectedModeration] = useState<ModerationStatus | "ALL">("ALL");
  const [timeWindowIdx, setTimeWindowIdx] = useState<number>(3);
  const [showIncidentsLayer, setShowIncidentsLayer] = useState(true);
  const [showHotspotsLayer, setShowHotspotsLayer] = useState(initialLayerParam === "hotspots");
  const [showWaterwaysLayer, setShowWaterwaysLayer] = useState(true);
  const [showLowLyingLayer, setShowLowLyingLayer] = useState(false);
  const [showWardsLayer, setShowWardsLayer] = useState(false);
  const [showRiskLayer, setShowRiskLayer] = useState(initialLayerParam === "riskcast");
  const [riskCategory, setRiskCategory] = useState<CategoryCode>(
    initialRiskCatParam && validCodes.has(initialRiskCatParam) ? initialRiskCatParam : "WTR",
  );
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
  const activeSourceCount = (sources ?? []).filter((s) => s.status === "ok").length;
  const totalSourceCount = sources?.length ?? 4;

  function toggleCategory(code: CategoryCode) {
    setSelectedCategories((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  }

  function scrollToWorkspace() {
    document.getElementById("citytwin-workspace")?.scrollIntoView({ behavior: "smooth" });
  }

  function handleExploreRiskCast() {
    setShowRiskLayer(true);
    scrollToWorkspace();
  }

  const editorialHero = showHero ? (
    <section
      aria-label="CityPulse Indore Editorial Overview"
      className="relative overflow-hidden bg-forest-deep text-ivory"
    >
      {/* Bespoke golden-hour Rajwada architectural artwork */}
      <EditorialImageReveal className="pointer-events-none absolute inset-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/indore-rajwada-hero.jpg"
          alt=""
          className="h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-forest-deep/95 via-forest-deep/80 to-forest-deep/25" />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-deep/90 via-transparent to-forest-deep/45" />
      </EditorialImageReveal>

      <TopographicContours stroke="#D8C6AA" opacity={0.1} />

      <div className="relative z-10 mx-auto flex max-w-6xl flex-col justify-between px-6 py-10 sm:px-10 sm:py-14 lg:min-h-[430px] lg:py-16">
        <div className="grid grid-cols-1 items-end gap-8 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <EditorialReveal delay={0.04}>
              <div className="inline-flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.22em] text-gold-bright">
                <span className="inline-block h-px w-6 bg-gold-bright" />
                <span>
                  {city.name}, {city.state} · {city.centerLat.toFixed(4)}N{" "}
                  {city.centerLon.toFixed(4)}E
                </span>
              </div>
            </EditorialReveal>

            <EditorialReveal delay={0.1}>
              <h1 className="mt-4 font-serif text-4xl font-medium leading-[1.06] tracking-tight text-ivory sm:text-5xl lg:text-[56px]">
                Understand {city.name}.
                <span className="mt-1 block italic text-sandstone">Before it changes.</span>
              </h1>
            </EditorialReveal>

            <EditorialReveal delay={0.16}>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-sandstone/90 sm:text-[15px]">
                An urban infrastructure intelligence platform uniting live citizen reporting,
                geospatial prioritisation, and 48-hour H3 risk forecasting across Indore.
              </p>
            </EditorialReveal>

            <EditorialReveal delay={0.22} className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={scrollToWorkspace}
                className="group inline-flex h-10 items-center gap-2 rounded-sm bg-ivory px-5 text-xs font-semibold tracking-wide text-forest shadow-editorial transition-all duration-200 hover:bg-ivory-bright"
              >
                <span>Explore Live Map</span>
                <ArrowDown
                  className="h-3.5 w-3.5 text-signal transition-transform duration-200 group-hover:translate-y-0.5"
                  strokeWidth={1.8}
                />
              </button>

              <Link
                href={user ? "/report" : "/login?next=/report"}
                className="group inline-flex h-10 items-center gap-2 rounded-sm border border-sandstone/50 bg-forest-deep/55 px-4 text-xs font-medium text-ivory backdrop-blur-xs transition-all duration-200 hover:border-gold-bright hover:bg-forest-deep/85"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
                <span>{t("nav.reportIssue")}</span>
                <ArrowRight
                  className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
                  strokeWidth={1.6}
                />
              </Link>

              <button
                type="button"
                onClick={handleExploreRiskCast}
                className="inline-flex h-10 items-center gap-1.5 px-3 text-xs font-medium text-sandstone underline-offset-4 transition-colors hover:text-ivory hover:underline"
              >
                <Sparkles className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
                <span>Inspect RiskCast H3</span>
              </button>

              <Link
                href="/about"
                className="inline-flex h-10 items-center gap-1.5 px-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-gold-bright underline-offset-4 transition-colors hover:text-ivory hover:underline"
              >
                <span>{t("nav.about")}</span>
              </Link>
            </EditorialReveal>
          </div>

          {/* Right editorial floating live status plate (100% real API telemetry) */}
          <EditorialReveal delay={0.2} className="hidden lg:col-span-4 lg:block">
            <div className="rounded-sm border border-gold/35 bg-forest-deep/80 p-4 shadow-forest-panel backdrop-blur-sm">
              <div className="flex items-center justify-between border-b border-gold/20 pb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold-bright">
                <span className="inline-flex items-center gap-1.5">
                  <Compass className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Live City Telemetry</span>
                </span>
                <span>H3 RES-{city.h3Resolution}</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 font-mono">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-sandstone/70">
                    {t("workspace.openIncidents")}
                  </div>
                  <div className="mt-1 font-serif text-2xl font-medium tabular-nums text-ivory">
                    {stats ? stats.open_count : "--"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-sandstone/70">
                    RiskCast 48h
                  </div>
                  <div className="mt-1 font-serif text-2xl font-medium tabular-nums text-gold-bright">
                    {riskcast && riskcast.status === "trained" && riskcast.total_hexes > 0
                      ? riskcast.high_risk_hex_count
                      : "--"}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-gold/20 pt-2.5 font-mono text-[10px] text-sandstone/80">
                <span>
                  Layers: {activeSourceCount}/{totalSourceCount}
                </span>
                <span>
                  Rain 24h:{" "}
                  {weather && weather.rain_24h_mm !== null ? `${weather.rain_24h_mm} mm` : "--"}
                </span>
              </div>
            </div>
          </EditorialReveal>
        </div>

        {/* Bottom real data strip */}
        <StaggerGroup
          stagger={0.06}
          className="mt-9 flex flex-wrap items-center justify-between gap-4 border-t border-gold/25 pt-4"
        >
          <div className="flex flex-wrap items-center gap-x-7 gap-y-2 font-mono text-[11px] tabular-nums">
            <StaggerItem className="flex items-baseline gap-2">
              <span className="font-serif text-lg font-medium text-ivory">
                {stats ? stats.total : "--"}
              </span>
              <span className="text-[10px] uppercase tracking-wider text-sandstone/75">
                Recorded Incidents
              </span>
            </StaggerItem>
            <StaggerItem className="flex items-baseline gap-2">
              <span className="font-serif text-lg font-medium text-ivory">
                {activeSourceCount}/{totalSourceCount}
              </span>
              <span className="text-[10px] uppercase tracking-wider text-sandstone/75">
                Live Data Feeds
              </span>
            </StaggerItem>
            <StaggerItem className="flex items-baseline gap-2">
              <span className="font-serif text-lg font-medium text-ivory">
                {INCIDENT_CATEGORIES.length}
              </span>
              <span className="text-[10px] uppercase tracking-wider text-sandstone/75">
                Civic Domains
              </span>
            </StaggerItem>
          </div>

          <button
            type="button"
            onClick={scrollToWorkspace}
            className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-sandstone/85 transition-colors hover:text-ivory"
          >
            <span>Operations Map</span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-gold/50">
              <ArrowDown className="h-3 w-3 text-gold-bright" strokeWidth={1.6} />
            </span>
          </button>
        </StaggerGroup>
      </div>
    </section>
  ) : undefined;

  const mapOverlay = (
    <div className="pointer-events-auto absolute left-3 top-3 z-10 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-1.5 rounded-sm border border-line-strong bg-surface-raised/95 px-3 py-2 text-[11px] shadow-editorial backdrop-blur-sm">
      <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-gold">
        <Filter className="h-3 w-3" strokeWidth={1.6} />
      </span>

      {INCIDENT_CATEGORIES.map((cat) => {
        const active = selectedCategories.includes(cat.code);
        return (
          <button
            key={cat.code}
            type="button"
            onClick={() => toggleCategory(cat.code)}
            className={`rounded-sm border px-2 py-0.5 font-mono text-[10px] font-medium transition-all duration-150 ${
              active
                ? "border-signal bg-signal text-ivory"
                : "border-line-subtle bg-surface-base text-ink-secondary hover:border-gold hover:text-forest"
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
        className="h-6 rounded-sm border border-line-subtle bg-surface-base px-1.5 font-mono text-[10px] text-ink-primary focus:border-signal focus:outline-none"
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
        className="h-6 rounded-sm border border-line-subtle bg-surface-base px-1.5 font-mono text-[10px] text-ink-primary focus:border-signal focus:outline-none"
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
        <span className="w-8 font-medium tabular-nums text-forest">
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
          className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] text-ink-secondary transition-colors hover:text-forest"
        >
          <input
            type="checkbox"
            checked={layer.checked}
            onChange={(e) => layer.set(e.target.checked)}
            className="accent-forest"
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
            className="h-6 rounded-sm border border-signal/50 bg-signal-muted px-1.5 font-mono text-[10px] font-medium text-signal"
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
            className="h-6 rounded-sm border border-line-subtle bg-surface-base px-1.5 font-mono text-[10px] text-forest"
          >
            <option value={48}>48h</option>
            <option value={168}>7d</option>
          </select>
        </>
      )}

      <span className="h-3.5 w-px bg-line-subtle" aria-hidden="true" />

      <button
        type="button"
        onClick={() => setShowHero((v) => !v)}
        className="rounded-sm border border-line-subtle bg-surface-base px-2 py-0.5 font-mono text-[10px] text-ink-muted transition-colors hover:border-gold hover:text-forest"
      >
        {showHero ? "Focus Map" : "Show Overview"}
      </button>
    </div>
  );

  return (
    <CommandShell
      showMapBase
      heroSlot={editorialHero}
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
                strokeWidth={1.6}
              />
              <span>
                Access to the <span className="font-mono font-medium">{denied}</span> workspace
                requires an elevated role.
              </span>
            </div>
          )}

          {/* Editorial KPI Ledger Strip (100% Real DB Telemetry) */}
          <section className="grid grid-cols-3 divide-x divide-line-subtle bg-surface-panel/65">
            <div className="px-3.5 py-3.5">
              <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-muted">
                {t("workspace.openIncidents")}
              </div>
              <div
                data-testid="kpi-open-incidents"
                className="mt-1 font-serif text-xl font-semibold tabular-nums text-forest"
              >
                {stats ? stats.open_count : "--"}
              </div>
            </div>
            <div className="px-3.5 py-3.5">
              <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-muted">
                {t("workspace.hexRisk48h")}
              </div>
              <div
                data-testid="kpi-hex-risk"
                className="mt-1 font-serif text-xl font-semibold tabular-nums text-signal"
              >
                {riskcast && riskcast.status === "trained" && riskcast.total_hexes > 0
                  ? riskcast.high_risk_hex_count
                  : "--"}
              </div>
            </div>
            <div className="px-3.5 py-3.5">
              <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-muted">
                {t("workspace.medianResolve")}
              </div>
              <div className="mt-1 font-serif text-xl font-semibold tabular-nums text-ink-primary">
                {stats ? formatMinutesCompact(stats.median_resolve_minutes) : "--"}
              </div>
            </div>
          </section>

          {/* RiskCast status & selected H3 hex SHAP explanation */}
          {(showRiskLayer || selectedRiskHex) && riskcast && (
            <SurfaceFade>
              <section
                data-testid="riskcast-status-panel"
                className="bg-forest px-4 py-4 font-mono text-[11px] text-ivory"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-[0.18em] text-gold-bright">
                    RiskCast {riskCategory} ({riskHorizon === 48 ? "48h" : "7d"})
                  </span>
                  <span className="rounded-sm border border-gold/40 bg-forest-deep px-1.5 py-0.5 text-[10px] text-sandstone">
                    {riskcast.status === "trained"
                      ? riskcast.is_baseline
                        ? "BASELINE 311"
                        : "LOCAL INDORE"
                      : "NOT TRAINED"}
                  </span>
                </div>
                <p className="mt-2 font-sans text-xs leading-relaxed text-sandstone/90">
                  {riskcast.message}
                </p>

                {selectedRiskHex && (
                  <div
                    data-testid="riskcast-shap-card"
                    className="mt-3 rounded-sm border border-gold/35 bg-forest-deep p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[10px] text-sandstone/75">
                        H3: {selectedRiskHex.h3_index}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedRiskHex(null)}
                        className="text-[10px] text-sandstone/80 transition-colors hover:text-ivory"
                      >
                        Close
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between">
                      <span className="font-serif text-lg font-medium tabular-nums text-gold-bright">
                        {(selectedRiskHex.probability * 100).toFixed(1)}% probability
                      </span>
                      <span className="rounded-sm border border-gold/30 px-1.5 py-0.5 text-[10px] uppercase text-ivory">
                        {selectedRiskHex.risk_band}
                      </span>
                    </div>
                    {selectedRiskHex.top_factors.length > 0 && (
                      <ul className="mt-2.5 space-y-1.5 border-t border-gold/20 pt-2.5 text-[10px]">
                        {selectedRiskHex.top_factors.map((f) => (
                          <li key={f.feature} className="flex items-start justify-between gap-2">
                            <span className="font-sans text-[11px] text-ivory/95">{f.label}</span>
                            <span
                              className={`shrink-0 tabular-nums font-medium ${
                                f.direction === "up" ? "text-signal" : "text-gold-bright"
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
            </SurfaceFade>
          )}

          {/* Live Indore Weather & Monsoon Telemetry (Open-Meteo) */}
          {weather && weather.last_updated_at && (
            <section data-testid="indore-weather-card" className="bg-surface-base/70 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-forest">
                  <CloudRain className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                  <span>{t("incidents.weatherTitle")}</span>
                </div>
                <span className="rounded-sm border border-line-strong bg-surface-raised px-2 py-0.5 font-mono text-[10px] text-forest">
                  {weather.is_monsoon_season
                    ? t("incidents.monsoonActive")
                    : t("incidents.monsoonOff")}
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                <div className="rounded-sm border border-line-subtle bg-surface-raised px-2.5 py-2">
                  <div className="text-[9px] uppercase tracking-wider text-ink-muted">
                    {t("incidents.rain24h")}
                  </div>
                  <div className="mt-1 font-medium text-forest">
                    {weather.rain_24h_mm !== null ? `${weather.rain_24h_mm} mm` : "--"}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-raised px-2.5 py-2">
                  <div className="text-[9px] uppercase tracking-wider text-ink-muted">
                    {t("incidents.rain72h")}
                  </div>
                  <div className="mt-1 font-medium text-forest">
                    {weather.rain_72h_mm !== null ? `${weather.rain_72h_mm} mm` : "--"}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-raised px-2.5 py-2">
                  <div className="text-[9px] uppercase tracking-wider text-ink-muted">
                    {t("incidents.forecast48h")}
                  </div>
                  <div className="mt-1 font-medium text-forest">
                    {weather.forecast_48h_mm !== null ? `${weather.forecast_48h_mm} mm` : "--"}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-ink-muted">
                <span>{weather.source_name}</span>
                <span className="tabular-nums">{formatCityTime(weather.last_updated_at)}</span>
              </div>
            </section>
          )}

          {/* Active DBSCAN Hotspots indicator when clusters exist */}
          {hotspots && hotspots.dbscan_clusters.length > 0 && (
            <section className="flex items-center justify-between bg-signal-muted px-4 py-2.5 font-mono text-[11px] text-forest">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Flame className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                <span>
                  {t("incidents.hotspotsDetected", { count: hotspots.dbscan_clusters.length })}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setShowHotspotsLayer((v) => !v)}
                className="text-[10px] font-semibold uppercase tracking-wider text-signal underline-offset-2 hover:underline"
              >
                {showHotspotsLayer ? "Hide" : "Show"}
              </button>
            </section>
          )}

          {/* Incident feed OR architectural empty state */}
          {isLoading ? (
            <div className="space-y-2.5 p-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-sm bg-surface-panel" />
              ))}
            </div>
          ) : stats && stats.total === 0 ? (
            <section className="relative overflow-hidden p-5">
              <TopographicContours stroke="#A68A55" opacity={0.14} />
              <div className="relative z-10">
                <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-signal">
                  <MapPin className="h-3.5 w-3.5" strokeWidth={1.6} />
                  <span>{t("workspace.noDataYet")}</span>
                </div>
                <h2 className="mt-2 font-serif text-lg font-medium text-forest">
                  {t("workspace.emptyMapTitle")}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  {t("workspace.emptyMapBody")}
                </p>
                <div className="mt-4">
                  <Link
                    href={user ? "/report" : "/login?next=/report"}
                    className="inline-flex h-9 items-center gap-2 rounded-sm bg-forest px-4 text-xs font-medium text-ivory transition-colors hover:bg-forest-hover"
                  >
                    <FilePlus2 className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
                    <span>
                      {user ? t("workspace.emptyMapAction") : t("workspace.emptyMapActionAnon")}
                    </span>
                  </Link>
                </div>
              </div>
            </section>
          ) : items.length === 0 ? (
            <section className="p-5">
              <h2 className="font-serif text-base font-medium text-forest">
                {t("incidents.noMatchesTitle")}
              </h2>
              <p className="mt-1 text-xs text-ink-secondary">{t("incidents.noMatchesBody")}</p>
            </section>
          ) : (
            <section className="flex-1">
              <div className="flex items-center justify-between border-b border-line-subtle bg-surface-base/60 px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                <span>
                  Feed · {items.length} / {stats?.total ?? items.length}
                </span>
                <Link
                  href={user ? "/report" : "/login?next=/report"}
                  className="font-semibold text-signal transition-colors hover:text-forest hover:underline"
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
                      className="group flex w-full items-start gap-3 border-l-2 border-transparent px-4 py-3.5 text-left transition-all duration-150 hover:border-l-signal hover:bg-surface-base/90"
                    >
                      {inc.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={inc.thumbnail_url}
                          alt={inc.short_code}
                          className="h-12 w-15 shrink-0 rounded-sm border border-line-strong object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-15 shrink-0 items-center justify-center rounded-sm border border-line-subtle bg-surface-panel font-mono text-[10px] font-medium text-forest">
                          {inc.category}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-forest group-hover:text-signal">
                              {inc.short_code}
                            </span>
                            <span className="rounded-sm border border-line-strong bg-surface-panel px-1.5 py-0.5 font-mono text-[10px] font-medium text-signal">
                              {inc.category}
                            </span>
                            {inc.moderation_status === "pending_review" && (
                              <span className="rounded-sm border border-signal/40 bg-signal-muted px-1.5 py-0.5 font-mono text-[9px] text-signal">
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
                        <p className="mt-1 truncate text-xs text-ink-secondary">
                          {inc.address_hint ||
                            inc.description ||
                            `${inc.lat.toFixed(4)}N, ${inc.lon.toFixed(4)}E`}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-ink-muted">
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
            <h2 className="mb-3 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
              <Layers className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>{t("workspace.categoryCodes")}</span>
            </h2>
            <div className="space-y-1.5">
              {INCIDENT_CATEGORIES.map((cat) => (
                <button
                  key={cat.code}
                  type="button"
                  onClick={() => toggleCategory(cat.code)}
                  className={`flex w-full items-center justify-between rounded-sm border px-3 py-2 text-left transition-all duration-150 ${
                    selectedCategories.includes(cat.code)
                      ? "border-signal bg-signal-muted"
                      : "border-line-subtle bg-surface-base/75 hover:border-gold hover:bg-surface-panel/60"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="rounded-sm border border-line-strong bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] font-semibold text-signal">
                      {cat.code}
                    </span>
                    <span className="text-xs font-medium text-ink-primary">
                      {locale === "hi" ? cat.labelHi : cat.labelEn}
                    </span>
                  </div>
                  <span className="font-mono text-xs font-medium tabular-nums text-forest">
                    {stats ? (stats.by_category[cat.code] ?? 0) : 0}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Real External Data Layers with source name & IST last-updated */}
          <section data-testid="data-sources-panel" className="bg-surface-base/45 p-4">
            <h2 className="mb-3 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
              <Database className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>{t("workspace.dataSourcesTitle")}</span>
            </h2>
            <div className="space-y-2.5 font-mono text-[11px]">
              {(sources ?? []).map((src) => (
                <div
                  key={src.source_key}
                  className="border-b border-line-subtle/70 pb-2.5 last:border-0 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-sans text-xs font-medium text-ink-primary">
                      {src.source_name}
                    </span>
                    <span
                      className={
                        src.status === "ok"
                          ? "rounded-sm bg-forest-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-sev-ok"
                          : src.status === "error"
                            ? "text-sev-critical"
                            : "text-[10px] text-ink-muted"
                      }
                    >
                      {src.status === "ok"
                        ? `${src.record_count} rec`
                        : t("workspace.dataSourcePending")}
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] tabular-nums text-ink-muted">
                    {src.last_updated_at
                      ? `Updated: ${formatCityTime(src.last_updated_at)}`
                      : t("workspace.dataSourcePending")}
                  </div>
                </div>
              ))}
            </div>
            {(!wardSource || wardSource.record_count === 0) && (
              <p className="mt-3 text-[11px] leading-relaxed text-ink-muted">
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

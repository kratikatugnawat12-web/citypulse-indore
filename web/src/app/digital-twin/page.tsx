"use client";

import { CloudRain, Cpu, Flame, Layers, MapPin } from "lucide-react";
import { useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner } from "@/components/editorial-visuals";
import { IndoreMapCanvas } from "@/components/indore-map-canvas";
import { SurfaceFade } from "@/components/motion-primitives";
import { INCIDENT_CATEGORIES, type CategoryCode } from "@/config/city.config";
import { useIncidents } from "@/lib/incidents";
import { useCleanlinessIntelligence, useTimelineIntelligence } from "@/lib/intelligence";
import {
  useHotspots,
  useLowLyingLayer,
  useWardsLayer,
  useWaterwaysLayer,
  useWeatherLayer,
} from "@/lib/layers";
import { useRiskCastHexes, type SelectedRiskHex } from "@/lib/risk";

export default function DigitalTwinPage() {
  const [showWards, setShowWards] = useState(true);
  const [showWaterways, setShowWaterways] = useState(true);
  const [showLowLying, setShowLowLying] = useState(true);
  const [showIncidents, setShowIncidents] = useState(true);
  const [showHotspots, setShowHotspots] = useState(true);
  const [showRisk, setShowRisk] = useState(true);
  const [riskCategory, setRiskCategory] = useState<CategoryCode>("WTR");
  const [riskHorizon, setRiskHorizon] = useState<48 | 168>(48);
  const [selectedHex, setSelectedHex] = useState<SelectedRiskHex | null>(null);

  const { data: incidentsData } = useIncidents({});
  const { data: wards } = useWardsLayer(showWards);
  const { data: waterways } = useWaterwaysLayer(showWaterways);
  const { data: lowLying } = useLowLyingLayer(showLowLying);
  const { data: hotspots } = useHotspots(showHotspots);
  const { data: riskcast } = useRiskCastHexes(riskCategory, riskHorizon, showRisk);
  const { data: weather } = useWeatherLayer();
  const { data: cleanliness } = useCleanlinessIntelligence();
  const { data: timeline } = useTimelineIntelligence();

  const maxBucket = Math.max(...(timeline?.buckets.map((b) => b.total) ?? [1]), 1);

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-6xl space-y-5 pb-8">
        <EditorialPageBanner
          kicker="Multi-Layer Spatial Intelligence"
          title="Urban Digital Twin"
          italicAccent="Indore"
          description="Explore Indore's wards, Khan & Saraswati drainage corridors, Copernicus low-lying elevation, live civic complaints, DBSCAN hotspots, historical trends, and RiskCast predictive layers in one unified studio."
          image="/images/indore-cartography-atlas.jpg"
          tone="forest"
        />

        {/* Layer Matrix Bar */}
        <section className="editorial-card flex flex-wrap items-center justify-between gap-3 rounded-sm px-4 py-3">
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-gold">
              <Layers className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
              <span>Twin Layers:</span>
            </span>
            {[
              { label: "Wards", checked: showWards, set: setShowWards },
              { label: "Waterways", checked: showWaterways, set: setShowWaterways },
              { label: "Low-Lying DEM", checked: showLowLying, set: setShowLowLying },
              { label: "Complaints", checked: showIncidents, set: setShowIncidents },
              { label: "Hotspots", checked: showHotspots, set: setShowHotspots },
              { label: "RiskCast H3", checked: showRisk, set: setShowRisk },
            ].map((l) => (
              <label
                key={l.label}
                className="inline-flex cursor-pointer items-center gap-1.5 text-ink-secondary hover:text-forest"
              >
                <input
                  type="checkbox"
                  checked={l.checked}
                  onChange={(e) => l.set(e.target.checked)}
                  className="accent-forest"
                />
                <span>{l.label}</span>
              </label>
            ))}
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px]">
            <select
              aria-label="Twin RiskCast category"
              value={riskCategory}
              onChange={(e) => setRiskCategory(e.target.value as CategoryCode)}
              className="h-7 rounded-sm border border-signal/50 bg-signal-muted px-2 font-medium text-signal"
            >
              {INCIDENT_CATEGORIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.labelEn}
                </option>
              ))}
            </select>
            <select
              aria-label="Twin RiskCast horizon"
              value={riskHorizon}
              onChange={(e) => setRiskHorizon(Number(e.target.value) as 48 | 168)}
              className="h-7 rounded-sm border border-line-strong bg-surface-base px-2 text-forest"
            >
              <option value={48}>48h</option>
              <option value={168}>7d</option>
            </select>
          </div>
        </section>

        {/* Twin Canvas + Telemetry Side Panel */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="editorial-card overflow-hidden rounded-sm lg:col-span-8">
            <div className="flex items-center justify-between border-b border-line-subtle bg-forest px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-gold-bright">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                <span>Indore Multi-Layer Spatial Twin · 22.7196N 75.8577E</span>
              </span>
              <span className="text-sandstone">Click any RiskCast hex to inspect SHAP</span>
            </div>
            <div className="h-[460px] w-full">
              <IndoreMapCanvas
                interactive
                incidents={incidentsData?.items ?? []}
                showIncidentsLayer={showIncidents}
                showBoundaryLayer
                showWardsLayer={showWards}
                showWaterwaysLayer={showWaterways}
                showLowLyingLayer={showLowLying}
                showHotspotsLayer={showHotspots}
                showRiskLayer={showRisk}
                wardsGeoJson={wards}
                waterwaysGeoJson={waterways}
                lowLyingGeoJson={lowLying}
                hotspotsGeoJson={hotspots?.h3_geojson}
                riskGeoJson={riskcast?.geojson}
                onSelectRiskHex={setSelectedHex}
              />
            </div>
          </section>

          <aside className="space-y-4 lg:col-span-4">
            {/* Live Twin Metrics */}
            <section className="editorial-card rounded-sm p-4">
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                Live Twin Telemetry
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2.5 font-mono tabular-nums">
                <div className="rounded-sm border border-line-subtle bg-surface-base p-2.5">
                  <div className="text-[9px] text-ink-muted">COMPLAINTS</div>
                  <div className="mt-0.5 font-serif text-xl text-forest">
                    {incidentsData?.stats.total ?? "--"}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-base p-2.5">
                  <div className="text-[9px] text-ink-muted">HOTSPOTS</div>
                  <div className="mt-0.5 font-serif text-xl text-signal">
                    {hotspots?.dbscan_clusters.length ?? 0}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-base p-2.5">
                  <div className="text-[9px] text-ink-muted">GAR OPEN</div>
                  <div className="mt-0.5 font-serif text-xl text-forest">
                    {cleanliness?.summary.open_gar ?? "--"}
                  </div>
                </div>
                <div className="rounded-sm border border-line-subtle bg-surface-base p-2.5">
                  <div className="text-[9px] text-ink-muted">RAIN 24H</div>
                  <div className="mt-0.5 font-serif text-xl text-forest">
                    {weather && weather.rain_24h_mm !== null ? `${weather.rain_24h_mm}mm` : "--"}
                  </div>
                </div>
              </div>
            </section>

            {/* Selected RiskCast Hex TreeSHAP */}
            <section className="rounded-sm border border-gold/40 bg-forest p-4 text-ivory shadow-forest-panel">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.18em] text-gold-bright">
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5" strokeWidth={1.6} />
                  <span>Hex Risk Inspector</span>
                </span>
                <span>
                  {riskCategory} · {riskHorizon === 48 ? "48h" : "7d"}
                </span>
              </div>
              {selectedHex ? (
                <div className="mt-3 space-y-2 font-mono text-[11px]">
                  <div className="text-[10px] text-sandstone/75">H3: {selectedHex.h3_index}</div>
                  <div className="flex items-baseline justify-between">
                    <span className="font-serif text-2xl text-gold-bright">
                      {(selectedHex.probability * 100).toFixed(1)}%
                    </span>
                    <span className="rounded-sm border border-gold/35 px-2 py-0.5 text-[10px] uppercase">
                      {selectedHex.risk_band}
                    </span>
                  </div>
                  <ul className="space-y-1 border-t border-gold/25 pt-2 text-[10px]">
                    {selectedHex.top_factors.map((f) => (
                      <li key={f.feature} className="flex justify-between gap-2">
                        <span className="font-sans text-[11px] text-ivory/90">{f.label}</span>
                        <span className="tabular-nums text-gold-bright">
                          {f.shap_value >= 0 ? "+" : ""}
                          {f.shap_value.toFixed(2)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="mt-2.5 text-xs leading-relaxed text-sandstone/85">
                  {riskcast?.status === "trained" && riskcast.total_hexes > 0
                    ? `Click any of the ${riskcast.total_hexes} scored H3 hexagons on the Twin map to view exact TreeSHAP feature attributions.`
                    : riskcast?.message || "RiskCast layer not scored yet."}
                </p>
              )}
            </section>

            {/* Real Historical Trend Sparkline */}
            <section className="editorial-card rounded-sm p-4">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
                <span className="inline-flex items-center gap-1.5">
                  <Flame className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                  <span>Recorded Activity Trend</span>
                </span>
                <CloudRain className="h-3.5 w-3.5 text-forest" strokeWidth={1.5} />
              </div>
              {timeline && timeline.buckets.length > 0 ? (
                <div className="mt-3 flex h-20 items-end gap-1.5">
                  {timeline.buckets.slice(-10).map((b) => (
                    <div
                      key={b.period}
                      title={`${b.period}: ${b.total} complaint(s)`}
                      className="flex flex-1 flex-col items-center gap-1"
                    >
                      <div
                        className="w-full rounded-t-sm bg-forest/85 transition-all hover:bg-signal"
                        style={{
                          height: `${Math.max(12, Math.round((b.total / maxBucket) * 60))}px`,
                        }}
                      />
                      <span className="font-mono text-[9px] text-ink-muted">
                        {b.period.slice(-2)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-ink-muted">
                  No historical trend buckets recorded yet.
                </p>
              )}
            </section>
          </aside>
        </div>
      </SurfaceFade>
    </CommandShell>
  );
}

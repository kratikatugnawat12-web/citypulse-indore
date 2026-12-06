"use client";

import { ArrowUpRight, Flame, Info, MapPin, Recycle, TrendingUp } from "lucide-react";
import Link from "next/link";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner, TopographicContours } from "@/components/editorial-visuals";
import { IndoreMapCanvas } from "@/components/indore-map-canvas";
import { SurfaceFade } from "@/components/motion-primitives";
import { useIncidents } from "@/lib/incidents";
import { useCleanlinessIntelligence } from "@/lib/intelligence";

export default function CleanlinessPage() {
  const { data, isLoading, isError } = useCleanlinessIntelligence();
  const { data: garList } = useIncidents({ categories: ["GAR"] });

  const maxTrend = Math.max(...(data?.trend.map((t) => t.count) ?? [1]), 1);

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-6xl space-y-6 pb-8">
        <EditorialPageBanner
          kicker="Sanitation & Waste Analytics"
          title="Cleanliness Intelligence"
          italicAccent="Indore"
          description="Transparent ward and neighbourhood sanitation indicators derived exclusively from verified CityPulse garbage (GAR) complaints, recurring waste hotspots, and resolution progress."
          image="/images/about-street-envisioned.jpg"
          tone="forest"
          rightSlot={
            <Link
              href="/?category=GAR"
              className="inline-flex h-9 items-center gap-1.5 rounded-sm bg-ivory px-4 text-xs font-semibold text-forest transition-colors hover:bg-ivory-bright"
            >
              <span>Inspect GAR on Live Map</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-signal" strokeWidth={1.7} />
            </Link>
          }
        />

        {isLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-sm bg-surface-panel" />
            ))}
          </div>
        ) : isError || !data ? (
          <div className="rounded-sm border border-sev-critical/40 bg-sev-critical/10 p-4 text-xs text-ink-primary">
            Could not load cleanliness analytics from the backend. Please retry.
          </div>
        ) : (
          <>
            {/* Transparent Methodology Notice */}
            <section className="rounded-sm border border-gold/55 bg-gold-muted/60 p-4 text-xs">
              <div className="flex items-start gap-2.5">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-forest" strokeWidth={1.6} />
                <div className="space-y-1">
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-forest">
                    Calculation Methodology &amp; Honesty Disclosure
                  </div>
                  <p className="font-mono text-[11px] text-ink-primary">
                    {data.methodology.formula}
                  </p>
                  <p className="leading-relaxed text-ink-secondary">
                    {data.methodology.disclaimer} Grouping basis:{" "}
                    <strong className="font-medium text-forest">{data.grouping_basis}</strong>.
                  </p>
                </div>
              </div>
            </section>

            {/* Real KPI Ledger */}
            <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-5">
              {[
                { label: "Total GAR Reported", value: data.summary.total_gar, accent: "text-forest" },
                { label: "Open GAR Cases", value: data.summary.open_gar, accent: "text-signal" },
                {
                  label: "Moderator Verified",
                  value: data.summary.verified_gar,
                  accent: "text-sev-ok",
                },
                { label: "Resolved GAR", value: data.summary.resolved_gar, accent: "text-forest" },
                {
                  label: "7-Day Change",
                  value: `${data.summary.delta_7d >= 0 ? "+" : ""}${data.summary.delta_7d}`,
                  accent: data.summary.delta_7d > 0 ? "text-sev-critical" : "text-sev-ok",
                },
              ].map((kpi) => (
                <div key={kpi.label} className="editorial-card rounded-sm p-4">
                  <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-muted">
                    {kpi.label}
                  </div>
                  <div className={`mt-1.5 font-serif text-2xl font-medium tabular-nums ${kpi.accent}`}>
                    {kpi.value}
                  </div>
                </div>
              ))}
            </section>

            {/* Visual Waste Heatmap + Reported vs Verified Breakdown */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="editorial-card overflow-hidden rounded-sm lg:col-span-7">
                <div className="flex items-center justify-between border-b border-line-subtle bg-forest px-4 py-3 text-ivory">
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-gold-bright">
                    <MapPin className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                    <span>Indore Waste Heatmap (H3 Res-8)</span>
                  </div>
                  <span className="font-mono text-[10px] text-sandstone">
                    {data.heatmap_geojson.features.length} active cell(s)
                  </span>
                </div>
                <div className="h-80 w-full">
                  <IndoreMapCanvas
                    interactive
                    incidents={garList?.items ?? []}
                    showIncidentsLayer
                    showRiskLayer={data.heatmap_geojson.features.length > 0}
                    riskGeoJson={data.heatmap_geojson}
                    showBoundaryLayer
                  />
                </div>
              </section>

              <section className="editorial-card flex flex-col justify-between rounded-sm p-5 lg:col-span-5">
                <div>
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                    <TrendingUp className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                    <span>Garbage Complaint Trend</span>
                  </div>
                  <h2 className="mt-1.5 font-serif text-lg font-medium text-forest">
                    Recorded Daily Volume
                  </h2>

                  {data.trend.length === 0 ? (
                    <div className="relative mt-4 overflow-hidden rounded-sm border border-line-subtle bg-surface-base p-5 text-xs text-ink-secondary">
                      <TopographicContours stroke="#A68A55" opacity={0.12} />
                      <p className="relative z-10">
                        No garbage (GAR) complaints have been recorded in Indore yet. Once reports
                        arrive, daily volume trends and zone indicators populate automatically.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-2.5">
                      {data.trend.slice(-8).map((pt) => (
                        <div key={pt.date} className="space-y-1">
                          <div className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span className="text-ink-secondary">{pt.date}</span>
                            <span className="font-semibold text-forest">{pt.count}</span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-sm bg-surface-panel">
                            <div
                              className="h-full rounded-sm bg-signal"
                              style={{ width: `${Math.max(8, (pt.count / maxTrend) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Reported vs Verified / Pending / Resolved ratio */}
                <div className="mt-5 border-t border-line-subtle pt-4 font-mono text-[11px]">
                  <div className="mb-2 text-[10px] uppercase tracking-wider text-ink-muted">
                    Reported vs Verified Audit
                  </div>
                  <div className="grid grid-cols-3 gap-2 tabular-nums">
                    <div className="rounded-sm border border-line-subtle bg-surface-base p-2">
                      <div className="text-[9px] text-ink-muted">VERIFIED</div>
                      <div className="mt-0.5 text-sm font-semibold text-sev-ok">
                        {data.summary.verified_gar}
                      </div>
                    </div>
                    <div className="rounded-sm border border-line-subtle bg-surface-base p-2">
                      <div className="text-[9px] text-ink-muted">PENDING MOD</div>
                      <div className="mt-0.5 text-sm font-semibold text-signal">
                        {data.summary.pending_review_gar}
                      </div>
                    </div>
                    <div className="rounded-sm border border-line-subtle bg-surface-base p-2">
                      <div className="text-[9px] text-ink-muted">PRIOR 7D</div>
                      <div className="mt-0.5 text-sm font-semibold text-ink-primary">
                        {data.summary.prev_7d_gar}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Zone Cleanliness Indicator Table & Recurring Waste Hotspots */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="editorial-card rounded-sm p-5 lg:col-span-7">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                    <Recycle className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                    <span>Zone Cleanliness Indicators</span>
                  </div>
                  <span className="font-mono text-[10px] text-ink-muted">
                    {data.zone_indicators.length} zone(s) with GAR records
                  </span>
                </div>

                {data.zone_indicators.length === 0 ? (
                  <p className="rounded-sm border border-line-subtle bg-surface-base p-4 text-xs text-ink-muted">
                    No areas have recorded garbage complaints yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-line-subtle font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                          <th className="py-2 pr-3">Zone / Area</th>
                          <th className="py-2 pr-3">Indicator</th>
                          <th className="py-2 pr-3">Open</th>
                          <th className="py-2 pr-3">Verified</th>
                          <th className="py-2">Resolved</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle/70">
                        {data.zone_indicators.map((z) => (
                          <tr key={z.zone}>
                            <td className="py-2.5 pr-3 font-medium text-forest">{z.zone}</td>
                            <td className="py-2.5 pr-3 font-mono tabular-nums">
                              <span
                                className={`rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold ${
                                  z.indicator_score >= 80
                                    ? "border-sev-ok/40 bg-forest-muted text-sev-ok"
                                    : z.indicator_score >= 55
                                      ? "border-gold/50 bg-gold-muted text-forest"
                                      : "border-sev-critical/40 bg-sev-critical/10 text-sev-critical"
                                }`}
                              >
                                {z.indicator_score}/100
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 font-mono tabular-nums text-signal">
                              {z.open_gar}
                            </td>
                            <td className="py-2.5 pr-3 font-mono tabular-nums text-ink-secondary">
                              {z.verified_gar}
                            </td>
                            <td className="py-2.5 font-mono tabular-nums text-sev-ok">
                              {z.resolved_gar}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="editorial-card rounded-sm p-5 lg:col-span-5">
                <div className="mb-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                  <Flame className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                  <span>Recurring Waste Hotspots</span>
                </div>
                {data.recurring_hotspots.length === 0 ? (
                  <p className="rounded-sm border border-line-subtle bg-surface-base p-4 text-xs text-ink-muted">
                    No H3 zone has reached recurring waste threshold (2+ garbage reports or 2+
                    corroborating reporters) yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {data.recurring_hotspots.map((h) => (
                      <div
                        key={h.h3_index}
                        className="rounded-sm border border-line-subtle bg-surface-base p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-forest">{h.area}</span>
                          <span className="rounded-sm border border-signal/40 bg-signal-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-signal">
                            {h.incident_count} GAR · {h.reporter_signals} rep
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-ink-muted">
                          H3 {h.h3_index} · {h.open_count} open
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </SurfaceFade>
    </CommandShell>
  );
}

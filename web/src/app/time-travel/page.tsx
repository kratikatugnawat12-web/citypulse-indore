"use client";

import { Calendar, Clock, GitCompare, Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner, TopographicContours } from "@/components/editorial-visuals";
import { IndoreMapCanvas } from "@/components/indore-map-canvas";
import { SurfaceFade } from "@/components/motion-primitives";
import type { IncidentSummary } from "@/lib/incidents";
import { useTimelineIntelligence } from "@/lib/intelligence";

export default function TimeTravelPage() {
  const [periodA, setPeriodA] = useState<string | undefined>(undefined);
  const [periodB, setPeriodB] = useState<string | undefined>(undefined);
  const { data, isLoading, isError } = useTimelineIntelligence(periodA, periodB);

  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [playing, setPlaying] = useState(false);

  const buckets = data?.buckets ?? [];
  const safeIdx = buckets.length > 0 ? Math.min(selectedIdx, buckets.length - 1) : 0;
  const activeBucket = buckets[safeIdx] ?? null;

  useEffect(() => {
    if (!playing || buckets.length <= 1) return;
    const id = window.setInterval(() => {
      setSelectedIdx((cur) => (cur + 1) % buckets.length);
    }, 1800);
    return () => window.clearInterval(id);
  }, [playing, buckets.length]);

  const mapIncidents: IncidentSummary[] = (activeBucket?.incidents ?? []).map((i) => ({
    id: i.id,
    short_code: i.short_code,
    city_slug: "indore",
    category: i.category,
    status: i.status as IncidentSummary["status"],
    moderation_status: "approved",
    moderated_at: null,
    moderation_note: null,
    ai_suggested_category: null,
    ai_confidence: null,
    ai_model_status: "not_trained",
    ai_severity_cues: null,
    ai_boxes: null,
    severity: null,
    description: i.area,
    address_hint: i.area,
    lat: i.lat,
    lon: i.lon,
    h3_index: i.h3_index,
    location_source: "pin",
    reporter_count: i.reporter_count,
    assigned_to_id: null,
    assigned_to_name: null,
    thumbnail_url: null,
    photo_count: 0,
    priority: null,
    resolved_at: null,
    created_at: i.created_at,
    updated_at: i.created_at,
  }));

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-6xl space-y-6 pb-8">
        <EditorialPageBanner
          kicker="Historical Spatial Explorer"
          title="Time-Travel"
          italicAccent="City Map"
          description="Scrub across real recorded Indore reporting periods, compare complaint shifts between dates or months, and observe how hotspots evolve — strictly from verified database timestamps."
          image="/images/indore-rajwada-hero.jpg"
          tone="forest"
        />

        {isLoading ? (
          <div className="h-72 animate-pulse rounded-sm bg-surface-panel" />
        ) : isError || !data ? (
          <div className="rounded-sm border border-sev-critical/40 bg-sev-critical/10 p-4 text-xs text-ink-primary">
            Could not load timeline intelligence from the API.
          </div>
        ) : buckets.length === 0 ? (
          <div className="editorial-card relative overflow-hidden rounded-sm p-8">
            <TopographicContours stroke="#A68A55" opacity={0.14} />
            <div className="relative z-10 max-w-xl">
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                No Historical Records Yet
              </div>
              <h2 className="mt-2 font-serif text-xl font-medium text-forest">
                Timeline activates as real complaints are recorded.
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                {data.honesty_note}
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Scrubber Control Bar */}
            <section className="editorial-card rounded-sm p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                  <Clock className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                  <span>
                    Timeline Scrubber ({data.granularity === "month" ? "Monthly" : "Daily"} ·{" "}
                    {buckets.length} period(s))
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-sm border border-line-strong bg-surface-panel px-2.5 py-1 font-mono text-xs font-semibold text-forest">
                    {activeBucket?.period}
                  </span>
                  {buckets.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPlaying((p) => !p)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-forest px-3 font-mono text-[11px] font-medium text-ivory transition-colors hover:bg-forest-hover"
                    >
                      {playing ? (
                        <>
                          <Pause className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
                          <span>Play</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, buckets.length - 1)}
                  step={1}
                  value={safeIdx}
                  onChange={(e) => {
                    setPlaying(false);
                    setSelectedIdx(Number(e.target.value));
                  }}
                  aria-label="Select historical period"
                  className="h-1.5 w-full accent-signal"
                />
                <div className="mt-1.5 flex justify-between font-mono text-[10px] text-ink-muted">
                  <span>{buckets[0]?.period}</span>
                  <span>{buckets[buckets.length - 1]?.period}</span>
                </div>
              </div>
              <p className="mt-2 font-mono text-[10px] text-ink-muted">{data.honesty_note}</p>
            </section>

            {/* Map + Active Period Breakdown */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="editorial-card overflow-hidden rounded-sm lg:col-span-8">
                <div className="flex items-center justify-between border-b border-line-subtle bg-forest px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-gold-bright">
                  <span>Spatial Footprint · {activeBucket?.period}</span>
                  <span className="text-sandstone">
                    {activeBucket?.total ?? 0} complaint(s)
                  </span>
                </div>
                <div className="h-[380px] w-full">
                  <IndoreMapCanvas
                    interactive
                    incidents={mapIncidents}
                    showIncidentsLayer
                    showBoundaryLayer
                  />
                </div>
              </section>

              <section className="editorial-card flex flex-col justify-between rounded-sm p-5 lg:col-span-4">
                <div>
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                    <Calendar className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                    <span>Selected Period Summary</span>
                  </div>
                  <h2 className="mt-1.5 font-serif text-2xl font-medium text-forest">
                    {activeBucket?.period}
                  </h2>

                  <div className="mt-4 grid grid-cols-3 gap-2 font-mono text-center">
                    <div className="rounded-sm border border-line-subtle bg-surface-base p-2">
                      <div className="text-[9px] text-ink-muted">TOTAL</div>
                      <div className="mt-0.5 text-base font-semibold text-forest">
                        {activeBucket?.total ?? 0}
                      </div>
                    </div>
                    <div className="rounded-sm border border-line-subtle bg-surface-base p-2">
                      <div className="text-[9px] text-ink-muted">OPEN</div>
                      <div className="mt-0.5 text-base font-semibold text-signal">
                        {activeBucket?.open ?? 0}
                      </div>
                    </div>
                    <div className="rounded-sm border border-line-subtle bg-surface-base p-2">
                      <div className="text-[9px] text-ink-muted">RESOLVED</div>
                      <div className="mt-0.5 text-base font-semibold text-sev-ok">
                        {activeBucket?.resolved ?? 0}
                      </div>
                    </div>
                  </div>

                  <div className="mt-5">
                    <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      Most Affected Areas
                    </div>
                    <ul className="space-y-1.5 text-xs">
                      {(activeBucket?.top_areas ?? []).map((a) => (
                        <li
                          key={a.area}
                          className="flex items-center justify-between rounded-sm border border-line-subtle bg-surface-base px-2.5 py-1.5"
                        >
                          <span className="truncate text-ink-primary">{a.area}</span>
                          <span className="font-mono font-semibold text-forest">{a.count}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
            </div>

            {/* Period A vs Period B Comparison */}
            {data.comparison && (
              <section className="editorial-card rounded-sm p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle pb-3">
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                    <GitCompare className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                    <span>Period Comparison</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs">
                    <select
                      aria-label="Period A"
                      value={data.comparison.period_a}
                      onChange={(e) => setPeriodA(e.target.value)}
                      className="h-8 rounded-sm border border-line-strong bg-surface-base px-2 text-forest"
                    >
                      {data.periods.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <span className="text-ink-muted">vs</span>
                    <select
                      aria-label="Period B"
                      value={data.comparison.period_b}
                      onChange={(e) => setPeriodB(e.target.value)}
                      className="h-8 rounded-sm border border-line-strong bg-surface-base px-2 text-forest"
                    >
                      {data.periods.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-line-subtle font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                        <th className="py-2 pr-3">Category</th>
                        <th className="py-2 pr-3">{data.comparison.period_a}</th>
                        <th className="py-2 pr-3">{data.comparison.period_b}</th>
                        <th className="py-2">Change</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle/70 font-mono text-[11px] tabular-nums">
                      {data.comparison.category_deltas.map((row) => (
                        <tr key={row.category}>
                          <td className="py-2 pr-3 font-sans font-medium text-forest">
                            <span className="mr-1.5 font-mono text-signal">{row.category}</span>
                            {row.label}
                          </td>
                          <td className="py-2 pr-3 text-ink-secondary">{row.count_a}</td>
                          <td className="py-2 pr-3 text-ink-primary">{row.count_b}</td>
                          <td
                            className={`py-2 font-semibold ${
                              row.delta > 0
                                ? "text-sev-critical"
                                : row.delta < 0
                                  ? "text-sev-ok"
                                  : "text-ink-muted"
                            }`}
                          >
                            {row.delta > 0 ? `+${row.delta}` : row.delta}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </SurfaceFade>
    </CommandShell>
  );
}

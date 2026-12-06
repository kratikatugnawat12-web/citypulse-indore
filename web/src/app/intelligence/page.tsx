"use client";

import { AlertTriangle, Cpu, Database, GitCompare, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner } from "@/components/editorial-visuals";
import { SurfaceFade } from "@/components/motion-primitives";
import { formatCityTime } from "@/config/city.config";
import { useCurrentUser } from "@/lib/auth";
import { useDuplicateCandidates, useXaiOverview } from "@/lib/intelligence";

export default function IntelligenceHubPage() {
  const { data: user } = useCurrentUser();
  const isOfficer = Boolean(user && (user.role === "field_officer" || user.role === "admin"));
  const [horizon, setHorizon] = useState<48 | 168>(48);

  const { data: xai, isLoading: xaiLoading } = useXaiOverview(horizon);
  const { data: dupData, isLoading: dupLoading } = useDuplicateCandidates(isOfficer);

  const maxShap = Math.max(
    ...(xai?.global_feature_importance.map((f) => f.mean_abs_shap) ?? [0.01]),
    0.01,
  );

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-6xl space-y-6 pb-8">
        <EditorialPageBanner
          kicker="Explainable AI & Human-in-the-Loop Review"
          title="Explainable AI"
          italicAccent="& Duplicate Review"
          description="Global TreeSHAP feature importance across scored Indore hexagons, historical versus predicted trends, honest model limitations, data freshness, and multi-signal duplicate candidate review."
          image="/images/indore-cartography-atlas.jpg"
          tone="forest"
          rightSlot={
            <div className="flex items-center gap-1 rounded-sm border border-gold/40 bg-forest-deep p-1 font-mono text-[11px]">
              {([48, 168] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHorizon(h)}
                  className={`rounded-sm px-3 py-1 transition-colors ${
                    horizon === h ? "bg-ivory font-semibold text-forest" : "text-sandstone"
                  }`}
                >
                  {h === 48 ? "48h Horizon" : "7d Horizon"}
                </button>
              ))}
            </div>
          }
        />

        {xaiLoading || !xai ? (
          <div className="h-44 animate-pulse rounded-sm bg-surface-panel" />
        ) : (
          <>
            {/* Global TreeSHAP Feature Importance + Historical vs Predicted */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="editorial-card rounded-sm p-5 lg:col-span-6">
                <div className="flex items-center justify-between border-b border-line-subtle pb-2.5">
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                    <Cpu className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                    <span>Global TreeSHAP Feature Importance</span>
                  </div>
                  <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                    {xai.scored_prediction_rows} scored rows
                  </span>
                </div>

                {xai.global_feature_importance.length === 0 ? (
                  <p className="mt-4 rounded-sm border border-line-subtle bg-surface-base p-4 text-xs text-ink-secondary">
                    No RiskCast predictions have been scored in this database yet. An administrator
                    can run <strong>Run RiskCast scoring</strong> on{" "}
                    <Link href="/admin" className="text-signal underline">
                      /admin
                    </Link>{" "}
                    to populate TreeSHAP attributions.
                  </p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {xai.global_feature_importance.map((f) => {
                      const pct = Math.max(6, (f.mean_abs_shap / maxShap) * 100);
                      return (
                        <div key={f.feature} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-forest">{f.label}</span>
                            <span className="font-mono text-[11px] tabular-nums text-ink-secondary">
                              |{f.mean_abs_shap.toFixed(3)}|{" "}
                              <span
                                className={
                                  f.direction === "increases_risk"
                                    ? "text-signal"
                                    : "text-sev-ok"
                                }
                              >
                                ({f.direction === "increases_risk" ? "+risk" : "-risk"})
                              </span>
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-sm bg-surface-panel">
                            <div
                              className={`h-full rounded-sm ${
                                f.direction === "increases_risk" ? "bg-signal" : "bg-forest"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="editorial-card rounded-sm p-5 lg:col-span-6">
                <div className="border-b border-line-subtle pb-2.5 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                  Historical Incidents vs Predicted Risk ({horizon === 48 ? "48h" : "7d"})
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-line-subtle font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                        <th className="py-2 pr-2">Category</th>
                        <th className="py-2 pr-2">Historical</th>
                        <th className="py-2 pr-2">Elevated Hexes</th>
                        <th className="py-2">Peak Prob</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle/70 font-mono text-[11px] tabular-nums">
                      {xai.historical_vs_predicted.map((row) => (
                        <tr key={row.category}>
                          <td className="py-2.5 pr-2 font-sans font-medium text-forest">
                            <span className="mr-1.5 font-mono text-signal">{row.category}</span>
                            {row.label}
                          </td>
                          <td className="py-2.5 pr-2 text-ink-primary">
                            {row.historical_incidents}
                          </td>
                          <td className="py-2.5 pr-2 text-signal">{row.elevated_hexes}</td>
                          <td className="py-2.5 text-forest">
                            {row.max_probability !== null
                              ? `${(row.max_probability * 100).toFixed(1)}%`
                              : "--"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            {/* Model Confidence, Limitations & Data Freshness */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="editorial-card rounded-sm p-5 lg:col-span-7">
                <div className="mb-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                  <ShieldCheck className="h-3.5 w-3.5 text-forest" strokeWidth={1.6} />
                  <span>Active Models, Evaluation Metrics &amp; Limitations</span>
                </div>
                <div className="divide-y divide-line-subtle rounded-sm border border-line-subtle bg-surface-base">
                  {xai.models.map((m) => (
                    <div key={m.module} className="p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-serif text-sm font-medium text-forest">{m.name}</span>
                        <span className="rounded-sm border border-line-strong bg-surface-panel px-2 py-0.5 font-mono text-[10px] uppercase text-forest">
                          {m.status}
                          {m.is_baseline ? " · BASELINE" : ""}
                        </span>
                      </div>
                      <p className="mt-1 text-ink-secondary">{m.message}</p>
                    </div>
                  ))}
                </div>

                <ul className="mt-4 space-y-1.5 rounded-sm border border-gold/50 bg-gold-muted/50 p-3.5 text-xs text-ink-secondary">
                  {xai.limitations.map((lim) => (
                    <li key={lim} className="flex items-start gap-2">
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal"
                        strokeWidth={1.6}
                      />
                      <span>{lim}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="editorial-card rounded-sm p-5 lg:col-span-5">
                <div className="mb-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                  <Database className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                  <span>Live Data Freshness</span>
                </div>
                <div className="divide-y divide-line-subtle font-mono text-[11px]">
                  {xai.data_freshness.map((src) => (
                    <div key={src.source_key} className="py-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-sans text-xs font-medium text-forest">
                          {src.source_name}
                        </span>
                        <span
                          className={
                            src.status === "ok" ? "text-sev-ok" : "text-ink-muted"
                          }
                        >
                          {src.status === "ok" ? `${src.record_count} rec` : src.status}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-ink-muted">
                        {src.last_updated_at
                          ? `Updated: ${formatCityTime(src.last_updated_at)}`
                          : "Not ingested yet"}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </>
        )}

        {/* Module C: AI Duplicate Detection for Human Review (Officer/Admin gated) */}
        <section
          data-testid="duplicate-review-section"
          className="editorial-card rounded-sm p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle pb-3">
            <div>
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                <GitCompare className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                <span>AI Duplicate Detection · Human Review Queue</span>
              </div>
              <p className="mt-1 text-xs text-ink-secondary">
                Multi-signal candidate detection (geographic proximity, category match, text
                similarity, CLIP image similarity when available, and submission time). Never
                auto-deletes citizen reports.
              </p>
            </div>
          </div>

          {!isOfficer ? (
            <div className="mt-4 rounded-sm border border-line-subtle bg-surface-base p-4 text-xs text-ink-secondary">
              Duplicate candidate review is restricted to authenticated{" "}
              <strong>Field Officers</strong> and <strong>Administrators</strong>.{" "}
              <Link href="/login?next=/intelligence" className="font-medium text-signal underline">
                Sign in with an officer or admin account
              </Link>{" "}
              to inspect candidate pairs.
            </div>
          ) : dupLoading ? (
            <div className="mt-4 h-24 animate-pulse rounded-sm bg-surface-panel" />
          ) : !dupData || dupData.candidates.length === 0 ? (
            <div className="mt-4 rounded-sm border border-line-subtle bg-surface-base p-4 text-xs text-ink-muted">
              No potential duplicate pairs found across {dupData?.evaluated_incidents ?? 0} evaluated
              complaint(s).
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {dupData.candidates.map((pair) => (
                <div
                  key={pair.pair_id}
                  className="rounded-sm border border-line-strong bg-surface-base p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <Link
                        href={`/?incident=${pair.incident_a.id}`}
                        className="font-semibold text-forest underline-offset-2 hover:text-signal hover:underline"
                      >
                        {pair.incident_a.short_code} ({pair.incident_a.category})
                      </Link>
                      <span className="text-ink-muted">↔</span>
                      <Link
                        href={`/?incident=${pair.incident_b.id}`}
                        className="font-semibold text-forest underline-offset-2 hover:text-signal hover:underline"
                      >
                        {pair.incident_b.short_code} ({pair.incident_b.category})
                      </Link>
                    </div>
                    <span className="rounded-sm border border-signal/45 bg-signal-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-signal">
                      {(pair.overall_score * 100).toFixed(0)}% match · {pair.distance_m} m ·{" "}
                      {pair.hours_apart}h apart
                    </span>
                  </div>

                  <div className="mt-2.5 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                    <div className="rounded-sm border border-line-subtle bg-surface-raised p-2.5">
                      <div className="font-mono text-[10px] text-ink-muted">
                        {pair.incident_a.area}
                      </div>
                      <p className="mt-1 text-ink-primary">
                        {pair.incident_a.description || "No description"}
                      </p>
                    </div>
                    <div className="rounded-sm border border-line-subtle bg-surface-raised p-2.5">
                      <div className="font-mono text-[10px] text-ink-muted">
                        {pair.incident_b.area}
                      </div>
                      <p className="mt-1 text-ink-primary">
                        {pair.incident_b.description || "No description"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-3 font-mono text-[10px] text-ink-muted">
                    <span>Geo: {(pair.signals.geographic_proximity * 100).toFixed(0)}%</span>
                    <span>Cat: {(pair.signals.category_match * 100).toFixed(0)}%</span>
                    <span>Text: {(pair.signals.text_similarity * 100).toFixed(0)}%</span>
                    <span>
                      Image:{" "}
                      {pair.signals.image_similarity !== null
                        ? `${(pair.signals.image_similarity * 100).toFixed(0)}%`
                        : "N/A"}
                    </span>
                    <span>Time: {(pair.signals.time_proximity * 100).toFixed(0)}%</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </SurfaceFade>
    </CommandShell>
  );
}

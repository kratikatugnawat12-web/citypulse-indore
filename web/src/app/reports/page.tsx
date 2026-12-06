"use client";

import { FileText, Printer, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { CityPulseEmblem, EditorialPageBanner } from "@/components/editorial-visuals";
import { SurfaceFade } from "@/components/motion-primitives";
import { formatCityTime, getActiveCity } from "@/config/city.config";
import { useMunicipalReport, type MunicipalReportType } from "@/lib/intelligence";

const REPORT_OPTIONS: Array<{ key: MunicipalReportType; label: string }> = [
  { key: "city_overview", label: "City Overview" },
  { key: "ward_analysis", label: "Ward-wise Analysis" },
  { key: "complaint_statistics", label: "Complaint Statistics" },
  { key: "cleanliness_assessment", label: "Cleanliness Assessment" },
  { key: "risk_assessment", label: "Risk Assessment" },
  { key: "prediction_summary", label: "Prediction Summaries" },
  { key: "department_performance", label: "Department Performance" },
];

export default function MunicipalReportsPage() {
  const city = getActiveCity();
  const [reportType, setReportType] = useState<MunicipalReportType>("city_overview");
  const { data, isLoading, isError } = useMunicipalReport(reportType);

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-5xl space-y-5 pb-10">
        <div className="print:hidden space-y-5">
          <EditorialPageBanner
            kicker="Automated Civic Dossiers"
            title="Smart Municipal"
            italicAccent="Reports"
            description="Generate structured municipal reports directly from live Indore database records and trained ML outputs — ready for executive review and clean PDF export."
            image="/images/indore-stonework-arch.jpg"
            tone="forest"
            rightSlot={
              <button
                type="button"
                onClick={() => window.print()}
                disabled={!data}
                data-testid="export-pdf-btn"
                className="inline-flex h-9 items-center gap-2 rounded-sm bg-ivory px-4 text-xs font-semibold text-forest transition-colors hover:bg-ivory-bright disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                <span>Print / Export PDF</span>
              </button>
            }
          />

          {/* 7 Report Type Tabs */}
          <div className="editorial-card flex flex-wrap gap-1.5 rounded-sm p-2.5">
            {REPORT_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                data-testid={`report-tab-${opt.key}`}
                onClick={() => setReportType(opt.key)}
                className={`rounded-sm border px-3 py-1.5 font-mono text-[11px] transition-all ${
                  reportType === opt.key
                    ? "border-forest bg-forest font-semibold text-ivory"
                    : "border-line-subtle bg-surface-base text-ink-secondary hover:border-gold hover:text-forest"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Printable Editorial Dossier Preview */}
        {isLoading ? (
          <div className="h-72 animate-pulse rounded-sm bg-surface-panel" />
        ) : isError || !data ? (
          <div className="rounded-sm border border-sev-critical/40 bg-sev-critical/10 p-4 text-xs text-ink-primary">
            Could not generate municipal report from the API. Please retry.
          </div>
        ) : (
          <article
            data-testid="municipal-report-dossier"
            className="editorial-card rounded-sm bg-surface-raised p-6 sm:p-9 print:border-0 print:shadow-none print:p-0"
          >
            {/* Dossier Masthead */}
            <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-forest pb-5">
              <div className="flex items-start gap-3">
                <CityPulseEmblem className="h-10 w-10 shrink-0" tone="forest" />
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-gold">
                    CityPulse · {city.municipalBody}
                  </div>
                  <h2 className="mt-1 font-serif text-2xl font-medium text-forest sm:text-3xl">
                    {data.title}
                  </h2>
                </div>
              </div>
              <div className="text-right font-mono text-[10px] tabular-nums text-ink-muted">
                <div>GENERATED (IST)</div>
                <div className="mt-0.5 font-medium text-ink-primary">
                  {formatCityTime(data.generated_at)}
                </div>
                <div className="mt-0.5">
                  {city.name.toUpperCase()} · {city.centerLat.toFixed(4)}N{" "}
                  {city.centerLon.toFixed(4)}E
                </div>
              </div>
            </header>

            {/* KPI Strip */}
            <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {data.kpis.map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-sm border border-line-subtle bg-surface-base p-3.5"
                >
                  <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-muted">
                    {kpi.label}
                  </div>
                  <div className="mt-1.5 font-serif text-2xl font-medium tabular-nums text-forest">
                    {kpi.value}
                  </div>
                </div>
              ))}
            </section>

            {/* Executive Narrative */}
            <section className="mt-6 space-y-2.5 border-l-2 border-signal pl-4 text-xs leading-relaxed text-ink-secondary">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-forest">
                <FileText className="h-3.5 w-3.5 text-signal" strokeWidth={1.6} />
                <span>Executive Synthesis</span>
              </div>
              {data.narrative.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </section>

            {/* Structured Tables */}
            <div className="mt-7 space-y-6">
              {data.tables.map((tbl) => (
                <section key={tbl.title}>
                  <h3 className="mb-2.5 font-serif text-base font-medium text-forest">
                    {tbl.title}
                  </h3>
                  {tbl.rows.length === 0 ? (
                    <p className="rounded-sm border border-line-subtle bg-surface-base p-3 text-xs text-ink-muted">
                      No matching records in the live database for this table yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-sm border border-line-subtle">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-line-subtle bg-surface-panel/70 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                            {tbl.columns.map((c) => (
                              <th key={c} className="px-3 py-2 font-medium">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-subtle/70 bg-surface-base">
                          {tbl.rows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className={`px-3 py-2 ${
                                    cIdx === 0
                                      ? "font-medium text-forest"
                                      : "font-mono text-[11px] tabular-nums text-ink-secondary"
                                  }`}
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ))}
            </div>

            {/* Data Freshness & Integrity Footer */}
            <footer className="mt-8 border-t border-line-subtle pt-4 text-[11px]">
              <div className="flex items-start gap-2 rounded-sm border border-gold/45 bg-gold-muted/50 p-3 text-ink-secondary">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-forest" strokeWidth={1.6} />
                <span>{data.integrity_notice}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[10px] text-ink-muted">
                {data.data_freshness.map((s) => (
                  <span key={s.source}>
                    {s.source}: {s.status} ({s.records})
                  </span>
                ))}
              </div>
            </footer>
          </article>
        )}
      </SurfaceFade>
    </CommandShell>
  );
}

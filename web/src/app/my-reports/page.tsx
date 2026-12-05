"use client";

import { ClipboardList, Clock, FilePlus2, MapPin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { CommandShell } from "@/components/command-shell";
import { formatCityTime, INCIDENT_CATEGORIES } from "@/config/city.config";
import { STATUS_COLORS, useMyIncidents } from "@/lib/incidents";

export default function MyReportsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { data: reports, isLoading, isError } = useMyIncidents();

  return (
    <CommandShell showMapBase={false}>
      <div className="mx-auto max-w-4xl space-y-4 pb-8">
        <div className="flex items-center justify-between border-b border-line-subtle pb-3">
          <div>
            <h1 className="text-base font-semibold text-ink-primary">{t("nav.myReports")}</h1>
            <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
              {reports ? `${reports.length} record(s)` : "--"}
            </p>
          </div>
          <Link
            href="/report"
            className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-signal px-3 text-xs font-semibold text-surface-base hover:bg-signal-hover"
          >
            <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t("nav.reportIssue")}</span>
          </Link>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-sm border border-line-subtle bg-surface-raised"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="rounded-sm border border-sev-critical/40 bg-sev-critical/10 p-4 text-xs text-ink-primary">
            {t("incidents.errors.generic")}
          </div>
        ) : !reports || reports.length === 0 ? (
          <div className="rounded-sm border border-line-subtle bg-surface-raised p-5">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              <ClipboardList className="h-4 w-4 text-signal" strokeWidth={1.5} />
              <span>{t("workspace.noDataYet")}</span>
            </div>
            <h2 className="mt-2 text-sm font-semibold text-ink-primary">
              {t("workspace.myReportsEmptyTitle")}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
              {t("workspace.myReportsEmptyBody")}
            </p>
            <div className="mt-4">
              <Link
                href="/report"
                className="inline-flex h-8 items-center rounded-sm border border-line-strong bg-surface-panel px-3 text-xs font-medium text-ink-primary hover:bg-surface-hover"
              >
                {t("workspace.emptyMapAction")}
              </Link>
            </div>
          </div>
        ) : (
          <div data-testid="my-reports-list" className="space-y-3">
            {reports.map((inc) => {
              const cat = INCIDENT_CATEGORIES.find((c) => c.code === inc.category);
              const catLabel = cat
                ? locale === "hi"
                  ? cat.labelHi
                  : cat.labelEn
                : inc.category;

              return (
                <article
                  key={inc.id}
                  data-testid={`my-report-${inc.short_code}`}
                  className="rounded-sm border border-line-subtle bg-surface-raised p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {inc.thumbnail_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={inc.thumbnail_url}
                          alt={inc.short_code}
                          className="h-16 w-20 shrink-0 rounded-sm border border-line-subtle object-cover"
                        />
                      )}
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-ink-primary">
                            {inc.short_code}
                          </span>
                          <span className="rounded-sm border border-line-strong bg-surface-panel px-1.5 py-0.5 font-mono text-[11px] font-medium text-signal">
                            {inc.category}
                          </span>
                          <span className="text-xs font-medium text-ink-primary">{catLabel}</span>
                        </div>
                        {inc.address_hint && (
                          <p className="mt-1 text-xs text-ink-secondary">{inc.address_hint}</p>
                        )}
                        {inc.description && (
                          <p className="mt-1 text-xs text-ink-muted">{inc.description}</p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[10px] tabular-nums text-ink-muted">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" strokeWidth={1.5} />
                            {inc.lat.toFixed(5)}N, {inc.lon.toFixed(5)}E
                          </span>
                          <span>{formatCityTime(inc.created_at)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        data-testid={`report-status-${inc.short_code}`}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-line-strong bg-surface-panel px-2 py-1 font-mono text-[11px] text-ink-primary"
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: STATUS_COLORS[inc.status] }}
                        />
                        <span>{t(`incidents.statuses.${inc.status}` as never)}</span>
                      </span>
                      <Link
                        href={`/?incident=${inc.id}`}
                        className="rounded-sm border border-line-subtle px-2 py-1 font-mono text-[11px] text-ink-secondary hover:border-line-strong hover:text-ink-primary"
                      >
                        {t("nav.liveMap")}
                      </Link>
                    </div>
                  </div>

                  {/* Status timeline */}
                  <div className="mt-4 border-t border-line-subtle pt-3">
                    <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      <Clock className="h-3 w-3" strokeWidth={1.5} />
                      <span>{t("incidents.timelineHeading")}</span>
                    </div>
                    <ol className="flex flex-wrap gap-x-5 gap-y-2 text-[11px]">
                      {inc.status_history.map((ev) => (
                        <li key={ev.id} className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: STATUS_COLORS[ev.to_status] }}
                          />
                          <span className="font-medium text-ink-primary">
                            {t(`incidents.statuses.${ev.to_status}` as never)}
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                            {formatCityTime(ev.created_at)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </CommandShell>
  );
}

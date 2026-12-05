"use client";

import { ClipboardList, Clock, FilePlus2, MapPin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner, TopographicContours } from "@/components/editorial-visuals";
import { StaggerGroup, StaggerItem, SurfaceFade } from "@/components/motion-primitives";
import { formatCityTime, INCIDENT_CATEGORIES } from "@/config/city.config";
import { STATUS_COLORS, useMyIncidents } from "@/lib/incidents";

export default function MyReportsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { data: reports, isLoading, isError } = useMyIncidents();

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-4xl space-y-5 pb-8">
        <EditorialPageBanner
          kicker="Citizen Dossier"
          title={t("nav.myReports")}
          description={
            reports ? `${reports.length} recorded submission(s) tracked in real time.` : undefined
          }
          image="/images/indore-stonework-arch.jpg"
          tone="ivory"
          rightSlot={
            <Link
              href="/report"
              className="inline-flex h-9 items-center gap-2 rounded-sm bg-forest px-4 text-xs font-semibold text-ivory shadow-editorial transition-colors hover:bg-forest-hover"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
              <span>{t("nav.reportIssue")}</span>
            </Link>
          }
        />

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
          <div className="editorial-card relative overflow-hidden rounded-sm p-7">
            <TopographicContours stroke="#A68A55" opacity={0.14} />
            <div className="relative z-10">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
                <ClipboardList className="h-4 w-4 text-signal" strokeWidth={1.6} />
                <span>{t("workspace.noDataYet")}</span>
              </div>
              <h2 className="mt-2 font-serif text-xl font-medium text-forest">
                {t("workspace.myReportsEmptyTitle")}
              </h2>
              <p className="mt-2 max-w-lg text-xs leading-relaxed text-ink-secondary">
                {t("workspace.myReportsEmptyBody")}
              </p>
              <div className="mt-5">
                <Link
                  href="/report"
                  className="inline-flex h-9 items-center rounded-sm bg-forest px-4 text-xs font-medium text-ivory transition-colors hover:bg-forest-hover"
                >
                  {t("workspace.emptyMapAction")}
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <StaggerGroup data-testid="my-reports-list" className="space-y-3.5">
            {reports.map((inc) => {
              const cat = INCIDENT_CATEGORIES.find((c) => c.code === inc.category);
              const catLabel = cat
                ? locale === "hi"
                  ? cat.labelHi
                  : cat.labelEn
                : inc.category;

              return (
                <StaggerItem key={inc.id}>
                  <article
                    data-testid={`my-report-${inc.short_code}`}
                    className="editorial-card rounded-sm p-5 transition-all duration-200 hover:border-gold"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3.5">
                        {inc.thumbnail_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={inc.thumbnail_url}
                            alt={inc.short_code}
                            className="h-18 w-24 shrink-0 rounded-sm border border-line-strong object-cover"
                          />
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-forest">
                              {inc.short_code}
                            </span>
                            <span className="rounded-sm border border-line-strong bg-surface-panel px-1.5 py-0.5 font-mono text-[10px] font-semibold text-signal">
                              {inc.category}
                            </span>
                            <span className="font-serif text-sm font-medium text-ink-primary">
                              {catLabel}
                            </span>
                          </div>
                          {inc.address_hint && (
                            <p className="mt-1.5 text-xs font-medium text-ink-secondary">
                              {inc.address_hint}
                            </p>
                          )}
                          {inc.description && (
                            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                              {inc.description}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[10px] tabular-nums text-ink-muted">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3 text-signal" strokeWidth={1.6} />
                              {inc.lat.toFixed(5)}N, {inc.lon.toFixed(5)}E
                            </span>
                            <span>{formatCityTime(inc.created_at)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          data-testid={`report-status-${inc.short_code}`}
                          className="inline-flex items-center gap-1.5 rounded-sm border border-line-strong bg-surface-panel px-2.5 py-1 font-mono text-[11px] font-medium text-forest"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: STATUS_COLORS[inc.status] }}
                          />
                          <span>{t(`incidents.statuses.${inc.status}` as never)}</span>
                        </span>
                        <Link
                          href={`/?incident=${inc.id}`}
                          className="rounded-sm border border-line-subtle bg-surface-base px-2.5 py-1 font-mono text-[11px] text-ink-secondary transition-colors hover:border-forest hover:bg-forest hover:text-ivory"
                        >
                          {t("nav.liveMap")}
                        </Link>
                      </div>
                    </div>

                    {/* Status timeline */}
                    <div className="mt-4 border-t border-line-subtle pt-3.5">
                      <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
                        <Clock className="h-3 w-3" strokeWidth={1.6} />
                        <span>{t("incidents.timelineHeading")}</span>
                      </div>
                      <ol className="flex flex-wrap gap-x-6 gap-y-2 text-[11px]">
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
                </StaggerItem>
              );
            })}
          </StaggerGroup>
        )}
      </SurfaceFade>
    </CommandShell>
  );
}

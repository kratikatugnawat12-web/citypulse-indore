"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Hexagon,
  MapPin,
  Tag,
  Users,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import {
  formatCityTime,
  INCIDENT_CATEGORIES,
  type CategoryCode,
} from "@/config/city.config";
import { ApiError } from "@/lib/api";
import { useCurrentUser } from "@/lib/auth";
import { compressImageForUpload } from "@/lib/image-compress";
import { useUpdateWorkflow } from "@/lib/intelligence";
import {
  ALLOWED_NEXT_STATUSES,
  STATUS_COLORS,
  useIncidentDetail,
  useTransitionStatus,
  type IncidentStatus,
  type PhotoKind,
} from "@/lib/incidents";
import { useCorrectIncidentLabel } from "@/lib/ml";

interface IncidentDetailPanelProps {
  incidentId: string;
  onClose?: () => void;
}

export function IncidentDetailPanel({ incidentId, onClose }: IncidentDetailPanelProps) {
  const t = useTranslations("incidents");
  const locale = useLocale();
  const { data: user } = useCurrentUser();
  const { data: incident, isLoading, isError } = useIncidentDetail(incidentId);
  const transition = useTransitionStatus();
  const correctLabel = useCorrectIncidentLabel();
  const updateWorkflow = useUpdateWorkflow();

  const [nextStatus, setNextStatus] = useState<IncidentStatus | "">("");
  const [note, setNote] = useState("");
  const [assignToMe, setAssignToMe] = useState(true);
  const [photoKind, setPhotoKind] = useState<PhotoKind>("after");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [correctedCat, setCorrectedCat] = useState<CategoryCode | "">("");
  const [labelSavedMsg, setLabelSavedMsg] = useState<string | null>(null);
  const [deptInput, setDeptInput] = useState("");
  const [workOrderInput, setWorkOrderInput] = useState("");
  const [slaDateInput, setSlaDateInput] = useState("");
  const [inspectionInput, setInspectionInput] = useState("");
  const [workflowMsg, setWorkflowMsg] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="space-y-3 p-4">
        <div className="h-5 w-32 animate-pulse rounded-sm bg-surface-panel" />
        <div className="h-36 animate-pulse rounded-sm bg-surface-panel" />
        <div className="h-24 animate-pulse rounded-sm bg-surface-panel" />
      </div>
    );
  }

  if (isError || !incident) {
    return (
      <div className="p-4 text-xs text-sev-critical">
        {t("errors.generic")}
      </div>
    );
  }

  const catMeta = INCIDENT_CATEGORIES.find((c) => c.code === incident.category);
  const catLabel = catMeta ? (locale === "hi" ? catMeta.labelHi : catMeta.labelEn) : incident.category;
  const isOfficer = user && (user.role === "field_officer" || user.role === "admin");
  const allowedNext = ALLOWED_NEXT_STATUSES[incident.status];
  const selectedNext = (nextStatus && allowedNext.includes(nextStatus)
    ? nextStatus
    : allowedNext[0]) as IncidentStatus | undefined;

  async function handleCorrectLabel(e: React.FormEvent) {
    e.preventDefault();
    if (!incident) return;
    const targetCat = (correctedCat || incident.category) as CategoryCode;
    setLabelSavedMsg(null);
    setActionError(null);
    try {
      const res = await correctLabel.mutateAsync({
        incidentId: incident.id,
        category: targetCat,
      });
      setLabelSavedMsg(t("correctLabelSaved", { count: res.training_images_recorded }));
      setCorrectedCat("");
    } catch (err) {
      setActionError(err instanceof ApiError ? err.detail.message : t("errors.generic"));
    }
  }

  async function handleSaveWorkflow(e: React.FormEvent) {
    e.preventDefault();
    if (!incident) return;
    setWorkflowMsg(null);
    setActionError(null);
    try {
      await updateWorkflow.mutateAsync({
        incidentId: incident.id,
        payload: {
          department: deptInput || incident.department || null,
          work_order_ref: workOrderInput || incident.work_order_ref || null,
          sla_due_at: slaDateInput ? new Date(slaDateInput).toISOString() : undefined,
          inspection_notes: inspectionInput || incident.inspection_notes || null,
        },
      });
      setWorkflowMsg("Workflow record saved.");
    } catch (err) {
      setActionError(err instanceof ApiError ? err.detail.message : "Could not save workflow.");
    }
  }

  async function handleToggleClosureVerify() {
    if (!incident) return;
    setWorkflowMsg(null);
    try {
      await updateWorkflow.mutateAsync({
        incidentId: incident.id,
        payload: { verify_closure: !incident.closure_verified_at },
      });
      setWorkflowMsg(
        incident.closure_verified_at
          ? "Closure verification cleared."
          : "Human closure verification recorded.",
      );
    } catch (err) {
      setActionError(err instanceof ApiError ? err.detail.message : "Verification update failed.");
    }
  }

  async function handleTransition(e: React.FormEvent) {
    e.preventDefault();
    if (!incident || !selectedNext) return;
    setActionError(null);
    const fd = new FormData();
    fd.append("to_status", selectedNext);
    if (note.trim()) fd.append("note", note.trim());
    fd.append("assign_to_me", assignToMe ? "true" : "false");
    fd.append("photo_kind", selectedNext === "resolved" ? "after" : photoKind);
    if (photoFile) {
      const { file: readyPhoto } = await compressImageForUpload(photoFile);
      fd.append("photo", readyPhoto);
    }

    try {
      await transition.mutateAsync({ incidentId: incident.id, formData: fd });
      setNote("");
      setPhotoFile(null);
      setNextStatus("");
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.detail.message);
      } else {
        setActionError(t("errors.generic"));
      }
    }
  }

  return (
    <div
      data-testid="incident-detail-panel"
      className="flex flex-1 flex-col divide-y divide-line-subtle text-xs"
    >
      {/* Header */}
      <div className="p-4">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="mb-3 inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-muted hover:text-ink-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t("backToList")}</span>
          </button>
        )}

        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span
                data-testid="detail-short-code"
                className="font-mono text-sm font-semibold text-forest"
              >
                {incident.short_code}
              </span>
              <span className="rounded-sm border border-line-strong bg-surface-panel px-1.5 py-0.5 font-mono text-[10px] font-semibold text-signal">
                {incident.category}
              </span>
            </div>
            <div className="mt-1 font-serif text-base font-medium text-ink-primary">{catLabel}</div>
          </div>

          <div className="flex flex-col items-end gap-1">
            <span
              data-testid="detail-status-badge"
              className="inline-flex items-center gap-1.5 rounded-sm border border-line-strong bg-surface-panel px-2 py-1 font-mono text-[11px] text-ink-primary"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: STATUS_COLORS[incident.status] }}
              />
              <span>{t(`statuses.${incident.status}` as never)}</span>
            </span>
            <span
              data-testid="detail-moderation-badge"
              className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] ${
                incident.moderation_status === "approved"
                  ? "border-sev-ok/40 bg-sev-ok/10 text-sev-ok"
                  : incident.moderation_status === "rejected"
                    ? "border-sev-critical/40 bg-sev-critical/10 text-sev-critical"
                    : "border-sev-high/40 bg-sev-high/10 text-signal"
              }`}
            >
              {t(`moderationStates.${incident.moderation_status}` as never)}
            </span>
          </div>
        </div>

        {incident.address_hint && (
          <p className="mt-2 text-xs text-ink-secondary">{incident.address_hint}</p>
        )}
        {incident.description && (
          <p className="mt-2 rounded-sm border border-line-subtle bg-surface-base p-2.5 text-xs leading-relaxed text-ink-primary">
            {incident.description}
          </p>
        )}

        {/* Metadata table */}
        <dl className="mt-3 grid grid-cols-2 gap-2 rounded-sm border border-line-subtle bg-surface-base p-2.5 font-mono text-[11px]">
          <div>
            <dt className="flex items-center gap-1 text-[10px] uppercase text-ink-muted">
              <MapPin className="h-3 w-3" strokeWidth={1.5} />
              <span>{t("coordinates")}</span>
            </dt>
            <dd className="mt-0.5 tabular-nums text-ink-secondary">
              {incident.lat.toFixed(5)}N, {incident.lon.toFixed(5)}E
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-1 text-[10px] uppercase text-ink-muted">
              <Users className="h-3 w-3" strokeWidth={1.5} />
              <span>{t("reportersCount", { count: incident.reporter_count })}</span>
            </dt>
            <dd className="mt-0.5 text-ink-secondary">
              {t(`sources.${incident.location_source}` as never)}
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-1 text-[10px] uppercase text-ink-muted">
              <Hexagon className="h-3 w-3" strokeWidth={1.5} />
              <span>{t("h3Cell")}</span>
            </dt>
            <dd className="mt-0.5 truncate text-ink-secondary">{incident.h3_index ?? "--"}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase text-ink-muted">{t("assignedTo")}</dt>
            <dd className="mt-0.5 truncate text-ink-secondary">
              {incident.assigned_to_name ?? t("unassigned")}
            </dd>
          </div>
        </dl>

        {/* PriorityAI transparent score breakdown */}
        {incident.priority && (
          <div
            data-testid="priority-breakdown-card"
            className="mt-2.5 rounded-sm border border-line-subtle bg-surface-base p-2.5 font-mono text-[10px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="uppercase tracking-wider text-ink-muted">PriorityAI Score</span>
              <span
                data-testid="priority-total-score"
                className={`rounded-sm border px-1.5 py-0.5 font-semibold tabular-nums ${
                  incident.priority.band === "critical"
                    ? "border-sev-critical/50 bg-sev-critical/10 text-sev-critical"
                    : incident.priority.band === "high"
                      ? "border-sev-high/50 bg-sev-high/10 text-signal"
                      : "border-line-strong bg-surface-panel text-ink-primary"
                }`}
              >
                {incident.priority.total_score.toFixed(1)} / 100 ({incident.priority.band.toUpperCase()})
              </span>
            </div>
            <div className="mt-2 space-y-1.5">
              {incident.priority.factors.map((f) => (
                <div key={f.key} className="space-y-0.5">
                  <div className="flex items-center justify-between text-ink-secondary">
                    <span>
                      {f.label} <span className="text-ink-muted">({f.raw_value})</span>
                    </span>
                    <span className="tabular-nums text-ink-primary">
                      +{f.contribution.toFixed(1)}{" "}
                      <span className="text-ink-muted">({Math.round(f.weight * 100)}%)</span>
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-sm bg-surface-panel">
                    <div
                      className="h-full bg-signal"
                      style={{ width: `${Math.min(100, Math.max(0, (f.normalized ?? 0) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            {!incident.priority.riskcast_available && (
              <p className="mt-2 text-[9px] text-ink-muted">
                RiskCast 48h not trained yet; active weights renormalized across the 4 live factors.
              </p>
            )}
          </div>
        )}

        {/* Honest AI / CivicSense telemetry */}
        <div className="mt-2.5 rounded-sm border border-line-subtle bg-surface-base px-2.5 py-2 font-mono text-[10px] text-ink-secondary">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 uppercase text-ink-muted">
              <Cpu className="h-3 w-3 text-signal" strokeWidth={1.5} />
              <span>AI Triage</span>
            </span>
            <span>
              {incident.ai_suggested_category
                ? `${incident.ai_suggested_category} (${
                    incident.ai_confidence !== null
                      ? `${Math.round(incident.ai_confidence * 100)}%`
                      : "--"
                  })`
                : incident.ai_model_status}
            </span>
          </div>
          {incident.ai_severity_cues &&
            incident.ai_severity_cues.script &&
            incident.ai_severity_cues.script !== "empty" && (
              <div className="mt-1 flex flex-wrap gap-2 text-ink-muted">
                <span>Script: {incident.ai_severity_cues.script}</span>
                {incident.ai_severity_cues.matched_cues &&
                  incident.ai_severity_cues.matched_cues.length > 0 && (
                    <span className="text-signal">
                      Cues: {incident.ai_severity_cues.matched_cues.join(", ")}
                    </span>
                  )}
              </div>
            )}
        </div>
      </div>

      {/* Photos (evidence / before / after) */}
      <div className="p-4">
        <h3 className="mb-2.5 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
          <Camera className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>
            {t("photosHeading")} ({incident.photos.length})
          </span>
        </h3>
        {incident.photos.length === 0 ? (
          <p className="text-xs text-ink-muted">{t("noPhotos")}</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {incident.photos.map((photo) => (
              <a
                key={photo.id}
                href={photo.url}
                target="_blank"
                rel="noreferrer"
                className="group overflow-hidden rounded-sm border border-line-subtle bg-surface-base"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.url}
                  alt={t(`photoKinds.${photo.kind}` as never)}
                  className="h-28 w-full object-cover transition-opacity group-hover:opacity-90"
                />
                <div className="flex items-center justify-between border-t border-line-subtle px-2 py-1 font-mono text-[10px] text-ink-secondary">
                  <span>{t(`photoKinds.${photo.kind}` as never)}</span>
                  <span className="flex items-center gap-1.5">
                    {(photo.faces_blurred > 0 || photo.plates_blurred > 0) && (
                      <span className="text-sev-ok">
                        BLUR {photo.faces_blurred}F/{photo.plates_blurred}P
                      </span>
                    )}
                    {photo.exif_lat !== null && <span className="text-signal">EXIF</span>}
                  </span>
                </div>
              </a>
            ))}
          </div>
        )}

        {/* Before & After Comparison when both evidence/before and after resolution photos exist */}
        {(() => {
          const beforeImg =
            incident.photos.find((p) => p.kind === "before") ??
            incident.photos.find((p) => p.kind === "evidence");
          const afterImg = incident.photos.find((p) => p.kind === "after");
          if (!beforeImg || !afterImg) return null;
          return (
            <div className="mt-3 rounded-sm border border-gold/50 bg-surface-base p-2.5">
              <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
                Before &amp; After Resolution Comparison
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={beforeImg.url}
                    alt="Before"
                    className="h-28 w-full rounded-sm border border-line-subtle object-cover"
                  />
                  <div className="mt-1 font-mono text-[9px] uppercase text-ink-muted">Before</div>
                </div>
                <div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={afterImg.url}
                    alt="After resolution"
                    className="h-28 w-full rounded-sm border border-sev-ok/50 object-cover"
                  />
                  <div className="mt-1 font-mono text-[9px] uppercase text-sev-ok">After</div>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Municipal Workflow: Department, Work-Order, SLA & Human Closure Verification */}
      {(incident.department || incident.work_order_ref || incident.sla_due_at || isOfficer) && (
        <div className="bg-surface-base/60 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-gold">
              Municipal Workflow &amp; SLA
            </span>
            <div className="flex items-center gap-1.5 font-mono text-[10px]">
              {incident.is_overdue && (
                <span className="rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-1.5 py-0.5 font-semibold text-sev-critical">
                  OVERDUE SLA
                </span>
              )}
              {incident.closure_verified_at && (
                <span className="rounded-sm border border-sev-ok/40 bg-forest-muted px-1.5 py-0.5 text-sev-ok">
                  HUMAN VERIFIED
                </span>
              )}
            </div>
          </div>

          {(incident.department || incident.work_order_ref || incident.inspection_notes) && (
            <div className="mb-3 space-y-1 font-mono text-[11px] text-ink-secondary">
              {incident.department && (
                <div>
                  Dept: <span className="text-forest">{incident.department}</span>
                </div>
              )}
              {incident.work_order_ref && (
                <div>
                  Work Order: <span className="text-forest">{incident.work_order_ref}</span>
                </div>
              )}
              {incident.sla_due_at && (
                <div>
                  SLA Due:{" "}
                  <span className="tabular-nums text-ink-primary">
                    {formatCityTime(incident.sla_due_at)}
                  </span>
                </div>
              )}
              {incident.inspection_notes && (
                <p className="font-sans text-xs text-ink-secondary">
                  Inspection: {incident.inspection_notes}
                </p>
              )}
            </div>
          )}

          {isOfficer && (
            <form onSubmit={handleSaveWorkflow} className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  aria-label="Assign department"
                  value={deptInput || incident.department || ""}
                  onChange={(e) => setDeptInput(e.target.value)}
                  className="h-8 rounded-sm border border-line-strong bg-surface-raised px-2 font-mono text-[11px] text-ink-primary"
                >
                  <option value="">Select department...</option>
                  <option value="Solid Waste & Sanitation">Solid Waste &amp; Sanitation</option>
                  <option value="Stormwater & Drainage">Stormwater &amp; Drainage</option>
                  <option value="Roads & Bridges">Roads &amp; Bridges</option>
                  <option value="Street Lighting & Electrical">
                    Street Lighting &amp; Electrical
                  </option>
                  <option value="Civil Infrastructure">Civil Infrastructure</option>
                  <option value="General Municipal Works">General Municipal Works</option>
                </select>
                <input
                  type="text"
                  placeholder="Work-order ref (e.g. IMC-WO-104)"
                  value={workOrderInput || incident.work_order_ref || ""}
                  onChange={(e) => setWorkOrderInput(e.target.value)}
                  className="h-8 rounded-sm border border-line-subtle bg-surface-raised px-2 font-mono text-[11px] text-ink-primary placeholder:text-ink-muted"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="datetime-local"
                  aria-label="SLA target date"
                  value={slaDateInput}
                  onChange={(e) => setSlaDateInput(e.target.value)}
                  className="h-8 rounded-sm border border-line-subtle bg-surface-raised px-2 font-mono text-[11px] text-ink-primary"
                />
                <input
                  type="text"
                  placeholder="Field inspection findings"
                  value={inspectionInput || incident.inspection_notes || ""}
                  onChange={(e) => setInspectionInput(e.target.value)}
                  className="h-8 rounded-sm border border-line-subtle bg-surface-raised px-2 text-xs text-ink-primary placeholder:text-ink-muted"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={updateWorkflow.isPending}
                  className="h-7 rounded-sm border border-forest bg-forest px-3 font-mono text-[10px] font-medium text-ivory hover:bg-forest-hover disabled:opacity-50"
                >
                  Save workflow
                </button>
                <button
                  type="button"
                  disabled={updateWorkflow.isPending}
                  onClick={() => void handleToggleClosureVerify()}
                  className="h-7 rounded-sm border border-line-strong bg-surface-panel px-3 font-mono text-[10px] font-medium text-forest hover:bg-surface-hover disabled:opacity-50"
                >
                  {incident.closure_verified_at
                    ? "Clear human verification"
                    : "Verify closure (human sign-off)"}
                </button>
              </div>
              {workflowMsg && (
                <p className="font-mono text-[10px] text-sev-ok">{workflowMsg}</p>
              )}
            </form>
          )}
        </div>
      )}

      {/* Officer AI / Category Label Correction */}
      {isOfficer && (
        <div className="bg-surface-base/40 p-4">
          <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
            <Tag className="h-3.5 w-3.5 text-signal" strokeWidth={1.5} />
            <span>{t("correctLabelHeading")}</span>
          </h3>
          <form
            data-testid="officer-correct-label-form"
            onSubmit={handleCorrectLabel}
            className="flex flex-wrap items-center gap-2"
          >
            <select
              aria-label={t("correctLabelHeading")}
              data-testid="officer-correct-label-select"
              value={correctedCat || incident.category}
              onChange={(e) => setCorrectedCat(e.target.value as CategoryCode)}
              className="h-8 flex-1 rounded-sm border border-line-strong bg-surface-base px-2 font-mono text-xs text-ink-primary focus:border-signal focus:outline-none"
            >
              {INCIDENT_CATEGORIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} - {locale === "hi" ? c.labelHi : c.labelEn}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={correctLabel.isPending}
              data-testid="officer-correct-label-submit"
              className="h-8 rounded-sm border border-line-strong bg-surface-panel px-3 font-mono text-[11px] text-ink-primary hover:bg-surface-hover disabled:opacity-50"
            >
              {t("correctLabelBtn")}
            </button>
          </form>
          {labelSavedMsg && (
            <p
              data-testid="officer-correct-label-msg"
              className="mt-2 font-mono text-[10px] text-sev-ok"
            >
              {labelSavedMsg}
            </p>
          )}
        </div>
      )}

      {/* Officer status transition panel */}
      {isOfficer && selectedNext && (
        <div className="bg-surface-panel/60 p-4">
          <h3 className="mb-2.5 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-signal">
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t("officerActionHeading")}</span>
          </h3>

          {actionError && (
            <div
              role="alert"
              className="mb-3 flex items-start gap-2 rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-2.5 py-2 text-xs text-ink-primary"
            >
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sev-critical"
                strokeWidth={1.5}
              />
              <span>{actionError}</span>
            </div>
          )}

          <form onSubmit={handleTransition} className="space-y-3">
            <div>
              <label
                htmlFor="next-status"
                className="mb-1 block text-[11px] font-medium text-ink-secondary"
              >
                {t("nextStatusLabel")}
              </label>
              <select
                id="next-status"
                data-testid="officer-status-select"
                value={selectedNext}
                onChange={(e) => setNextStatus(e.target.value as IncidentStatus)}
                className="h-8 w-full rounded-sm border border-line-strong bg-surface-base px-2 text-xs text-ink-primary focus:border-signal focus:outline-none"
              >
                {allowedNext.map((st) => (
                  <option key={st} value={st}>
                    {t(`statuses.${st}` as never)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="action-note"
                className="mb-1 block text-[11px] font-medium text-ink-secondary"
              >
                {t("actionNoteLabel")}
              </label>
              <textarea
                id="action-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("actionNotePlaceholder")}
                className="w-full rounded-sm border border-line-subtle bg-surface-base px-2.5 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-secondary">
                <input
                  type="checkbox"
                  checked={assignToMe}
                  onChange={(e) => setAssignToMe(e.target.checked)}
                  className="accent-signal"
                />
                <span>{t("assignToMeLabel")}</span>
              </label>

              {selectedNext !== "resolved" && (
                <select
                  aria-label="Photo kind"
                  value={photoKind}
                  onChange={(e) => setPhotoKind(e.target.value as PhotoKind)}
                  className="h-7 rounded-sm border border-line-subtle bg-surface-base px-2 font-mono text-[11px] text-ink-secondary"
                >
                  <option value="before">{t("photoKinds.before")}</option>
                  <option value="after">{t("photoKinds.after")}</option>
                </select>
              )}
            </div>

            <div>
              <label
                htmlFor="resolution-photo"
                className="mb-1 block text-[11px] font-medium text-ink-secondary"
              >
                {t("resolutionPhotoLabel")}
              </label>
              <input
                id="resolution-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                className="block w-full text-[11px] text-ink-secondary file:mr-2 file:rounded-sm file:border file:border-line-strong file:bg-surface-base file:px-2 file:py-1 file:text-[11px] file:text-ink-primary"
              />
            </div>

            <button
              type="submit"
              disabled={transition.isPending}
              data-testid="officer-status-submit"
              className="h-9 w-full rounded-sm bg-forest text-xs font-semibold tracking-wide text-ivory transition-colors hover:bg-forest-hover disabled:opacity-50"
            >
              {transition.isPending ? t("updatingStatus") : t("updateStatusBtn")}
            </button>
          </form>
        </div>
      )}

      {/* Full Status Timeline */}
      <div className="p-4">
        <h3 className="mb-3 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
          <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>{t("timelineHeading")}</span>
        </h3>
        <ol data-testid="status-timeline" className="space-y-3 border-l border-line-strong pl-3">
          {incident.status_history.map((ev) => (
            <li key={ev.id} className="relative">
              <span
                className="absolute -left-[17px] top-1 h-2 w-2 rounded-full border border-surface-base"
                style={{ backgroundColor: STATUS_COLORS[ev.to_status] }}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink-primary">
                  {t(`statuses.${ev.to_status}` as never)}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                  {formatCityTime(ev.created_at)}
                </span>
              </div>
              {ev.changed_by_name && (
                <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
                  {ev.changed_by_name}
                  {ev.changed_by_role ? ` (${ev.changed_by_role})` : ""}
                </div>
              )}
              {ev.note && <p className="mt-1 text-[11px] text-ink-secondary">{ev.note}</p>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

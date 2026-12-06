"use client";

import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Cpu,
  Crosshair,
  Loader2,
  MapPin,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { CommandShell } from "@/components/command-shell";
import { EditorialPageBanner } from "@/components/editorial-visuals";
import { LocationPinMap } from "@/components/location-pin-map";
import { SurfaceFade } from "@/components/motion-primitives";
import {
  formatCityTime,
  getActiveCity,
  INCIDENT_CATEGORIES,
  type CategoryCode,
} from "@/config/city.config";
import { ApiError } from "@/lib/api";
import { compressImageForUpload } from "@/lib/image-compress";
import {
  useCheckDraftDuplicates,
  type DraftDuplicateCheckResponse,
} from "@/lib/intelligence";
import {
  useCreateIncident,
  useInspectPhoto,
  type CreateIncidentResponse,
  type LocationSource,
} from "@/lib/incidents";
import { useAnalyzeDraft, type AnalyzeDraftResponse } from "@/lib/ml";

interface AttachedPhoto {
  file: File;
  previewUrl: string;
}

export default function ReportPage() {
  const t = useTranslations();
  const locale = useLocale();
  const city = getActiveCity();
  const inspectPhoto = useInspectPhoto();
  const analyzeDraft = useAnalyzeDraft();
  const createIncident = useCreateIncident();
  const checkDraftDuplicates = useCheckDraftDuplicates();

  const [photos, setPhotos] = useState<AttachedPhoto[]>([]);
  const [category, setCategory] = useState<CategoryCode>("WTR");
  const [mlPreview, setMlPreview] = useState<AnalyzeDraftResponse | null>(null);
  const [dupWarning, setDupWarning] = useState<DraftDuplicateCheckResponse | null>(null);
  const [lat, setLat] = useState<number>(city.centerLat);
  const [lon, setLon] = useState<number>(city.centerLon);
  const [locationSource, setLocationSource] = useState<LocationSource>("pin");
  const [exifBanner, setExifBanner] = useState<
    { kind: "ok" | "warn" | "info"; text: string } | null
  >(null);
  const [locating, setLocating] = useState(false);
  const [addressHint, setAddressHint] = useState("");
  const [description, setDescription] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<CreateIncidentResponse | null>(null);

  const withinBbox =
    lat >= city.bbox.south &&
    lat <= city.bbox.north &&
    lon >= city.bbox.west &&
    lon <= city.bbox.east;

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;

    setErrorMsg(null);
    const remaining = 3 - photos.length;
    const toAdd = picked.slice(0, remaining);
    if (toAdd.length === 0) {
      setErrorMsg(t("incidents.errors.too_many_photos"));
      return;
    }

    const processed = await Promise.all(toAdd.map((f) => compressImageForUpload(f)));
    const readyFiles = processed.map((p) => p.file);
    const nextEntries: AttachedPhoto[] = readyFiles.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    const isFirstPhoto = photos.length === 0;
    setPhotos((prev) => [...prev, ...nextEntries]);

    if (isFirstPhoto && readyFiles[0]) {
      try {
        const info = await inspectPhoto.mutateAsync(readyFiles[0]);
        if (info.exif_lat !== null && info.exif_lon !== null) {
          if (info.within_city_bbox) {
            setLat(info.exif_lat);
            setLon(info.exif_lon);
            setLocationSource("exif");
            setExifBanner({ kind: "ok", text: t("incidents.exifDetected") });
          } else {
            setExifBanner({ kind: "warn", text: t("incidents.exifOutsideCity") });
          }
        } else {
          setExifBanner({ kind: "info", text: t("incidents.exifMissing") });
        }
      } catch (err) {
        if (err instanceof ApiError) {
          setErrorMsg(
            t(`incidents.errors.${err.detail.code}` as never, {
              defaultValue: err.detail.message,
            }),
          );
        }
      }

      try {
        const analysis = await analyzeDraft.mutateAsync({
          photo: readyFiles[0],
          text: description,
        });
        setMlPreview(analysis);
        if (analysis.urbaneye.status === "predicted" && analysis.urbaneye.category) {
          setCategory(analysis.urbaneye.category);
        }
      } catch {
        // Non-blocking preview; submission still runs server-side analysis
      }
    }
  }

  async function handleNoteBlur() {
    if (!description.trim() && photos.length === 0) return;
    try {
      const analysis = await analyzeDraft.mutateAsync({
        photo: photos[0]?.file ?? null,
        text: description,
      });
      setMlPreview(analysis);
      if (
        analysis.urbaneye.status !== "predicted" &&
        analysis.civicsense.status === "predicted" &&
        analysis.civicsense.category
      ) {
        setCategory(analysis.civicsense.category);
      }
    } catch {
      // Non-blocking preview
    }
    if (withinBbox) {
      try {
        const dup = await checkDraftDuplicates.mutateAsync({
          category,
          lat,
          lon,
          description: description.trim() || undefined,
          address_hint: addressHint.trim() || undefined,
        });
        setDupWarning(dup.has_possible_duplicates ? dup : null);
      } catch {
        // Non-blocking duplicate warning
      }
    }
  }

  function removePhoto(idx: number) {
    setPhotos((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  }

  function handleUseMyLocation() {
    if (!navigator.geolocation) {
      setExifBanner({ kind: "warn", text: t("incidents.gpsFailed") });
      return;
    }
    setLocating(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const pLat = Number(pos.coords.latitude.toFixed(6));
        const pLon = Number(pos.coords.longitude.toFixed(6));
        if (
          pLat >= city.bbox.south &&
          pLat <= city.bbox.north &&
          pLon >= city.bbox.west &&
          pLon <= city.bbox.east
        ) {
          setLat(pLat);
          setLon(pLon);
          setLocationSource("gps");
          setExifBanner({ kind: "ok", text: `${pLat.toFixed(5)}N, ${pLon.toFixed(5)}E (GPS)` });
        } else {
          setExifBanner({ kind: "warn", text: t("incidents.gpsOutsideCity") });
        }
      },
      () => {
        setLocating(false);
        setExifBanner({ kind: "warn", text: t("incidents.gpsFailed") });
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!withinBbox) {
      setErrorMsg(t("incidents.errors.outside_city_bbox"));
      return;
    }
    if (photos.length === 0 && !description.trim()) {
      setErrorMsg(t("incidents.errors.photo_or_description_required"));
      return;
    }

    const fd = new FormData();
    fd.append("category", category);
    fd.append("lat", String(lat));
    fd.append("lon", String(lon));
    fd.append("location_source", locationSource);
    if (description.trim()) fd.append("description", description.trim());
    if (addressHint.trim()) fd.append("address_hint", addressHint.trim());
    for (const p of photos) {
      fd.append("photos", p.file);
    }

    try {
      const res = await createIncident.mutateAsync(fd);
      setConfirmed(res);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 413) {
          setErrorMsg(t("incidents.errors.image_too_large"));
        } else {
          setErrorMsg(
            t(`incidents.errors.${err.detail.code}` as never, {
              defaultValue: err.detail.message,
            }),
          );
        }
      } else {
        setErrorMsg(t("incidents.errors.generic"));
      }
    }
  }

  function resetForm() {
    for (const p of photos) URL.revokeObjectURL(p.previewUrl);
    setPhotos([]);
    setDescription("");
    setAddressHint("");
    setExifBanner(null);
    setMlPreview(null);
    setErrorMsg(null);
    setLocationSource("pin");
    setLat(city.centerLat);
    setLon(city.centerLon);
    setConfirmed(null);
  }

  return (
    <CommandShell showMapBase={false}>
      <SurfaceFade className="mx-auto max-w-4xl space-y-5 pb-10">
        {confirmed ? (
          <section
            data-testid="report-confirmation"
            className="editorial-card rounded-sm p-6 sm:p-7"
          >
            <div className="flex items-center gap-2.5 font-serif text-xl font-medium text-forest">
              <CheckCircle2 className="h-5 w-5 text-sev-ok" strokeWidth={1.6} />
              <span>{t("incidents.confirmationTitle")}</span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-sm border border-line-subtle bg-surface-base px-4 py-3 font-mono text-xs">
              <span className="text-ink-muted">{t("incidents.confirmationCode")}:</span>
              <span
                data-testid="confirmed-short-code"
                className="text-sm font-semibold text-signal"
              >
                {confirmed.incident.short_code}
              </span>
              <span className="rounded-sm border border-line-strong bg-surface-panel px-2 py-0.5 text-[11px] font-medium text-forest">
                {confirmed.incident.category}
              </span>
              <span
                data-testid="confirmed-moderation-status"
                className={`rounded-sm border px-2 py-0.5 text-[10px] ${
                  confirmed.incident.moderation_status === "approved"
                    ? "border-sev-ok/40 bg-forest-muted text-sev-ok"
                    : "border-signal/40 bg-signal-muted text-signal"
                }`}
              >
                {t(`incidents.moderationStates.${confirmed.incident.moderation_status}` as never)}
              </span>
              <span className="ml-auto tabular-nums text-ink-muted">
                {formatCityTime(confirmed.incident.created_at)}
              </span>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-ink-secondary">
              {confirmed.merged_into_existing
                ? t("incidents.confirmationMerged", {
                    count: Math.max(confirmed.incident.reporter_count - 1, 1),
                  })
                : t("incidents.confirmationSingle")}
            </p>
            {confirmed.merged_into_existing && (
              <div className="mt-2 flex flex-wrap gap-3 font-mono text-[11px] tabular-nums text-ink-muted">
                {confirmed.merge_distance_m !== null && confirmed.merge_distance_m !== undefined && (
                  <span>Distance: {confirmed.merge_distance_m.toFixed(1)} m</span>
                )}
                {confirmed.merge_similarity !== null && confirmed.merge_similarity !== undefined && (
                  <span>CLIP similarity: {(confirmed.merge_similarity * 100).toFixed(1)}%</span>
                )}
              </div>
            )}

            {confirmed.incident.photos.length > 0 && (
              <div className="mt-4 flex gap-2.5">
                {confirmed.incident.photos.map((p) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={p.id}
                    src={p.url}
                    alt={confirmed.incident.short_code}
                    className="h-24 w-28 rounded-sm border border-line-strong object-cover"
                  />
                ))}
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-2.5">
              <Link
                href={`/?incident=${confirmed.incident.id}`}
                data-testid="view-on-map-link"
                className="inline-flex h-9 items-center rounded-sm bg-forest px-4 text-xs font-semibold text-ivory transition-colors hover:bg-forest-hover"
              >
                {t("incidents.viewOnMap")}
              </Link>
              <Link
                href="/my-reports"
                data-testid="view-my-reports-link"
                className="inline-flex h-9 items-center rounded-sm border border-line-strong bg-surface-panel px-4 text-xs font-medium text-forest transition-colors hover:bg-surface-hover"
              >
                {t("incidents.viewMyReports")}
              </Link>
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex h-9 items-center rounded-sm border border-line-subtle px-3.5 text-xs text-ink-secondary transition-colors hover:border-gold hover:text-forest"
              >
                {t("incidents.fileAnother")}
              </button>
            </div>
          </section>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <EditorialPageBanner
              kicker={`${city.name} Field Intake`}
              title={t("workspace.reportPhaseTitle")}
              description={t("workspace.reportPhaseBody")}
              image="/images/indore-stonework-arch.jpg"
              tone="ivory"
            />

            {errorMsg && (
              <div
                role="alert"
                data-testid="report-error"
                className="flex items-start gap-2 rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-3 py-2.5 text-xs text-ink-primary"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical"
                  strokeWidth={1.5}
                />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Step 1: Photo upload / camera */}
            <section className="rounded-sm border border-line-subtle bg-surface-raised p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-[11px] uppercase tracking-wider text-signal">
                  {t("incidents.stepPhoto")}
                </h2>
                {inspectPhoto.isPending && (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-secondary">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
                    <span>{t("incidents.inspectingExif")}</span>
                  </span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-sm border border-line-strong bg-surface-panel px-3.5 text-xs font-medium text-ink-primary hover:bg-surface-hover">
                  <Camera className="h-4 w-4 text-signal" strokeWidth={1.5} />
                  <span>{t("incidents.uploadPhotoCta")}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    multiple
                    data-testid="report-photo-input"
                    onChange={handleFileSelect}
                    className="sr-only"
                  />
                </label>
                <span className="text-[11px] text-ink-muted">{t("incidents.uploadPhotoHint")}</span>
              </div>

              {photos.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2.5">
                  {photos.map((p, idx) => (
                    <div
                      key={p.previewUrl}
                      className="relative overflow-hidden rounded-sm border border-line-strong bg-surface-base"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={p.previewUrl}
                        alt={p.file.name}
                        className="h-20 w-24 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => removePhoto(idx)}
                        aria-label="Remove photo"
                        className="absolute right-1 top-1 rounded-sm bg-surface-base/90 p-1 text-ink-secondary hover:text-sev-critical"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {exifBanner && (
                <div
                  data-testid="exif-status-banner"
                  className={`mt-3 rounded-sm border px-3 py-2 font-mono text-[11px] ${
                    exifBanner.kind === "ok"
                      ? "border-sev-ok/40 bg-sev-ok/10 text-ink-primary"
                      : exifBanner.kind === "warn"
                        ? "border-sev-high/40 bg-sev-high/10 text-ink-primary"
                        : "border-line-subtle bg-surface-base text-ink-secondary"
                  }`}
                >
                  {exifBanner.text}
                </div>
              )}
              <div className="mt-2.5 flex items-center gap-1.5 font-mono text-[10px] text-ink-muted">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-sev-ok" strokeWidth={1.5} />
                <span>{t("incidents.privacyBlurNotice")}</span>
              </div>
            </section>

            {/* Step 2: Location pin confirmation */}
            <section className="rounded-sm border border-line-subtle bg-surface-raised p-4">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-[11px] uppercase tracking-wider text-signal">
                  {t("incidents.stepLocation")}
                </h2>
                <div className="flex items-center gap-2">
                  <span
                    data-testid="report-coords-readout"
                    className="rounded-sm border border-line-subtle bg-surface-base px-2 py-1 font-mono text-[11px] tabular-nums text-ink-secondary"
                  >
                    {lat.toFixed(5)}N, {lon.toFixed(5)}E ({locationSource.toUpperCase()})
                  </span>
                  <button
                    type="button"
                    onClick={handleUseMyLocation}
                    disabled={locating}
                    className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-line-strong bg-surface-panel px-2.5 text-[11px] text-ink-primary hover:bg-surface-hover disabled:opacity-50"
                  >
                    <Crosshair className="h-3.5 w-3.5 text-signal" strokeWidth={1.5} />
                    <span>{locating ? t("incidents.locating") : t("incidents.useMyLocation")}</span>
                  </button>
                </div>
              </div>

              <LocationPinMap
                lat={lat}
                lon={lon}
                onChange={(newLat, newLon) => {
                  setLat(newLat);
                  setLon(newLon);
                  setLocationSource("pin");
                }}
              />

              <div className="mt-2 flex items-center justify-between text-[11px] text-ink-muted">
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>{t("incidents.pinInstruction")}</span>
                </span>
                {!withinBbox && (
                  <span className="font-mono text-sev-critical">OUTSIDE INDORE BBOX</span>
                )}
              </div>
            </section>

            {/* Step 3: Category and optional note */}
            <section className="space-y-4 rounded-sm border border-line-subtle bg-surface-raised p-4">
              <h2 className="font-mono text-[11px] uppercase tracking-wider text-signal">
                {t("incidents.stepDetails")}
              </h2>

              <div>
                <div className="mb-1.5 text-xs font-medium text-ink-secondary">
                  {t("incidents.categoryLabel")}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {INCIDENT_CATEGORIES.map((cat) => {
                    const selected = category === cat.code;
                    return (
                      <button
                        key={cat.code}
                        type="button"
                        data-testid={`cat-btn-${cat.code}`}
                        onClick={() => setCategory(cat.code)}
                        className={`flex items-center gap-2.5 rounded-sm border px-3 py-2 text-left text-xs transition-colors ${
                          selected
                            ? "border-signal bg-signal-muted text-ink-primary"
                            : "border-line-subtle bg-surface-base text-ink-secondary hover:border-line-strong hover:text-ink-primary"
                        }`}
                      >
                        <span className="font-mono text-[11px] font-semibold text-signal">
                          {cat.code}
                        </span>
                        <span className="truncate">
                          {locale === "hi" ? cat.labelHi : cat.labelEn}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-ink-muted">{t("incidents.aiNotePhase2")}</p>
              </div>

              <div>
                <label
                  htmlFor="address_hint"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  {t("incidents.landmarkLabel")}
                </label>
                <input
                  id="address_hint"
                  type="text"
                  maxLength={240}
                  value={addressHint}
                  onChange={(e) => setAddressHint(e.target.value)}
                  placeholder={t("incidents.landmarkPlaceholder")}
                  className="h-9 w-full rounded-sm border border-line-subtle bg-surface-base px-3 text-xs text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="description"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  {t("incidents.noteLabel")}
                </label>
                <textarea
                  id="description"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={handleNoteBlur}
                  placeholder={t("incidents.notePlaceholder")}
                  className="w-full rounded-sm border border-line-subtle bg-surface-base px-3 py-2 text-xs text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none"
                />
              </div>

              {(mlPreview || analyzeDraft.isPending) && (
                <div
                  data-testid="ml-analysis-box"
                  className="rounded-sm border border-line-subtle bg-surface-base p-3 font-mono text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-ink-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Cpu className="h-3.5 w-3.5 text-signal" strokeWidth={1.5} />
                      <span>UrbanEye &amp; CivicSense Analysis</span>
                    </span>
                    {analyzeDraft.isPending && (
                      <span className="inline-flex items-center gap-1 text-ink-secondary">
                        <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.5} />
                        <span>Running...</span>
                      </span>
                    )}
                  </div>
                  {mlPreview && (
                    <div className="mt-2 space-y-1.5 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-ink-secondary">
                          Vision:{" "}
                          <span className="text-ink-primary">{mlPreview.urbaneye.message}</span>
                        </span>
                        <span
                          className={`rounded-sm border px-1.5 py-0.5 text-[10px] ${
                            mlPreview.urbaneye.route_to_moderator
                              ? "border-sev-high/40 bg-sev-high/10 text-signal"
                              : "border-sev-ok/40 bg-sev-ok/10 text-sev-ok"
                          }`}
                        >
                          {mlPreview.urbaneye.route_to_moderator
                            ? "Routes to moderator queue"
                            : "Auto-approved"}
                        </span>
                      </div>

                      {mlPreview.civicsense.status !== "empty_text" && (
                        <div className="flex flex-wrap items-center gap-2 text-ink-secondary">
                          <span>
                            Text script:{" "}
                            <span className="text-ink-primary">{mlPreview.civicsense.script}</span>
                          </span>
                          <span>·</span>
                          <span>{mlPreview.civicsense.message}</span>
                          {mlPreview.civicsense.matched_cues.length > 0 && (
                            <span className="text-signal">
                              Cues: {mlPreview.civicsense.matched_cues.join(", ")}
                            </span>
                          )}
                        </div>
                      )}

                      {(mlPreview.faces_blurred > 0 || mlPreview.plates_blurred > 0) && (
                        <div className="text-[10px] text-sev-ok">
                          Privacy redaction preview: {mlPreview.faces_blurred} face(s),{" "}
                          {mlPreview.plates_blurred} plate(s) blurred.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>

            {dupWarning && dupWarning.matches.length > 0 && (
              <div
                data-testid="report-duplicate-warning"
                className="rounded-sm border border-gold/65 bg-gold-muted/70 p-4 text-xs"
              >
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-forest">
                  Possible Nearby Duplicate Complaint(s) Detected
                </div>
                <p className="mt-1 text-ink-secondary">{dupWarning.note}</p>
                <ul className="mt-2.5 space-y-1.5">
                  {dupWarning.matches.map((m) => (
                    <li
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-line-subtle bg-surface-raised px-3 py-2"
                    >
                      <span className="font-mono text-[11px] font-semibold text-forest">
                        {m.short_code} ({m.category}) · {m.area}
                      </span>
                      <span className="font-mono text-[10px] text-signal">
                        {m.distance_m} m away · {(m.overall_score * 100).toFixed(0)}% match ·{" "}
                        <Link href={`/?incident=${m.id}`} className="underline">
                          Inspect
                        </Link>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3">
              {errorMsg && (
                <span className="mr-auto text-xs text-sev-critical">{errorMsg}</span>
              )}
              <button
                type="submit"
                disabled={createIncident.isPending || !withinBbox}
                data-testid="report-submit-btn"
                className="inline-flex h-10 items-center gap-2 rounded-sm bg-forest px-6 text-xs font-semibold tracking-wide text-ivory shadow-editorial transition-all duration-200 hover:bg-forest-hover disabled:opacity-50"
              >
                {createIncident.isPending && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.6} />
                )}
                <span>
                  {createIncident.isPending
                    ? t("incidents.submittingReport")
                    : t("incidents.submitReport")}
                </span>
              </button>
            </div>
          </form>
        )}
      </SurfaceFade>
    </CommandShell>
  );
}

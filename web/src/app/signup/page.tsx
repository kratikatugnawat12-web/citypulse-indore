"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthSplitShell } from "@/components/auth-split-shell";
import { ApiError, apiFetch } from "@/lib/api";

const signupSchema = z.object({
  full_name: z.string().trim().min(2, "name_too_short").max(120),
  email: z.string().email("generic"),
  phone: z
    .string()
    .optional()
    .refine(
      (val) => {
        if (!val || !val.trim()) return true;
        const cleaned = val.replace(/[\s-]/g, "");
        return /^(\+91|0)?[6-9]\d{9}$/.test(cleaned);
      },
      { message: "phone_invalid" },
    ),
  password: z
    .string()
    .min(10, "password_too_short")
    .max(128, "password_too_long")
    .refine((v) => v.trim() === v, { message: "password_whitespace" }),
});

type SignupValues = z.infer<typeof signupSchema>;

export default function SignupPage() {
  const t = useTranslations("auth");
  const locale = useLocale();
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
  });

  async function onSubmit(values: SignupValues) {
    setServerError(null);
    try {
      await apiFetch("/api/auth/signup", {
        method: "POST",
        body: {
          email: values.email,
          password: values.password,
          full_name: values.full_name,
          phone: values.phone?.trim() || null,
          locale: locale === "hi" ? "hi" : "en",
        },
        skipRefresh: true,
      });
      setSubmittedEmail(values.email);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.detail.fields) {
          for (const [field, code] of Object.entries(err.detail.fields)) {
            if (field === "email" || field === "password" || field === "full_name" || field === "phone") {
              setError(field, { message: code });
            }
          }
        } else {
          setServerError(err.detail.code);
        }
      } else {
        setServerError("generic");
      }
    }
  }

  return (
    <AuthSplitShell title={t("signupTitle")} subtitle={t("signupSubtitle")}>
      {submittedEmail ? (
        <div
          role="status"
          data-testid="signup-confirmation"
          className="rounded-sm border border-line-strong bg-surface-panel p-4"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-ink-primary">
            <CheckCircle2 className="h-4 w-4 text-sev-ok" strokeWidth={1.5} />
            <span>{t("verificationSentTitle")}</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
            {t("verificationSentBody")}
          </p>
          <p className="mt-2 font-mono text-[11px] text-ink-muted">{submittedEmail}</p>
          <div className="mt-4">
            <Link
              href="/login"
              className="text-xs font-medium text-signal hover:underline"
            >
              {t("backToLogin")}
            </Link>
          </div>
        </div>
      ) : (
        <>
          {serverError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-sm border border-sev-critical/50 bg-sev-critical/10 px-3 py-2.5 text-xs text-ink-primary"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical"
                strokeWidth={1.5}
              />
              <span>
                {t(`errors.${serverError}` as never, { defaultValue: t("errors.generic") })}
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
            <div>
              <label
                htmlFor="full_name"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                {t("fullName")}
              </label>
              <input
                id="full_name"
                type="text"
                autoComplete="name"
                {...register("full_name")}
                className="h-9 w-full rounded-sm border border-line-subtle bg-surface-raised px-3 text-sm text-ink-primary focus:border-signal focus:outline-none"
              />
              {errors.full_name && (
                <p className="mt-1 text-xs text-sev-critical">{t("errors.name_too_short")}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                {t("email")}
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                {...register("email")}
                className="h-9 w-full rounded-sm border border-line-subtle bg-surface-raised px-3 text-sm text-ink-primary focus:border-signal focus:outline-none"
              />
              {errors.email && (
                <p className="mt-1 text-xs text-sev-critical">{t("errors.generic")}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="phone"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                {t("phone")}
              </label>
              <input
                id="phone"
                type="tel"
                autoComplete="tel"
                placeholder="+919826012345"
                {...register("phone")}
                className="h-9 w-full rounded-sm border border-line-subtle bg-surface-raised px-3 font-mono text-sm text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-ink-muted">{t("phoneHint")}</p>
              {errors.phone && (
                <p className="mt-1 text-xs text-sev-critical">{t("errors.phone_invalid")}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                {t("password")}
              </label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                {...register("password")}
                className="h-9 w-full rounded-sm border border-line-subtle bg-surface-raised px-3 text-sm text-ink-primary focus:border-signal focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-ink-muted">{t("passwordHint")}</p>
              {errors.password?.message && (
                <p className="mt-1 text-xs text-sev-critical">
                  {t(`errors.${errors.password.message}` as never, {
                    defaultValue: t("errors.password_too_short"),
                  })}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="signup-submit"
              className="h-10 w-full rounded-sm bg-forest text-xs font-semibold tracking-wide text-ivory transition-all duration-200 hover:bg-forest-hover disabled:opacity-50"
            >
              {isSubmitting ? t("submitting") : t("submitSignup")}
            </button>
          </form>

          <p className="mt-6 text-xs text-ink-muted">
            {t("haveAccount")}{" "}
            <Link href="/login" className="font-medium text-ink-primary hover:text-signal">
              {t("submitLogin")}
            </Link>
          </p>
        </>
      )}
    </AuthSplitShell>
  );
}

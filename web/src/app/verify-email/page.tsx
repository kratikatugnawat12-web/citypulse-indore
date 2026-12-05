"use client";

import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AuthSplitShell } from "@/components/auth-split-shell";
import { ApiError, apiFetch } from "@/lib/api";
import { AUTH_QUERY_KEY, type SessionResponse } from "@/lib/auth";

function VerifyEmailInner() {
  const t = useTranslations("auth");
  const searchParams = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const token = searchParams.get("token");

  const [state, setState] = useState<"loading" | "verified" | "error">(
    token ? "loading" : "error",
  );
  const [errorCode, setErrorCode] = useState<string>(token ? "" : "missingToken");
  const [expiredEmail, setExpiredEmail] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const attempted = useRef(false);

  useEffect(() => {
    if (!token || attempted.current) return;
    attempted.current = true;

    apiFetch<SessionResponse>("/api/auth/verify-email", {
      method: "POST",
      body: { token },
      skipRefresh: true,
    })
      .then((data) => {
        qc.setQueryData(AUTH_QUERY_KEY, data.user);
        setState("verified");
        window.setTimeout(() => {
          router.push("/");
          router.refresh();
        }, 600);
      })
      .catch((err) => {
        setState("error");
        if (err instanceof ApiError) {
          setErrorCode(err.detail.code);
          if (err.detail.email) setExpiredEmail(err.detail.email);
        } else {
          setErrorCode("generic");
        }
      });
  }, [token, qc, router]);

  async function handleResend() {
    if (!expiredEmail) return;
    await apiFetch("/api/auth/resend-verification", {
      method: "POST",
      body: { email: expiredEmail },
      skipRefresh: true,
    });
    setResent(true);
  }

  return (
    <AuthSplitShell title={t("verifyTitle")} subtitle="">
      {state === "loading" && (
        <div className="flex items-center gap-2.5 rounded-sm border border-line-subtle bg-surface-panel p-4 text-xs text-ink-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-signal" strokeWidth={1.5} />
          <span>{t("verifyingLink")}</span>
        </div>
      )}

      {state === "verified" && (
        <div
          role="status"
          data-testid="verify-success"
          className="flex items-center gap-2.5 rounded-sm border border-sev-ok/50 bg-sev-ok/10 p-4 text-xs text-ink-primary"
        >
          <CheckCircle2 className="h-4 w-4 text-sev-ok" strokeWidth={1.5} />
          <span>{t("verifiedRedirect")}</span>
        </div>
      )}

      {state === "error" && (
        <div
          role="alert"
          data-testid="verify-error"
          className="space-y-3 rounded-sm border border-sev-critical/50 bg-sev-critical/10 p-4 text-xs text-ink-primary"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-sev-critical"
              strokeWidth={1.5}
            />
            <span>
              {errorCode === "missingToken"
                ? t("missingToken")
                : t(`errors.${errorCode}` as never, { defaultValue: t("errors.generic") })}
            </span>
          </div>

          {expiredEmail && !resent && (
            <button
              type="button"
              onClick={handleResend}
              className="rounded-sm bg-forest px-3.5 py-2 text-xs font-medium text-ivory transition-colors hover:bg-forest-hover"
            >
              {t("resendVerification")}
            </button>
          )}
          {resent && <p className="text-ink-secondary">{t("verificationResent")}</p>}

          <div>
            <Link href="/login" className="text-xs font-medium text-signal hover:underline">
              {t("backToLogin")}
            </Link>
          </div>
        </div>
      )}
    </AuthSplitShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface-base" />}>
      <VerifyEmailInner />
    </Suspense>
  );
}

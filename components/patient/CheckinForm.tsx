"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { clearVerifyToken, readVerifyToken, storeVerifyToken } from "@/lib/verify-session";
import { toast } from "sonner";
import {
  CareqCard,
  CareqButton,
  FormLabel,
  FormInput,
  FormSelect,
  FormError,
  FormWarning,
  SuccessCard,
} from "@/components/careq";
import { EnablePushAlerts } from "@/components/queue/EnablePushAlerts";
import { ConsentLegalLinks } from "@/components/legal/ConsentLegalLinks";
import { catalogApi } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { useRovingTabs } from "@/lib/hooks/useRovingTabs";

const CHECKIN_TABS = ["appointment", "walk-in"] as const;
type CheckinTab = (typeof CHECKIN_TABS)[number];

type ApptType = { id: string; name: string };
type DoctorOption = { id: string; first_name: string; last_name: string };

type AppointmentPreview = {
  fullname: string;
  appointment_date: string;
  doctor: string;
  appointment: string;
  time: string;
  reason: string;
  appnumber: string;
  id: string;
};

export function CheckinForm() {
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const urlToken = params.get("verifyToken");
  // Prefer sessionStorage; ignore verifyToken in URL after capture to reduce history leakage
  const [verifyToken, setVerifyToken] = useState<string | null>(null);

  useEffect(() => {
    if (urlToken) {
      storeVerifyToken(urlToken);
      setVerifyToken(urlToken);
      // Strip token from the address bar without reload
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("verifyToken");
        window.history.replaceState({}, "", url.pathname + url.search);
      }
    } else {
      setVerifyToken(readVerifyToken());
    }
  }, [urlToken]);

  const [apptType, setApptType] = useState("");
  const [preferredDoctorId, setPreferredDoctorId] = useState("");
  const [reason, setReason] = useState("");
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [ref, setRef] = useState("");
  const [phone, setPhone] = useState("");
  const [refLookup, setRefLookup] = useState<AppointmentPreview | null>(null);
  const [refLookupError, setRefLookupError] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successRef, setSuccessRef] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CheckinTab>("appointment");

  const setCheckinTab = useCallback((tab: CheckinTab) => {
    if (tab === "walk-in" && !verifyToken) return;
    setActiveTab(tab);
  }, [verifyToken]);

  const { getTabProps } = useRovingTabs({
    values: CHECKIN_TABS,
    value: activeTab,
    onChange: setCheckinTab,
    disabled: { "walk-in": !verifyToken },
  });

  const typesQuery = useQuery({
    queryKey: queryKeys.appointmentTypes.list(),
    queryFn: async () => {
      const d = await catalogApi.appointmentTypes();
      return (d.types ?? []) as ApptType[];
    },
    staleTime: 30_000,
  });

  const doctorsQuery = useQuery({
    queryKey: queryKeys.doctors.list(),
    queryFn: async () => {
      const d = await catalogApi.doctors();
      return (d.doctors ?? []) as DoctorOption[];
    },
    staleTime: 30_000,
  });

  const types = typesQuery.data ?? [];
  const doctors = doctorsQuery.data ?? [];

  useEffect(() => {
    if (typesQuery.isError) {
      toast.error("Unable to load visit types.");
    }
  }, [typesQuery.isError]);

  useEffect(() => {
    const mode = params.get("tab") ?? params.get("mode");
    if (mode === "appointment") setActiveTab("appointment");
    else if (mode === "walk-in" || mode === "walkin") setActiveTab("walk-in");
    else if (verifyToken) setActiveTab("walk-in");
  }, [params, verifyToken]);

  useEffect(() => {
    const onTabFocus = () => {
      if (document.visibilityState !== "visible") return;
      void queryClient.invalidateQueries({
        queryKey: queryKeys.appointmentTypes.list(),
      });
    };
    document.addEventListener("visibilitychange", onTabFocus);
    window.addEventListener("focus", onTabFocus);
    return () => {
      document.removeEventListener("visibilitychange", onTabFocus);
      window.removeEventListener("focus", onTabFocus);
    };
  }, [queryClient]);

  useEffect(() => {
    if (ref.length < 3 || phone.trim().length < 7) {
      setRefLookup(null);
      setRefLookupError("");
      return;
    }
    const t = setTimeout(async () => {
      setLookingUp(true);
      try {
        const res = await fetch("/api/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "lookup",
            appointmentID: ref.toUpperCase(),
            phone: phone.trim(),
          }),
        });
        const data = await res.json();
        if (data.success && data.appointment?.[0]) {
          setRefLookup(data.appointment[0]);
          setRefLookupError("");
        } else {
          setRefLookup(null);
          setRefLookupError("No appointment found for this reference and phone.");
        }
      } catch {
        setRefLookup(null);
        setRefLookupError("Lookup failed.");
      } finally {
        setLookingUp(false);
      }
    }, 500);
    return () => clearTimeout(t);
  }, [ref, phone]);

  async function walkInCheckin() {
    if (!verifyToken) {
      setError("Verify your identity first.");
      return;
    }
    if (!apptType || !reason.trim() || !termsAgreed) {
      setError("Complete all required fields.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "walk-in",
          verifyToken,
          appointmentType: apptType,
          additionalinfo: reason,
          termsAgreement: "on",
          preferredDoctorId: preferredDoctorId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403) {
          clearVerifyToken();
          setError("Your verification session expired. Please verify your identity again.");
          return;
        }
        setError((data as { error?: string }).error ?? "Check-in failed");
        return;
      }
      clearVerifyToken();
      setSuccessRef(
        (data as { queueNumber?: string; quenumber?: string }).queueNumber ??
          (data as { quenumber?: string }).quenumber ??
          null
      );
    } catch {
      setError("Check-in failed. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function appointmentCheckin() {
    if (!refLookup) {
      setError("Enter a valid appointment reference.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId: refLookup.appnumber,
          phone: phone.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError((data as { error?: string }).error ?? "Check-in failed");
        return;
      }
      setSuccessRef(
        (data as { queueNumber?: string; quenumber?: string }).queueNumber ??
          (data as { quenumber?: string }).quenumber ??
          null
      );
    } catch {
      setError("Check-in failed. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  const tabClass = (tab: CheckinTab) =>
    cn(
      "flex-1 min-h-[48px] py-3 px-2 text-body-sm font-medium transition-colors duration-200 border-b-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      activeTab === tab
        ? "border-primary text-primary bg-surface-container-lowest"
        : "border-transparent text-on-surface-variant hover:text-foreground bg-muted/30"
    );

  if (successRef) {
    return (
      <SuccessCard
        reference={successRef}
        message="You're in line. Track your place below or allow alerts."
        primaryCta={{
          label: "See my place in line",
          href: `/status/${encodeURIComponent(successRef)}`,
        }}
        footer={
          <div className="space-y-3 text-left">
            <p className="text-body-sm text-on-surface-variant">
              Optional: turn on queue alerts so your phone can notify you when you are called.
            </p>
            <EnablePushAlerts queueNumber={successRef} />
          </div>
        }
      />
    );
  }

  return (
    <CareqCard className="overflow-hidden max-w-lg">
      <div className="px-6 py-4 border-b border-border text-center">
        <h3 className="text-headline-sm text-foreground">I&apos;m here</h3>
        <p className="text-body-sm text-on-surface-variant mt-0.5">
          I have a booking code, or I&apos;m walking in today.
        </p>
      </div>

      <div
        className="flex border-b border-border"
        role="tablist"
        aria-label="Check-in type"
      >
        <button
          type="button"
          {...getTabProps("appointment")}
          aria-controls="panel-appointment"
          onClick={() => setCheckinTab("appointment")}
          className={tabClass("appointment")}
        >
          I have a booking
        </button>
        <button
          type="button"
          {...getTabProps("walk-in")}
          aria-controls="panel-walk-in"
          aria-describedby={!verifyToken ? "walkin-tab-hint" : undefined}
          onClick={() => setCheckinTab("walk-in")}
          className={cn(
            tabClass("walk-in"),
            !verifyToken && "text-on-surface-variant/50 cursor-not-allowed"
          )}
        >
          Walk-in today
        </button>
      </div>
      {!verifyToken && (
        <p id="walkin-tab-hint" className="sr-only">
          Walk-in check-in requires identity verification first.
        </p>
      )}

      <div className="px-6 py-5">
        {error && <FormError message={error} />}

        {activeTab === "appointment" && (
          <div
            className="space-y-4"
            role="tabpanel"
            id="panel-appointment"
            aria-labelledby="tab-appointment"
          >
            <div>
              <FormLabel htmlFor="checkin-ref" required>
                Reference
              </FormLabel>
              <FormInput
                id="checkin-ref"
                type="text"
                value={ref}
                onChange={(e) => setRef(e.target.value.toUpperCase())}
                placeholder="APT..."
                className="uppercase font-mono"
                aria-describedby="ref-lookup-status"
              />
              <div id="ref-lookup-status" aria-live="polite" className="min-h-[1.25rem]">
                {lookingUp && (
                  <p className="text-body-sm text-on-surface-variant mt-1">Looking up…</p>
                )}
                {refLookupError && !lookingUp && (
                  <p className="text-body-sm text-destructive mt-1" role="alert">
                    {refLookupError}
                  </p>
                )}
              </div>
            </div>

            <div>
              <FormLabel htmlFor="checkin-phone" required>
                Registered phone
              </FormLabel>
              <FormInput
                id="checkin-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09XX XXX XXXX"
                autoComplete="tel"
              />
            </div>

            {refLookup && (
              <div className="rounded-xl border border-outline-variant p-3 text-body-sm bg-secondary-container/30">
                <p className="font-semibold text-on-surface">{refLookup.fullname}</p>
                <p className="text-on-surface-variant">
                  {refLookup.appointment_date} · {refLookup.time}
                </p>
              </div>
            )}

            <CareqButton
              type="button"
              className="w-full cursor-pointer min-h-12"
              disabled={loading || !refLookup || phone.trim().length < 7}
              onClick={appointmentCheckin}
            >
              {loading ? "Checking in…" : "Check in"}
            </CareqButton>
          </div>
        )}

        {activeTab === "walk-in" && (
          <div
            className="space-y-4"
            role="tabpanel"
            id="panel-walk-in"
            aria-labelledby="tab-walk-in"
          >
            {!verifyToken && (
              <FormWarning>
                <Link
                  href="/patient-search?intent=checkin"
                  className="text-primary hover:underline font-medium"
                >
                  Verify with phone & date of birth
                </Link>{" "}
                or{" "}
                <Link
                  href="/registration?intent=checkin"
                  className="text-primary hover:underline font-medium"
                >
                  register once
                </Link>{" "}
                first.
              </FormWarning>
            )}

            <div>
              <FormLabel htmlFor="checkin-visit-type" required>
                Visit type
              </FormLabel>
              <FormSelect
                id="checkin-visit-type"
                value={apptType}
                onChange={(e) => setApptType(e.target.value)}
              >
                <option value="" disabled>
                  Select type
                </option>
                {types.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.name}
                  </option>
                ))}
              </FormSelect>
            </div>

            <div>
              <FormLabel htmlFor="checkin-preferred-doctor">
                Preferred doctor{" "}
                <span className="text-on-surface-variant font-normal">(optional)</span>
              </FormLabel>
              <FormSelect
                id="checkin-preferred-doctor"
                value={preferredDoctorId}
                onChange={(e) => setPreferredDoctorId(e.target.value)}
              >
                <option value="">First available (desk will assign)</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    Dr. {d.first_name} {d.last_name}
                  </option>
                ))}
              </FormSelect>
              <p className="text-body-sm text-on-surface-variant mt-1">
                Staff still choose the room when they call you.
              </p>
            </div>

            <div>
              <FormLabel htmlFor="checkin-reason" required>
                Reason for visit
              </FormLabel>
              <textarea
                id="checkin-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Brief reason"
                rows={3}
                className="flex w-full rounded-lg border border-input bg-background px-3 py-2 text-body-sm resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-h-[88px]"
              />
            </div>

            <label className="flex items-start gap-2 text-body-sm cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={termsAgreed}
                onChange={(e) => setTermsAgreed(e.target.checked)}
                className="mt-1 rounded"
              />
              <span>
                I agree to the{" "}
                <Link
                  href="/terms"
                  className="text-primary underline underline-offset-2"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Terms of Use
                </Link>
                . <ConsentLegalLinks className="text-body-sm text-on-surface-variant" />
              </span>
            </label>

            <CareqButton
              type="button"
              className="w-full cursor-pointer min-h-12"
              disabled={loading || !verifyToken || !apptType}
              onClick={walkInCheckin}
            >
              {loading ? "Checking in…" : "Join the line"}
            </CareqButton>
          </div>
        )}
      </div>
    </CareqCard>
  );
}

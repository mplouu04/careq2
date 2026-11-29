"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  CareqButton,
  FormLabel,
  FormInput,
  FormSelect,
  FormError,
  FormHelperText,
} from "@/components/careq";

type PatientHit = {
  id: string;
  name: string;
  dateOfBirth: string;
  phone: string | null;
};

type Service = { id: string; code: string; name: string };

export function ReceptionArrival() {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PatientHit[]>([]);
  const [patientId, setPatientId] = useState("");
  const [patientLabel, setPatientLabel] = useState("");
  const [mode, setMode] = useState<"appointment" | "walkin">("walkin");
  const [appointmentId, setAppointmentId] = useState("");
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<string | null>(null);

  async function search() {
    setError(null);
    const res = await fetch(`/api/staff/patients/search?q=${encodeURIComponent(q)}`);
    if (!res.ok) {
      setError("Search failed.");
      return;
    }
    const body = (await res.json()) as { patients: PatientHit[] };
    setHits(body.patients ?? []);
    if (!services.length) {
      const svc = await fetch("/api/appointments/availability?services=1");
      if (svc.ok) {
        const s = (await svc.json()) as { services: Service[] };
        setServices(s.services ?? []);
        if (s.services?.[0]) setServiceId(s.services[0].id);
      }
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setTicket(null);
    try {
      const res = await fetch("/api/visits/arrival", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          patientId,
          appointmentId: mode === "appointment" ? appointmentId || null : null,
          serviceId: mode === "walkin" ? serviceId : null,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        ticketCode?: string;
      } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to confirm arrival.");
        return;
      }
      setTicket(body?.ticketCode ?? "issued");
    } catch {
      setError("Unable to connect.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <FormLabel htmlFor="patientSearch">Find patient</FormLabel>
        <div className="flex gap-2">
          <FormInput
            id="patientSearch"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name or phone"
            className="flex-1"
          />
          <CareqButton type="button" onClick={() => void search()} className="min-h-[44px]">
            Search
          </CareqButton>
        </div>
        {hits.length > 0 && (
          <ul className="divide-y divide-outline-variant rounded-xl border border-outline-variant">
            {hits.map((h) => (
              <li key={h.id}>
                <button
                  type="button"
                  className="w-full px-4 py-3 text-left hover:bg-surface-container-low min-h-[44px]"
                  onClick={() => {
                    setPatientId(h.id);
                    setPatientLabel(`${h.name} · ${h.dateOfBirth}`);
                    setHits([]);
                  }}
                >
                  <span className="font-medium text-on-surface">{h.name}</span>
                  <span className="block text-body-sm text-on-surface-variant">
                    {h.dateOfBirth}
                    {h.phone ? ` · ${h.phone}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {patientLabel && (
          <FormHelperText>Selected: {patientLabel}</FormHelperText>
        )}
      </div>

      <form onSubmit={confirm} className="space-y-4" method="post">
        {error && <FormError message={error} />}
        {ticket && <FormHelperText>Ticket {ticket} issued.</FormHelperText>}
        <div>
          <FormLabel htmlFor="arrivalMode">Arrival type</FormLabel>
          <FormSelect
            id="arrivalMode"
            value={mode}
            onChange={(e) => setMode(e.target.value as "appointment" | "walkin")}
          >
            <option value="walkin">Walk-in</option>
            <option value="appointment">Booked appointment</option>
          </FormSelect>
        </div>
        {mode === "appointment" ? (
          <div>
            <FormLabel htmlFor="appointmentId">Appointment ID</FormLabel>
            <FormInput
              id="appointmentId"
              value={appointmentId}
              onChange={(e) => setAppointmentId(e.target.value)}
              required
            />
          </div>
        ) : (
          <div>
            <FormLabel htmlFor="service">Service</FormLabel>
            <FormSelect
              id="service"
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              required
            >
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </FormSelect>
          </div>
        )}
        <CareqButton
          type="submit"
          disabled={loading || !patientId}
          className="w-full min-h-[44px]"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Confirm arrival and issue ticket
        </CareqButton>
      </form>
    </div>
  );
}

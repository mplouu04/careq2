"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { CareqButton, FormLabel, FormInput, FormSelect, FormError, FormHelperText } from "@/components/careq";

type Service = { id: string; code: string; name: string };
type Slot = { id: string; startsAt: string; remaining: number };

/** Minimal receptionist booking for patients without email/smartphone. */
export function StaffAssistedBooking() {
  const [patientId, setPatientId] = useState("");
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [dates, setDates] = useState<string[]>([]);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotId, setSlotId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/appointments/availability?services=1")
      .then((r) => r.json())
      .then((body: { services: Service[] }) => {
        setServices(body.services ?? []);
        if (body.services?.[0]) setServiceId(body.services[0].id);
      });
  }, []);

  useEffect(() => {
    if (!serviceId) return;
    const code = services.find((s) => s.id === serviceId)?.code;
    void fetch(`/api/appointments/availability?serviceCode=${encodeURIComponent(code ?? "")}`)
      .then((r) => r.json())
      .then((body: { dates: Array<{ date: string }> }) => {
        setDates((body.dates ?? []).map((d) => d.date));
      });
  }, [serviceId, services]);

  useEffect(() => {
    if (!date || !serviceId) return;
    const code = services.find((s) => s.id === serviceId)?.code;
    void fetch(
      `/api/appointments/availability?date=${encodeURIComponent(date)}&serviceCode=${encodeURIComponent(code ?? "")}`
    )
      .then((r) => r.json())
      .then((body: { slots: Slot[] }) => {
        setSlots(body.slots ?? []);
        setSlotId("");
      });
  }, [date, serviceId, services]);

  async function book(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "book",
          patientId,
          slotId,
          serviceId,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        appointmentId?: string;
      } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to book.");
        return;
      }
      setInfo(`Booked ${body?.appointmentId}`);
    } catch {
      setError("Unable to connect.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={book} className="space-y-4" method="post">
      {error && <FormError message={error} />}
      {info && !error && <FormHelperText>{info}</FormHelperText>}
      <div>
        <FormLabel htmlFor="patientId" required>
          Patient ID
        </FormLabel>
        <FormInput
          id="patientId"
          value={patientId}
          onChange={(e) => setPatientId(e.target.value)}
          required
          placeholder="UUID from registration"
        />
        <FormHelperText>Works for walk-in patients without email.</FormHelperText>
      </div>
      <div>
        <FormLabel htmlFor="staffService">Service</FormLabel>
        <FormSelect
          id="staffService"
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
      <div>
        <FormLabel htmlFor="staffDate">Date</FormLabel>
        <FormSelect id="staffDate" value={date} onChange={(e) => setDate(e.target.value)} required>
          <option value="">Choose a date</option>
          {dates.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </FormSelect>
      </div>
      <div>
        <FormLabel htmlFor="staffSlot">Time</FormLabel>
        <FormSelect
          id="staffSlot"
          value={slotId}
          onChange={(e) => setSlotId(e.target.value)}
          required
        >
          <option value="">Choose a time</option>
          {slots.map((s) => (
            <option key={s.id} value={s.id}>
              {new Date(s.startsAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </option>
          ))}
        </FormSelect>
      </div>
      <CareqButton type="submit" disabled={loading || !slotId} className="w-full min-h-[44px]">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Book for patient
      </CareqButton>
    </form>
  );
}

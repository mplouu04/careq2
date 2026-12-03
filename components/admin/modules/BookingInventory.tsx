"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { CareqButton, FormError, FormInput, FormLabel, LoadingState } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";

type InventoryList = "windows" | "leave" | "slots";
type InventoryPages = Record<InventoryList, number>;
const firstPages: InventoryPages = { windows: 1, leave: 1, slots: 1 };
const emptyScheduleFilter = { doctorId: "", scheduleDate: "" };

type ScheduleData = {
  timezone: string;
  doctors: { id: string; first_name: string; last_name: string }[];
  scheduleDoctors: { id: string; first_name: string; last_name: string }[];
  services: { id: string; name: string; default_duration_minutes: number }[];
  availability: { id: string; doctorName: string; startsAt: string; endsAt: string;
    serviceName: string | null; roomName: string | null; capacity: number | null }[];
  hasMore: Record<InventoryList, boolean>;
  leave: { id: string; starts_at: string; ends_at: string; staff_profiles: { first_name: string; last_name: string } }[];
  slots: {
    id: string; slot_starts_at: string; slot_ends_at: string; capacity_total: number;
    capacity_reserved: number; clinic_services: { name: string };
  }[];
};

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const selectClass = "min-h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-body-sm";
const formClass = "grid min-w-0 gap-3 sm:grid-cols-2";

function Field({ name, label, type }: { name: string; label: string; type: string }) {
  return (
    <label className="grid min-w-0 gap-1 text-body-sm">
      {label}
      <FormInput name={name} type={type} required min={type === "number" ? 1 : undefined} className="min-w-0" />
    </label>
  );
}

export function BookingInventory({ mode }: { mode: "doctors" | "capacity" }) {
  const [data, setData] = useState<ScheduleData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ action: string; id: string; label: string } | null>(null);
  const [serviceId, setServiceId] = useState("");
  const [pages, setPages] = useState(firstPages);
  const [scheduleFilter, setScheduleFilter] = useState(emptyScheduleFilter);
  const removalTrigger = useRef<HTMLButtonElement | null>(null);
  const keepEntry = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (requested = firstPages, filter = emptyScheduleFilter) => {
    const query = new URLSearchParams({
      windows: String(requested.windows), leave: String(requested.leave), slots: String(requested.slots),
    });
    if (filter.doctorId) query.set("doctorId", filter.doctorId);
    if (filter.scheduleDate) query.set("scheduleDate", filter.scheduleDate);
    const response = await fetch(`/api/admin/schedules?${query}`);
    if (!response.ok) throw new Error("Unable to load scheduling configuration.");
    setData(await response.json());
    setPages(requested);
    setScheduleFilter(filter);
  }, []);

  useEffect(() => { void load().catch(() => setError("Unable to load scheduling configuration.")); }, [load]);

  async function save(change: Record<string, unknown>) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/schedules", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
      });
      if (!response.ok) {
        const failure: { error?: string } = await response.json().catch(() => ({}));
        throw new Error(failure.error ?? "Unable to save changes.");
      }
      setConfirm(null);
      setNotice("Changes saved.");
      const nextPages = { ...pages };
      if (change.action === "availability_remove" && data?.availability.length === 1) nextPages.windows = Math.max(1, pages.windows - 1);
      if (change.action === "leave_remove" && data?.leave.length === 1) nextPages.leave = Math.max(1, pages.leave - 1);
      if (change.action === "slot_remove" && data?.slots.length === 1) nextPages.slots = Math.max(1, pages.slots - 1);
      await load(nextPages, scheduleFilter).catch(() => setError("Changes were saved, but the inventory could not be refreshed."));
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save changes.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function turnPage(list: InventoryList, direction: number) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await load({ ...pages, [list]: pages[list] + direction }, scheduleFilter);
    } catch {
      setError("Unable to load the requested page.");
    } finally {
      setBusy(false);
    }
  }

  async function filterSchedules(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await load({ ...pages, windows: 1 }, {
        doctorId: String(fields.get("doctorId") ?? ""),
        scheduleDate: String(fields.get("scheduleDate") ?? ""),
      });
    } catch {
      setError("Unable to filter doctor schedules.");
    } finally {
      setBusy(false);
    }
  }

  function pageControls(list: InventoryList, label: string) {
    if (!data || (pages[list] === 1 && !data.hasMore[list])) return null;
    return (
      <nav aria-label={label} className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={busy || pages[list] === 1} onClick={() => void turnPage(list, -1)}>Previous</Button>
        <span aria-live="polite">Page {pages[list]}</span>
        <Button variant="outline" disabled={busy || !data.hasMore[list]} onClick={() => void turnPage(list, 1)}>Next</Button>
      </nav>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>, action: string, id?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const change = { ...Object.fromEntries(fields), action, ...(id ? { id } : {}),
      ...(fields.has("capacity") ? { capacity: Number(fields.get("capacity")) } : {}),
      ...(action === "availability_add" ? { weekdays: fields.getAll("weekdays").map(Number) } : {}) };
    if (await save(change) && !id) {
      form.reset();
      if (action === "slot_add") setServiceId("");
    }
  }

  const title = mode === "doctors" ? "Doctor schedules and leave" : "Appointment capacity";
  const format = (value: string) => new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium", timeStyle: "short", timeZone: data?.timezone,
  }).format(new Date(value));
  const dateFormat = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: data?.timezone });
  const timeFormat = new Intl.DateTimeFormat("en-PH", { timeStyle: "short", timeZone: data?.timezone });
  const doctorSelect = data && (
    <label className="grid gap-1 text-body-sm">
      Doctor
      <select name="doctorId" className={selectClass} required defaultValue="">
        <option value="">Choose a doctor</option>
        {data.doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.first_name} {doctor.last_name}</option>)}
      </select>
    </label>
  );

  return (
    <section className="min-w-0 max-w-3xl space-y-4" aria-label={title}>
      <h2 className="text-title-md">{title}</h2>
      {error && <FormError message={error} />}
      {notice && <p role="status" className="text-success">{notice}</p>}
      {!data && !error && <LoadingState label="Loading configuration…" />}
      {!data && error && <Button type="button" onClick={() => {
        setError("");
        void load().catch(() => setError("Unable to load scheduling configuration."));
      }}>Retry</Button>}
      {data && <p className="text-body-sm text-muted-foreground">Time zone {data.timezone}</p>}
      <Dialog open={Boolean(confirm)} onOpenChange={(open) => { if (!open && !busy) setConfirm(null); }}>
        {confirm && <DialogContent initialFocus={keepEntry} finalFocus={removalTrigger} showCloseButton={false}>
          <DialogTitle>Confirm removal</DialogTitle>
          <DialogDescription>{confirm.label}</DialogDescription>
          {error && <FormError message={error} />}
          <DialogFooter>
            <Button ref={keepEntry} type="button" disabled={busy} variant="outline" onClick={() => setConfirm(null)}>Keep entry</Button>
            <Button type="button" disabled={busy} onClick={() => void save(confirm)}>Confirm removal</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
      {data && mode === "doctors" && (
        <>
          <details className="space-y-3 border-b border-border pb-3">
            <summary className="cursor-pointer py-2 font-medium">Add working hours</summary>
            <p className="text-body-sm text-muted-foreground">An overlap for this doctor blocks the whole submission.</p>
            <form onSubmit={(event) => void submit(event, "availability_add")} className={formClass}>
              {doctorSelect}
              <Field name="from" label="First date" type="date" />
              <Field name="through" label="Last date" type="date" />
              <Field name="opens" label="Starts" type="time" />
              <Field name="closes" label="Ends" type="time" />
              <fieldset className="flex flex-wrap gap-2 sm:col-span-2">
                <legend className="text-body-sm">Working days in this date range</legend>
                {days.map((day, index) => (
                  <label key={day} className="flex min-h-11 items-center gap-2 px-1 text-body-sm">
                    <input name="weekdays" type="checkbox" value={index} />{day}
                  </label>
                ))}
              </fieldset>
              <div><CareqButton type="submit" disabled={busy}>{busy ? "Saving…" : "Add working hours"}</CareqButton></div>
            </form>
          </details>
          <details className="space-y-3 border-b border-border pb-3">
            <summary className="cursor-pointer py-2 font-medium">Add leave</summary>
            <form onSubmit={(event) => void submit(event, "leave_add")} className={formClass}>
              {doctorSelect}
              <Field name="starts" label="Leave starts" type="datetime-local" />
              <Field name="ends" label="Leave ends" type="datetime-local" />
              <div className="self-end"><CareqButton type="submit" disabled={busy}>{busy ? "Saving…" : "Add leave"}</CareqButton></div>
            </form>
          </details>
          <h3 className="font-medium">Upcoming leave</h3>
          {!data.leave.length && <p className="text-body-sm text-muted-foreground">No upcoming leave.</p>}
          <ul className="divide-y divide-border">
            {data.leave.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-body-sm">
                <span>{item.staff_profiles.first_name} {item.staff_profiles.last_name}, {format(item.starts_at)} to {format(item.ends_at)}</span>
                {Date.parse(item.starts_at) > Date.now() && <Button variant="outline" type="button" disabled={busy} onClick={(event) => { removalTrigger.current = event.currentTarget; setConfirm({
                  action: "leave_remove", id: item.id, label: "Remove this future leave entry?",
                }); }}>Remove leave</Button>}
              </li>
            ))}
          </ul>
          {pageControls("leave", "Leave pages")}
          <h3 id="doctor-schedules-title" className="font-medium">Doctor schedules</h3>
          <form aria-label="Filter doctor schedules" onSubmit={(event) => void filterSchedules(event)} className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-body-sm">
              Filter by doctor
              <select name="doctorId" className={selectClass} defaultValue={scheduleFilter.doctorId} disabled={busy}>
                <option value="">All doctors</option>
                {data.scheduleDoctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.first_name} {doctor.last_name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-body-sm">
              Filter by date
              <FormInput name="scheduleDate" type="date" defaultValue={scheduleFilter.scheduleDate} disabled={busy} />
            </label>
            <Button variant="outline" type="submit" disabled={busy}>Apply filters</Button>
          </form>
          {!data.availability.length ? <p className="text-body-sm text-muted-foreground">No future schedules match these filters.</p> : (
            <div className="overflow-x-auto" role="region" aria-labelledby="doctor-schedules-title" tabIndex={0}>
              <table className="w-full min-w-[34rem] text-left text-body-sm" aria-labelledby="doctor-schedules-title">
                <thead className="border-b border-border">
                  <tr>{["Doctor", "Date", "Time", "Details", "Action"].map((heading) => <th key={heading} scope="col" className="p-2 font-medium">{heading}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.availability.map((item) => {
                    const start = new Date(item.startsAt);
                    const end = new Date(item.endsAt);
                    const startDate = dateFormat.format(start);
                    const endDate = dateFormat.format(end);
                    return <tr key={item.id}>
                      <th scope="row" className="p-2 font-medium">{item.doctorName}</th>
                      <td className="p-2">{startDate === endDate ? startDate : `${startDate} to ${endDate}`}</td>
                      <td className="p-2 tabular-nums">{timeFormat.format(start)} to {timeFormat.format(end)}</td>
                      <td className="p-2">{[item.serviceName, item.roomName, item.capacity === null ? null : `Capacity ${item.capacity}`].filter(Boolean).join(", ") || "All services"}</td>
                      <td className="p-2"><Button variant="outline" type="button" disabled={busy} onClick={(event) => {
                        removalTrigger.current = event.currentTarget;
                        setConfirm({ action: "availability_remove", id: item.id, label: "Remove this working window? Existing bookings may block the change." });
                      }}>Remove window</Button></td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          )}
          {pageControls("windows", "Working window pages")}
        </>
      )}
      {data && mode === "capacity" && (
        <>
          <p className="text-body-sm text-muted-foreground">New slots use the selected service’s current duration. Existing slots keep their original times.</p>
          <form onSubmit={(event) => void submit(event, "slot_add")} className={formClass}>
            <label className="grid gap-1 text-body-sm">
              Service
              <select name="serviceId" className={selectClass} value={serviceId} onChange={(event) => setServiceId(event.target.value)} required>
                <option value="">Choose a service</option>
                {data.services.map((service) => <option key={service.id} value={service.id}>{service.name} ({service.default_duration_minutes} min)</option>)}
              </select>
            </label>
            <Field name="starts" label="Slot starts" type="datetime-local" />
            <Field name="capacity" label="Total appointment capacity" type="number" />
            <div className="self-end"><CareqButton type="submit" disabled={busy}>{busy ? "Saving…" : "Add slot"}</CareqButton></div>
          </form>
          <h3 className="font-medium">Upcoming slots</h3>
          {!data.slots.length && <p className="text-body-sm text-muted-foreground">No upcoming slots.</p>}
          <ul className="divide-y divide-border">
            {data.slots.map((slot) => (
              <li key={slot.id} className="space-y-2 py-3 text-body-sm">
                <p className="font-medium">{slot.clinic_services.name}</p>
                <p>{format(slot.slot_starts_at)} to {format(slot.slot_ends_at)}. {slot.capacity_reserved} reserved.</p>
                <form onSubmit={(event) => void submit(event, "slot_capacity", slot.id)} className="flex flex-wrap items-end gap-2">
                  <div>
                    <FormLabel htmlFor={`slot-${slot.id}`}>Total capacity</FormLabel>
                    <FormInput id={`slot-${slot.id}`} name="capacity" type="number" className="w-28" required
                      min={Math.max(1, slot.capacity_reserved)} defaultValue={slot.capacity_total} />
                  </div>
                  <Button variant="outline" type="submit" disabled={busy}>Save capacity</Button>
                  <Button variant="outline" type="button" disabled={busy || slot.capacity_reserved > 0}
                    onClick={(event) => { removalTrigger.current = event.currentTarget; setConfirm({ action: "slot_remove", id: slot.id, label: "Remove this future slot?" }); }}>Remove slot</Button>
                </form>
              </li>
            ))}
          </ul>
          {pageControls("slots", "Capacity slot pages")}
        </>
      )}
    </section>
  );
}

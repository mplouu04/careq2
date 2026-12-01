"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  PageHeader,
  LoadingState,
  FormError,
  FormLabel,
  FormInput,
  CareqButton,
} from "@/components/careq";
import { Button } from "@/components/ui/button";

type StaffRow = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
  is_active: boolean;
};

export function StaffModule() {
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/staff");
    const body = (await res.json()) as { staff?: StaffRow[]; error?: string };
    if (!res.ok) throw new Error(body.error ?? "Unable to load staff");
    setRows(body.staff ?? []);
  }

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load staff"));
  }, []);

  async function createStaff(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData(e.currentTarget);
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          firstName: String(fd.get("firstName") ?? ""),
          lastName: String(fd.get("lastName") ?? ""),
          email: String(fd.get("email") ?? ""),
          password: String(fd.get("password") ?? ""),
          role: String(fd.get("role") ?? ""),
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Create failed");
      toast.success("Staff account created");
      e.currentTarget.reset();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_active", id }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Update failed");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Staff"
        subtitle="Create and activate clinic staff accounts. Administrators do not perform reception desk work."
      />
      {error && <FormError message={error} />}
      {!rows && !error && <LoadingState label="Loading staff…" />}

      {rows && (
        <div className="-mx-4 overflow-x-auto md:mx-0" role="region" aria-label="Staff table" tabIndex={0}>
          <table className="w-full border-collapse text-left text-body-sm">
            <thead>
              <tr className="border-b border-border text-label-sm text-muted-foreground">
                <th scope="col" className="px-4 py-2 font-semibold">Name</th>
                <th scope="col" className="px-4 py-2 font-semibold">Email</th>
                <th scope="col" className="px-4 py-2 font-semibold">Role</th>
                <th scope="col" className="px-4 py-2 font-semibold">Status</th>
                <th scope="col" className="px-4 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-border">
                  <td className="px-4 py-3 font-medium text-foreground">
                    {s.first_name} {s.last_name}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{s.email}</td>
                  <td className="px-4 py-3 capitalize">{s.role}</td>
                  <td className="px-4 py-3">{s.is_active ? "Active" : "Inactive"}</td>
                  <td className="px-4 py-3">
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void toggle(s.id)}>
                      {s.is_active ? "Deactivate" : "Activate"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form onSubmit={createStaff} className="grid max-w-xl gap-4 sm:grid-cols-2">
        <h2 className="sm:col-span-2 text-title-md text-foreground">Add staff</h2>
        <div>
          <FormLabel htmlFor="firstName">First name</FormLabel>
          <FormInput id="firstName" name="firstName" required />
        </div>
        <div>
          <FormLabel htmlFor="lastName">Last name</FormLabel>
          <FormInput id="lastName" name="lastName" required />
        </div>
        <div>
          <FormLabel htmlFor="email">Email</FormLabel>
          <FormInput id="email" name="email" type="email" required />
        </div>
        <div>
          <FormLabel htmlFor="password">Password</FormLabel>
          <FormInput id="password" name="password" type="password" minLength={8} required />
        </div>
        <div>
          <FormLabel htmlFor="role">Role</FormLabel>
          <select
            id="role"
            name="role"
            required
            className="flex h-12 w-full rounded-md border border-input bg-card px-3 text-body-sm"
            defaultValue="receptionist"
          >
            <option value="receptionist">Receptionist</option>
            <option value="nurse">Nurse</option>
            <option value="doctor">Doctor</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div className="flex items-end">
          <CareqButton type="submit" disabled={busy} className="w-full">
            Create account
          </CareqButton>
        </div>
      </form>
    </div>
  );
}

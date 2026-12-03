import Link from "next/link";
import { getClinicSnapshot } from "@/lib/clinic-snapshot";
import { ClinicRefresh } from "@/components/patient/ClinicRefresh";
import { WaitingRoomDisplay } from "@/components/queue/WaitingRoomDisplay";
import { DisplayPairingCode } from "@/components/queue/DisplayPairingCode";
import { canReadDisplay } from "@/lib/visits/display-access";
import { getStaffSession } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { redeemDisplayCode, revokeDisplay } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default async function QueueDisplayPage({ searchParams }: { searchParams: Promise<{ setup?: string; pairing?: string; error?: string }> }) {
  const query = await searchParams;
  const admin = (await getStaffSession())?.staff.role === "admin";
  if (admin && query.setup === "1") {
    const { data, error } = await createServiceClient().from("display_screen_sessions")
      .select("id,paired_at,expires_at").is("revoked_at", null)
      .gt("expires_at", new Date().toISOString()).order("expires_at", { ascending: false }).limit(100);
    return (
      <main className="mx-auto max-w-xl space-y-4 p-6">
        <h1 className="text-headline-md">Manage waiting-room screens</h1>
        <p>Generate a single-use code and enter it on the waiting-room device.</p>
        <DisplayPairingCode />
        {query.error && <p role="alert">Unable to revoke the screen.</p>}
        {error && <p role="alert">Unable to load screens.</p>}
        <ul className="divide-y divide-border">
          {data?.map((screen) => (
            <li key={screen.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{screen.paired_at ? "Paired screen" : "Unused code"} ({screen.id.slice(0, 8)})</span>
              <form action={revokeDisplay}>
                <input type="hidden" name="id" value={screen.id} />
                <Button variant="outline" type="submit">Revoke</Button>
              </form>
            </li>
          ))}
        </ul>
        <Link className="text-primary underline" href="/queue">Preview waiting-room display</Link>
      </main>
    );
  }
  if (!await canReadDisplay()) {
    return (
      <main className="mx-auto max-w-xl space-y-4 p-6">
        <h1 className="text-headline-md">Pair this waiting-room screen</h1>
        {query.pairing && <p role="alert">The pairing code is invalid or expired.</p>}
        <form action={redeemDisplayCode} className="space-y-3">
          <label htmlFor="display-code">Pairing code</label>
          <Input id="display-code" name="code" required maxLength={50} autoComplete="off" />
          <Button type="submit">Pair screen</Button>
        </form>
      </main>
    );
  }
  const { clinic, revision } = await getClinicSnapshot(true);
  return <>
    <ClinicRefresh revision={revision} brandOnly />
    <WaitingRoomDisplay clinicName={clinic.name} logoPath={clinic.logoPath} />
  </>;
}

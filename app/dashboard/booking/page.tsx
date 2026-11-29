import { CareqCard } from "@/components/careq";
import { StaffAssistedBooking } from "@/components/staff/StaffAssistedBooking";

export default function StaffBookingPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-headline-lg font-bold text-on-surface">Assisted booking</h1>
        <p className="text-body-md text-on-surface-variant mt-2">
          Book clinic capacity for a registered patient. Email and smartphone are not required.
        </p>
      </div>
      <CareqCard className="p-6 md:p-8 max-w-lg border-t-4 border-t-primary">
        <StaffAssistedBooking />
      </CareqCard>
    </div>
  );
}

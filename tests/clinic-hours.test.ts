import { describe, expect, it } from "vitest";
import { isWithinClinicHours, summarizeClinicHours } from "@/lib/clinic-hours";

const monday = { weekday: 1, opens_local: "08:30:00", closes_local: "17:15:00", is_closed: false };
const hours = [
  ...[1, 2, 4, 5].map((weekday) => ({ ...monday, weekday })),
  { ...monday, weekday: 3, opens_local: "09:00", closes_local: "12:00" },
  { ...monday, weekday: 0, is_closed: true },
];

describe("published clinic hours", () => {
  it("uses Manila dates and includes opening time but excludes closing time", () => {
    expect(summarizeClinicHours(hours, new Date("2026-12-07T00:29:59Z")).status).toBe("Closed");
    expect(summarizeClinicHours(hours, new Date("2026-12-07T00:30:00Z")).status).toBe("Open now");
    expect(summarizeClinicHours(hours, new Date("2026-12-07T09:14:59Z")).status).toBe("Open now");
    expect(summarizeClinicHours(hours, new Date("2026-12-07T09:15:00Z")).status).toBe("Closed");
    expect(summarizeClinicHours(hours, new Date("2026-12-06T16:30:00Z")).status).toBe("Closed");
  });

  it("groups matching hours and identifies closed and unpublished days separately", () => {
    expect(summarizeClinicHours(hours, new Date("2026-12-06T03:00:00Z"))).toEqual({
      status: "Closed",
      groups: [
        { days: "Monday to Tuesday, Thursday to Friday", hours: "8:30 AM to 5:15 PM" },
        { days: "Wednesday", hours: "9:00 AM to 12:00 PM" },
        { days: "Saturday", hours: "Hours not published" },
        { days: "Sunday", hours: "Closed" },
      ],
    });
  });

  it("uses no default hours for an unpublished schedule or booking day", () => {
    expect(summarizeClinicHours([])).toEqual({ status: "Hours unavailable", groups: [] });
    expect(summarizeClinicHours(hours, new Date("2026-12-05T03:00:00Z")).status).toBe("Hours unavailable");
    expect(isWithinClinicHours("09:00", undefined)).toBe(false);
    expect(isWithinClinicHours("09:00", { ...monday, is_closed: true })).toBe(false);
  });
});

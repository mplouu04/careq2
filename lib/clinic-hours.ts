import { createServiceClient } from "@/lib/supabase/service";

export const CLINIC_TIMEZONE = "Asia/Manila";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEK = [1, 2, 3, 4, 5, 6, 0];

type OperatingHours = {
  weekday: number;
  opens_local: string;
  closes_local: string;
  is_closed: boolean;
};

export async function getClinicOperatingHours(): Promise<OperatingHours[]> {
  const { data, error } = await createServiceClient().from("clinic_operating_hours")
    .select("weekday, opens_local, closes_local, is_closed");
  if (error) throw error;
  return data;
}

export function clinicLocalParts(instant: Date, timeZone = CLINIC_TIMEZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: DAYS.indexOf(get("weekday")),
    time: `${get("hour")}:${get("minute")}:${get("second")}`,
  };
}

function clockSeconds(time: string) {
  const [hour, minute, second = 0] = time.split(":").map(Number);
  return hour * 3600 + minute * 60 + second;
}

export function isWithinClinicHours(time: string, hours: OperatingHours | undefined) {
  if (!hours || hours.is_closed) return false;
  const clock = clockSeconds(time);
  return clock >= clockSeconds(hours.opens_local) && clock < clockSeconds(hours.closes_local);
}

function formatTime(time: string) {
  const [hour, minute, second = "00"] = time.split(":");
  const h = Number(hour);
  return `${h % 12 || 12}:${minute}${Number(second) ? `:${second}` : ""} ${h % 24 < 12 ? "AM" : "PM"}`;
}

function formatDays(days: number[]) {
  const ranges: string[] = [];
  for (let first = 0; first < days.length;) {
    let last = first;
    while (last + 1 < days.length && WEEK.indexOf(days[last + 1]) === WEEK.indexOf(days[last]) + 1) last++;
    ranges.push(first === last ? DAYS[days[first]] : `${DAYS[days[first]]} to ${DAYS[days[last]]}`);
    first = last + 1;
  }
  return ranges.join(", ");
}

export function summarizeClinicHours(hours: OperatingHours[], now = new Date()) {
  const byDay = new Map(hours.map((day) => [day.weekday, day]));
  const local = clinicLocalParts(now);
  const today = byDay.get(local.weekday);
  const groups = new Map<string, number[]>();
  if (hours.length) {
    for (const day of WEEK) {
      const row = byDay.get(day);
      const label = !row ? "Hours not published" : row.is_closed
        ? "Closed"
        : `${formatTime(row.opens_local)} to ${formatTime(row.closes_local)}`;
      const days = groups.get(label);
      if (days) days.push(day);
      else groups.set(label, [day]);
    }
  }
  return {
    status: !today ? "Hours unavailable" : isWithinClinicHours(local.time, today) ? "Open now" : "Closed",
    groups: Array.from(groups, ([hours, days]) => ({ hours, days: formatDays(days) })),
  };
}

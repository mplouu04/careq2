"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

type Task = {
  href: string;
  title: string;
  detail: string;
  priority: number;
};

const BASE: Task[] = [
  {
    href: "/patient/book",
    title: "Book a visit",
    detail: "See open times. Verify your email only when you are ready to reserve.",
    priority: 10,
  },
  {
    href: "/patient/here",
    title: "I'm here",
    detail: "Tell reception you have arrived. Staff confirm before a ticket is issued.",
    priority: 20,
  },
  {
    href: "/patient/track",
    title: "Track my line",
    detail: "Follow your ticket after reception confirms you are here.",
    priority: 30,
  },
  {
    href: "/patient/visits",
    title: "My visits",
    detail: "Upcoming appointments and past visits.",
    priority: 40,
  },
];

/**
 * Four patient destinations. When a session exists, bumps the most relevant task first
 * (active ticket → track; today's appointment → I'm here; otherwise book).
 */
export function PatientTaskNav() {
  const [tasks, setTasks] = useState(BASE);

  useEffect(() => {
    void (async () => {
      const session = await fetch("/api/patient/session", {
        headers: { "x-careq-patient": "1" },
      });
      if (!session.ok) return;

      let priorityHref = "/patient/book";
      const track = await fetch("/api/patient/track", {
        headers: { "x-careq-patient": "1" },
      });
      if (track.ok) {
        const body = (await track.json()) as { empty?: boolean };
        if (body.empty === false) {
          priorityHref = "/patient/track";
        } else {
          const list = await fetch("/api/appointments", {
            headers: { "x-careq-patient": "1" },
          });
          if (list.ok) {
            const appts = (await list.json()) as {
              appointments: Array<{ status: string; startsAt: string | null }>;
            };
            const today = new Date().toLocaleDateString("en-CA", {
              timeZone: "Asia/Manila",
            });
            const dueToday = (appts.appointments ?? []).some((a) => {
              if (a.status === "cancelled" || a.status === "completed" || a.status === "no_show") {
                return false;
              }
              return a.startsAt?.slice(0, 10) === today;
            });
            if (dueToday) priorityHref = "/patient/here";
          }
        }
      }

      setTasks(
        [...BASE]
          .map((t) => ({
            ...t,
            priority: t.href === priorityHref ? 0 : t.priority,
          }))
          .sort((a, b) => a.priority - b.priority)
      );
    })();
  }, []);

  return (
    <nav aria-label="Patient tasks">
      <ul className="careq-card divide-y divide-border overflow-hidden">
        {tasks.map((task) => (
          <li key={task.href}>
            <Link
              href={task.href}
              className="flex min-h-[4.5rem] items-center gap-4 px-4 py-3 transition-colors duration-micro hover:bg-muted md:px-5"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-title-md text-foreground">{task.title}</span>
                <span className="block text-body-sm text-muted-foreground">{task.detail}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

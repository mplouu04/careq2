import { cva, type VariantProps } from "class-variance-authority";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Status is never colour-only: every badge carries a text label. */
const statusBadgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-label-sm font-semibold",
  {
    variants: {
      status: {
        waiting: "bg-info-subtle text-info",
        called: "bg-primary text-primary-foreground",
        in_service: "bg-success-subtle text-success",
        completed: "bg-muted text-muted-foreground",
        error: "bg-destructive-subtle text-destructive",
        pending: "bg-accent text-accent-foreground",
        confirmed: "bg-success-subtle text-success",
        cancelled: "bg-muted text-muted-foreground",
        no_show: "bg-warning-subtle text-warning",
      },
    },
    defaultVariants: {
      status: "waiting",
    },
  }
);

export type QueueStatusVariant = NonNullable<
  VariantProps<typeof statusBadgeVariants>["status"]
>;

type StatusBadgeProps = React.ComponentProps<"span"> &
  VariantProps<typeof statusBadgeVariants> & {
    label?: string;
    icon?: LucideIcon;
  };

export function StatusBadge({
  status,
  label,
  icon: Icon,
  className,
  children,
  ...props
}: StatusBadgeProps) {
  return (
    <span className={cn(statusBadgeVariants({ status }), className)} {...props}>
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />}
      {label ?? children}
    </span>
  );
}

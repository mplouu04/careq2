import type { LucideIcon } from "lucide-react";
import { AlertCircle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
};

/** Empty region: what belongs here and the one action that fills it. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center py-10 px-6 rounded-lg border border-border bg-card",
        className
      )}
    >
      <Icon className="mb-3 h-6 w-6 text-muted-foreground" aria-hidden />
      <h3 className="text-title-md text-foreground mb-1">{title}</h3>
      {description && (
        <p className="text-body-sm text-muted-foreground max-w-sm mb-4">{description}</p>
      )}
      {action}
    </div>
  );
}

/** Loading region, announced politely. Prefer a shaped skeleton for lists. */
export function LoadingState({ label, className }: { label: string; className?: string }) {
  return (
    <div
      role="status"
      className={cn("flex items-center gap-2 py-6 text-body-md text-muted-foreground", className)}
    >
      <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden />
      {label}
    </div>
  );
}

/** Error region: what broke and what to do next. */
export function ErrorState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex gap-3 rounded-lg border border-destructive/30 bg-destructive-subtle p-4",
        className
      )}
    >
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden />
      <div className="space-y-1">
        <p className="text-label-md text-destructive">{title}</p>
        {description && <p className="text-body-sm text-foreground">{description}</p>}
        {action && <div className="pt-2">{action}</div>}
      </div>
    </div>
  );
}

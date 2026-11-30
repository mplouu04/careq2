import Link from "next/link";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

// Legacy admin API (CF-08 migrates consumers to components/ui directly); styling comes from the shared tokens.

export function AdminCard({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={cn("careq-card p-5", className)}>{children}</div>;
}

export function AdminCardTitle({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <h3 className={cn("text-title-md text-foreground mb-4", className)}>{children}</h3>;
}

export function AdminDangerCard({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn("rounded-lg border border-destructive/30 bg-destructive-subtle p-5", className)}
    >
      {children}
    </div>
  );
}

type AdminVariant = "primary" | "outline" | "danger";
const variantMap = { primary: "default", outline: "outline", danger: "destructive" } as const;

function adminButtonClass(variant: AdminVariant, size: "default" | "sm", className?: string) {
  return cn(
    buttonVariants({ variant: variantMap[variant], size: size === "sm" ? "sm" : "default" }),
    className
  );
}

export function AdminButton({
  variant = "primary",
  size = "default",
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: AdminVariant;
  size?: "default" | "sm";
}) {
  return (
    <button type="button" className={adminButtonClass(variant, size, className)} {...props}>
      {children}
    </button>
  );
}

export function AdminButtonLink({
  variant = "outline",
  size = "sm",
  className,
  children,
  href,
  ...props
}: React.ComponentProps<typeof Link> & {
  variant?: AdminVariant;
  size?: "default" | "sm";
}) {
  return (
    <Link href={href} className={adminButtonClass(variant, size, className)} {...props}>
      {children}
    </Link>
  );
}

export function AdminFilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "min-h-9 rounded-md px-3 text-body-sm font-medium transition-colors",
        active
          ? "bg-primary text-primary-foreground"
          : "border border-input bg-card text-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

export function AdminStatusBadge({
  active,
  className,
}: {
  active: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex rounded-sm px-2 py-0.5 text-label-sm",
        active ? "bg-success-subtle text-success" : "bg-muted text-muted-foreground",
        className
      )}
    >
      {active ? "Active" : "Inactive"}
    </span>
  );
}

export function AdminRolePill({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex rounded-sm border border-border px-2 py-0.5 text-label-sm text-foreground capitalize",
        className
      )}
    >
      {children}
    </span>
  );
}

export function AdminStaffAvatar({
  firstName,
  lastName,
}: {
  firstName: string;
  lastName: string;
}) {
  const initials = `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
  return (
    <span
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-label-sm text-accent-foreground"
      aria-hidden
    >
      {initials}
    </span>
  );
}

export function AdminLabel({
  children,
  htmlFor,
  className,
}: {
  children: React.ReactNode;
  htmlFor?: string;
  className?: string;
}) {
  const Tag = htmlFor ? "label" : "span";
  // Without htmlFor, wrap the field in a <label> so the span text names the control.
  return (
    <Tag htmlFor={htmlFor} className={cn("mb-1.5 block text-label-md text-foreground", className)}>
      {children}
    </Tag>
  );
}

const adminControl =
  "h-10 w-full rounded-md border border-input bg-card px-3 text-body-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring";

export function AdminInput({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(adminControl, className)} {...props} />;
}

export function AdminSelect({
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(adminControl, className)} {...props} />;
}

export function AdminCheckbox({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input type="checkbox" className={cn("h-4 w-4 accent-primary", className)} {...props} />;
}

export function AdminTable({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full border-collapse text-left">{children}</table>
    </div>
  );
}

export function AdminTableHead({ children }: { children: React.ReactNode }) {
  return (
    <thead>
      <tr className="border-b border-border">{children}</tr>
    </thead>
  );
}

export function AdminTh({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th className={cn("px-3 py-2.5 text-label-sm font-semibold text-muted-foreground", className)}>
      {children}
    </th>
  );
}

export function AdminTableBody({ children }: { children: React.ReactNode }) {
  return <tbody>{children}</tbody>;
}

export function AdminTr({ children }: { children: React.ReactNode }) {
  return <tr className="border-b border-border transition-colors hover:bg-muted">{children}</tr>;
}

export function AdminTd({
  children,
  className,
  colSpan,
}: {
  children: React.ReactNode;
  className?: string;
  colSpan?: number;
}) {
  return (
    <td colSpan={colSpan} className={cn("px-3 py-3 text-body-sm text-foreground", className)}>
      {children}
    </td>
  );
}

export function AdminApptStatusBadge({
  status,
  label,
}: {
  status: string;
  label: string;
}) {
  const isGreen = ["checked_in", "completed", "in_progress"].includes(status);
  const isBlue = status === "pending";
  return (
    <span
      className={cn(
        "inline-flex rounded-sm px-2 py-0.5 text-label-sm",
        isGreen && "bg-success-subtle text-success",
        isBlue && "bg-info-subtle text-info",
        !isGreen && !isBlue && "bg-muted text-muted-foreground"
      )}
    >
      {label}
    </span>
  );
}

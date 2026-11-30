import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

type PageHeaderProps = {
  title: string;
  subtitle?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  className?: string;
};

export function PageHeader({
  title,
  subtitle,
  backHref,
  backLabel = "Back",
  className,
}: PageHeaderProps) {
  return (
    <header className={cn("mb-6", className)}>
      {backHref && (
        <Link
          href={backHref}
          className="inline-flex min-h-10 items-center gap-1 text-body-sm text-muted-foreground hover:text-primary transition-colors mb-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {backLabel}
        </Link>
      )}
      <h1 className="text-headline-md text-foreground">{title}</h1>
      {subtitle && (
        <p className="text-body-md text-muted-foreground mt-1 max-w-2xl">{subtitle}</p>
      )}
    </header>
  );
}

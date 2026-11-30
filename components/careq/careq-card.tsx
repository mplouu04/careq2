import { cn } from "@/lib/utils";

type CareqCardProps = React.ComponentProps<"div"> & {
  hoverable?: boolean;
};

/** The one container recipe (.careq-card in globals.css): card surface, border, no shadow. */
export function CareqCard({
  className,
  hoverable,
  children,
  ...props
}: CareqCardProps) {
  return (
    <div
      className={cn(
        "careq-card",
        hoverable && "careq-card-interactive",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

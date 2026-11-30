import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, Info } from "lucide-react";

/** Patient-facing inputs are 48px; staff screens use the 40px Input default. */
export const formInputClass = "h-12 min-h-12 px-4";

export function FormLabel({
  htmlFor,
  children,
  required,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <Label htmlFor={htmlFor} className="text-label-md text-foreground mb-1.5 block">
      {children}
      {required && <span className="text-destructive ml-0.5" aria-hidden>*</span>}
    </Label>
  );
}

type FieldControlProps = {
  id: string;
  required?: boolean;
  "aria-invalid": boolean;
  "aria-describedby"?: string;
};

/**
 * Label + control + hint + error with ids wired. `error` should only be set after the
 * user has interacted or submitted, so aria-invalid is never announced on first focus.
 */
export function FormField({
  id,
  label,
  hint,
  error,
  required,
  className,
  children,
}: {
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  required?: boolean;
  className?: string;
  children: (control: FieldControlProps) => React.ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <FormLabel htmlFor={id} required={required}>
        {label}
      </FormLabel>
      {children({ id, required, "aria-invalid": Boolean(error), "aria-describedby": describedBy })}
      {hint && <FormHelperText id={hintId}>{hint}</FormHelperText>}
      {error && (
        <p id={errorId} className="mt-1.5 flex items-start gap-1.5 text-body-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </div>
  );
}

export function FormInput({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  return <Input className={cn(formInputClass, className)} {...props} />;
}

export function FormTextarea({ className, ...props }: React.ComponentProps<typeof Textarea>) {
  return <Textarea className={cn("px-4 py-3", className)} {...props} />;
}

const selectClass =
  "flex h-12 min-h-12 w-full rounded-md border border-input bg-card px-4 py-2 text-body-md text-foreground transition-colors focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive";

export function FormSelect({
  className,
  ...props
}: React.ComponentProps<"select">) {
  return <select className={cn(selectClass, className)} {...props} />;
}

/** Native checkbox or radio with the whole row as a 44px target. */
export function FormChoice({
  label,
  description,
  className,
  type = "checkbox",
  ...props
}: Omit<React.ComponentProps<"input">, "type"> & {
  type?: "checkbox" | "radio";
  label: React.ReactNode;
  description?: React.ReactNode;
}) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-start gap-3 py-2", className)}>
      <input type={type} className="mt-0.5 h-5 w-5 shrink-0 accent-primary" {...props} />
      <span>
        <span className="block text-body-md text-foreground">{label}</span>
        {description && (
          <span className="block text-body-sm text-muted-foreground">{description}</span>
        )}
      </span>
    </label>
  );
}

export function FormHelperText({
  id,
  children,
  className,
}: {
  id?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p id={id} className={cn("text-body-sm text-muted-foreground mt-1.5", className)}>
      {children}
    </p>
  );
}

export function FormError({ message }: { message: string }) {
  return (
    <Alert variant="destructive" className="mb-4">
      <AlertCircle className="h-4 w-4" aria-hidden />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export function FormInfo({ message, children }: { message?: string; children?: React.ReactNode }) {
  return (
    <Alert variant="info" className="mb-4">
      <Info className="h-4 w-4" aria-hidden />
      <AlertDescription className="text-body-sm">{children ?? message}</AlertDescription>
    </Alert>
  );
}

export function FormWarning({ children }: { children: React.ReactNode }) {
  return (
    <Alert variant="warning" className="mb-4">
      <AlertCircle className="h-4 w-4" aria-hidden />
      <AlertDescription className="text-body-sm">{children}</AlertDescription>
    </Alert>
  );
}

export function CareqCardHeader({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("px-6 py-4 border-b border-border", className)}>
      <h3 className="text-headline-sm text-foreground">{title}</h3>
      {description && <p className="text-body-sm text-muted-foreground mt-0.5">{description}</p>}
      {children}
    </div>
  );
}

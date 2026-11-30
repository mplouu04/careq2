import { Button, type ButtonProps } from "@/components/ui/button";

/** Patient-facing action button: defaults to the large (48px) size. */
export function CareqButton({ size = "lg", ...props }: ButtonProps) {
  return <Button size={size} {...props} />;
}

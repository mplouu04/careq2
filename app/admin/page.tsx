import { AlertTriangle } from "lucide-react";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export default function AdminPage() {
  return (
    <div className="flex flex-col gap-4">
      <header>
        <h1 className="text-headline-md text-foreground">Clinic settings</h1>
        <p className="mt-1 text-body-sm text-muted-foreground">
          Staff, appointment types, display screens and clinic data.
        </p>
      </header>
      <Alert variant="warning">
        <AlertTriangle aria-hidden />
        <AlertTitle>Legacy admin panel</AlertTitle>
        <AlertDescription>
          This panel predates the current clinic data model. Some sections may not load or save
          correctly until the admin rebuild (CF-08).
        </AlertDescription>
      </Alert>
      <AdminPanel />
    </div>
  );
}

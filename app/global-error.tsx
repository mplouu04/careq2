"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center p-6 font-sans bg-background text-foreground antialiased">
        <div className="careq-card max-w-md w-full text-center space-y-4 p-8">
          <h1 className="text-headline-sm text-foreground">Something went wrong</h1>
          <p className="text-body-sm text-muted-foreground">
            An unexpected error occurred. Please refresh the page or try again.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center justify-center min-h-11 rounded-md px-4 py-2 text-label-md bg-primary text-primary-foreground hover:bg-primary-hover transition-colors"
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}

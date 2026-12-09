"use client";

// Importing the module configures Amplify once, in the browser, before anything else uses it. It also registers the
// OAuth listener that completes sign-in when Cognito redirects back to the app.
import "@/lib/auth";

export default function AmplifyProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

import type { Metadata } from "next";
import AmplifyProvider from "@/components/amplify-provider";
import AppProvider from "@/components/app-provider";

/** Search engines are asked not to list the app's screens: signed out, they only ask you to log in. The home page is listed. */
export const metadata: Metadata = { robots: { index: false } };

/**
 * Every screen of the app, sharing its state: a layout stays as the screens within it change. Sign-in is set up here
 * and not for every page, as a tournament's board (/board) has nothing to do with it.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AmplifyProvider>
      <AppProvider>{children}</AppProvider>
    </AmplifyProvider>
  );
}

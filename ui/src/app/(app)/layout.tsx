import AppProvider from "@/components/app-provider";

/** Every screen of the app, sharing its state: a layout stays as the screens within it change. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppProvider>{children}</AppProvider>;
}

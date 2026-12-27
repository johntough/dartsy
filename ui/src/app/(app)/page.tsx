import type { Metadata } from "next";
import PlayScreen from "@/components/play-screen";
import { HOME_TITLE } from "@/lib/site";

export const metadata: Metadata = { title: HOME_TITLE, alternates: { canonical: "/" } };

export default PlayScreen;

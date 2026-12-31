"use client";

import { Trophy } from "lucide-react";
import CardScreen, { type CardScreenProps } from "@/components/card-screen";

interface TournamentScreenProps extends Pick<CardScreenProps, "title" | "backLabel" | "onBack" | "action" | "wrapTitle" | "children"> {
  /** Wider for the bracket, which scrolls sideways inside it. */
  wide?: boolean;
}

/** The frame of every tournament screen. */
export default function TournamentScreen({ wide = false, ...screen }: TournamentScreenProps) {
  return <CardScreen icon={Trophy} width={wide ? "max-w-6xl" : undefined} {...screen} />;
}

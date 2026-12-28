import type { Metadata } from "next";
import { GuidePage } from "@/components/guide";
import GuideLinks from "@/components/guide-links";
import { GUIDES_PATH } from "@/lib/guides";

const intro = "How to play, practise and run a tournament or league with Dartsy, step by step.";

export const metadata: Metadata = { title: "Guides | Dartsy", description: intro, alternates: { canonical: GUIDES_PATH } };

export default function GuidesPage() {
  return (
    <GuidePage title="Guides" intro={intro}>
      <div className="mt-6">
        <GuideLinks heading="h2" />
      </div>
    </GuidePage>
  );
}

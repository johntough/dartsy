import type { Metadata } from "next";
import { GuidePage } from "@/components/guide";
import GuideLinks from "@/components/guide-links";
import { GUIDES_PATH } from "@/lib/guides";

const intro = "How to run a tournament or a league with Dartsy, step by step.";

export const metadata: Metadata = { title: "Guides | Dartsy", description: intro, alternates: { canonical: GUIDES_PATH } };

export default function GuidesPage() {
  return (
    <GuidePage title="Guides" intro={intro}>
      <div className="mt-6">
        <GuideLinks />
      </div>
    </GuidePage>
  );
}

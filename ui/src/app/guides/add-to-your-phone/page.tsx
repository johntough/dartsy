import type { Metadata } from "next";
import { GuideList, GuidePage, GuideSection, Ui } from "@/components/guide";
import { guideMetadata } from "@/lib/guide-metadata";
import { GUIDES } from "@/lib/guides";

const { path, title, description } = GUIDES.phone;

export const metadata: Metadata = guideMetadata("phone");

const STEPS = "list-decimal space-y-2 pl-5";

/** Adding the site to a phone's home screen (src/app/manifest.ts). The names are the phone's own, so they can change with it. */
export default function AddToYourPhonePage() {
  return (
    <GuidePage path={path} title={title} intro={description}>
      <div className="mt-8 space-y-10">
        <GuideSection title="On an iPhone or iPad">
          <ol className={STEPS}>
            <li>
              Open <Ui>www.dartsy.co.uk</Ui> in Safari.
            </li>
            <li>
              Select the <Ui>Share</Ui> button, a square with an arrow pointing up. If you can&apos;t see it, select the three dots first.
            </li>
            <li>
              Select <Ui>Add to Home Screen</Ui>. You may need to scroll down or show more options to find it.
            </li>
            <li>
              If there&apos;s an <Ui>Open as Web App</Ui> switch, leave it on. Then select <Ui>Add</Ui>.
            </li>
          </ol>
        </GuideSection>
        <GuideSection title="On an Android phone or tablet">
          <ol className={STEPS}>
            <li>
              Open <Ui>www.dartsy.co.uk</Ui> in Chrome.
            </li>
            <li>Select the three dots at the top.</li>
            <li>
              Select <Ui>Add to Home screen</Ui>, then <Ui>Install</Ui>.
            </li>
          </ol>
          <p>Other browsers have something similar in their menus.</p>
        </GuideSection>
        <GuideSection title="Good to know">
          <GuideList>
            <li>Dartsy opens from its own icon, without the browser&apos;s address bar, so there&apos;s more room for the score.</li>
            <li>You may need to log in again the first time you open it.</li>
            <li>It&apos;s the same Dartsy, with the same account and stats. There&apos;s nothing to update.</li>
            <li>You still need an internet connection to open it.</li>
            <li>To remove it, hold your finger on the icon. Your account and stats aren&apos;t affected.</li>
          </GuideList>
        </GuideSection>
      </div>
    </GuidePage>
  );
}

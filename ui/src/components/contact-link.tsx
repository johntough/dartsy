import { CONTACT_EMAIL } from "@/lib/site";

/** An email to us: on the welcome page and the profile. */
export default function ContactLink() {
  return (
    <a
      href={`mailto:${CONTACT_EMAIL}`}
      className="inline-flex min-h-11 items-center px-2 text-sm text-muted-foreground underline underline-offset-4"
    >
      Contact us
    </a>
  );
}

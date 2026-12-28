import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import AccessibilityPage, { metadata } from "@/app/accessibility/page";
import { CONTACT_EMAIL } from "@/lib/site";

it("says how accessible Dartsy is, what isn't yet, and how to report a problem", () => {
  render(<AccessibilityPage />);

  expect(metadata.title).toBe("Accessibility | Dartsy");
  expect(screen.getByRole("heading", { level: 1, name: "Accessibility" })).toBeInTheDocument();
  expect(screen.getByText("Dartsy partly meets them today.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "What we know needs work" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: CONTACT_EMAIL })).toHaveAttribute("href", `mailto:${CONTACT_EMAIL}?subject=Accessibility`);
  expect(screen.getByRole("link", { name: "Go to Dartsy" })).toHaveAttribute("href", "/");
});

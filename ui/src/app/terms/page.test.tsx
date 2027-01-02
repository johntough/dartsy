import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import TermsPage, { metadata } from "@/app/terms/page";
import { OPERATOR } from "@/lib/privacy";
import { TERMS_UPDATED } from "@/lib/terms";

it("says who runs Dartsy, how to reach them, when it changed, and which law applies", () => {
  render(<TermsPage />);

  expect(screen.getByRole("heading", { level: 1, name: "Terms of service" })).toBeInTheDocument();
  expect(screen.getByText(new RegExp(`run by ${OPERATOR} in Scotland`))).toBeInTheDocument();
  expect(screen.getByText(`Last updated ${TERMS_UPDATED}`)).toBeInTheDocument();
  expect(screen.getByText(/governed by the law of Scotland/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "info@dartsy.co.uk" })).toHaveAttribute("href", "mailto:info@dartsy.co.uk");
  expect(screen.getByRole("link", { name: "privacy policy" })).toHaveAttribute("href", "/privacy");
  expect(screen.getByRole("link", { name: "Go to Dartsy" })).toHaveAttribute("href", "/");
  expect(metadata.robots).toEqual({ index: false });
});

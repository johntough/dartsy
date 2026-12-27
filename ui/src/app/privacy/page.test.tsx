import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import PrivacyPage, { metadata } from "@/app/privacy/page";
import { OPERATOR, PRIVACY_EMAIL, PRIVACY_UPDATED } from "@/lib/privacy";

it("says who's responsible, how to reach them, when it changed, and how to complain", () => {
  render(<PrivacyPage />);

  expect(screen.getByText(new RegExp(`run by ${OPERATOR}, who is responsible`))).toBeInTheDocument();
  expect(screen.getByText(`Last updated ${PRIVACY_UPDATED}`)).toBeInTheDocument();
  expect(screen.getByText(/You can also delete your account there/)).toBeInTheDocument();
  expect(screen.getByText(/If you're under 13, please ask a parent or guardian/)).toBeInTheDocument();
  const emails = screen.getAllByRole("link", { name: PRIVACY_EMAIL });
  for (const email of emails) expect(email).toHaveAttribute("href", `mailto:${PRIVACY_EMAIL}`);
  expect(screen.getByRole("link", { name: "Information Commissioner's Office" })).toHaveAttribute("href", "https://ico.org.uk/make-a-complaint/");
  expect(screen.getByRole("link", { name: "Go to Dartsy" })).toHaveAttribute("href", "/");
  expect(metadata.robots).toEqual({ index: false });
});

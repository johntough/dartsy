import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import StructuredData from "@/components/structured-data";

it("can't be ended early by what's in it", () => {
  const { container } = render(<StructuredData data={{ name: "</script><b>" }} />);
  const script = container.querySelector("script")!;
  expect(script.innerHTML).not.toContain("<");
  expect(JSON.parse(script.textContent!)).toEqual({ "@context": "https://schema.org", name: "</script><b>" });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import RootLayout, { metadata, viewport } from "@/app/layout";
import { THEME_SCRIPT } from "@/lib/theme-script";

const nextHeaders = vi.hoisted(() => ({ headers: vi.fn(async () => new Headers()) }));

vi.mock("next/headers", () => nextHeaders);

describe("RootLayout", () => {
  it("reads the request headers, so every page renders per request with the CSP nonce from proxy.ts", async () => {
    const page = await RootLayout({ children: <main>Dartsy</main> });

    expect(nextHeaders.headers).toHaveBeenCalled();
    const html = renderToStaticMarkup(page);
    expect(html).toMatch(/^<html lang="en">/);
    expect(html).toContain("<main>Dartsy</main>");
  });

  it("draws the page in the player's theme from the start, with a script the CSP allows", async () => {
    nextHeaders.headers.mockResolvedValueOnce(new Headers({ "x-nonce": "abc123" }));
    const html = renderToStaticMarkup(await RootLayout({ children: null }));

    // In the head, and nothing in it is from another site.
    const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
    expect(head).toContain(`<script nonce="abc123">${THEME_SCRIPT}</script>`);
    expect(head).not.toContain("https://");
  });

  it("gives link previews an absolute image URL", () => {
    expect(metadata.metadataBase?.toString()).toBe("https://www.dartsy.co.uk/");
    expect(metadata.openGraph).toMatchObject({ images: [expect.objectContaining({ url: "/images/dart.png" })] });
  });

  it("fills the screen to its edges, for the bottom bar to pad itself clear of the home indicator", () => {
    expect(viewport).toEqual({ width: "device-width", initialScale: 1, viewportFit: "cover" });
  });
});

/**
 * What a page is, for search engines (schema.org, as JSON-LD). It's data, not a script the browser runs, so the CSP needs no
 * nonce for it. `<` is escaped, so nothing in it can end the element.
 */
export default function StructuredData({ data }: { data: Record<string, unknown> }) {
  const json = JSON.stringify({ "@context": "https://schema.org", ...data }).replaceAll("<", "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

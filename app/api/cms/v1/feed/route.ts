import { loadCustomerFeed, tokenFromAuthorization } from "@/lib/cms/customer-feed";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
const statuses = {
  "invalid-input": 400,
  unauthorized: 401,
  disabled: 503,
  upstream: 503,
  "invalid-response": 502,
} as const;
export async function GET(request: Request) {
  const url = new URL(request.url);
  const result = await loadCustomerFeed(
    url.searchParams.get("channel"),
    url.searchParams.get("branch"),
    tokenFromAuthorization(request.headers.get("authorization")),
  );
  if (!result.ok) return json({ error: result.reason }, statuses[result.reason]);
  return json(result.feed);
}

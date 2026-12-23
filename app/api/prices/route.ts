import { pricesFor } from "@/lib/retail-crawler";

export const runtime = "nodejs";
export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city")?.trim() ?? "";
  if (!city || city.length > 20) return Response.json({ book: null }, { status: 400 });
  const book = await pricesFor(city);
  return Response.json({ book }, { headers: { "Cache-Control": "no-store" } });
}

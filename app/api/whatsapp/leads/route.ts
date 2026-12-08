import { NextRequest, NextResponse } from "next/server";
import { listLeads } from "@/lib/whatsapp-bot";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const secret = process.env.WHATSAPP_OWNER_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const requestedLimit = Number(request.nextUrl.searchParams.get("limit") ?? "20");
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 20;
    return NextResponse.json({ leads: await listLeads(limit) }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    console.error("WhatsApp leads lookup failed", error);
    return NextResponse.json({ error: "Lead storage unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}


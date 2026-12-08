import type { MovementType } from "@prisma/client";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { getAuthContext } from "@/lib/auth";
import { changeStock } from "@/lib/inventory";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ productId: string }> },
) {
  const context = await getAuthContext();
  if (!context)
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  try {
    const { productId } = await params;
    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error("Invalid JSON body");
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { error: "A valid JSON request body is required." },
        { status: 400 },
      );
    }
    if (
      (body.type !== "RECEIPT" && body.type !== "ISSUE") ||
      typeof body.quantity !== "number"
    ) {
      return NextResponse.json(
        { error: "Choose a stock action and enter a whole-number quantity." },
        { status: 400 },
      );
    }
    const result = await changeStock(context, {
      productId,
      type: body.type as MovementType,
      quantity: body.quantity,
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}

import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { getAuthContext, hasMinimumRole } from "@/lib/auth";
import { createProduct, listProducts } from "@/lib/inventory";

export async function GET() {
  const context = await getAuthContext();
  if (!context)
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  try {
    return NextResponse.json({
      products: await listProducts(context),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  const context = await getAuthContext();
  if (!context)
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  if (!hasMinimumRole(context, "MANAGER")) {
    return NextResponse.json(
      { error: "Manager access is required to add products." },
      { status: 403 },
    );
  }
  try {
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
      typeof body.sku !== "string" ||
      typeof body.name !== "string" ||
      typeof body.unitCost !== "string"
    ) {
      return NextResponse.json(
        { error: "Name, SKU, and unit cost are required." },
        { status: 400 },
      );
    }
    const product = await createProduct(context, {
      sku: body.sku,
      name: body.name,
      unitCost: body.unitCost,
    });
    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}

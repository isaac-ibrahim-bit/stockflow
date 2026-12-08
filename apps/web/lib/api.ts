import { NextResponse } from "next/server";
import { AuthError } from "./auth";
import { InventoryError } from "./inventory";

export function apiError(error: unknown) {
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status },
    );
  }
  if (error instanceof InventoryError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status },
    );
  }
  console.error("Inventory API error", error);
  return NextResponse.json(
    { error: "The request could not be completed." },
    { status: 500 },
  );
}

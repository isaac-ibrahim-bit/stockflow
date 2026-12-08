import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { authenticateAccount } from "@/lib/auth";

export async function POST(request: Request) {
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
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 },
      );
    }
    const result = await authenticateAccount({
      email: body.email,
      password: body.password,
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}

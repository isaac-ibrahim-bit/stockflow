import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { registerAccount } from "@/lib/auth";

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
    if (
      typeof body.email !== "string" ||
      typeof body.password !== "string" ||
      typeof body.displayName !== "string" ||
      typeof body.organizationName !== "string"
    ) {
      return NextResponse.json(
        {
          error:
            "Name, organization, email, and password are required.",
        },
        { status: 400 },
      );
    }
    const result = await registerAccount({
      email: body.email,
      password: body.password,
      displayName: body.displayName,
      organizationName: body.organizationName,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}

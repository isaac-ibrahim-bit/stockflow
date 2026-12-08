import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { db } from "./db";

const scrypt = promisify(scryptCallback);
const sessionCookie = "stockflow_session";
const sessionDurationMs = 1000 * 60 * 60 * 24 * 7;
const roleRank = { STAFF: 0, MANAGER: 1, ADMIN: 2, OWNER: 3 } as const;

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

function normaliseEmail(value: string) {
  return value.trim().toLowerCase();
}

function validEmail(value: string) {
  return (
    value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  );
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

async function verifyPassword(password: string, stored: string | null) {
  if (!stored) return false;
  const [algorithm, saltValue, hashValue] = stored.split("$");
  if (algorithm !== "scrypt" || !saltValue || !hashValue) return false;
  const salt = Buffer.from(saltValue, "base64url");
  const expected = Buffer.from(hashValue, "base64url");
  const derived = (await scrypt(password, salt, expected.length)) as Buffer;
  return (
    expected.length === derived.length && timingSafeEqual(expected, derived)
  );
}

export type AuthContext = {
  userId: string;
  organizationId: string;
  role: keyof typeof roleRank;
};

function validUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

function sessionSecret() {
  const secret = process.env.STOCKFLOW_SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("STOCKFLOW_SESSION_SECRET must be at least 32 characters");
  return secret;
}

export function issueSessionToken(
  userId: string,
  organizationId: string,
  expiresAt: number,
) {
  if (
    !validUuid(userId) ||
    !validUuid(organizationId) ||
    expiresAt <= Date.now()
  ) {
    throw new Error(
      "A valid user, organization, and future expiry are required",
    );
  }
  const encoded = Buffer.from(
    JSON.stringify({ userId, organizationId, expiresAt }),
  ).toString("base64url");
  const signature = createHmac("sha256", sessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

function verifySession(
  token: string,
): { userId: string; organizationId: string } | null {
  const [encoded, suppliedSignature, extra] = token.split(".");
  if (!encoded || !suppliedSignature || extra) return null;

  const expectedSignature = createHmac("sha256", sessionSecret())
    .update(encoded)
    .digest("base64url");
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(expectedSignature);
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  )
    return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as {
      userId?: unknown;
      organizationId?: unknown;
      expiresAt?: unknown;
    };
    if (!validUuid(payload.userId) || !validUuid(payload.organizationId))
      return null;
    if (
      typeof payload.expiresAt !== "number" ||
      payload.expiresAt <= Date.now()
    )
      return null;
    return { userId: payload.userId, organizationId: payload.organizationId };
  } catch {
    return null;
  }
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token) return null;

  let identity: ReturnType<typeof verifySession>;
  try {
    identity = verifySession(token);
  } catch {
    return null;
  }
  if (!identity) return null;

  const membership = await db.membership.findUnique({
    where: {
      organizationId_userId: {
        organizationId: identity.organizationId,
        userId: identity.userId,
      },
    },
    select: { organizationId: true, userId: true, role: true },
  });
  if (!membership) return null;
  return membership;
}

export function hasMinimumRole(
  context: AuthContext,
  minimumRole: keyof typeof roleRank,
) {
  return roleRank[context.role] >= roleRank[minimumRole];
}

export async function startSession(userId: string, organizationId: string) {
  const expiresAt = Date.now() + sessionDurationMs;
  const token = issueSessionToken(userId, organizationId, expiresAt);
  (await cookies()).set(sessionCookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function endSession() {
  (await cookies()).set(sessionCookie, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}

type RegisterInput = {
  email: string;
  password: string;
  displayName: string;
  organizationName: string;
};

export async function registerAccount(input: RegisterInput) {
  const email = normaliseEmail(input.email);
  const displayName = input.displayName.trim();
  const organizationName = input.organizationName.trim();

  if (!validEmail(email)) {
    throw new AuthError(
      "Enter a valid email address.",
      400,
      "INVALID_EMAIL",
    );
  }
  if (displayName.length < 1 || displayName.length > 80) {
    throw new AuthError(
      "Enter a name between 1 and 80 characters.",
      400,
      "INVALID_NAME",
    );
  }
  if (organizationName.length < 1 || organizationName.length > 120) {
    throw new AuthError(
      "Enter an organization name between 1 and 120 characters.",
      400,
      "INVALID_ORGANIZATION",
    );
  }
  if (input.password.length < 8 || input.password.length > 200) {
    throw new AuthError(
      "Password must be between 8 and 200 characters.",
      400,
      "INVALID_PASSWORD",
    );
  }

  const passwordHash = await hashPassword(input.password);
  try {
    const result = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, displayName, passwordHash },
        select: { id: true, email: true, displayName: true },
      });
      const organization = await tx.organization.create({
        data: { name: organizationName },
        select: { id: true, name: true },
      });
      await tx.membership.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          role: "OWNER",
        },
      });
      return { user, organization };
    });
    await startSession(result.user.id, result.organization.id);
    return result;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new AuthError(
        "An account with that email already exists.",
        409,
        "EMAIL_EXISTS",
      );
    }
    throw error;
  }
}

export async function authenticateAccount(input: {
  email: string;
  password: string;
}) {
  const email = normaliseEmail(input.email);
  if (!validEmail(email) || !input.password) {
    throw new AuthError(
      "Enter your email and password.",
      400,
      "INVALID_CREDENTIALS",
    );
  }

  const user = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      displayName: true,
      passwordHash: true,
      memberships: {
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { organizationId: true, role: true },
      },
    },
  });
  const passwordValid =
    user && (await verifyPassword(input.password, user.passwordHash));
  const membership = user?.memberships[0];
  if (!user || !passwordValid || !membership) {
    throw new AuthError(
      "Email or password is incorrect.",
      401,
      "INVALID_CREDENTIALS",
    );
  }

  await startSession(user.id, membership.organizationId);
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
    },
    membership,
  };
}

import { MovementType, Prisma } from "@prisma/client";
import type { AuthContext } from "./auth";
import { db } from "./db";

export class InventoryError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

export async function listProducts(
  context: Pick<AuthContext, "organizationId">,
) {
  return db.product.findMany({
    where: { organizationId: context.organizationId, deletedAt: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      sku: true,
      name: true,
      unitCost: true,
      quantity: true,
      updatedAt: true,
    },
  });
}

export async function createProduct(
  context: AuthContext,
  input: { sku: string; name: string; unitCost: string },
) {
  const sku = input.sku.trim();
  const name = input.name.trim();
  if (!sku || sku.length > 64 || !name || name.length > 160) {
    throw new InventoryError(
      "Enter a product name and SKU within the allowed length.",
      400,
      "INVALID_PRODUCT",
    );
  }
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(input.unitCost)) {
    throw new InventoryError(
      "Unit cost must be a non-negative amount with up to two decimals.",
      400,
      "INVALID_COST",
    );
  }

  try {
    return await db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          organizationId: context.organizationId,
          sku,
          name,
          unitCost: new Prisma.Decimal(input.unitCost),
        },
        select: {
          id: true,
          sku: true,
          name: true,
          unitCost: true,
          quantity: true,
          updatedAt: true,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: context.organizationId,
          actorId: context.userId,
          action: "PRODUCT_CREATED",
          details: { productId: product.id, sku },
        },
      });
      return product;
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new InventoryError(
        "That SKU is already in use in this organization.",
        409,
        "SKU_EXISTS",
      );
    }
    throw error;
  }
}

export async function changeStock(
  context: AuthContext,
  input: { productId: string; type: MovementType; quantity: number },
) {
  if (
    !Number.isSafeInteger(input.quantity) ||
    input.quantity <= 0 ||
    input.quantity > 2_147_483_647
  ) {
    throw new InventoryError(
      "Quantity must be a positive whole number.",
      400,
      "INVALID_QUANTITY",
    );
  }
  if (input.type !== "RECEIPT" && input.type !== "ISSUE") {
    throw new InventoryError(
      "Choose receive or issue stock.",
      400,
      "INVALID_MOVEMENT",
    );
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return await db.$transaction(
        async (tx) => {
          const product = await tx.product.findFirst({
            where: {
              id: input.productId,
              organizationId: context.organizationId,
              deletedAt: null,
            },
            select: { id: true, quantity: true },
          });
          if (!product)
            throw new InventoryError(
              "Product not found.",
              404,
              "PRODUCT_NOT_FOUND",
            );

          const adjustment =
            input.type === "RECEIPT" ? input.quantity : -input.quantity;
          const update = await tx.product.updateMany({
            where: {
              id: product.id,
              organizationId: context.organizationId,
              deletedAt: null,
              ...(input.type === "ISSUE"
                ? { quantity: { gte: input.quantity } }
                : {}),
            },
            data: { quantity: { increment: adjustment } },
          });
          if (update.count !== 1) {
            throw new InventoryError(
              "There is not enough stock for this issue.",
              409,
              "INSUFFICIENT_STOCK",
            );
          }

          const updated = await tx.product.findFirstOrThrow({
            where: { id: product.id, organizationId: context.organizationId },
            select: { quantity: true },
          });
          const movement = await tx.stockMovement.create({
            data: {
              organizationId: context.organizationId,
              productId: product.id,
              actorId: context.userId,
              type: input.type,
              quantity: input.quantity,
              balanceAfter: updated.quantity,
            },
          });
          await tx.auditLog.create({
            data: {
              organizationId: context.organizationId,
              actorId: context.userId,
              action:
                input.type === "RECEIPT" ? "STOCK_RECEIVED" : "STOCK_ISSUED",
              details: {
                productId: product.id,
                movementId: movement.id,
                quantity: input.quantity,
              },
            },
          });
          return { movement, balance: updated.quantity };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      const serializationConflict =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034";
      if (serializationConflict && attempt < 7) continue;
      throw error;
    }
  }
  throw new InventoryError(
    "Stock changed concurrently. Please retry.",
    409,
    "CONCURRENT_UPDATE",
  );
}

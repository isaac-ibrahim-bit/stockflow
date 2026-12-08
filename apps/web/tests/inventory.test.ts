import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, beforeEach, test } from "node:test";
import { Prisma, type Role } from "@prisma/client";
import type { AuthContext } from "../lib/auth";
import { db } from "../lib/db";
import { changeStock, InventoryError, listProducts } from "../lib/inventory";

const databaseConfigured = Boolean(process.env.DATABASE_URL);
let fixture: {
  organizationA: string;
  organizationB: string;
  userA: string;
  userB: string;
  contextA: AuthContext;
  productA: string;
  productB: string;
} | null = null;

after(() => db.$disconnect());

async function createProduct(organizationId: string, quantity = 10) {
  return db.product.create({
    data: {
      organizationId,
      sku: randomUUID(),
      name: "Test item",
      unitCost: new Prisma.Decimal("4.25"),
      quantity,
    },
  });
}

beforeEach(async () => {
  if (!databaseConfigured) return;
  const organizationA = await db.organization.create({
    data: { name: "Tenant A" },
  });
  const organizationB = await db.organization.create({
    data: { name: "Tenant B" },
  });
  const userA = await db.user.create({
    data: {
      email: `${randomUUID()}@test.invalid`,
      displayName: "Tenant A user",
    },
  });
  const userB = await db.user.create({
    data: {
      email: `${randomUUID()}@test.invalid`,
      displayName: "Tenant B user",
    },
  });
  await db.membership.createMany({
    data: [
      { organizationId: organizationA.id, userId: userA.id, role: "OWNER" },
      { organizationId: organizationB.id, userId: userB.id, role: "OWNER" },
    ],
  });
  const productA = await createProduct(organizationA.id);
  const productB = await createProduct(organizationB.id);
  fixture = {
    organizationA: organizationA.id,
    organizationB: organizationB.id,
    userA: userA.id,
    userB: userB.id,
    contextA: {
      userId: userA.id,
      organizationId: organizationA.id,
      role: "OWNER" as Role,
    },
    productA: productA.id,
    productB: productB.id,
  };
});

afterEach(async () => {
  if (!fixture) return;
  const organizationIds = [fixture.organizationA, fixture.organizationB];
  await db.stockMovement.deleteMany({
    where: { organizationId: { in: organizationIds } },
  });
  await db.auditLog.deleteMany({
    where: { organizationId: { in: organizationIds } },
  });
  await db.product.deleteMany({
    where: { organizationId: { in: organizationIds } },
  });
  await db.membership.deleteMany({
    where: { organizationId: { in: organizationIds } },
  });
  await db.user.deleteMany({
    where: { id: { in: [fixture.userA, fixture.userB] } },
  });
  await db.organization.deleteMany({ where: { id: { in: organizationIds } } });
  fixture = null;
});

test(
  "tenant A cannot list or access tenant B products",
  { skip: !databaseConfigured },
  async () => {
    assert.ok(fixture);
    const products = await listProducts(fixture.contextA);
    assert.ok(products.some((product) => product.id === fixture?.productA));
    assert.ok(!products.some((product) => product.id === fixture?.productB));
    await assert.rejects(
      changeStock(fixture.contextA, {
        productId: fixture.productB,
        type: "RECEIPT",
        quantity: 1,
      }),
      (error: unknown) =>
        error instanceof InventoryError && error.code === "PRODUCT_NOT_FOUND",
    );
  },
);

test(
  "tenant A cannot modify tenant B stock",
  { skip: !databaseConfigured },
  async () => {
    assert.ok(fixture);
    await assert.rejects(
      changeStock(fixture.contextA, {
        productId: fixture.productB,
        type: "ISSUE",
        quantity: 1,
      }),
      InventoryError,
    );
    const product = await db.product.findUniqueOrThrow({
      where: { id: fixture.productB },
    });
    assert.equal(product.quantity, 10);
  },
);

test(
  "failed stock transaction rolls back the quantity update",
  { skip: !databaseConfigured },
  async () => {
    assert.ok(fixture);
    const invalidActor = { ...fixture.contextA, userId: randomUUID() };
    await assert.rejects(
      changeStock(invalidActor, {
        productId: fixture.productA,
        type: "RECEIPT",
        quantity: 3,
      }),
    );
    const product = await db.product.findUniqueOrThrow({
      where: { id: fixture.productA },
    });
    const movements = await db.stockMovement.count({
      where: { organizationId: fixture.organizationA },
    });
    assert.equal(product.quantity, 10);
    assert.equal(movements, 0);
  },
);

test(
  "concurrent issues do not oversell and each successful issue has a movement",
  { skip: !databaseConfigured },
  async () => {
    assert.ok(fixture);
    await db.product.update({
      where: { id: fixture.productA },
      data: { quantity: 6 },
    });
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () =>
        changeStock(fixture!.contextA, {
          productId: fixture!.productA,
          type: "ISSUE",
          quantity: 1,
        }),
      ),
    );
    const successes = results.filter((result) => result.status === "fulfilled");
    const product = await db.product.findUniqueOrThrow({
      where: { id: fixture.productA },
    });
    const movements = await db.stockMovement.findMany({
      where: {
        organizationId: fixture.organizationA,
        productId: fixture.productA,
      },
    });
    assert.equal(successes.length, 6);
    assert.equal(product.quantity, 0);
    assert.equal(movements.length, successes.length);
  },
);

test(
  "stock cannot become negative",
  { skip: !databaseConfigured },
  async () => {
    assert.ok(fixture);
    await assert.rejects(
      changeStock(fixture.contextA, {
        productId: fixture.productA,
        type: "ISSUE",
        quantity: 11,
      }),
      (error: unknown) =>
        error instanceof InventoryError && error.code === "INSUFFICIENT_STOCK",
    );
    const product = await db.product.findUniqueOrThrow({
      where: { id: fixture.productA },
    });
    assert.equal(product.quantity, 10);
  },
);

test(
  "every successful stock change records its actor and resulting balance",
  { skip: !databaseConfigured },
  async () => {
    assert.ok(fixture);
    const result = await changeStock(fixture.contextA, {
      productId: fixture.productA,
      type: "RECEIPT",
      quantity: 4,
    });
    const movement = await db.stockMovement.findUniqueOrThrow({
      where: { id: result.movement.id },
    });
    assert.equal(result.balance, 14);
    assert.equal(movement.organizationId, fixture.organizationA);
    assert.equal(movement.actorId, fixture.userA);
    assert.equal(movement.quantity, 4);
    assert.equal(movement.balanceAfter, 14);
  },
);

"use client";

import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  CircleAlert,
  LoaderCircle,
  LogOut,
  PackagePlus,
  Search,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

type Product = {
  id: string;
  sku: string;
  name: string;
  unitCost: string;
  quantity: number;
};

type Feedback = { kind: "success" | "error"; message: string } | null;
type StockAction = { product: Product; type: "RECEIPT" | "ISSUE" } | null;

async function responseError(response: Response) {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return body.error ?? "The request could not be completed.";
}

export function InventoryClient() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [search, setSearch] = useState("");
  const [showProductForm, setShowProductForm] = useState(false);
  const [stockAction, setStockAction] = useState<StockAction>(null);
  const [stockQuantity, setStockQuantity] = useState("1");

  useEffect(() => {
    let active = true;
    fetch("/api/products")
      .then(async (response) => {
        if (!response.ok) throw new Error(await responseError(response));
        return (await response.json()) as { products: Product[] };
      })
      .then((body) => {
        if (active) setProducts(body.products);
      })
      .catch((error: unknown) => {
        if (active)
          setFeedback({
            kind: "error",
            message:
              error instanceof Error
                ? error.message
                : "Unable to load inventory.",
          });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const query = search.trim().toLowerCase();
  const filteredProducts = query
    ? products.filter((product) =>
        `${product.name} ${product.sku}`.toLowerCase().includes(query),
      )
    : products;

  const totalUnits = products.reduce(
    (sum, product) => sum + product.quantity,
    0,
  );
  const lowStock = products.filter((product) => product.quantity <= 5).length;

  async function addProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          sku: form.get("sku"),
          unitCost: form.get("unitCost"),
        }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const body = (await response.json()) as { product: Product };
      setProducts((current) =>
        [...current, body.product].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setShowProductForm(false);
      setFeedback({
        kind: "success",
        message: `${body.product.name} added to inventory.`,
      });
      formElement.reset();
    } catch (error) {
      setFeedback({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Unable to add product.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function updateStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stockAction) return;
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(
        `/api/products/${stockAction.product.id}/stock`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: stockAction.type,
            quantity: Number(stockQuantity),
          }),
        },
      );
      if (!response.ok) throw new Error(await responseError(response));
      const body = (await response.json()) as { balance: number };
      const verb = stockAction.type === "RECEIPT" ? "Received" : "Issued";
      setProducts((current) =>
        current.map((product) =>
          product.id === stockAction.product.id
            ? { ...product, quantity: body.balance }
            : product,
        ),
      );
      setFeedback({
        kind: "success",
        message: `${verb} ${stockQuantity} for ${stockAction.product.name}. New balance: ${body.balance}.`,
      });
      setStockAction(null);
      setStockQuantity("1");
    } catch (error) {
      setFeedback({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Unable to update stock.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-ink/10">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
          <a
            className="flex items-center gap-3"
            href="/"
            aria-label="Stockflow home"
          >
            <span className="grid size-9 place-items-center rounded-lg bg-leaf text-paper">
              <Boxes size={19} aria-hidden="true" />
            </span>
            <span className="text-lg font-semibold">stockflow</span>
          </a>
          <div className="flex items-center gap-3">
            <span className="text-sm text-ink/60">Inventory</span>
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm text-ink/70 hover:bg-ink/5 hover:text-ink"
              onClick={async () => {
                await fetch("/api/auth/logout", { method: "POST" });
                router.push("/login");
                router.refresh();
              }}
              type="button"
            >
              <LogOut size={15} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 pb-16 pt-9 sm:px-8 sm:pt-12">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="mb-2 text-sm font-medium text-leaf">OPERATIONS</p>
            <h1 className="text-3xl font-semibold sm:text-4xl">Inventory</h1>
            <p className="mt-2 text-sm text-ink/60">
              Products and stock levels for your organization.
            </p>
          </div>
          <button
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-leaf px-4 text-sm font-semibold text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
            onClick={() => setShowProductForm(true)}
            type="button"
          >
            <PackagePlus size={17} aria-hidden="true" />
            Add product
          </button>
        </div>

        {feedback && (
          <div
            className="mt-7 flex items-start gap-3 rounded-lg border border-leaf/30 bg-leaf/5 px-4 py-3 text-sm"
            role={feedback.kind === "error" ? "alert" : "status"}
            aria-live="polite"
          >
            {feedback.kind === "error" ? (
              <CircleAlert
                className="mt-0.5 shrink-0"
                size={17}
                aria-hidden="true"
              />
            ) : (
              <span
                className="mt-0.5 size-[17px] shrink-0 rounded-full bg-leaf"
                aria-hidden="true"
              />
            )}
            <p>{feedback.message}</p>
            <button
              className="ml-auto shrink-0 p-0.5 text-ink/60 hover:text-ink"
              onClick={() => setFeedback(null)}
              type="button"
              aria-label="Dismiss message"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        <section
          className="mt-9 grid grid-cols-2 border-y border-ink/10 py-5 sm:grid-cols-3"
          aria-label="Inventory summary"
        >
          <div className="border-r border-ink/10 pr-5">
            <p className="text-sm text-ink/60">Products</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {products.length}
            </p>
          </div>
          <div className="px-5 sm:border-r sm:border-ink/10">
            <p className="text-sm text-ink/60">Units on hand</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {totalUnits.toLocaleString()}
            </p>
          </div>
          <div className="col-span-2 mt-5 border-t border-ink/10 pt-5 sm:col-span-1 sm:mt-0 sm:border-0 sm:py-0 sm:pl-5">
            <p className="text-sm text-ink/60">Low stock · 5 or fewer</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {lowStock}
            </p>
          </div>
        </section>

        <section className="mt-9" aria-labelledby="products-heading">
          <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-lg font-semibold" id="products-heading">
              Products
            </h2>
            <label className="flex h-10 w-full items-center gap-2 rounded-lg border border-ink/15 px-3 sm:max-w-xs">
              <Search
                size={16}
                className="shrink-0 text-ink/50"
                aria-hidden="true"
              />
              <span className="sr-only">Search products</span>
              <input
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink/45"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name or SKU"
                value={search}
              />
            </label>
          </div>
          <div className="overflow-x-auto border-y border-ink/10">
            <table className="w-full min-w-[690px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink/10 text-xs font-medium uppercase text-ink/55">
                  <th className="py-3 pr-4">Product</th>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3 text-right">On hand</th>
                  <th className="px-4 py-3 text-right">Unit cost</th>
                  <th className="py-3 pl-4 text-right">Stock action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td className="py-12 text-center text-ink/60" colSpan={5}>
                      Loading inventory…
                    </td>
                  </tr>
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td className="py-14 text-center" colSpan={5}>
                      <p className="font-medium">
                        {products.length
                          ? "No matching products"
                          : "No products yet"}
                      </p>
                      <p className="mt-1 text-ink/60">
                        {products.length
                          ? "Try a different name or SKU."
                          : "Add a product to start tracking stock."}
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((product) => (
                    <tr
                      className="border-b border-ink/10 last:border-b-0"
                      key={product.id}
                    >
                      <td className="py-4 pr-4 font-medium">{product.name}</td>
                      <td className="px-4 py-4 font-mono text-xs text-ink/65">
                        {product.sku}
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums">
                        {product.quantity.toLocaleString()}
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums">
                        ${Number(product.unitCost).toFixed(2)}
                      </td>
                      <td className="py-3 pl-4">
                        <div className="flex justify-end gap-1">
                          <button
                            className="inline-flex size-9 items-center justify-center rounded-md text-leaf hover:bg-leaf/10 disabled:opacity-50"
                            disabled={busy}
                            onClick={() =>
                              setStockAction({ product, type: "RECEIPT" })
                            }
                            type="button"
                            title="Receive stock"
                            aria-label={`Receive stock for ${product.name}`}
                          >
                            <ArrowDownToLine size={17} aria-hidden="true" />
                          </button>
                          <button
                            className="inline-flex size-9 items-center justify-center rounded-md text-ink hover:bg-ink/5 disabled:opacity-50"
                            disabled={busy}
                            onClick={() =>
                              setStockAction({ product, type: "ISSUE" })
                            }
                            type="button"
                            title="Issue stock"
                            aria-label={`Issue stock for ${product.name}`}
                          >
                            <ArrowUpFromLine size={17} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {(showProductForm || stockAction) && (
        <div
          className="fixed inset-0 z-10 grid place-items-center bg-ink/35 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setShowProductForm(false);
              setStockAction(null);
            }
          }}
        >
          <section
            className="w-full max-w-md rounded-xl border border-ink/10 bg-paper p-6 shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
          >
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold" id="dialog-title">
                  {showProductForm
                    ? "Add product"
                    : stockAction?.type === "RECEIPT"
                      ? "Receive stock"
                      : "Issue stock"}
                </h2>
                {stockAction && (
                  <p className="mt-1 text-sm text-ink/60">
                    {stockAction.product.name} · {stockAction.product.sku}
                  </p>
                )}
              </div>
              <button
                className="rounded-md p-1 text-ink/60 hover:text-ink"
                onClick={() => {
                  setShowProductForm(false);
                  setStockAction(null);
                }}
                type="button"
                aria-label="Close dialog"
                disabled={busy}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            {showProductForm ? (
              <form className="space-y-4" onSubmit={addProduct}>
                <label className="block text-sm font-medium">
                  Product name
                  <input
                    className="mt-1.5 h-11 w-full rounded-lg border border-ink/15 bg-transparent px-3 font-normal"
                    name="name"
                    maxLength={160}
                    required
                    autoFocus
                  />
                </label>
                <label className="block text-sm font-medium">
                  SKU
                  <input
                    className="mt-1.5 h-11 w-full rounded-lg border border-ink/15 bg-transparent px-3 font-mono text-sm font-normal"
                    name="sku"
                    maxLength={64}
                    required
                  />
                </label>
                <label className="block text-sm font-medium">
                  Unit cost
                  <input
                    className="mt-1.5 h-11 w-full rounded-lg border border-ink/15 bg-transparent px-3 font-normal"
                    name="unitCost"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                  />
                </label>
                <p className="text-xs text-ink/60">
                  New products start at zero. Record received stock separately.
                </p>
                <button
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-leaf px-4 text-sm font-semibold text-paper disabled:opacity-50"
                  disabled={busy}
                  type="submit"
                >
                  {busy && (
                    <LoaderCircle
                      size={16}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  Create product
                </button>
              </form>
            ) : (
              <form className="space-y-5" onSubmit={updateStock}>
                <label className="block text-sm font-medium">
                  Quantity
                  <input
                    className="mt-1.5 h-11 w-full rounded-lg border border-ink/15 bg-transparent px-3 tabular-nums"
                    type="number"
                    min="1"
                    step="1"
                    max="2147483647"
                    value={stockQuantity}
                    onChange={(event) => setStockQuantity(event.target.value)}
                    required
                    autoFocus
                  />
                </label>
                {stockAction?.type === "ISSUE" && (
                  <p className="text-sm text-ink/60">
                    Available: {stockAction.product.quantity.toLocaleString()}{" "}
                    units
                  </p>
                )}
                <button
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-leaf px-4 text-sm font-semibold text-paper disabled:opacity-50"
                  disabled={busy}
                  type="submit"
                >
                  {busy && (
                    <LoaderCircle
                      size={16}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  {stockAction?.type === "RECEIPT"
                    ? "Confirm receipt"
                    : "Confirm issue"}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

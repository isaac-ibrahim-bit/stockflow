import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth";
import { InventoryClient } from "./inventory-client";

export default async function Home() {
  if (!(await getAuthContext())) redirect("/login");
  return <InventoryClient />;
}

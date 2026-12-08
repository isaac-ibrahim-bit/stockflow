import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth";
import { AuthForm } from "../auth-form";

export const metadata = { title: "Create account | Stockflow" };

export default async function RegisterPage() {
  if (await getAuthContext()) redirect("/");
  return <AuthForm mode="register" />;
}

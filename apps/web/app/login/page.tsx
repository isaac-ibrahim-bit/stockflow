import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth";
import { AuthForm } from "../auth-form";

export const metadata = { title: "Sign in | Stockflow" };

export default async function LoginPage() {
  if (await getAuthContext()) redirect("/");
  return <AuthForm mode="login" />;
}

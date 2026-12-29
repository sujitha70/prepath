import { redirect } from "next/navigation";

// The reset flow lives inside /login; keep the old URL working instead of 404ing.
export default function ForgotPage() {
  redirect("/login?mode=forgot");
}

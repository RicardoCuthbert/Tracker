import { redirect } from "next/navigation";
import { PrototypeProvider } from "@/features/prototype/context";
import { Shell } from "@/features/prototype/shell";
import { jakartaDate } from "@/lib/prototype";

export const dynamic = "force-dynamic";
export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  // Sample budgets/goals/settings are a design reference for `next dev` only; production never shows invented balances.
  if (process.env.NODE_ENV === "production") redirect("/workspaces");
  return <PrototypeProvider today={jakartaDate(new Date())}><Shell>{children}</Shell></PrototypeProvider>;
}

import type { Metadata } from "next";
import { SecuritySection } from "@/features/admin/components/SecuritySection";

export const metadata: Metadata = { title: "Seguridad · Admin" };

export default function AdminSecurityPage() {
  return <SecuritySection />;
}

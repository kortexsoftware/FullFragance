import type { Metadata } from "next";
import { RipleyImportSection } from "@/features/admin/components/RipleyImportSection";

export const metadata: Metadata = { title: "Subir Ripley · Admin" };

export default function AdminRipleyImportPage() {
  return <RipleyImportSection />;
}

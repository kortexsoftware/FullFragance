import type { Metadata } from "next";
import { Footer } from "@/shared/components/Footer";
import { Header } from "@/shared/components/Header";
import { PageHeader } from "@/shared/components/PageHeader";
import { FeatureTabs } from "@/shared/components/FeatureTabs";
import { api } from "@/shared/api/client";
import { NotesExplorer } from "@/features/notes/components/NotesExplorer";
import { cleanNoteGender, cleanNoteIds, noteNames, notesShareUrl } from "@/features/notes/domain/notePreferences";

export const revalidate = 3600;

const baseMetadata: Metadata = {
  title: "Busca perfumes por notas que te gustan | FullFragance",
  description:
    "Elige tus notas olfativas favoritas, como vainilla, jazmín o bergamota, y descubre perfumes reales con precios para comparar en Chile.",
  alternates: { canonical: "/notas" },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = await searchParams;
  const ids = cleanNoteIds(first(params.notes));
  if (!ids.length) return baseMetadata;
  const gender = cleanNoteGender(first(params.genero));
  const [notes, result] = await Promise.all([
    api.notes().catch(() => []),
    api.recommendationsByNotes(ids, { gender, limit: 12 }).catch(() => null),
  ]);
  const names = noteNames(notes, ids);
  const picked = names.length ? names.join(", ") : "notas favoritas";
  const count = result?.total ? ` (${result.total} ${result.total === 1 ? "perfume" : "perfumes"})` : "";
  const title = `Perfumes con ${picked}${count} | FullFragance`;
  const description = `Descubre perfumes que coinciden con ${picked}. Compara precios reales entre tiendas en Chile.`;
  const url = notesShareUrl(ids, gender);
  return {
    ...baseMetadata,
    title,
    description,
    alternates: { canonical: "/notas" },
    robots: { index: false, follow: true },
    openGraph: { title, description, url },
    twitter: { card: "summary", title, description },
  };
}

export default async function NotesPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const initialSelectedIds = cleanNoteIds(first(params.notes));
  const initialGender = cleanNoteGender(first(params.genero));
  const [notes, initialResult] = await Promise.all([
    api.notes().catch(() => []),
    initialSelectedIds.length ? api.recommendationsByNotes(initialSelectedIds, { gender: initialGender, limit: 12 }).catch(() => null) : Promise.resolve(null),
  ]);

  return <>
    <Header />
    <main>
      <PageHeader
        title="Busca por notas que te gustan"
        description="Marca las notas que te atraen y te mostraremos perfumes reales que combinan con ellas, con precios para comparar."
      />
      <div className="container">
        <FeatureTabs active="dashboard" />
        <NotesExplorer
          notes={notes}
          initialSelectedIds={initialSelectedIds}
          initialGender={initialGender}
          initialResult={initialResult}
        />
      </div>
    </main>
    <Footer compact />
  </>;
}

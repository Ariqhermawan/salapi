import CauseV1CausesScreen from "@/components/screens/CauseV1CausesScreen";
import PrototypeCausesScreen from "@/components/screens/PrototypeCausesScreen";
import { isLocalPreview } from "@/lib/local-preview";

export const metadata = { title: "Causes by category · Salapi" };

export default async function CauseCategoryPage({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  return isLocalPreview ? <PrototypeCausesScreen categorySlugParam={category} /> : <CauseV1CausesScreen categorySlugParam={category} />;
}

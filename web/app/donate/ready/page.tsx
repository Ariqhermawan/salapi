import ReadyFrame from "@/components/web/ReadyFrame";

export const metadata = { title: "Donate · Salapi", robots: { index: false } };

/** The empty page Quick donate's frame waits on (lib/ui/ready-frame.ts). */
export default function ReadyPage() {
  return <ReadyFrame />;
}

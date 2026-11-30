import { readArisanGathering, saveArisanGathering } from "@/lib/server/arisanGatherings";
import { gatheringRequest, gatheringResponse, invalidRequest } from "./http";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const contractId = query.get("contractId");
  if ([...query.keys()].some(key => key !== "kind" && key !== "roomId" && key !== "contractId") || query.getAll("kind").length !== 1 || query.getAll("roomId").length !== 1
    || query.getAll("contractId").length > 1 || !/^[1-9]\d{0,9}$/.test(query.get("roomId") ?? "")
    || contractId !== null && !/^C[A-Z2-7]{55}$/.test(contractId)) return invalidRequest();
  return gatheringResponse(await readArisanGathering({ kind: query.get("kind"), roomId: Number(query.get("roomId")), ...(contractId ? { contractId } : {}) }));
}
export async function POST(request: Request) {
  try { return gatheringResponse(await saveArisanGathering(await gatheringRequest(request))); } catch { return invalidRequest(); }
}

import "server-only";
import type { AdminCausesData } from "@/lib/admin-causes";

/** Every cause of every deployment, newest first. Being built. */
export async function loadAdminCauses(): Promise<AdminCausesData> { return { causes: null, log: [], problems: ["Daftar cause belum tersedia."], now: new Date() }; }

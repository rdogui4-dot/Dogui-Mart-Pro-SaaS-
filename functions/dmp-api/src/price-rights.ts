import { delegateRefusal } from "../../../src/domain/tarifs";
import { HttpError, roleOf, type Ctx, type Store } from "./store";

/** Droit délégué, rangé avec les droits de caisse de l'employé (`staff.posRights`). */
export const PRICE_RIGHT = "price";

export async function priceRole(store: Store, ctx: Ctx): Promise<"full" | "delegate" | "none"> {
  const role = roleOf(ctx.roles); if (role === "owner" || role === "manager") return "full";
  const staff = await store.get("staff", ctx.userId);
  if (!staff || staff.tenantId !== ctx.tenantId) return "none";
  try { return (JSON.parse(String(staff.posRights || "[]")) as string[]).includes(PRICE_RIGHT) ? "delegate" : "none"; } catch { return "none"; }
}
/** Point unique : tout changement d'un prix de vente existant passe par ici. */
export async function assertPriceChange(store: Store, ctx: Ctx, oldPrice: number, newPrice: number, cost: number): Promise<void> {
  const r = await priceRole(store, ctx);
  if (r === "none") throw new HttpError(403, "Modifier un prix de vente est réservé au propriétaire, au gérant ou à un délégué aux prix.");
  if (r === "delegate") { const no = delegateRefusal(oldPrice, newPrice, cost); if (no) throw new HttpError(403, no); }
}
export const cleanReason = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 200);

import { createHash } from "node:crypto";
import { delegateRefusal, parseSettings, type PriceSettings } from "../../../src/domain/tarifs";
import { HttpError, roleOf, type Ctx, type Store } from "./store";

/** Droit délégué, rangé avec les droits de caisse de l'employé (`staff.posRights`). */
export const PRICE_RIGHT = "price";

export async function priceRole(store: Store, ctx: Ctx): Promise<"full" | "delegate" | "none"> {
  const role = roleOf(ctx.roles); if (role === "owner" || role === "manager") return "full";
  const staff = await store.get("staff", ctx.userId);
  if (!staff || staff.tenantId !== ctx.tenantId) return "none";
  try { return (JSON.parse(String(staff.posRights || "[]")) as string[]).includes(PRICE_RIGHT) ? "delegate" : "none"; } catch { return "none"; }
}
const short = (prefix: string, v: string) => `${prefix}${createHash("sha1").update(v).digest("hex").slice(0, 30)}`;
/** Réglages tarifaires de la boutique, rangés au journal (une ligne par boutique, sans colonne nouvelle). */
export const rowId = (prefix: string, v: string) => short(prefix, v);
export const settingsId = (ctx: Ctx) => short("tr", `${ctx.tenantId}|${ctx.shopId}`);
export async function priceSettings(store: Store, ctx: Ctx): Promise<PriceSettings> {
  const row = await store.get("audit_log", settingsId(ctx));
  try { return parseSettings(row && row.tenantId === ctx.tenantId ? JSON.parse(String(row.detail)) : null); } catch { return parseSettings(null); }
}
/** Motif lié à une ligne d'historique des prix. */
export const reasonId = (historyId: string) => short("pm", historyId);
export async function noteReason(store: Store, ctx: Ctx, historyId: string, reason: string): Promise<void> {
  if (reason) await store.create("audit_log", reasonId(historyId), ctx.tenantId, { tenantId: ctx.tenantId, shopId: ctx.shopId, userId: ctx.userId, action: "price.reason", detail: reason });
}
/** Point unique : tout changement d'un prix de vente existant passe par ici. */
export async function assertPriceChange(store: Store, ctx: Ctx, oldPrice: number, newPrice: number, cost: number): Promise<void> {
  const r = await priceRole(store, ctx);
  if (r === "none") throw new HttpError(403, "Modifier un prix de vente est réservé au propriétaire, au gérant ou à un délégué aux prix.");
  if (r === "delegate") { const no = delegateRefusal(oldPrice, newPrice, cost, (await priceSettings(store, ctx)).delegateMaxPct); if (no) throw new HttpError(403, no); }
}
export const cleanReason = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 200);

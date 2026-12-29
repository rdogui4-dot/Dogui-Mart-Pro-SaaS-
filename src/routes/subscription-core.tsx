import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Entitlement, Period, Plan } from "@/domain/subscriptions";
import { bannerMessage, type ReminderLevel } from "@/domain/reminders";

/** Partie légère de l'abonnement (état, relance d'expiration) : chargée avec l'application. L'écran complet (formules, reçus, QR de paiement) est dans subscription.tsx, chargé à la demande. */
export type SubInfo = {
  entitlement: Entitlement; plans: Plan[]; usage: { shops: number; users: number; products: number };
  /** Formules dont la plateforme a configuré le lien Selar (un produit Selar par formule ; la période se choisit sur la page Selar). */
  available: Record<string, boolean>;
  payments: { id: string; plan: string; period: Period; count: number; amount: number; provider: string; status: string; reference: string; url?: string; note?: string; endsAt?: string; createdAt: string }[];
};
export const useSubscription = () => {
  const { session } = useSession(); const s = session!;
  return useQuery({ queryKey: ["subscription", s.tenantId], queryFn: () => api<SubInfo>(s, "subscription.get"), staleTime: 60_000, enabled: !!s });
};

const BANNER_TONE: Record<ReminderLevel, string> = { none: "", info: "bg-info-bg text-info", warning: "bg-warn-bg text-warn", urgent: "bg-warn-bg text-warn", grace: "bg-bad-bg text-bad", locked: "bg-bad-bg text-bad" };
const dismissKey = (tenantId: string, level: string) => `dmp.remind.${tenantId}.${level}.${new Date().toISOString().slice(0, 10)}`;
const wasDismissed = (k: string) => { try { return localStorage.getItem(k) === "1"; } catch { return false; } };

/** Relance d'expiration affichée dans l'application. Les rappels d'information et d'avertissement se masquent pour la journée ;
 *  les rappels urgents, de grâce et d'accès suspendu restent visibles. Le message dépend de la période (un abonnement « jour » est relancé dans ses dernières heures). */
export function SubscriptionBanner() {
  const { session } = useSession();
  const { data } = useSubscription();
  const [, force] = useState(0);
  if (!data || !session) return null;
  const m = bannerMessage(data.entitlement, session.role === "owner");
  if (!m) return null;
  const key = dismissKey(session.tenantId, m.level);
  const dismissible = m.level === "info" || m.level === "warning";
  if (dismissible && wasDismissed(key)) return null;
  return (
    <div role="status" className={`text-sm py-1.5 px-3 flex items-center justify-center gap-3 ${BANNER_TONE[m.level]}`}>
      <span className="text-center">{m.text}</span>
      {dismissible && <button aria-label="Masquer pour aujourd'hui" className="font-bold px-1" onClick={() => { try { localStorage.setItem(key, "1"); } catch { /* navigation privée */ } force((n) => n + 1); }}>×</button>}
    </div>
  );
}

import { HttpError, type BatchOp, type Row, type Store } from "./store";
import { readRoles } from "./permissions";
/** Store en mémoire pour les tests. */
export class MemoryStore implements Store {
  /** Valeurs par défaut des nouvelles lignes, par table (tests uniquement : la production ne s'en sert pas). */
  static defaults: Record<string, Record<string, unknown>> = {};
  tables = new Map<string, Map<string, Row>>();
  members = new Map<string, string[]>();
  private t(n: string) { if (!this.tables.has(n)) this.tables.set(n, new Map()); return this.tables.get(n)!; }
  async membership(tenantId: string, userId: string) { const r = this.members.get(`${tenantId}:${userId}`); return r ? { roles: r } : null; }
  async get(table: string, id: string) { const r = this.t(table).get(id); return r ? { ...r } : null; }
  async list(table: string, where: Record<string, string | number | boolean>, limit = 100) {
    return [...this.t(table).values()].filter((r) => Object.entries(where).every(([k, v]) => r[k] === v)).slice(0, limit).map((r) => ({ ...r }));
  }
  async scan(table: string, where: Record<string, string | number | boolean>, opts: { range?: { field: string; from?: string; to?: string }; maxRows?: number; orderBy?: string } = {}) {
    const max = opts.maxRows ?? 10_000; const r = opts.range;
    const all = [...this.t(table).values()].filter((x) => Object.entries(where).every(([k, v]) => x[k] === v)
      && (!r || ((r.from === undefined || String(x[r.field] ?? "") >= r.from) && (r.to === undefined || String(x[r.field] ?? "") < r.to))));
    if (opts.orderBy) all.sort((a, b) => String(a[opts.orderBy!] ?? "").localeCompare(String(b[opts.orderBy!] ?? "")));
    return { rows: all.slice(0, max).map((x) => ({ ...x })), truncated: all.length > max };
  }
  /** Rôles autorisés à lire chaque ligne, calculés par la même politique que la production. */
  perms = new Map<string, string[]>();
  async create(table: string, id: string, tenantId: string, data: Record<string, unknown>) {
    if (this.t(table).has(id)) return false;
    this.perms.set(`${table}/${id}`, readRoles(table, tenantId, data, id));
    this.t(table).set(id, { ...(MemoryStore.defaults[table] ?? {}), ...(table === "price_history" ? { $createdAt: new Date().toISOString() } : {}), ...data, $id: id }); return true;
  }
  /** Émule la transaction Appwrite : contrôle préalable (doublons, lignes absentes) puis application ; l'échec d'un contrôle n'écrit RIEN. Un crochet de test permet de simuler une panne en cours de lot. */
  failBatchAfter: number | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  /** Une transaction à la fois (comme le validateur Appwrite) : contrôle + application indivisibles. */
  batch(ops: BatchOp[]): Promise<void> { const run = this.chain.then(() => this.batchNow(ops)); this.chain = run.catch(() => undefined); return run; }
  private async batchNow(ops: BatchOp[]) {
    const seen = new Set<string>(); for (const o of ops) { const k = `${o.table}/${o.id}`; if (o.kind === "create") { if (this.t(o.table).has(o.id) || seen.has(k)) throw new HttpError(409, "Conflit d'écriture : la ligne existe déjà"); seen.add(k); } else if (o.kind === "update" && !this.t(o.table).has(o.id) && !seen.has(k)) throw new HttpError(404, "Ligne introuvable"); }
    if (this.failBatchAfter !== null) { const n = this.failBatchAfter; this.failBatchAfter = null; if (n < ops.length) throw new Error("Panne simulée pendant la transaction : rien n'est appliqué"); }
    for (const o of ops) { if (o.kind === "create") await this.create(o.table, o.id, o.tenantId, o.data); else if (o.kind === "update") await this.update(o.table, o.id, o.data); else await this.remove(o.table, o.id); }
  }
  async remove(table: string, id: string) { this.t(table).delete(id); this.perms.delete(`${table}/${id}`); }
  files = new Map<string, { data: Uint8Array; name: string; mime: string; readRoles: string[] }>();
  async putFile(fileId: string, data: Uint8Array, name: string, mime: string, readRoles: string[]) { this.files.set(fileId, { data, name, mime, readRoles }); }
  async deleteFile(fileId: string) { this.files.delete(fileId); }
  async fileInfo(fileId: string) { const f = this.files.get(fileId); return f ? { name: f.name, mime: f.mime, readRoles: f.readRoles } : null; }
  async readFile(fileId: string) { return this.files.get(fileId)?.data ?? null; }
  labels = new Map<string, string[]>();
  async setLabels(userId: string, labels: string[]) { this.labels.set(userId, labels); }
  /** Rôles d'authentification d'un utilisateur, comme Appwrite les calcule : compte, rôles d'équipe, étiquettes. */
  rolesOf(userId: string): string[] {
    const r = [`user:${userId}`, ...(this.labels.get(userId) ?? []).map((l) => `label:${l}`)];
    for (const [k, roles] of this.members) { const [tenant, uid] = k.split(":"); if (uid === userId) r.push(`team:${tenant}`, ...roles.map((x) => `team:${tenant}/${x}`)); }
    return r;
  }
  /** Lignes d'une table que cet utilisateur pourrait lire en interrogeant directement l'API (aucune écriture possible). */
  readableBy(userId: string, table: string): Row[] {
    const mine = new Set(this.rolesOf(userId));
    return this.rows(table).filter((row) => (this.perms.get(`${table}/${row.$id}`) ?? []).some((p) => mine.has(p)));
  }
  async update(table: string, id: string, data: Record<string, unknown>) {
    const r = this.t(table).get(id); if (!r) throw new Error("introuvable"); Object.assign(r, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))); // comme Appwrite : une clé absente (undefined) ne modifie pas la colonne
  }
  users = new Map<string, { email: string; password: string; active: boolean; name: string }>();
  async importUser(a: { userId: string; email: string; name: string; passwordHash: string }) {
    if (this.users.has(a.userId) || [...this.users.values()].some((u) => u.email === a.email)) throw new HttpError(409, "Identifiant déjà utilisé");
    this.users.set(a.userId, { email: a.email, password: a.passwordHash, active: true, name: a.name });
  }
  async createUser(a: { userId: string; email: string; password: string; name: string }) {
    if ([...this.users.values()].some((u) => u.email === a.email)) throw new HttpError(409, "Identifiant déjà utilisé");
    this.users.set(a.userId, { email: a.email, password: a.password, active: true, name: a.name });
  }
  async deleteUser(userId: string) { this.users.delete(userId); }
  ownerNames = new Map<string, string>();
  async listOwners(tenantId: string) {
    return [...this.members].filter(([k, roles]) => k.startsWith(`${tenantId}:`) && roles.includes("owner"))
      .map(([k]) => { const userId = k.slice(tenantId.length + 1); return { userId, name: this.ownerNames.get(userId) ?? userId, email: `${userId}@example.test` }; });
  }
  /** Comptes dont les sessions ont été fermées (tests). */
  revoked: string[] = [];
  async revokeUserSessions(userId: string) { this.revoked.push(userId); return this.security.get(userId)?.sessions24h ?? 0; }
  async setUserActive(userId: string, active: boolean) { const u = this.users.get(userId); if (u) u.active = active; }
  async setPassword(userId: string, password: string) { const u = this.users.get(userId); if (u) u.password = password; }
  /** Sécurité simulée par compte (tests) ; défaut : jamais connecté, sans double authentification. */
  security = new Map<string, { lastLogin: string | null; sessions24h: number; mfa: boolean }>();
  async userSecurity(userId: string) { return this.security.get(userId) ?? { lastLogin: null, sessions24h: 0, mfa: false }; }
  /** Annuaire simulé (tests) : empreintes fournies par `hashes` (userId → empreinte PHC). */
  hashes = new Map<string, string>();
  async userDirectory(tenantId: string) {
    return [...this.members].filter(([k]) => k.startsWith(`${tenantId}:`)).map(([k, roles]) => { const userId = k.slice(tenantId.length + 1); const u = this.users.get(userId);
      return { userId, email: u?.email ?? `${userId}@example.test`, name: u?.name ?? this.ownerNames.get(userId) ?? userId, active: u?.active !== false, labels: this.labels.get(userId) ?? [], roles, passwordHash: this.hashes.get(userId) ?? null, passwordUpdatedAt: null }; });
  }
  failAddMember = false;
  async addMember(tenantId: string, userId: string, roles: string[]) { if (this.failAddMember) throw new Error("boom"); this.members.set(`${tenantId}:${userId}`, roles); }
  async setMemberRoles(tenantId: string, userId: string, roles: string[]) { this.members.set(`${tenantId}:${userId}`, roles); }
  async removeMember(tenantId: string, userId: string) { this.members.delete(`${tenantId}:${userId}`); }
  /** Raccourci de test : membre + fiche employé affectée à des boutiques. */
  async grant(tenantId: string, userId: string, roles: string[], shopIds: string[]) {
    this.addMemberSync(tenantId, userId, roles);
    if (!roles.includes("owner")) await this.create("staff", userId, tenantId, { tenantId, userId, name: userId, role: roles[0], shopIds: JSON.stringify(shopIds), active: true });
  }
  private addMemberSync(tenantId: string, userId: string, roles: string[]) { this.members.set(`${tenantId}:${userId}`, roles); }
  async addShop(tenantId: string, shopId: string, name = shopId) { await this.create("shops", shopId, tenantId, { tenantId, name, vatRatePct: 18 }); }
  rows(table: string) { return [...this.t(table).values()]; }
}

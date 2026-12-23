import { v, Infer } from "convex/values";
import { query, mutation, internalMutation, MutationCtx, QueryCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { gateForWrite, scoreItem, NAME_COVER_FOR_WRITE, AMBIGUITY_RATIO } from "./lib/match";
import { snapshot, changeKind } from "./schema";
import { requireMember } from "./members";

// Every rule lives in the core functions below. The web app's queries and
// mutations and the iMessage agent (convex/textAgent.ts) both call them, so a
// text message can never do something the web app would refuse.

const DAY = 24 * 60 * 60 * 1000;
type Snapshot = Infer<typeof snapshot>;
type ChangeKind = Infer<typeof changeKind>;
type Member = Doc<"members">;

function snap(item: Doc<"items">): Snapshot {
  return {
    name: item.name,
    place: item.place,
    room: item.room,
    notes: item.notes,
    surprise: item.surprise,
    lentTo: item.lentTo,
    archived: item.archived,
    placeSetAt: item.placeSetAt,
  };
}

/** Items this member may see. Kids never see surprise items, on reads or writes. */
function canSee(member: Member, item: Doc<"items">) {
  return member.role === "adult" || !item.surprise;
}

async function liveItems(ctx: QueryCtx, member: Member) {
  const all = await ctx.db
    .query("items")
    .withIndex("by_archived", (q) => q.eq("archived", false))
    .take(1000);
  return all.filter((i) => canSee(member, i));
}

type Actor = { id: string; name: string };
function actorOf(m: Member): Actor {
  return { id: m._id, name: m.name };
}

/** The only path that changes an item. Every change gets a journal entry. */
async function applyChange(
  ctx: MutationCtx,
  item: Doc<"items">,
  patch: Partial<Snapshot>,
  kind: ChangeKind,
  actor: Actor,
) {
  const before = snap(item);
  const after: Snapshot = { ...before, ...patch };
  await ctx.db.replace("items", item._id, { ...after, lastRemindedOn: item.lastRemindedOn });
  await ctx.db.insert("journal", { itemId: item._id, kind, before, after, actor: actor.id, actorName: actor.name });
  return after;
}

async function createItem(ctx: MutationCtx, fields: Snapshot, actor: Actor) {
  const itemId = await ctx.db.insert("items", fields);
  await ctx.db.insert("journal", { itemId, kind: "create", before: null, after: fields, actor: actor.id, actorName: actor.name });
  return itemId;
}

function ageDays(at: number | undefined, now: number) {
  return at === undefined ? null : Math.floor((now - at) / DAY);
}

// ---------- Reads: may guess, must say when unsure ----------

export async function findCore(ctx: QueryCtx, me: Member, q: string, now?: number) {
  const t = now ?? Date.now();
  const scored = (await liveItems(ctx, me))
    .map((item) => ({ item, s: scoreItem(q, item) }))
    .filter((h) => h.s.score > 0)
    .sort((a, b) => b.s.score - a.s.score)
    .slice(0, 3);
  if (scored.length === 0) return { found: false as const, hits: [] };
  const close = scored.length > 1 && scored[1].s.score >= scored[0].s.score * AMBIGUITY_RATIO;
  return {
    found: true as const,
    hits: scored.map(({ item, s }, i) => ({
      id: item._id,
      name: item.name,
      place: item.place ?? null,
      room: item.room ?? null,
      surprise: item.surprise,
      lentTo: item.lentTo ?? null,
      overdueDays:
        item.lentTo?.dueAt && item.lentTo.dueAt < t ? Math.floor((t - item.lentTo.dueAt) / DAY) : 0,
      placeAgeDays: ageDays(item.placeSetAt, t),
      matchedOn: s.matchedOn,
      unsure: s.matchedOn !== "name" || s.nameCover < NAME_COVER_FOR_WRITE || (i === 0 && close),
    })),
  };
}

export const find = query({
  args: { q: v.string(), now: v.optional(v.number()) },
  handler: async (ctx, { q, now }) => findCore(ctx, await requireMember(ctx), q, now),
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireMember(ctx);
    const items = await liveItems(ctx, me);
    return items.sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const history = query({
  args: { itemId: v.id("items") },
  handler: async (ctx, { itemId }) => {
    const me = await requireMember(ctx);
    const item = await ctx.db.get("items", itemId);
    if (!item || !canSee(me, item)) return [];
    return await ctx.db
      .query("journal")
      .withIndex("by_item", (q) => q.eq("itemId", itemId))
      .order("desc")
      .take(50);
  },
});

export async function overdueCore(ctx: QueryCtx, me: Member, now?: number) {
  const t = now ?? Date.now();
  return (await liveItems(ctx, me))
    .filter((i) => i.lentTo?.dueAt !== undefined && i.lentTo.dueAt < t)
    .map((i) => ({
      id: i._id,
      name: i.name,
      person: i.lentTo!.person,
      overdueDays: Math.floor((t - i.lentTo!.dueAt!) / DAY),
    }));
}

export const overdue = query({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, { now }) => overdueCore(ctx, await requireMember(ctx), now),
});

export const pendingProposals = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireMember(ctx);
    const pending = await ctx.db
      .query("proposals")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .order("desc")
      .take(20);
    const withItems = await Promise.all(
      pending.map(async (p) => ({
        ...p,
        candidateItems: (await Promise.all(p.candidates.map((id) => ctx.db.get("items", id)))).filter(
          (c): c is Doc<"items"> => c !== null && canSee(me, c),
        ),
      })),
    );
    return withItems.filter((p) => p.candidateItems.length > 0);
  },
});

/** The newest pending proposal this member raised, with the candidates they may see, in order. */
export async function latestOwnProposal(ctx: QueryCtx, me: Member) {
  const pending = await ctx.db
    .query("proposals")
    .withIndex("by_status", (q) => q.eq("status", "pending"))
    .order("desc")
    .take(20);
  const mine = pending.find((p) => p.actor === me._id);
  if (!mine) return null;
  const items = (await Promise.all(mine.candidates.map((id) => ctx.db.get("items", id)))).filter(
    (c): c is Doc<"items"> => c !== null && !c.archived && canSee(me, c),
  );
  return { proposal: mine, items };
}

// ---------- Writes: act only on a clear name match ----------

export type WriteResult =
  | { ok: true; action: string; itemId: Id<"items">; message: string }
  | { ok: false; code: "not_found" | "already_lent" | "not_lent"; message: string }
  | {
      ok: false;
      code: "needs_confirmation";
      proposalId: Id<"proposals">;
      candidates: string[];
      message: string;
    };

async function propose(
  ctx: MutationCtx,
  request: string,
  queryText: string,
  action: Doc<"proposals">["action"],
  candidates: Doc<"items">[],
  actor: Actor,
): Promise<WriteResult> {
  const proposalId = await ctx.db.insert("proposals", {
    request,
    query: queryText,
    action,
    candidates: candidates.map((c) => c._id),
    status: "pending",
    actor: actor.id,
  });
  const names = candidates.map((c) => c.name);
  return {
    ok: false,
    code: "needs_confirmation",
    proposalId,
    candidates: names,
    message: `"${queryText}" could mean ${names.join(" or ")}. Nothing changed yet; pick one to confirm.`,
  };
}

export type SaveArgs = { name: string; place: string; room?: string; notes?: string; surprise?: boolean };

export async function saveCore(ctx: MutationCtx, me: Member, a: SaveArgs): Promise<WriteResult> {
  const actor = actorOf(me);
  const now = Date.now();
  const gate = gateForWrite(a.name, await liveItems(ctx, me));
  if (gate.kind === "ambiguous") {
    return propose(
      ctx,
      `${a.name} -> ${a.place}`,
      a.name,
      { kind: "move", place: a.place, room: a.room },
      gate.candidates,
      actor,
    );
  }
  if (gate.kind === "none") {
    const itemId = await createItem(
      ctx,
      {
        name: a.name.trim(),
        place: a.place,
        room: a.room,
        notes: a.notes,
        // Only an adult can file something as a surprise.
        surprise: me.role === "adult" ? (a.surprise ?? false) : false,
        archived: false,
        placeSetAt: now,
      },
      actor,
    );
    return { ok: true, action: "created", itemId, message: `Saved: ${a.name} is in ${a.place}.` };
  }
  const item = gate.item;
  const from = item.place;
  await applyChange(ctx, item, { place: a.place, room: a.room ?? item.room, placeSetAt: now }, "move", actor);
  return {
    ok: true,
    action: "moved",
    itemId: item._id,
    message: from
      ? `Updated: ${item.name} is now in ${a.place}, no longer in ${from}.`
      : `Saved: ${item.name} is in ${a.place}.`,
  };
}

export const save = mutation({
  args: {
    name: v.string(),
    place: v.string(),
    room: v.optional(v.string()),
    notes: v.optional(v.string()),
    surprise: v.optional(v.boolean()),
  },
  handler: async (ctx, a): Promise<WriteResult> => saveCore(ctx, await requireMember(ctx), a),
});

async function doLend(ctx: MutationCtx, item: Doc<"items">, to: string, days: number | undefined, actor: Actor) {
  const now = Date.now();
  await applyChange(
    ctx,
    item,
    { lentTo: { person: to, since: now, dueAt: days ? now + days * DAY : undefined } },
    "lend",
    actor,
  );
}

export type LendArgs = { name: string; to: string; days?: number };

export async function lendCore(ctx: MutationCtx, me: Member, a: LendArgs): Promise<WriteResult> {
  const actor = actorOf(me);
  const gate = gateForWrite(a.name, await liveItems(ctx, me));
  if (gate.kind === "ambiguous") {
    return propose(ctx, `lend ${a.name} to ${a.to}`, a.name, { kind: "lend", to: a.to, days: a.days }, gate.candidates, actor);
  }
  if (gate.kind === "none") {
    const now = Date.now();
    const itemId = await createItem(
      ctx,
      {
        name: a.name.trim(),
        surprise: false,
        archived: false,
        lentTo: { person: a.to, since: now, dueAt: a.days ? now + a.days * DAY : undefined },
      },
      actor,
    );
    return { ok: true, action: "lent_new", itemId, message: `Saved a new entry: ${a.name}, lent to ${a.to}.` };
  }
  const item = gate.item;
  if (item.lentTo) {
    return {
      ok: false,
      code: "already_lent",
      message: `${item.name} is already with ${item.lentTo.person}. Mark it returned first.`,
    };
  }
  await doLend(ctx, item, a.to, a.days, actor);
  return { ok: true, action: "lent", itemId: item._id, message: `Saved: ${a.to} has ${item.name}.` };
}

export const lend = mutation({
  args: { name: v.string(), to: v.string(), days: v.optional(v.number()) },
  handler: async (ctx, a): Promise<WriteResult> => lendCore(ctx, await requireMember(ctx), a),
});

export async function returnCore(ctx: MutationCtx, me: Member, name: string): Promise<WriteResult> {
  const actor = actorOf(me);
  const gate = gateForWrite(name, await liveItems(ctx, me));
  if (gate.kind === "ambiguous") {
    return propose(ctx, `return ${name}`, name, { kind: "return" }, gate.candidates, actor);
  }
  if (gate.kind === "none") {
    return { ok: false, code: "not_found", message: `I don't have anything saved called "${name}".` };
  }
  const item = gate.item;
  if (!item.lentTo) return { ok: false, code: "not_lent", message: `${item.name} isn't lent out.` };
  await applyChange(ctx, item, { lentTo: undefined }, "return", actor);
  return { ok: true, action: "returned", itemId: item._id, message: `Back home: ${item.name}.` };
}

export const returnItem = mutation({
  args: { name: v.string() },
  handler: async (ctx, a): Promise<WriteResult> => returnCore(ctx, await requireMember(ctx), a.name),
});

export async function confirmCore(
  ctx: MutationCtx,
  me: Member,
  proposalId: Id<"proposals">,
  itemId: Id<"items">,
): Promise<WriteResult> {
  const who = actorOf(me);
  const p = await ctx.db.get("proposals", proposalId);
  if (!p || p.status !== "pending") throw new Error("Proposal is not pending.");
  if (!p.candidates.includes(itemId)) throw new Error("That item was not one of the candidates.");
  const item = await ctx.db.get("items", itemId);
  if (!item || item.archived || !canSee(me, item)) throw new Error("Item no longer exists.");
  const act = p.action;
  if (act.kind === "move") {
    await applyChange(ctx, item, { place: act.place, room: act.room ?? item.room, placeSetAt: Date.now() }, "move", who);
  } else if (act.kind === "lend") {
    if (item.lentTo) throw new Error(`${item.name} is already with ${item.lentTo.person}.`);
    await doLend(ctx, item, act.to, act.days, who);
  } else {
    if (!item.lentTo) throw new Error(`${item.name} isn't lent out.`);
    await applyChange(ctx, item, { lentTo: undefined }, "return", who);
  }
  await ctx.db.patch("proposals", proposalId, { status: "confirmed", resolvedItem: itemId });
  return { ok: true, action: `confirmed_${act.kind}`, itemId, message: `Done: ${act.kind} applied to ${item.name}.` };
}

export const confirmProposal = mutation({
  args: { proposalId: v.id("proposals"), itemId: v.id("items") },
  handler: async (ctx, { proposalId, itemId }): Promise<WriteResult> =>
    confirmCore(ctx, await requireMember(ctx), proposalId, itemId),
});

export async function rejectCore(ctx: MutationCtx, proposalId: Id<"proposals">) {
  const p = await ctx.db.get("proposals", proposalId);
  if (!p || p.status !== "pending") throw new Error("Proposal is not pending.");
  await ctx.db.patch("proposals", proposalId, { status: "rejected" });
}

export const rejectProposal = mutation({
  args: { proposalId: v.id("proposals") },
  handler: async (ctx, { proposalId }) => {
    await requireMember(ctx);
    await rejectCore(ctx, proposalId);
  },
});

/** Reverse the caller's latest change that has not been reversed. Writes a new entry; deletes nothing. */
export async function undoCore(ctx: MutationCtx, me: Member) {
  const recent = await ctx.db
    .query("journal")
    .withIndex("by_actor", (q) => q.eq("actor", me._id))
    .order("desc")
    .take(100);
  for (const entry of recent) {
    if (entry.kind === "undo") continue;
    const already = await ctx.db
      .query("journal")
      .withIndex("by_reverses", (q) => q.eq("reverses", entry._id))
      .first();
    if (already) continue;
    const item = await ctx.db.get("items", entry.itemId);
    if (!item) continue;
    const restored: Snapshot = entry.before ?? { ...snap(item), archived: true };
    await ctx.db.replace("items", item._id, { ...restored, lastRemindedOn: item.lastRemindedOn });
    await ctx.db.insert("journal", {
      itemId: item._id,
      kind: "undo",
      before: snap(item),
      after: restored,
      actor: me._id,
      actorName: me.name,
      reverses: entry._id,
    });
    return { ok: true as const, undid: entry.kind, item: item.name };
  }
  return { ok: false as const, message: "Nothing to undo." };
}

export const undo = mutation({
  args: {},
  handler: async (ctx) => undoCore(ctx, await requireMember(ctx)),
});

// ---------- Demo data: a made-up household ----------

export const seed = internalMutation({
  args: {},
  handler: async (ctx) => {
    if ((await ctx.db.query("items").first()) !== null) return "already seeded";
    const now = Date.now();
    const base = { surprise: false, archived: false };
    const rows: Snapshot[] = [
      { ...base, name: "passport", place: "blue file, top shelf", room: "bedroom", placeSetAt: now - 21 * DAY },
      { ...base, name: "kids' presents", place: "behind the winter blankets", room: "loft", notes: "Lego set and two books", surprise: true, placeSetAt: now - 3 * DAY },
      { ...base, name: "drill", place: "garage pegboard", room: "garage", lentTo: { person: "Ravi", since: now - 18 * DAY, dueAt: now - 4 * DAY } },
      { ...base, name: "spare car key", place: "bowl by the front door", room: "hall", placeSetAt: now - 40 * DAY },
      { ...base, name: "car keys", place: "hook in the kitchen", room: "kitchen", placeSetAt: now - 1 * DAY },
      { ...base, name: "birth certificates", place: "fire safe", room: "office", placeSetAt: now - 90 * DAY },
    ];
    for (const r of rows) await createItem(ctx, r, { id: "seed", name: "demo seed" });
    return `seeded ${rows.length}`;
  },
});

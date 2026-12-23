import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const lentTo = v.object({
  person: v.string(),
  since: v.number(),
  dueAt: v.optional(v.number()),
});

/** The fields of an item that a change can touch. Journal entries store these. */
export const snapshot = v.object({
  name: v.string(),
  place: v.optional(v.string()),
  room: v.optional(v.string()),
  notes: v.optional(v.string()),
  surprise: v.boolean(),
  lentTo: v.optional(lentTo),
  archived: v.boolean(),
  placeSetAt: v.optional(v.number()),
});

export const changeKind = v.union(
  v.literal("create"),
  v.literal("move"),
  v.literal("lend"),
  v.literal("return"),
  v.literal("rename"),
  v.literal("archive"),
  v.literal("undo"),
);

export default defineSchema({
  /** One deployment is one household. Roles: adult sees everything; kid never sees surprise items. */
  members: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    role: v.union(v.literal("adult"), v.literal("kid")),
    /** E.164. A text from this number acts as this member, with this member's role. */
    phone: v.optional(v.string()),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_phone", ["phone"]),

  items: defineTable({
    name: v.string(),
    place: v.optional(v.string()),
    room: v.optional(v.string()),
    notes: v.optional(v.string()),
    /** Hidden from kid accounts once auth lands (unit 3). */
    surprise: v.boolean(),
    lentTo: v.optional(lentTo),
    archived: v.boolean(),
    /** When the place was last stated. Answers report their age from this. */
    placeSetAt: v.optional(v.number()),
    /** Last day (YYYY-MM-DD, household time) an overdue reminder went out. */
    lastRemindedOn: v.optional(v.string()),
  }).index("by_archived", ["archived"]),

  /** Append-only. Nothing here is ever patched or deleted. */
  journal: defineTable({
    itemId: v.id("items"),
    kind: changeKind,
    before: v.union(snapshot, v.null()),
    after: snapshot,
    /** Member id as a string, or "seed". Undo only reverses the caller's own changes. */
    actor: v.string(),
    actorName: v.optional(v.string()),
    /** For an undo entry: the entry it reverses. */
    reverses: v.optional(v.id("journal")),
  })
    .index("by_item", ["itemId"])
    .index("by_actor", ["actor"])
    .index("by_reverses", ["reverses"]),

  /** Changes the gate would not make on its own. A person confirms one candidate. */
  proposals: defineTable({
    request: v.string(),
    action: v.union(
      v.object({ kind: v.literal("move"), place: v.string(), room: v.optional(v.string()) }),
      v.object({ kind: v.literal("lend"), to: v.string(), days: v.optional(v.number()) }),
      v.object({ kind: v.literal("return") }),
    ),
    query: v.string(),
    candidates: v.array(v.id("items")),
    status: v.union(v.literal("pending"), v.literal("confirmed"), v.literal("rejected")),
    resolvedItem: v.optional(v.id("items")),
    actor: v.string(),
  }).index("by_status", ["status"]),
});

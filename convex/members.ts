import { v } from "convex/values";
import { mutation, query, QueryCtx } from "./_generated/server";
import { Doc } from "./_generated/dataModel";
import { normalizePhone } from "./lib/photonFilter";

/** The signed-in household member, or null. One deployment is one household. */
export async function currentMember(ctx: QueryCtx): Promise<Doc<"members"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("members")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

export async function requireMember(ctx: QueryCtx): Promise<Doc<"members">> {
  const m = await currentMember(ctx);
  if (!m) throw new Error("Sign in and join the household first.");
  return m;
}

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { signedIn: false as const };
    const member = await currentMember(ctx);
    return { signedIn: true as const, member };
  },
});

/** First person in becomes an adult. Everyone after starts as a kid until an adult changes it. */
export const join = mutation({
  args: { displayName: v.optional(v.string()) },
  handler: async (ctx, { displayName }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Sign in first.");
    const existing = await currentMember(ctx);
    if (existing) return existing._id;
    const anyone = await ctx.db.query("members").first();
    const name = (displayName ?? identity.givenName ?? identity.name ?? "Member").trim().slice(0, 40);
    return await ctx.db.insert("members", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      role: anyone ? "kid" : "adult",
    });
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireMember(ctx);
    const all = await ctx.db.query("members").take(50);
    return all.map((m) => ({ _id: m._id, name: m.name, role: m.role, isMe: m._id === me._id, texts: !!m.phone }));
  },
});

/** Link (or with an empty string, unlink) the caller's own number for texting the household. */
export const linkPhone = mutation({
  args: { phone: v.string() },
  handler: async (ctx, { phone }) => {
    const me = await requireMember(ctx);
    if (phone.trim() === "") {
      await ctx.db.patch("members", me._id, { phone: undefined });
      return null;
    }
    const e164 = normalizePhone(phone);
    if (!e164) throw new Error("Use a full number, like +1 425 555 0100.");
    const taken = await ctx.db
      .query("members")
      .withIndex("by_phone", (q) => q.eq("phone", e164))
      .first();
    if (taken && taken._id !== me._id) throw new Error("That number is linked to someone else.");
    await ctx.db.patch("members", me._id, { phone: e164 });
    return e164;
  },
});

export async function memberByPhone(ctx: QueryCtx, phone: string): Promise<Doc<"members"> | null> {
  const e164 = normalizePhone(phone);
  if (!e164) return null;
  return await ctx.db
    .query("members")
    .withIndex("by_phone", (q) => q.eq("phone", e164))
    .first();
}

export const setRole = mutation({
  args: { memberId: v.id("members"), role: v.union(v.literal("adult"), v.literal("kid")) },
  handler: async (ctx, { memberId, role }) => {
    const me = await requireMember(ctx);
    if (me.role !== "adult") throw new Error("Only an adult can change roles.");
    if (memberId === me._id && role === "kid") {
      const adults = (await ctx.db.query("members").take(50)).filter((m) => m.role === "adult");
      if (adults.length <= 1) throw new Error("The household needs at least one adult.");
    }
    await ctx.db.patch("members", memberId, { role });
  },
});

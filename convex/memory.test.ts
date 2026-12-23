/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { gateForWrite, scoreItem } from "./lib/match";

const modules = import.meta.glob("./**/*.ts");
const ADULT = { tokenIdentifier: "test|adult", subject: "adult", name: "Pat" };
const KID = { tokenIdentifier: "test|kid", subject: "kid", name: "Sam" };

/** Seeded household, signed in as the first member (an adult). */
const setup = async () => {
  const base = convexTest(schema, modules);
  await base.mutation(internal.memory.seed, {});
  const t = base.withIdentity(ADULT);
  await t.mutation(api.members.join, {});
  return Object.assign(t, { base });
};

describe("match rules", () => {
  test("a word in notes is never a name match", () => {
    const presents = { name: "kids' presents", notes: "Lego set and two books" };
    expect(scoreItem("books", presents).matchedOn).toBe("notes_or_place");
    expect(gateForWrite("Harry Potter book", [presents]).kind).toBe("none");
    expect(gateForWrite("books", [presents]).kind).toBe("none");
  });

  test("close names are ambiguous, exact names are not", () => {
    const items = [{ name: "car keys" }, { name: "spare car key" }];
    expect(gateForWrite("car key", items).kind).toBe("ambiguous");
    expect(gateForWrite("car keys", items).kind).toBe("match");
  });
});

describe("the book and the presents", () => {
  test("lending a book that isn't saved creates a new entry and leaves the presents alone", async () => {
    const t = await setup();
    const r = await t.mutation(api.memory.lend, { name: "Harry Potter book", to: "Asha", days: 21 });
    expect(r).toMatchObject({ ok: true, action: "lent_new" });
    const presents = (await t.query(api.memory.list, {})).find((i) => i.name === "kids' presents")!;
    expect(presents.lentTo).toBeUndefined();
    expect(presents.place).toBe("behind the winter blankets");
  });

  test("a read may guess and says it is unsure", async () => {
    const t = await setup();
    const r = await t.query(api.memory.find, { q: "books" });
    expect(r.found).toBe(true);
    expect(r.hits[0]).toMatchObject({ name: "kids' presents", matchedOn: "notes_or_place", unsure: true });
  });

  test("returning something not saved is refused, not guessed", async () => {
    const t = await setup();
    const r = await t.mutation(api.memory.returnItem, { name: "books" });
    expect(r).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("proposals", () => {
  test("an ambiguous move changes nothing until a person confirms", async () => {
    const t = await setup();
    const r = await t.mutation(api.memory.save, { name: "car key", place: "coat pocket" });
    expect(r).toMatchObject({ ok: false, code: "needs_confirmation" });
    let items = await t.query(api.memory.list, {});
    expect(items.find((i) => i.name === "car keys")!.place).toBe("hook in the kitchen");

    const pending = await t.query(api.memory.pendingProposals, {});
    expect(pending).toHaveLength(1);
    const spare = pending[0].candidateItems.find((c) => c.name === "spare car key")!;
    await t.mutation(api.memory.confirmProposal, { proposalId: pending[0]._id, itemId: spare._id });

    items = await t.query(api.memory.list, {});
    expect(items.find((i) => i.name === "spare car key")!.place).toBe("coat pocket");
    expect(items.find((i) => i.name === "car keys")!.place).toBe("hook in the kitchen");
    expect(await t.query(api.memory.pendingProposals, {})).toHaveLength(0);
  });

  test("lending something already lent is refused", async () => {
    const t = await setup();
    const r = await t.mutation(api.memory.lend, { name: "drill", to: "Mina" });
    expect(r).toMatchObject({ ok: false, code: "already_lent" });
  });
});

describe("history and undo", () => {
  test("undo restores the place and keeps both entries", async () => {
    const t = await setup();
    const moved = await t.mutation(api.memory.save, { name: "passport", place: "red folder" });
    expect(moved).toMatchObject({ ok: true, action: "moved" });
    const u = await t.mutation(api.memory.undo, {});
    expect(u).toMatchObject({ ok: true, undid: "move", item: "passport" });

    const passport = (await t.query(api.memory.list, {})).find((i) => i.name === "passport")!;
    expect(passport.place).toBe("blue file, top shelf");
    const hist = await t.query(api.memory.history, { itemId: passport._id });
    expect(hist.map((h) => h.kind)).toEqual(["undo", "move", "create"]);
  });

  test("undoing a create archives the item instead of deleting it", async () => {
    const t = await setup();
    await t.mutation(api.memory.save, { name: "sunglasses", place: "car glovebox" });
    await t.mutation(api.memory.undo, {});
    const names = (await t.query(api.memory.list, {})).map((i) => i.name);
    expect(names).not.toContain("sunglasses");
    const r = await t.query(api.memory.find, { q: "sunglasses" });
    expect(r.found).toBe(false);
  });

  test("a second undo reverses the next change, not the same one", async () => {
    const t = await setup();
    await t.mutation(api.memory.save, { name: "passport", place: "red folder" });
    await t.mutation(api.memory.save, { name: "passport", place: "desk drawer" });
    await t.mutation(api.memory.undo, {});
    await t.mutation(api.memory.undo, {});
    const passport = (await t.query(api.memory.list, {})).find((i) => i.name === "passport")!;
    expect(passport.place).toBe("blue file, top shelf");
  });
});

describe("overdue", () => {
  test("the drill is overdue with Ravi", async () => {
    const t = await setup();
    const o = await t.query(api.memory.overdue, {});
    expect(o).toEqual([expect.objectContaining({ name: "drill", person: "Ravi", overdueDays: 4 })]);
  });
});

describe("household and surprises", () => {
  test("signed-out callers get nothing", async () => {
    const t = await setup();
    await expect(t.base.query(api.memory.list, {})).rejects.toThrow(/Sign in/);
  });

  test("second member starts as a kid and cannot see surprise items", async () => {
    const t = await setup();
    const kid = t.base.withIdentity(KID);
    await kid.mutation(api.members.join, {});
    const names = (await kid.query(api.memory.list, {})).map((i) => i.name);
    expect(names).not.toContain("kids' presents");
    const r = await kid.query(api.memory.find, { q: "books" });
    expect(r.found).toBe(false);
    const ret = await kid.mutation(api.memory.returnItem, { name: "kids' presents" });
    expect(ret).toMatchObject({ ok: false, code: "not_found" });
  });

  test("a kid cannot change roles; an adult can", async () => {
    const t = await setup();
    const kid = t.base.withIdentity(KID);
    await kid.mutation(api.members.join, {});
    const members = await t.query(api.members.list, {});
    const sam = members.find((m) => m.name === "Sam")!;
    await expect(kid.mutation(api.members.setRole, { memberId: sam._id, role: "adult" })).rejects.toThrow(/Only an adult/);
    await t.mutation(api.members.setRole, { memberId: sam._id, role: "adult" });
    expect((await kid.query(api.memory.list, {})).map((i) => i.name)).toContain("kids' presents");
  });

  test("undo only reverses your own change", async () => {
    const t = await setup();
    const kid = t.base.withIdentity(KID);
    await kid.mutation(api.members.join, {});
    await t.mutation(api.memory.save, { name: "passport", place: "red folder" });
    const u = await kid.mutation(api.memory.undo, {});
    expect(u).toMatchObject({ ok: false });
    const passport = (await t.query(api.memory.list, {})).find((i) => i.name === "passport")!;
    expect(passport.place).toBe("red folder");
  });
});

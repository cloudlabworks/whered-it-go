/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { parseText } from "./lib/textCommand";
import { maskHandle, normalizePhone, parseAllowlist, pickAllowedText } from "./lib/photonFilter";

// Made-up numbers from the 555 range; no real handles in the repo.
const modules = import.meta.glob("./**/*.ts");
const ADULT = { tokenIdentifier: "test|adult", subject: "adult", name: "Pat" };
const KID = { tokenIdentifier: "test|kid", subject: "kid", name: "Sam" };
const PAT_PHONE = "+15555550123";
const SAM_PHONE = "+15555550124";

describe("parseText", () => {
  test("questions are reads", () => {
    expect(parseText("where's the passport?")).toEqual({ kind: "find", query: "passport" });
    expect(parseText("have you seen my drill")).toEqual({ kind: "find", query: "drill" });
    expect(parseText("passport")).toEqual({ kind: "find", query: "passport" });
  });

  test("a question never parses as a change", () => {
    expect(parseText("what is in the garage?").kind).toBe("find");
    expect(parseText("what is in the garage").kind).toBe("find");
    expect(parseText("is the drill back?").kind).toBe("find");
  });

  test("changes need a clear sentence", () => {
    expect(parseText("the drill is in the garage")).toEqual({ kind: "save", name: "drill", place: "the garage" });
    expect(parseText("I put the ladder under the deck")).toEqual({ kind: "save", name: "ladder", place: "under the deck" });
    expect(parseText("lent the ladder to Sam for 7 days")).toEqual({ kind: "lend", name: "ladder", to: "Sam", days: 7 });
    expect(parseText("the drill is back")).toEqual({ kind: "return", name: "drill" });
  });

  test("short replies", () => {
    expect(parseText("2")).toEqual({ kind: "confirm", choice: 2 });
    expect(parseText("no")).toEqual({ kind: "reject" });
    expect(parseText("undo")).toEqual({ kind: "undo" });
    expect(parseText("overdue")).toEqual({ kind: "overdue" });
  });
});

const cfg = { projectId: "pho_prj_test", agentHandle: "+15555550100", allowedSenders: [PAT_PHONE] };

function message(o: Record<string, unknown> = {}) {
  return {
    id: "pho_msg_1",
    projectId: o.projectId ?? "pho_prj_test",
    platform: o.platform ?? "imessage",
    status: o.status ?? "received",
    deletedAt: null,
    sentBy: { id: "pho_usr_person", kind: o.senderKind ?? "human", handle: o.senderHandle ?? PAT_PHONE },
    receivedBy: { id: "pho_usr_agent", kind: o.agentKind ?? "agent", handle: o.agentHandle ?? "+15555550100" },
    space: { id: "pho_spc_1", kind: o.spaceKind ?? "direct" },
    content: o.content ?? { type: "text", format: "plain", text: "where is the passport" },
  };
}

describe("pickAllowedText", () => {
  test("allowed sender, direct chat, text: passes", () => {
    expect(pickAllowedText(message(), cfg)).toEqual({
      messageId: "pho_msg_1",
      senderHandle: PAT_PHONE,
      text: "where is the passport",
    });
  });

  test("missing settings mean nobody gets an answer", () => {
    expect(pickAllowedText(message(), { ...cfg, allowedSenders: [] })).toBeNull();
    expect(pickAllowedText(message(), { ...cfg, projectId: "" })).toBeNull();
    expect(pickAllowedText(message(), { ...cfg, agentHandle: "" })).toBeNull();
  });

  test("a stranger, another project, channel, number or a group chat is dropped", () => {
    expect(pickAllowedText(message({ senderHandle: "+15555550199" }), cfg)).toBeNull();
    expect(pickAllowedText(message({ projectId: "pho_prj_other" }), cfg)).toBeNull();
    expect(pickAllowedText(message({ platform: "sms" }), cfg)).toBeNull();
    expect(pickAllowedText(message({ agentHandle: "+15555550101" }), cfg)).toBeNull();
    expect(pickAllowedText(message({ spaceKind: "group" }), cfg)).toBeNull();
  });

  test("no reply loops: agent senders and sent messages are dropped", () => {
    expect(pickAllowedText(message({ senderKind: "agent" }), cfg)).toBeNull();
    expect(pickAllowedText(message({ agentKind: "human" }), cfg)).toBeNull();
    expect(pickAllowedText(message({ status: "sent" }), cfg)).toBeNull();
  });

  test("reactions, empty text and junk are null", () => {
    expect(pickAllowedText(message({ content: { type: "reaction" } }), cfg)).toBeNull();
    expect(pickAllowedText(message({ content: { type: "text", text: "  " } }), cfg)).toBeNull();
    expect(pickAllowedText(null, cfg)).toBeNull();
    expect(pickAllowedText("garbage", cfg)).toBeNull();
  });

  test("numbers and logs", () => {
    expect(parseAllowlist(" +15555550123, +15555550124 ,")).toEqual([PAT_PHONE, SAM_PHONE]);
    expect(normalizePhone("(555) 555-0123")).toBe(PAT_PHONE);
    expect(normalizePhone("12")).toBeNull();
    expect(maskHandle(PAT_PHONE)).toBe("***0123");
    expect(maskHandle("someone@example.com")).toBe("email");
  });
});

/** Seeded household: Pat (adult) and Sam (kid), both with linked phones. */
const setup = async () => {
  const base = convexTest(schema, modules);
  await base.mutation(internal.memory.seed, {});
  const pat = base.withIdentity(ADULT);
  await pat.mutation(api.members.join, {});
  await pat.mutation(api.members.linkPhone, { phone: "555 555 0123" });
  const sam = base.withIdentity(KID);
  await sam.mutation(api.members.join, {});
  await sam.mutation(api.members.linkPhone, { phone: SAM_PHONE });
  const text = (from: string, body: string) =>
    base.mutation(internal.textAgent.reply, { senderHandle: from, text: body });
  return { base, pat, sam, text };
};

describe("texting the household", () => {
  test("an unlinked number learns nothing about the house", async () => {
    const { text } = await setup();
    const r = await text("+15555550199", "where's the passport");
    expect(r).toMatch(/isn't linked/);
    expect(r).not.toMatch(/blue file/);
  });

  test("a question gets the place and its age", async () => {
    const { text } = await setup();
    expect(await text(PAT_PHONE, "where's the passport?")).toMatch(/^passport: blue file, top shelf \(bedroom\), noted 21 days ago/);
    expect(await text(PAT_PHONE, "where is the drill")).toMatch(/with Ravi, 4 days overdue/);
  });

  test("a kid never hears about surprise items, by text either", async () => {
    const { text } = await setup();
    expect(await text(PAT_PHONE, "where are the kids' presents")).toMatch(/winter blankets/);
    expect(await text(SAM_PHONE, "where are the kids' presents")).not.toMatch(/blankets/);
  });

  test("an unclear change waits for a numbered choice, then applies and undoes", async () => {
    const { pat, text } = await setup();
    const ask = await text(PAT_PHONE, "put the car key in the junk drawer");
    expect(ask).toMatch(/nothing changed yet/);
    expect(ask).toMatch(/1\. /);
    expect(ask).toMatch(/2\. /);
    const names = ask.split("\n").filter((l) => /^\d\. /.test(l)).map((l) => l.slice(3));
    const done = await text(PAT_PHONE, "1");
    expect(done).toMatch(new RegExp(`Done: move applied to ${names[0]}`));
    const hit = await pat.query(api.memory.find, { q: names[0] });
    expect(hit.hits[0].place).toBe("the junk drawer");
    expect(await text(PAT_PHONE, "undo")).toMatch(/Undid your last change \(move\)/);
    expect(await text(PAT_PHONE, "1")).toBe("Nothing is waiting for a choice.");
  });

  test("no rejects a pending choice", async () => {
    const { text } = await setup();
    await text(PAT_PHONE, "put the car key in the junk drawer");
    expect(await text(PAT_PHONE, "no")).toBe("OK, nothing changed.");
    expect(await text(PAT_PHONE, "2")).toBe("Nothing is waiting for a choice.");
  });

  test("clear changes apply and are journaled as the texting member", async () => {
    const { pat, text } = await setup();
    expect(await text(PAT_PHONE, "lent the drill to Sam")).toMatch(/already with Ravi/);
    expect(await text(PAT_PHONE, "the drill is back")).toBe("Back home: drill.");
    expect(await text(PAT_PHONE, "lent the ladder to Sam for 7 days")).toMatch(/lent to Sam/);
    const ladder = (await pat.query(api.memory.find, { q: "ladder" })).hits[0];
    const log = await pat.query(api.memory.history, { itemId: ladder.id });
    expect(log[0].actorName).toBe("Pat");
    expect(await text(PAT_PHONE, "overdue")).toBe("Nothing is overdue.");
  });

  test("a number links to one member only", async () => {
    const { sam } = await setup();
    await expect(sam.mutation(api.members.linkPhone, { phone: PAT_PHONE })).rejects.toThrow(/someone else/);
  });
});

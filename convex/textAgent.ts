import { v } from "convex/values";
import { internalMutation, MutationCtx } from "./_generated/server";
import { Doc } from "./_generated/dataModel";
import { memberByPhone } from "./members";
import {
  confirmCore,
  findCore,
  latestOwnProposal,
  lendCore,
  overdueCore,
  rejectCore,
  returnCore,
  saveCore,
  undoCore,
  WriteResult,
} from "./memory";
import { HELP_TEXT, parseText } from "./lib/textCommand";

// One text in, one reply out, acting as the household member linked to the
// sender's number. It calls the same core functions as the web app, so the
// write gate, the surprise rule and the journal apply unchanged.

const NOT_LINKED =
  "This number isn't linked to anyone in the household yet. Sign in to the web app and add it under your name.";

function ago(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return ", noted today";
  return days === 1 ? ", noted yesterday" : `, noted ${days} days ago`;
}

type Hit = Awaited<ReturnType<typeof findCore>>["hits"][number];

function describeHit(h: Hit): string {
  if (h.lentTo) {
    const late = h.overdueDays > 0 ? `, ${h.overdueDays} day${h.overdueDays === 1 ? "" : "s"} overdue` : "";
    return `${h.name}: with ${h.lentTo.person}${late}`;
  }
  if (!h.place) return `${h.name}: no place saved`;
  const room = h.room ? ` (${h.room})` : "";
  return `${h.name}: ${h.place}${room}${ago(h.placeAgeDays)}`;
}

async function choicesFor(ctx: MutationCtx, me: Doc<"members">, r: WriteResult): Promise<string> {
  if (r.ok || r.code !== "needs_confirmation") return r.message;
  const latest = await latestOwnProposal(ctx, me);
  const names = latest ? latest.items.map((i) => i.name) : r.candidates;
  const lines = names.map((n, i) => `${i + 1}. ${n}`);
  return [
    "Not sure which one, so nothing changed yet:",
    ...lines,
    `Reply ${names.length === 1 ? "1" : `1-${names.length}`} to pick, or "no".`,
  ].join("\n");
}

export async function replyTo(ctx: MutationCtx, me: Doc<"members">, text: string): Promise<string> {
  const cmd = parseText(text);
  switch (cmd.kind) {
    case "help":
      return HELP_TEXT;
    case "find": {
      const r = await findCore(ctx, me, cmd.query);
      if (!r.found) return `I don't have anything saved for "${cmd.query}".`;
      const [top, ...rest] = r.hits;
      const lines = [describeHit(top)];
      if (top.unsure) lines[0] = `Best guess, ${lines[0]}`;
      if (top.unsure && rest.length > 0) lines.push(`Or: ${rest.map(describeHit).join("; ")}`);
      return lines.join("\n");
    }
    case "overdue": {
      const late = await overdueCore(ctx, me);
      if (late.length === 0) return "Nothing is overdue.";
      return late.map((l) => `${l.name}: with ${l.person}, ${l.overdueDays} days overdue`).join("\n");
    }
    case "save":
      return choicesFor(ctx, me, await saveCore(ctx, me, { name: cmd.name, place: cmd.place }));
    case "lend":
      return choicesFor(ctx, me, await lendCore(ctx, me, cmd));
    case "return":
      return choicesFor(ctx, me, await returnCore(ctx, me, cmd.name));
    case "confirm": {
      const latest = await latestOwnProposal(ctx, me);
      if (!latest || latest.items.length === 0) return "Nothing is waiting for a choice.";
      const item = latest.items[cmd.choice - 1];
      if (!item) return `Reply 1-${latest.items.length}, or "no".`;
      try {
        const r = await confirmCore(ctx, me, latest.proposal._id, item._id);
        return r.message;
      } catch (e) {
        return e instanceof Error ? e.message : "That didn't work; nothing changed.";
      }
    }
    case "reject": {
      const latest = await latestOwnProposal(ctx, me);
      if (!latest) return "Nothing is waiting for a choice.";
      await rejectCore(ctx, latest.proposal._id);
      return "OK, nothing changed.";
    }
    case "undo": {
      const r = await undoCore(ctx, me);
      return r.ok ? `Undid your last change (${r.undid}) to ${r.item}.` : r.message;
    }
  }
}

/** Called by the iMessage turn handler only after the sender passed the static allowlist. */
export const reply = internalMutation({
  args: { senderHandle: v.string(), text: v.string() },
  handler: async (ctx, { senderHandle, text }): Promise<string> => {
    const me = await memberByPhone(ctx, senderHandle);
    if (!me) return NOT_LINKED;
    return await replyTo(ctx, me, text);
  },
});

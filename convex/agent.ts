import { v } from "convex/values";
import { env, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { photon } from "./photon";
import { maskHandle, parseAllowlist, pickAllowedText } from "./lib/photonFilter";

// One Photon turn. Each message must pass the static filter (project, iMessage,
// direct chat, our number, a sender on the allowlist) before its text is read.
// Anything else is dropped without a reply, which also rules out reply loops:
// our own outbound messages are sent by the agent, never by a human.
export const respond = internalAction({
  args: {
    spaceId: v.string(),
    turnId: v.string(),
    messages: v.array(v.any()),
    carried: v.array(v.any()),
  },
  handler: async (ctx, { spaceId, turnId, messages }) => {
    const cfg = {
      projectId: env.PHOTON_PROJECT_ID ?? "",
      agentHandle: env.PHOTON_AGENT_HANDLE ?? "",
      allowedSenders: parseAllowlist(env.PHOTON_ALLOWED_SENDERS),
    };
    try {
      let markedRead = false;
      for (const message of messages) {
        const allowed = pickAllowedText(message, cfg);
        if (!allowed) {
          console.log("photon: dropped a message that failed the filter");
          continue;
        }
        if (!markedRead) {
          await photon.markMessageRead(ctx, { spaceId, turnId });
          markedRead = true;
        }
        const text = await ctx.runMutation(internal.textAgent.reply, {
          senderHandle: allowed.senderHandle,
          text: allowed.text,
        });
        await photon.sendMessage(ctx, {
          spaceId,
          turnId,
          parentMessageId: allowed.messageId,
          content: { type: "text", format: "plain", text },
        });
        console.log(`photon: replied to ${maskHandle(allowed.senderHandle)}`);
      }
    } finally {
      await photon.completeTurn(ctx, { spaceId, turnId });
    }
  },
});

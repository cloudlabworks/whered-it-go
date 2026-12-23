import { defineApp } from "convex/server";
import { v } from "convex/values";
import photon from "@photon-ai/convex/convex.config";

const app = defineApp({
  env: {
    WORKOS_CLIENT_ID: v.string(),
    // iMessage agent (Photon). All optional: with any of them missing the
    // agent answers nobody, and the web app works as before.
    PHOTON_PROJECT_ID: v.optional(v.string()),
    PHOTON_API_KEY: v.optional(v.string()),
    PHOTON_WEBHOOK_SECRET: v.optional(v.string()),
    /** The agent's own iMessage number, E.164. */
    PHOTON_AGENT_HANDLE: v.optional(v.string()),
    /** Comma-separated E.164 numbers that may talk to the agent at all. */
    PHOTON_ALLOWED_SENDERS: v.optional(v.string()),
  },
});

app.use(photon);

export default app;

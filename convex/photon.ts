import { PhotonComponent } from "@photon-ai/convex";
import { components, internal } from "./_generated/api";
import { env } from "./_generated/server";

// Photon iMessage. The component verifies each webhook delivery, stores it,
// then calls agent.respond once per turn. Settings come from the deployment's
// environment; none of them are in the repo.
export const photon: PhotonComponent = new PhotonComponent(components.photon, {
  projectId: env.PHOTON_PROJECT_ID,
  apiKey: env.PHOTON_API_KEY,
  webhookSecret: env.PHOTON_WEBHOOK_SECRET,
  onTurn: internal.agent.respond,
});

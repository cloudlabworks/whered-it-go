import { httpRouter } from "convex/server";
import { photon } from "./photon";

const http = httpRouter();

// POST /photon/webhook: signed Photon deliveries (message.received).
photon.registerRoutes(http);

export default http;

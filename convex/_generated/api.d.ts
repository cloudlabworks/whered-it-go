/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent from "../agent.js";
import type * as http from "../http.js";
import type * as lib_match from "../lib/match.js";
import type * as lib_photonFilter from "../lib/photonFilter.js";
import type * as lib_textCommand from "../lib/textCommand.js";
import type * as members from "../members.js";
import type * as memory from "../memory.js";
import type * as photon from "../photon.js";
import type * as textAgent from "../textAgent.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agent: typeof agent;
  http: typeof http;
  "lib/match": typeof lib_match;
  "lib/photonFilter": typeof lib_photonFilter;
  "lib/textCommand": typeof lib_textCommand;
  members: typeof members;
  memory: typeof memory;
  photon: typeof photon;
  textAgent: typeof textAgent;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  photon: import("@photon-ai/convex/_generated/component.js").ComponentApi<"photon">;
};

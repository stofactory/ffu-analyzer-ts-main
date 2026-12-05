/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as citations from "../citations.js";
import type * as documents from "../documents.js";
import type * as ffu from "../ffu.js";
import type * as revisions from "../revisions.js";
import type * as searchText from "../searchText.js";
import type * as titleBlock from "../titleBlock.js";
import type * as xlsxRead from "../xlsxRead.js";
import type * as xlsxSheet from "../xlsxSheet.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  citations: typeof citations;
  documents: typeof documents;
  ffu: typeof ffu;
  revisions: typeof revisions;
  searchText: typeof searchText;
  titleBlock: typeof titleBlock;
  xlsxRead: typeof xlsxRead;
  xlsxSheet: typeof xlsxSheet;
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

export declare const components: {};

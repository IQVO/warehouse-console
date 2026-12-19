import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import { parse } from "yaml";

/**
 * Reading side of the consumer contract layer: loads the producer specs pinned under `contracts/` (byte copies,
 * see contracts/pinned.json) and answers the three questions a console reader needs answered:
 * does the operation exist, what does its 200 body look like, and does this value satisfy that body.
 */

export type Schema = Record<string, unknown>;
export interface Parameter {
  name: string;
  in: string;
  required?: boolean;
  schema?: Schema;
}
export interface Operation {
  parameters?: Parameter[];
  responses?: Record<string, { content?: Record<string, { schema?: Schema; example?: unknown }> }>;
}
export interface OpenApiDoc {
  openapi: string;
  paths: Record<string, Record<string, unknown> & { parameters?: Parameter[] }>;
  components?: { schemas?: Record<string, Schema> };
}

// Vitest runs (and Stryker sandboxes) from the repo root; jsdom replaces `URL`, so import.meta.url cannot be parsed here.
const CONTRACTS = `${resolve(process.cwd(), "contracts")}/`;
const cache = new Map<string, OpenApiDoc>();

export function loadSpec(repo: string, file: "openapi" | "openapi-reports"): OpenApiDoc {
  const key = `${repo}/${file}`;
  let doc = cache.get(key);
  if (!doc) {
    doc = parse(readFileSync(`${CONTRACTS}${repo}/${file}.yaml`, "utf8")) as OpenApiDoc;
    cache.set(key, doc);
  }
  return doc;
}

/** `/queues/PICK/depth` -> the spec path `/queues/{taskType}/depth` (the template that matches, literal segments first). */
export function matchPath(doc: OpenApiDoc, actual: string): string | null {
  const segs = actual.split("/");
  let best: { path: string; literals: number } | null = null;
  for (const template of Object.keys(doc.paths)) {
    const t = template.split("/");
    if (t.length !== segs.length) continue;
    let literals = 0;
    const ok = t.every((seg, i) => {
      if (seg.startsWith("{") && seg.endsWith("}")) return segs[i] !== "";
      if (seg === segs[i]) literals++;
      return seg === segs[i];
    });
    if (ok && (!best || literals > best.literals)) best = { path: template, literals };
  }
  return best?.path ?? null;
}

export function operationOf(doc: OpenApiDoc, specPath: string, method = "get"): Operation | null {
  return (doc.paths[specPath]?.[method] as Operation | undefined) ?? null;
}

/** Path-item and operation parameters together (shared parameters live on the path item). */
export function parametersOf(doc: OpenApiDoc, specPath: string, method = "get"): Parameter[] {
  const item = doc.paths[specPath];
  const op = operationOf(doc, specPath, method);
  return [...(item?.parameters ?? []), ...(op?.parameters ?? [])].map((p) => deref(doc, p) as unknown as Parameter);
}

export function responseSchema(doc: OpenApiDoc, specPath: string, status = "200"): Schema | null {
  const body = operationOf(doc, specPath)?.responses?.[status]?.content?.["application/json"];
  return body?.schema ?? null;
}

/** The producer's own example for the 200 body (media-type level), when it published one. */
export function responseExample(doc: OpenApiDoc, specPath: string): unknown {
  return operationOf(doc, specPath)?.responses?.["200"]?.content?.["application/json"]?.example;
}

/** Follows `$ref` (same-document only; every pinned spec is self-contained) until a concrete schema. */
export function deref<T extends object>(doc: OpenApiDoc, schema: T, seen = new Set<string>()): T {
  const ref = (schema as { $ref?: string }).$ref;
  if (!ref) return schema;
  if (!ref.startsWith("#/") || seen.has(ref)) throw new Error(`cannot resolve ${ref}`);
  seen.add(ref);
  let node: unknown = doc;
  for (const part of ref.slice(2).split("/")) node = (node as Record<string, unknown>)[part.replace(/~1/g, "/").replace(/~0/g, "~")];
  if (!node) throw new Error(`dangling ${ref}`);
  return deref(doc, node as T, seen);
}

const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);

/** Validates a value against a (possibly `$ref`-ing) schema of `doc`. Returns one line per violation; empty = valid. */
export function violations(doc: OpenApiDoc, schema: Schema, value: unknown): string[] {
  const validate: ValidateFunction = ajv.compile({ ...schema, components: doc.components });
  if (validate(value)) return [];
  return (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`);
}

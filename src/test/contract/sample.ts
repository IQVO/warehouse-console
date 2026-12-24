import { deref, type OpenApiDoc, type Schema } from "./openapi";

/**
 * A response value that satisfies a pinned schema, for rendering a screen with what the producer's contract allows.
 * The schema's own `example` wins (producers backfill examples), otherwise the value is derived: every property is
 * present (the fullest legal body), enums take their first value, numbers their minimum, arrays one element.
 * The caller validates the result against the same schema, so a derivation that is not legal fails loudly.
 */
export function sampleOf(doc: OpenApiDoc, schema: Schema, depth = 0): unknown {
  const s = deref(doc, schema);
  if (s.example !== undefined) return s.example;
  if (Array.isArray(s.examples) && s.examples.length > 0) return s.examples[0];
  if (s.default !== undefined) return s.default;
  if (Array.isArray(s.enum) && s.enum.length > 0) return s.enum[0];
  if (s.const !== undefined) return s.const;
  if (Array.isArray(s.allOf)) return Object.assign({}, ...s.allOf.map((p: Schema) => sampleOf(doc, p, depth)));
  for (const key of ["oneOf", "anyOf"] as const) {
    const options = s[key];
    if (Array.isArray(options) && options.length > 0) return sampleOf(doc, options[0] as Schema, depth);
  }
  const type = Array.isArray(s.type) ? s.type.find((t) => t !== "null") : s.type;
  switch (type) {
    case "object":
    case undefined: {
      const props = (s.properties ?? {}) as Record<string, Schema>;
      if (depth > 6) return {};
      return Object.fromEntries(Object.entries(props).map(([k, v]) => [k, sampleOf(doc, v, depth + 1)]));
    }
    case "array": {
      if (depth > 6) return [];
      return [sampleOf(doc, (s.items ?? {}) as Schema, depth + 1)];
    }
    case "string":
      return sampleString(s);
    case "integer":
    case "number":
      return typeof s.minimum === "number" ? Math.max(s.minimum, 1) : 1;
    case "boolean":
      return false;
    default:
      return null;
  }
}

function sampleString(s: Schema): string {
  switch (s.format) {
    case "date-time":
      return "2026-12-19T12:00:00Z";
    case "date":
      return "2026-12-19";
    case "uuid":
      return "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
    default: {
      const min = typeof s.minLength === "number" ? s.minLength : 1;
      return "x".repeat(Math.max(min, 1));
    }
  }
}

/**
 * `value` with every property the schema REQUIRES but the value lacks filled in from the spec (the rest is untouched).
 * A fixture then states only what the test is about; the producer's other mandatory fields, which the console never
 * reads, are supplied by the contract instead of being copied (and going stale) in every test.
 */
export function fillRequired<T>(doc: OpenApiDoc, schema: Schema, value: T): T {
  const s = deref(doc, schema);
  if (Array.isArray(value)) return value.map((item) => fillRequired(doc, (s.items ?? {}) as Schema, item)) as T;
  if (value === null || typeof value !== "object") return value;
  const props = (s.properties ?? {}) as Record<string, Schema>;
  const out = { ...(value as Record<string, unknown>) };
  for (const key of (s.required ?? []) as string[]) {
    if (!(key in out) && props[key]) out[key] = sampleOf(doc, props[key]);
  }
  for (const [key, prop] of Object.entries(props)) {
    if (key in out) out[key] = fillRequired(doc, prop, out[key]);
  }
  return out as T;
}

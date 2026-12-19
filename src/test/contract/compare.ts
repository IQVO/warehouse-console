import { deref, type OpenApiDoc, type Schema } from "./openapi";
import type { Shape } from "./tsShapes";

/**
 * Holds a console response type against the producer's pinned schema. One line per disagreement, each a way the
 * console and the producer can part ways without any test noticing:
 *
 *  - `not in spec`        the console reads a field the producer never promised (a rename or removal is invisible);
 *  - `kind`               the console expects another JSON kind than the schema (a string read as a number);
 *  - `enum`               the console's literal union admits a value the producer's enum does not (dead branch) ;
 *  - `may be absent`      the console type says the field is always there, the schema does not require it;
 *  - `may be null`        the schema allows null, the console type does not (a crash on the first null).
 */
export function disagreements(doc: OpenApiDoc, shape: Shape, schema: Schema, at = "$"): string[] {
  const s = merged(doc, schema);
  switch (shape.kind) {
    case "object":
      return objectIssues(doc, shape, s, at);
    case "map":
      return s.additionalProperties && typeof s.additionalProperties === "object"
        ? disagreements(doc, shape.value, s.additionalProperties as Schema, `${at}{}`)
        : [];
    case "array":
      return s.type !== "array" ? [`${at}: kind: the console reads an array, the spec says ${s.type ?? "no type"}`] : disagreements(doc, shape.item, (s.items ?? {}) as Schema, `${at}[]`);
    case "string": {
      if (s.type !== "string") return [`${at}: kind: the console reads a string, the spec says ${s.type ?? "no type"}`];
      const allowed = s.enum as unknown[] | undefined;
      const extra = allowed ? (shape.literals ?? []).filter((l) => !allowed.includes(l)) : [];
      return extra.length ? [`${at}: enum: the console admits ${extra.join(", ")}, the spec enum is ${allowed!.join(", ")}`] : [];
    }
    case "number":
      return s.type === "integer" || s.type === "number" ? [] : [`${at}: kind: the console reads a number, the spec says ${s.type ?? "no type"}`];
    case "boolean":
      return s.type === "boolean" ? [] : [`${at}: kind: the console reads a boolean, the spec says ${s.type ?? "no type"}`];
    default:
      return [];
  }
}

function objectIssues(doc: OpenApiDoc, shape: Extract<Shape, { kind: "object" }>, s: Schema, at: string): string[] {
  const out: string[] = [];
  const props = (s.properties ?? {}) as Record<string, Schema>;
  const required = (s.required ?? []) as string[];
  for (const [name, prop] of Object.entries(shape.props)) {
    const spec = props[name];
    if (!spec) {
      if (!s.additionalProperties) out.push(`${at}.${name}: not in spec: the console reads a field the producer does not declare`);
      continue;
    }
    const resolved = merged(doc, spec);
    if (!prop.optional && !required.includes(name)) out.push(`${at}.${name}: may be absent: the console type requires it, the spec does not`);
    if (!prop.nullable && isNullable(resolved)) out.push(`${at}.${name}: may be null: the spec allows null, the console type does not`);
    out.push(...disagreements(doc, prop.shape, spec, `${at}.${name}`));
  }
  return out;
}

function isNullable(s: Schema): boolean {
  return s.nullable === true || (Array.isArray(s.type) && s.type.includes("null"));
}

/** `$ref` resolved and `allOf` flattened into one object schema (properties and required lists unioned). */
function merged(doc: OpenApiDoc, schema: Schema): Schema {
  const s = deref(doc, schema);
  if (!Array.isArray(s.allOf)) return normalizeType(s);
  const parts = s.allOf.map((p: Schema) => merged(doc, p));
  const out: Schema = { ...s };
  delete out.allOf;
  for (const p of parts) {
    out.properties = { ...(p.properties as object), ...(out.properties as object) };
    out.required = [...((out.required as string[]) ?? []), ...((p.required as string[]) ?? [])];
    if (p.type && !out.type) out.type = p.type;
  }
  return normalizeType(out);
}

/** OpenAPI 3.1 `type: [x, "null"]` is read as `type: x` + `nullable`, so both dialects answer alike. */
function normalizeType(s: Schema): Schema {
  if (!Array.isArray(s.type)) return s;
  const rest = s.type.filter((t) => t !== "null");
  return { ...s, type: rest.length === 1 ? rest[0] : s.type, nullable: s.type.includes("null") };
}

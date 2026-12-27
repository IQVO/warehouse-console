import { deref, type OpenApiDoc, type Schema } from "./openapi";

/**
 * The aggregate-only rule of workforce-scheduling's reports (docs/docs/adr/0003): a figure is a count of heads or a share
 * of them for one site, and nothing in a response, a request or a screen names, ranks or scores an associate.
 *
 * Two oracles, because one name list cannot be complete:
 *  - ALLOWED_PROPERTIES is every property the pinned spec declares on any response today, spelled out. A producer that
 *    adds a property (an associate id, a name, a badge, a score) fails the ratchet until a person decides it, here;
 *  - IDENTITY_WORDS names what is never acceptable, whoever decided: an allow-list entry that matches it fails too.
 */
export const ALLOWED_PROPERTIES: readonly string[] = [
  "adherence", "as_of", "available", "coverage", "counted_heads", "detail", "flex", "from", "gap_heads", "instance",
  "items", "lag_seconds", "last_event_at", "late_added", "late_changes", "late_rate", "late_removed", "late_starts",
  "missing_field", "miss_rate", "nextCursor", "no_show_rate", "no_shows", "overtime", "path_id", "reason",
  "required_heads", "scheduled_heads", "shift_code", "shift_date", "site", "stability", "status", "surplus_heads",
  "title", "to", "type", "vet_ended_heads_accepted", "vet_ended_heads_offered", "vet_fill_rate", "vet_head_fill_rate",
  "vet_offers_filled", "vet_offers_opened", "vto_heads_accepted", "vto_heads_offered", "vto_offers_opened", "vto_uptake",
  "week_start",
];

/** The query parameters a report may take: one site, one window, one page. */
export const ALLOWED_PARAMETERS: readonly string[] = ["site", "from", "to", "limit", "cursor"];

export const IDENTITY_WORDS =
  /associate|employee|worker|operator|person|people|user|badge|staff|member|picker|name|email|login|identity|individual|head_?id|rank|scor|rating|percentile|leaderboard|performer/i;

/** Every property name of `schema` and of everything it reaches (`$ref`, `allOf`/`oneOf`/`anyOf`, items, properties, additionalProperties). */
export function schemaPropertyNames(doc: OpenApiDoc, schema: Schema, seen = new Set<string>()): string[] {
  const ref = (schema as { $ref?: string }).$ref;
  if (ref) {
    if (seen.has(ref)) return [];
    seen.add(ref);
    return schemaPropertyNames(doc, deref(doc, schema), seen);
  }
  const out: string[] = [];
  for (const [name, sub] of Object.entries((schema.properties ?? {}) as Record<string, Schema>)) {
    out.push(name, ...schemaPropertyNames(doc, sub, seen));
  }
  for (const key of ["allOf", "oneOf", "anyOf"] as const) {
    for (const sub of (schema[key] ?? []) as Schema[]) out.push(...schemaPropertyNames(doc, sub, seen));
  }
  if (schema.items) out.push(...schemaPropertyNames(doc, schema.items as Schema, seen));
  if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
    out.push(...schemaPropertyNames(doc, schema.additionalProperties as Schema, seen));
  }
  return out;
}

/** Every response schema of every operation of `doc`, whatever the status and media type. */
export function responseSchemas(doc: OpenApiDoc): { where: string; schema: Schema }[] {
  const out: { where: string; schema: Schema }[] = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const [method, op] of Object.entries(item)) {
      const responses = (op as { responses?: Record<string, { $ref?: string; content?: Record<string, { schema?: Schema }> }> }).responses;
      for (const [status, response] of Object.entries(responses ?? {})) {
        const resolved = response.$ref ? (deref(doc, response as { $ref: string }) as typeof response) : response;
        for (const [media, body] of Object.entries(resolved.content ?? {})) {
          if (body.schema) out.push({ where: `${method.toUpperCase()} ${path} ${status} ${media}`, schema: body.schema });
        }
      }
    }
  }
  return out;
}

/**
 * The property names of a JSON body that name or score a person: one line per offending key. A key the spec does not declare
 * and that names nobody (the optional `scheduled_shift_id` of docs/docs/adr/0002, say) is tolerated, as it is everywhere; the
 * exact list of what the spec declares is held by the ratchet over the pinned schemas instead (ALLOWED_PROPERTIES).
 */
export function identityProblems(value: unknown, at = "$"): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => identityProblems(v, `${at}[${i}]`));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, v]) => [
    ...(IDENTITY_WORDS.test(key) ? [`${at}.${key}: names or scores an individual (the reports are aggregates of heads)`] : []),
    ...identityProblems(v, `${at}.${key}`),
  ]);
}

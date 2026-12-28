import { identityProblems } from "./aggregateOnly";
import { matchPath, responseSchema, violations, type OpenApiDoc, type Schema } from "./openapi";
import { readers, specOf } from "./readers";

/** Which pinned producer response schema a mocked URL must satisfy (imported lazily by the guard: it pulls in every screen's config). */

interface Target {
  origin: string;
  reader: ReturnType<typeof readers>[number];
}

let targets: Target[] | null = null;
function allTargets(): Target[] {
  targets ??= readers().map((reader) => ({ origin: new URL(reader.url).origin, reader }));
  return targets;
}

/** The pinned response schema of the console read behind `url`, or null when `url` is not one the console reads. */
export function specFor(url: string): { doc: OpenApiDoc; schema: Schema; label: string } | null {
  const u = new URL(url);
  for (const { origin, reader } of allTargets()) {
    if (u.origin !== origin) continue;
    const doc = specOf(reader);
    const spec = matchPath(doc, u.pathname);
    if (!spec) continue;
    const schema = responseSchema(doc, spec);
    return schema ? { doc, schema, label: `${u.pathname} (${reader.repo} ${reader.file}.yaml ${spec})` } : null;
  }
  return null;
}

/** The first problem with `body` served from `url`, or null when it is fine or the URL is not a console read. */
export function fixtureProblem(url: string, body: unknown): string | null {
  const found = specFor(url);
  if (!found) return null;
  // workforce-scheduling's reports are aggregates by decision (docs/docs/adr/0003): a fixture that names a person is refused
  // even though the spec, which declares no `additionalProperties: false`, would let the extra key through.
  const problems = [
    ...violations(found.doc, found.schema, body),
    ...(found.label.includes("workforce-scheduling") ? identityProblems(body) : []),
  ];
  return problems.length ? `${found.label}: ${problems.slice(0, 4).join("; ")}` : null;
}


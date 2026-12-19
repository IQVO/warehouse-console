import { resolve } from "node:path";
import ts from "typescript";

/**
 * The console's TypeScript response types, read with the compiler (not by regex), so the contract test can hold
 * them against the producers' pinned schemas. A `Shape` is only what a response reader can observe: the kind
 * of each property, whether it may be absent (`?`) or null, and string literal unions.
 */

export type Shape =
  | { kind: "object"; props: Record<string, Prop> }
  | { kind: "map"; value: Shape }
  | { kind: "array"; item: Shape }
  | { kind: "string"; literals?: string[] }
  | { kind: "number" | "boolean" | "unknown" };
export interface Prop {
  shape: Shape;
  optional: boolean;
  nullable: boolean;
}

const ROOT = `${resolve(process.cwd())}/`;
let cached: { program: ts.Program; checker: ts.TypeChecker } | null = null;

function program(): { program: ts.Program; checker: ts.TypeChecker } {
  if (cached) return cached;
  const cfgPath = `${ROOT}tsconfig.app.json`;
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, ROOT);
  const roots = parsed.fileNames.filter((f) => f.includes("/features/"));
  const p = ts.createProgram(roots, { ...parsed.options, noEmit: true });
  cached = { program: p, checker: p.getTypeChecker() };
  return cached;
}

const MAX_DEPTH = 8;

function shapeOf(checker: ts.TypeChecker, type: ts.Type, depth: number): { shape: Shape; nullable: boolean; absent: boolean } {
  if (depth > MAX_DEPTH) return { shape: { kind: "unknown" }, nullable: false, absent: false };
  if (type.flags & ts.TypeFlags.Boolean) return { shape: { kind: "boolean" }, nullable: false, absent: false };
  if (type.isUnion()) {
    const nullable = type.types.some((t) => t.flags & ts.TypeFlags.Null);
    const absent = type.types.some((t) => t.flags & ts.TypeFlags.Undefined);
    const rest = type.types.filter((t) => !(t.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)));
    if (rest.length > 0 && rest.every((t) => t.flags & ts.TypeFlags.BooleanLike)) return { shape: { kind: "boolean" }, nullable, absent };
    if (rest.length > 0 && rest.every((t) => t.flags & ts.TypeFlags.NumberLike)) return { shape: { kind: "number" }, nullable, absent };
    if (rest.length > 0 && rest.every((t) => t.flags & ts.TypeFlags.StringLiteral)) {
      return { shape: { kind: "string", literals: rest.map((t) => (t as ts.StringLiteralType).value) }, nullable, absent };
    }
    if (rest.length === 1) return { ...shapeOf(checker, rest[0]!, depth), nullable, absent };
    return { shape: { kind: "unknown" }, nullable, absent };
  }
  if (type.flags & ts.TypeFlags.StringLiteral) return { shape: { kind: "string", literals: [(type as ts.StringLiteralType).value] }, nullable: false, absent: false };
  if (type.flags & ts.TypeFlags.StringLike) return { shape: { kind: "string" }, nullable: false, absent: false };
  if (type.flags & ts.TypeFlags.NumberLike) return { shape: { kind: "number" }, nullable: false, absent: false };
  if (type.flags & ts.TypeFlags.BooleanLike) return { shape: { kind: "boolean" }, nullable: false, absent: false };
  if (checker.isArrayType(type)) {
    const item = checker.getTypeArguments(type as ts.TypeReference)[0];
    return { shape: { kind: "array", item: item ? shapeOf(checker, item, depth + 1).shape : { kind: "unknown" } }, nullable: false, absent: false };
  }
  if (type.flags & ts.TypeFlags.Object) {
    const value = type.getStringIndexType();
    if (value && checker.getPropertiesOfType(type).length === 0) {
      return { shape: { kind: "map", value: shapeOf(checker, value, depth + 1).shape }, nullable: false, absent: false };
    }
    const props: Record<string, Prop> = {};
    for (const sym of checker.getPropertiesOfType(type)) {
      const decl = sym.valueDeclaration ?? sym.declarations?.[0];
      if (!decl) continue;
      const s = shapeOf(checker, checker.getTypeOfSymbolAtLocation(sym, decl), depth + 1);
      props[sym.getName()] = { shape: s.shape, optional: Boolean(sym.flags & ts.SymbolFlags.Optional) || s.absent, nullable: s.nullable };
    }
    return { shape: { kind: "object", props }, nullable: false, absent: false };
  }
  return { shape: { kind: "unknown" }, nullable: false, absent: false };
}

/** The shape of `interface <name>` / `type <name>` declared in `file` (exported or not), e.g. `src/features/floor/types.ts`. */
export function declaredShape(file: string, name: string): Shape {
  const { program: p, checker } = program();
  const sf = p.getSourceFile(`${ROOT}${file}`);
  if (!sf) throw new Error(`${file} is not part of the app program`);
  for (const st of sf.statements) {
    if ((ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) && st.name.text === name) {
      return shapeOf(checker, checker.getTypeAtLocation(st.name), 0).shape;
    }
  }
  throw new Error(`${name} is not declared in ${file}`);
}

/**
 * The DTO a report config renders: the type of the first parameter of `renderBody` on the config object that
 * `src/features/context-reports/registry.ts` registers under `slug`.
 */
export function reportShape(slug: string): Shape {
  const { program: p, checker } = program();
  const sf = p.getSourceFile(`${ROOT}src/features/context-reports/registry.ts`);
  if (!sf) throw new Error("registry.ts is not part of the app program");
  let found: Shape | null = null;
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const path = node.properties.find((x): x is ts.PropertyAssignment => ts.isPropertyAssignment(x) && x.name.getText() === "path");
      const config = node.properties.find((x): x is ts.PropertyAssignment => ts.isPropertyAssignment(x) && x.name.getText() === "config");
      if (path && config && ts.isStringLiteral(path.initializer) && path.initializer.text === slug) {
        const render = checker.getTypeAtLocation(config.initializer).getProperty("renderBody");
        const fn = render && checker.getTypeOfSymbolAtLocation(render, config.initializer);
        const param = fn?.getCallSignatures()[0]?.getParameters()[0];
        if (param) found = shapeOf(checker, checker.getTypeOfSymbolAtLocation(param, config.initializer), 0).shape;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!found) throw new Error(`no renderBody parameter type for report slug ${slug}`);
  return found;
}

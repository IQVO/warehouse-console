import { specFor } from "./fixtureCheck";
import { fillRequired } from "./sample";

/** `body` completed with the producer's mandatory fields it does not set (see `fillRequired`), for the console read at `url`. */
export function specComplete<T>(url: string, body: T): T {
  const found = specFor(url.split("?")[0]!);
  if (!found) throw new Error(`${url} is not a console read with a pinned response schema`);
  return fillRequired(found.doc, found.schema, body);
}

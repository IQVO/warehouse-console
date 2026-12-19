/**
 * Where a console response type and the producer's pinned schema disagree TODAY, with the reason each is tolerated.
 * The contract test compares this object to what it finds, in both directions: a new disagreement fails the build,
 * and so does one the producer has since fixed (delete its entry then). Behaviour is kept either way: the console
 * keeps reading the field as always present, which is what the producer's handler really emits.
 */

const INVENTORY_FLOW_FIELDS = [
  "sku", "binId", "hourBucket", "receivedQuantity", "stowedCount", "pickedQuantity",
  "reservationsCreated", "reservationsExpired", "reservationsRevoked", "cycleCountsCompleted",
  "discrepanciesDetected", "unlocatedCount",
];

export const KNOWN_DISAGREEMENTS: Record<string, string[]> = {
  // inventory-storage's FlowAccuracyRow lists no `required` fields, so a producer that drops a column from a row is
  // still spec-conformant while the console would print "undefined". The producer's own example carries all twelve.
  "report inventory-storage": INVENTORY_FLOW_FIELDS.map(
    (f) => `$.rows[].${f}: may be absent: the console type requires it, the spec does not`,
  ),
};

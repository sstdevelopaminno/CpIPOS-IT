/** Verify one returned row matches the intended persisted scalar fields.
 * Call after UPDATE ... SELECT ... SINGLE; never use for intentionally multi-row writes.
 */
export function matchesPersistedFields(row: unknown, expected: Record<string, unknown>): boolean {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const actual = row as Record<string, unknown>;
  return Object.entries(expected).every(([key, value]) => actual[key] === value);
}

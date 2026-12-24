/** Compare the version the operator actually reviewed. Missing values from
 * legacy clients may use the server-read version, but null means "no row". */
export function matchesCustomTermsVersion(expected: unknown, current: number | null): boolean {
  if (expected === undefined) return true;
  if (expected === null) return current === null;
  return typeof expected === "number" && Number.isSafeInteger(expected) && expected >= 1 && expected === current;
}

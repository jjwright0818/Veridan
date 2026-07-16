// Strict "YYYY-MM-DD" validation, used wherever a date is either
// user/model-supplied and gets written straight into a Postgres `date`
// column — a malformed or relative-phrase string (e.g. "end of week 2")
// doesn't just produce a wrong value there, it fails the write outright.
// Anything that isn't a real, exactly-representable calendar date
// collapses to null rather than reaching the database.
export function toIsoDateOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, m, d] = match;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (
    parsed.getUTCFullYear() !== Number(y) ||
    parsed.getUTCMonth() + 1 !== Number(m) ||
    parsed.getUTCDate() !== Number(d)
  ) {
    return null;
  }
  return value;
}

export function localTime(value: unknown) {
  if (typeof value !== "string" || !value) return "";
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(value)) return value.slice(0, 16);
  const instant = Date.parse(value);
  return Number.isFinite(instant) ? new Date(instant + 7 * 3600000).toISOString().slice(0, 16) : "";
}
export function vietnamTime(raw: string | null) {
  if (!raw) return null;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw) || localTime(raw + "+07:00") !== raw) throw new Error("invalid-date-range");
  return raw + "+07:00";
}
export function todayVN() {
  return localTime(new Date().toISOString()).slice(0, 10);
}
export function registrationState(row: Record<string, unknown>, now = Date.now()) {
  const status = row.status;
  if (status === "completed" || status === "ongoing") return status;
  if (status !== "registration_open" && row.registration_open !== true) return "upcoming";
  if (!row.registration_url) return "upcoming";
  for (const t of [row.starts_at, row.registration_closes_at]) if (typeof t === "string" && !(Date.parse(t) > now)) return "upcoming";
  return "registration_open";
}

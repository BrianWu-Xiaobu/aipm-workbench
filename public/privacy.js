// Only keep content needed for the audit trail, including nested tool responses.
export function clean(value, caseField = false) {
  if (Array.isArray(value)) return value.map((x) => clean(x));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([k]) =>
            (caseField && k === "key") ||
            !/^(?:key|.*(?:api[_-]?key|token|secret|password|authorization|cookie|headers)|agentKey)$/i.test(
              k,
            ),
        )
        .map(([k, v]) => [
          k,
          k === "cases" && Array.isArray(v)
            ? v.map((x) => clean(x, true))
            : clean(v),
        ]),
    );
  if (typeof value === "string")
    return value.replace(
      /(?:authorization|api[_-]?key|password|token)["']?\s*[:=]\s*["']?(?:Bearer\s+)?[^\s,"']+|(?:Bearer\s+|sk-)[\w.~-]+/gi,
      "[已脱敏]",
    );
  return value;
}

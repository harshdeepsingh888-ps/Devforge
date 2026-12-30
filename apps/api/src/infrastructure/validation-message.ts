/** The part of a schema validator's finding that is used here. */
interface Finding {
  keyword?: unknown;
  instancePath?: unknown;
  params?: Record<string, unknown>;
}

const GENERIC = "Request validation failed.";
const count = (value: number, thing: string): string =>
  `${value.toLocaleString("en-US")} ${thing}${value === 1 ? "" : "s"}`;

/** "storyPoints" becomes "Story points". */
function labelOf(field: string): string {
  const words = field.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Says what is wrong with a request, so that the person can put it right. Names and
 * limits come from our own schema, which /docs shows as well. Nothing that was sent
 * is repeated: it may be a password.
 */
export function validationMessage(findings: unknown): string {
  const [finding] = Array.isArray(findings) ? (findings as Finding[]) : [];
  const params = finding?.params ?? {};
  const limit = typeof params.limit === "number" ? params.limit : null;

  if (finding?.keyword === "additionalProperties") {
    return "The request has a field that is not known here.";
  }
  if (finding?.keyword === "required" && typeof params.missingProperty === "string") {
    return `${labelOf(params.missingProperty)} is missing.`;
  }

  const field = String(finding?.instancePath ?? "")
    .split("/")
    .findLast((part) => part !== "" && !/^\d+$/.test(part));
  // Names of our own look like this. Anything else would be a name somebody sent.
  if (!field || !/^[a-zA-Z]{1,40}$/.test(field)) return GENERIC;
  const label = labelOf(field);

  switch (finding?.keyword) {
    case "maxLength":
      return limit === null ? GENERIC : `${label} can have at most ${count(limit, "character")}.`;
    case "minLength":
      if (limit === null) return GENERIC;
      return limit === 1
        ? `${label} must not be empty.`
        : `${label} needs at least ${count(limit, "character")}.`;
    case "maximum":
      return limit === null ? GENERIC : `${label} can be at most ${limit.toLocaleString("en-US")}.`;
    case "minimum":
      return limit === null ? GENERIC : `${label} must be at least ${limit.toLocaleString("en-US")}.`;
    case "enum":
      return Array.isArray(params.allowedValues)
        ? `${label} must be one of ${params.allowedValues.join(", ")}.`
        : GENERIC;
    case "type":
      return `${label} is not of the right kind.`;
    case "pattern":
      return params.pattern === "\\S" ? `${label} must not be empty.` : `${label} is not valid.`;
    case "format":
      return `${label} is not valid.`;
    default:
      return GENERIC;
  }
}

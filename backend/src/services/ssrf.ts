import type { WidgetProxyRule } from "@blomboard/shared";

const BLOCKED_HOSTS = new Set([
  "169.254.169.254",
  "169.254.170.2",
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "fd00:ec2::254",
  "[fd00:ec2::254]",
  "100.100.100.200",
]);

/**
 * Validates an outbound URL against SSRF cloud-metadata vectors while permitting localhost and LAN services.
 */
export function validateProxyUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid target URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are permitted.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    BLOCKED_HOSTS.has(host) ||
    host.startsWith("169.254.") ||
    host.startsWith("fe80:") ||
    host.startsWith("[fe80:")
  ) {
    throw new Error("Access to link-local or cloud metadata hosts is blocked.");
  }

  return parsed;
}

export function validateTcpHost(host: string): void {
  const lower = host.trim().toLowerCase();
  if (
    !lower ||
    BLOCKED_HOSTS.has(lower) ||
    lower.startsWith("169.254.") ||
    lower.startsWith("fe80:")
  ) {
    throw new Error("Access to link-local or cloud metadata hosts is blocked.");
  }
}

export function resolveProxyTargetUrl(
  baseUrlRaw: string | undefined,
  rule: WidgetProxyRule,
  pathSuffix: string | undefined,
  incomingParams: URLSearchParams,
): URL {
  let target: URL;

  if (rule.url) {
    target = validateProxyUrl(rule.url);
  } else {
    const cleanedBase = (baseUrlRaw ?? "").trim().replace(/\/+$/, "");
    if (!cleanedBase) {
      throw new Error("Widget base URL is not configured.");
    }
    const base = validateProxyUrl(cleanedBase);

    if (rule.path) {
      const normalizedPath = rule.path.startsWith("/") ? rule.path : `/${rule.path}`;
      target = new URL(`${base.origin}${base.pathname.replace(/\/+$/, "")}${normalizedPath}`);
    } else if (rule.pathPrefix) {
      const prefix = rule.pathPrefix.startsWith("/") ? rule.pathPrefix : `/${rule.pathPrefix}`;
      const suffix = (pathSuffix ?? "").trim();
      if (
        suffix.includes("..") ||
        suffix.includes("\\") ||
        /^https?:\/\//i.test(suffix) ||
        suffix.startsWith("//")
      ) {
        throw new Error("Invalid path suffix.");
      }
      const cleanSuffix = suffix.replace(/^\/+/, "");
      const combined = cleanSuffix
        ? `${prefix.replace(/\/+$/, "")}/${cleanSuffix}`
        : prefix;
      target = new URL(`${base.origin}${base.pathname.replace(/\/+$/, "")}${combined}`);
    } else {
      target = base;
    }

    if (target.origin !== base.origin) {
      throw new Error("Resolved proxy target escaped configured origin.");
    }
  }

  const allowed = new Set(rule.allowedQueryParams);
  for (const [key, value] of incomingParams.entries()) {
    if (key === "__path") continue;
    if (allowed.size === 0 || allowed.has(key)) {
      target.searchParams.append(key, value);
    }
  }

  return validateProxyUrl(target.toString());
}

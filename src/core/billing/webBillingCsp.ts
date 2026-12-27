const WEB_BILLING_SCRIPT_SRC = ["https://js.stripe.com", "https://*.js.stripe.com"];

const WEB_BILLING_FRAME_SRC = [
  "https://js.stripe.com",
  "https://*.js.stripe.com",
  "https://hooks.stripe.com",
  "https://*.revenuecat.com",
  "https://pay.rev.cat",
  "https://link.com",
  "https://*.link.com",
];

const WEB_BILLING_CONNECT_SRC = [
  "https://api.revenuecat.com",
  "https://*.revenuecat.com",
  "https://api.stripe.com",
  "https://hooks.stripe.com",
  "https://m.stripe.network",
  "https://r.stripe.com",
  "https://link.com",
  "https://*.link.com",
];

const WEB_BILLING_IMG_SRC = [
  "https://*.stripe.com",
  "https://*.revenuecat.com",
  "https://link.com",
  "https://*.link.com",
];

const WEB_BILLING_STYLE_SRC = ["https://js.stripe.com"];

function appendTokensToDirective(policy: string, directiveName: string, tokens: string[]): string {
  const regex = new RegExp(`(\\b${directiveName}\\b)([^;]*)`, "i");
  const match = regex.exec(policy);
  if (!match) {
    const cleanPolicy = policy.trim().replace(/;?\s*$/, "");
    return `${cleanPolicy}; ${directiveName} 'self' ${tokens.join(" ")};`;
  }
  const existingBody = match[2] ?? "";
  const existingTokens = new Set(existingBody.trim().split(/\s+/).filter(Boolean));
  const missing = tokens.filter((t) => !existingTokens.has(t));
  if (missing.length === 0) {
    return policy;
  }
  const nextBody = `${existingBody.trimEnd()} ${missing.join(" ")}`;
  return policy.replace(regex, `$1${nextBody}`);
}

function replaceNoneDirectiveWithTokens(
  policy: string,
  directiveName: string,
  tokens: string[]
): string {
  const regex = new RegExp(`(\\b${directiveName}\\b)([^;]*)`, "i");
  const match = regex.exec(policy);
  if (!match) {
    const cleanPolicy = policy.trim().replace(/;?\s*$/, "");
    return `${cleanPolicy}; ${directiveName} ${tokens.join(" ")};`;
  }
  const existingBody = match[2] ?? "";
  const existingTokens = existingBody
    .trim()
    .split(/\s+/)
    .filter((t) => Boolean(t) && t !== "'none'");
  const merged = Array.from(new Set([...existingTokens, ...tokens]));
  return policy.replace(regex, `$1 ${merged.join(" ")}`);
}

/**
 * Amplía la CSP exclusivamente en el build Web PWA para habilitar:
 * - RevenueCat Web Billing + Stripe Elements + 3D Secure + Stripe Link
 *
 * Nunca se aplica en builds Capacitor (`index.html` base conserva `frame-src 'none'`).
 */
export function applyWebBillingCspToHtml(html: string): string {
  const cspMetaRegex =
    /(<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*\bcontent=(["']))([\s\S]*?)(\2[^>]*>)/i;
  const match = cspMetaRegex.exec(html);
  if (!match) {
    return html;
  }
  const prefix = match[1] ?? "";
  const rawPolicy = match[3] ?? "";
  const suffix = match[4] ?? "";

  let nextPolicy = appendTokensToDirective(rawPolicy, "script-src", WEB_BILLING_SCRIPT_SRC);
  nextPolicy = replaceNoneDirectiveWithTokens(nextPolicy, "frame-src", WEB_BILLING_FRAME_SRC);
  nextPolicy = appendTokensToDirective(nextPolicy, "connect-src", WEB_BILLING_CONNECT_SRC);
  nextPolicy = appendTokensToDirective(nextPolicy, "img-src", WEB_BILLING_IMG_SRC);
  nextPolicy = appendTokensToDirective(nextPolicy, "style-src", WEB_BILLING_STYLE_SRC);

  return html.replace(cspMetaRegex, `${prefix}${nextPolicy}${suffix}`);
}

const DEFAULT_WHISPER_CONNECT_ORIGINS = [
  "https://huggingface.co",
  "https://hf.co",
  "https://*.hf.co",
  "https://*.huggingface.co",
];

function resolveConnectOrigins(modelBaseUrl?: string): string[] {
  const trimmed = modelBaseUrl?.trim();
  if (!trimmed) {
    return DEFAULT_WHISPER_CONNECT_ORIGINS;
  }
  try {
    const parsed = new URL(trimmed);
    return [parsed.origin];
  } catch {
    return DEFAULT_WHISPER_CONNECT_ORIGINS;
  }
}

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

/**
 * Ajusta la CSP exclusivamente en el build Web PWA para habilitar:
 * - `media-src 'self' blob:` (mini-reproductor `<audio>` de notas OPFS)
 * - Orígenes de descarga de pesos Whisper en `connect-src` (Hugging Face o URL propia R2/CDN)
 *
 * Nunca se aplica en builds Capacitor (`index.html` base se mantiene intacto).
 */
export function applyWebVoiceCspToHtml(html: string, modelBaseUrl?: string): string {
  // Empareja comilla de apertura y cierre (\2) para no cortarse en las comillas simples de 'self'
  const cspMetaRegex =
    /(<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*\bcontent=(["']))([\s\S]*?)(\2[^>]*>)/i;
  const match = cspMetaRegex.exec(html);
  if (!match) {
    return html;
  }
  const prefix = match[1] ?? "";
  const rawPolicy = match[3] ?? "";
  const suffix = match[4] ?? "";

  let nextPolicy = appendTokensToDirective(
    rawPolicy,
    "connect-src",
    resolveConnectOrigins(modelBaseUrl)
  );

  if (!/\bmedia-src\b/i.test(nextPolicy)) {
    const trimmed = nextPolicy.trim().replace(/;?\s*$/, "");
    nextPolicy = `${trimmed}; media-src 'self' blob:;`;
  } else {
    nextPolicy = appendTokensToDirective(nextPolicy, "media-src", ["'self'", "blob:"]);
  }

  return html.replace(cspMetaRegex, `${prefix}${nextPolicy}${suffix}`);
}

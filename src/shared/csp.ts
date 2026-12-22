/**
 * The chat page's Content Security Policy. Model, file and tool text is shown in that page, so
 * nothing may run there but our own script, and nothing may load from or be sent anywhere else.
 */
export function contentSecurityPolicy(source: string, nonce: string): string {
  return [
    "default-src 'none'",
    `img-src ${source} data:`,
    `style-src ${source}`,
    `font-src ${source}`,
    `script-src 'nonce-${nonce}'`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

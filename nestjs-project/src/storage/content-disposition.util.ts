/**
 * `Content-Disposition` for a download: an ASCII fallback plus the original
 * name encoded as defined by RFC 5987.
 */
export function buildAttachmentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const encoded = encodeURIComponent(
    // Lone surrogates cannot be encoded
    filename.replace(/[\uD800-\uDFFF]/gu, '\uFFFD'),
  ).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

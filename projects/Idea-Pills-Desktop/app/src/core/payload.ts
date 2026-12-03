import type { Attachment } from "./types";

export function toFileUrl(absolutePath: string): string {
  const normalized = absolutePath.replace(/\\/g, "/");
  const withLeadingSlash = normalized.startsWith("/") ? normalized : "/" + normalized;
  return ("file://" + withLeadingSlash)
    .replace(/ /g, "%20")
    .replace(/#/g, "%23")
    .replace(/\?/g, "%3F");
}

export function joinCapsulePath(capsuleDir: string, capsuleId: string, relPath: string): string {
  const base = capsuleDir.replace(/[\\/]+$/, "");
  const rel = relPath.replace(/^[\\/]+/, "");
  return base + "\\capsules\\" + capsuleId + "\\" + rel;
}

/** Paragraphs are separated by a blank line; single newlines remain inside a paragraph. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
    .join("\n\n");
}

export function mergePayloads(parts: string[]): string {
  return parts.filter((part) => part.length > 0).join("\n\n");
}

export function buildPayload(text: string, attachments: Attachment[], capsuleDir: string, capsuleId: string): string {
  const body = normalizeText(text);
  const links = attachments.map((item) => {
    const absolute = joinCapsulePath(capsuleDir, capsuleId, item.relPath);
    return "[" + item.fileName + "](" + toFileUrl(absolute) + ")";
  });
  const parts: string[] = [];
  if (body.length > 0) parts.push(body);
  if (links.length > 0) parts.push(links.join("\n"));
  return parts.join("\n\n");
}

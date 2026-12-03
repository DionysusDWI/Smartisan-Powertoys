export interface IcsInput {
  text: string;
  attachments: string[];
  start: number;
  uid: string;
}

function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
}

function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 73) {
      parts.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n");
}

export function formatIcsTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    "T" +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z"
  );
}

export function buildIcs(input: IcsInput): string {
  const lines = input.text.replace(/\r\n/g, "\n").split("\n");
  const summary = lines.find((line) => line.trim().length > 0)?.trim() ?? "胶囊提醒";
  const descriptionParts = [input.text.trim(), ...input.attachments].filter((part) => part.length > 0);
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Idea-Pills-Desktop//v1//CN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    "UID:" + escapeText(input.uid),
    "DTSTAMP:" + formatIcsTime(Date.now()),
    "DTSTART:" + formatIcsTime(input.start),
    "SUMMARY:" + escapeText(summary),
    "DESCRIPTION:" + escapeText(descriptionParts.join("\n\n")),
    "END:VEVENT",
    "END:VCALENDAR"
  ];
  return body.map(foldLine).join("\r\n") + "\r\n";
}

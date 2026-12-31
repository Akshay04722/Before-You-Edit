import type { ReactNode } from "react";
import { isSafeHttpUrl } from "./notesUtils";

const TOKEN_PATTERN = /(\*\*[^*]+\*\*|\*[^*]+\*|https?:\/\/[^\s]+)/g;

/**
 * Safely renders lightweight formatting (**bold**, *italic*, and http/https URLs)
 * as pure React elements — never uses dangerouslySetInnerHTML.
 */
export function renderFormattedNoteText(text: string): ReactNode[] {
  const parts = text.split(TOKEN_PATTERN);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    if (isSafeHttpUrl(part)) {
      return (
        <a
          key={index}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "#1d4ed8", textDecoration: "underline" }}
        >
          {part}
        </a>
      );
    }
    return part;
  });
}

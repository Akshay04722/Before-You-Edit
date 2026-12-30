"use client";

import type { ReactNode } from "react";

type NoteType = "Info" | "Warning" | "Don't change";
type NoteStatus = "open" | "resolved";

interface HandoverNote {
  id: string;
  type: NoteType;
  text: string;
  updatedAt: string;
  status: NoteStatus;
  componentInstanceId?: string;
}

interface NumberedNote {
  noteNumber: number;
  note: HandoverNote;
}

const NOTE_TYPE_PRIORITY: Record<NoteType, number> = {
  "Don't change": 0,
  Warning: 1,
  Info: 2,
};

const OUTLINE_COLORS: Record<NoteType, { border: string; bg: string; text: string }> = {
  "Don't change": { border: "#dc2626", bg: "#fef2f2", text: "#991b1b" },
  Warning: { border: "#d97706", bg: "#fffbeb", text: "#92400e" },
  Info: { border: "#2563eb", bg: "#eff6ff", text: "#1e40af" },
};

export function normalizeGuid(id: string): string {
  return id.trim().replace(/^[{}]+|[{}]+$/g, "").toLowerCase();
}

function parseAndNumberNotes(rawJson: string | null | undefined): NumberedNote[] {
  if (!rawJson || rawJson.trim().length === 0) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const validNotes = parsed.filter((entry): entry is HandoverNote => {
    if (typeof entry !== "object" || entry === null) {
      return false;
    }
    const candidate = entry as Partial<HandoverNote>;
    return (
      typeof candidate.id === "string" &&
      (candidate.type === "Info" ||
        candidate.type === "Warning" ||
        candidate.type === "Don't change") &&
      typeof candidate.text === "string" &&
      typeof candidate.updatedAt === "string" &&
      (candidate.status === "open" || candidate.status === "resolved")
    );
  });

  // Matches the exact sort order used by the "Before You Edit" context panel.
  const sorted = [...validNotes].sort((a, b) => {
    const statusDiff =
      (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1);
    if (statusDiff !== 0) {
      return statusDiff;
    }
    const typeDiff = NOTE_TYPE_PRIORITY[a.type] - NOTE_TYPE_PRIORITY[b.type];
    if (typeDiff !== 0) {
      return typeDiff;
    }
    const timeA = Date.parse(a.updatedAt);
    const timeB = Date.parse(b.updatedAt);
    return (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA);
  });

  return sorted.map((note, index) => ({
    noteNumber: index + 1,
    note,
  }));
}

export interface HandoverNotesWrapperProps {
  /** Whether Sitecore is currently in editing mode (e.g. page.mode.isEditing). */
  isEditing: boolean;
  /** The rendering instance uid from the layout (e.g. rendering.uid). */
  renderingUid?: string;
  /** Raw JSON string from the page item's "Handover Notes" field. */
  handoverNotesJson?: string | null;
  children: ReactNode;
}

/**
 * Shared wrapper component for SitecoreAI head apps.
 *
 * In editing mode only, outlines any component whose rendering.uid matches
 * an open handover note's componentInstanceId (ignoring case and braces)
 * and renders the matching note number(s) from the context panel.
 */
export function HandoverNotesWrapper({
  isEditing,
  renderingUid,
  handoverNotesJson,
  children,
}: HandoverNotesWrapperProps) {
  if (!isEditing || !renderingUid) {
    return <>{children}</>;
  }

  const normalizedUid = normalizeGuid(renderingUid);
  if (!normalizedUid) {
    return <>{children}</>;
  }

  const matchingNotes = parseAndNumberNotes(handoverNotesJson).filter(
    ({ note }) =>
      note.status === "open" &&
      typeof note.componentInstanceId === "string" &&
      normalizeGuid(note.componentInstanceId) === normalizedUid,
  );

  if (matchingNotes.length === 0) {
    return <>{children}</>;
  }

  // Highest-priority open note determines outline color (sorted order puts it first).
  const palette = OUTLINE_COLORS[matchingNotes[0].note.type];

  return (
    <div
      data-handover-uid={normalizedUid}
      style={{
        position: "relative",
        outline: `2px solid ${palette.border}`,
        outlineOffset: "-2px",
      }}
    >
      <div
        aria-label="Handover notes"
        style={{
          position: "absolute",
          top: "4px",
          left: "4px",
          zIndex: 9999,
          display: "flex",
          gap: "4px",
          pointerEvents: "none",
        }}
      >
        {matchingNotes.map(({ noteNumber, note }) => {
          const badgeColors = OUTLINE_COLORS[note.type];
          return (
            <span
              key={note.id}
              title={note.text}
              style={{
                display: "inline-block",
                padding: "2px 6px",
                borderRadius: "9999px",
                border: `1px solid ${badgeColors.border}`,
                backgroundColor: badgeColors.bg,
                color: badgeColors.text,
                fontSize: "11px",
                fontWeight: 700,
                lineHeight: 1.3,
              }}
            >
              Note #{noteNumber}
            </span>
          );
        })}
      </div>
      {children}
    </div>
  );
}

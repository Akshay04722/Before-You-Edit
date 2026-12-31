"use client";

import { useState, type FormEvent } from "react";
import {
  CheckIcon,
  ClockIcon,
  CopyIcon,
  EditIcon,
  HistoryIcon,
  MessageIcon,
  NoteTypeIcon,
  PinIcon,
  ReopenIcon,
} from "./icons";
import { getDisplayComponentName, isLayoutSplitter } from "./MiniPageMap";
import { findComponentLabel, formatNoteDate } from "./notesUtils";
import { renderFormattedNoteText } from "./RichTextPreview";
import { sanitizeRichNoteHtml } from "./sanitizeHtml";
import { formatRelativeDate, getExpiryBadgeInfo } from "./uiUtils";
import {
  MAX_REPLY_TEXT_LENGTH,
  type AudienceOption,
  type HandoverNote,
  type NoteType,
  type PageComponentOption,
} from "./types";
import styles from "@/src/app/pages-contextpanel-extension/page.module.css";

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for restricted iframe contexts.
    }
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

interface NoteCardProps {
  note: HandoverNote;
  noteNumber: number;
  components: ReadonlyArray<PageComponentOption>;
  audiences: ReadonlyArray<AudienceOption>;
  isExpired: boolean;
  isBusy: boolean;
  onEdit: (note: HandoverNote) => void;
  onToggleResolved: (note: HandoverNote) => void;
  onTogglePin: (note: HandoverNote) => void;
  onSnooze: (note: HandoverNote, days: number) => void;
  onAddReply: (note: HandoverNote, text: string) => Promise<void> | void;
  onOpenComponent?: (normalizedComponentId: string) => void;
}

function getCardToneClass(type: NoteType): string {
  switch (type) {
    case "Don't change":
      return styles.noteCardDanger;
    case "Warning":
      return styles.noteCardWarning;
    case "Info":
    default:
      return styles.noteCardInfo;
  }
}

function getTypeBadgeClass(type: NoteType): string {
  switch (type) {
    case "Don't change":
      return styles.typeBadgeDanger;
    case "Warning":
      return styles.typeBadgeWarning;
    case "Info":
    default:
      return styles.typeBadgeInfo;
  }
}

function formatHistoryActionLabel(action: string): string {
  return action.charAt(0).toUpperCase() + action.slice(1);
}

export function NoteCard({
  note,
  noteNumber,
  components,
  audiences,
  isExpired,
  isBusy,
  onEdit,
  onToggleResolved,
  onTogglePin,
  onSnooze,
  onAddReply,
  onOpenComponent,
}: NoteCardProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const [showReplies, setShowReplies] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [replyText, setReplyText] = useState("");

  const isResolved = note.status === "resolved";
  const isPinned = note.pinned === true;
  const componentTarget = findComponentLabel(
    note.componentInstanceId,
    components,
  );
  const datasourceId =
    componentTarget.kind === "found"
      ? componentTarget.component.datasourceId
      : undefined;
  const renderingDesign =
    componentTarget.kind === "found"
      ? componentTarget.component.renderingVariant
      : undefined;
  const audienceLabel = note.personalizationVariantId
    ? audiences.find((a) => a.id === note.personalizationVariantId)
        ?.audienceName ?? note.personalizationVariantId
    : undefined;
  const nonSplitterComponents = components.filter(
    (c) => !isLayoutSplitter(c.componentName),
  );
  const expiryInfo = getExpiryBadgeInfo(note.expiresOn, isExpired);
  const authorDisplay = note.author || "Unknown";
  const relativeDate = formatRelativeDate(note.updatedAt);
  const exactDate = formatNoteDate(note.updatedAt);
  const replyCount = note.replies?.length ?? 0;
  const historyCount = note.history?.length ?? 0;
  const containsHtml = /<[a-z][\s\S]*>/i.test(note.text);

  const handleCopyDatasourceId = async () => {
    if (!datasourceId) {
      return;
    }
    const ok = await copyTextToClipboard(datasourceId);
    setCopyState(ok ? "copied" : "failed");
    window.setTimeout(() => setCopyState("idle"), 1500);
  };

  const handleReplySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed) {
      return;
    }
    await onAddReply(note, trimmed);
    setReplyText("");
  };

  const cardClasses = [
    styles.noteCard,
    isResolved ? styles.noteCardResolved : getCardToneClass(note.type),
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article className={cardClasses}>
      <header className={styles.noteCardHeader}>
        <div className={styles.noteCardBadges}>
          <span className={`${styles.typeBadge} ${getTypeBadgeClass(note.type)}`}>
            <NoteTypeIcon type={note.type} width={11} height={11} />
            <span>{note.type}</span>
          </span>
          {isPinned ? (
            <span className={`${styles.metaPill} ${styles.metaPillPinned}`}>
              <PinIcon width={10} height={10} />
              <span>Pinned</span>
            </span>
          ) : null}
          {isResolved ? (
            <span className={`${styles.metaPill} ${styles.metaPillResolved}`}>
              Resolved
            </span>
          ) : null}
        </div>

        <div className={styles.notePrimaryActions}>
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => onEdit(note)}
            disabled={isBusy}
            title="Edit note"
            aria-label={`Edit note ${noteNumber}`}
          >
            <EditIcon width={13} height={13} />
          </button>
          <button
            type="button"
            className={`${styles.iconButton} ${!isResolved ? styles.iconButtonResolve : ""}`}
            onClick={() => onToggleResolved(note)}
            disabled={isBusy}
            title={isResolved ? "Reopen note" : "Resolve note"}
            aria-label={
              isResolved
                ? `Reopen note ${noteNumber}`
                : `Resolve note ${noteNumber}`
            }
          >
            {isResolved ? (
              <ReopenIcon width={13} height={13} />
            ) : (
              <CheckIcon width={13} height={13} />
            )}
          </button>
        </div>
      </header>

      {containsHtml ? (
        <div
          className={styles.noteTextRich}
          dangerouslySetInnerHTML={{ __html: sanitizeRichNoteHtml(note.text) }}
        />
      ) : (
        <p className={styles.noteText}>{renderFormattedNoteText(note.text)}</p>
      )}

      <div className={styles.metaPillsRow}>
        {componentTarget.kind === "found" && onOpenComponent ? (
          <button
            type="button"
            className={styles.componentChip}
            onClick={() =>
              onOpenComponent(componentTarget.component.normalizedId)
            }
          >
            {getDisplayComponentName(
              componentTarget.component,
              nonSplitterComponents,
            )}
          </button>
        ) : (
          <span
            className={`${styles.componentChipStatic} ${componentTarget.kind === "missing" ? styles.componentChipMissing : ""}`}
          >
            {componentTarget.kind === "whole-page"
              ? "Whole page"
              : componentTarget.kind === "found"
                ? getDisplayComponentName(
                    componentTarget.component,
                    nonSplitterComponents,
                  )
                : "Component no longer on page"}
          </span>
        )}
        {note.owner ? (
          <span className={`${styles.metaPill} ${styles.metaPillOwner}`}>
            {note.owner}
          </span>
        ) : null}
        {renderingDesign ? (
          <span className={styles.metaPill}>Design: {renderingDesign}</span>
        ) : null}
        {audienceLabel ? (
          <span className={`${styles.metaPill} ${styles.metaPillAudience}`}>
            Audience: {audienceLabel}
          </span>
        ) : null}
        {expiryInfo ? (
          <span
            className={`${styles.metaPill} ${
              expiryInfo.tone === "expired"
                ? styles.expiryPillExpired
                : expiryInfo.tone === "soon"
                  ? styles.expiryPillSoon
                  : styles.metaPillNeutral
            }`}
          >
            <ClockIcon width={10} height={10} />
            <span>{expiryInfo.label}</span>
          </span>
        ) : null}
      </div>

      <footer className={styles.noteFooter}>
        <div className={styles.noteFooterMeta}>
          <span className={styles.footerItem} title={authorDisplay}>
            {authorDisplay.split("@")[0]}
          </span>
          <span className={styles.footerDot} aria-hidden="true">
            ·
          </span>
          <span className={styles.footerItem} title={`Updated ${exactDate}`}>
            {relativeDate}
          </span>
        </div>

        <div className={styles.noteSecondaryActions}>
          {!isResolved ? (
            <button
              type="button"
              className={`${styles.quietAction} ${isPinned ? styles.quietActionPinned : ""}`}
              onClick={() => onTogglePin(note)}
              disabled={isBusy}
              title={isPinned ? "Unpin note" : "Pin to top"}
              aria-pressed={isPinned}
            >
              <PinIcon width={12} height={12} />
            </button>
          ) : null}
          {!isResolved ? (
            <button
              type="button"
              className={styles.quietAction}
              onClick={() => onSnooze(note, 7)}
              disabled={isBusy}
              title="Snooze +7 days"
              aria-label={`Snooze note ${noteNumber} by 7 days`}
            >
              <ClockIcon width={12} height={12} />
              <span>+7d</span>
            </button>
          ) : null}
          <button
            type="button"
            className={`${styles.quietAction} ${showReplies ? styles.quietActionActive : ""}`}
            onClick={() => {
              setShowReplies((prev) => !prev);
              setShowHistory(false);
            }}
            disabled={isBusy}
            title="Replies"
            aria-expanded={showReplies}
          >
            <MessageIcon width={12} height={12} />
            {replyCount > 0 ? <span>{replyCount}</span> : null}
          </button>
          {historyCount > 0 ? (
            <button
              type="button"
              className={`${styles.quietAction} ${showHistory ? styles.quietActionActive : ""}`}
              onClick={() => {
                setShowHistory((prev) => !prev);
                setShowReplies(false);
              }}
              disabled={isBusy}
              title="History"
              aria-expanded={showHistory}
            >
              <HistoryIcon width={12} height={12} />
            </button>
          ) : null}
          {datasourceId ? (
            <button
              type="button"
              className={styles.quietAction}
              onClick={handleCopyDatasourceId}
              title={`Copy datasource ID: ${datasourceId}`}
              aria-label={`Copy datasource ID for note ${noteNumber}`}
            >
              {copyState === "copied" ? (
                <CheckIcon width={12} height={12} />
              ) : (
                <CopyIcon width={12} height={12} />
              )}
              <span>{copyState === "copied" ? "Copied" : "DS"}</span>
            </button>
          ) : null}
        </div>
      </footer>

      {showReplies ? (
        <div className={styles.subDrawer}>
          {(note.replies ?? []).length > 0 ? (
            <ul className={styles.replyList}>
              {(note.replies ?? []).map((reply) => (
                <li key={reply.id} className={styles.replyItem}>
                  <p className={styles.replyText}>
                    {renderFormattedNoteText(reply.text)}
                  </p>
                  <span className={styles.replyMeta}>
                    {(reply.author || "Unknown").split("@")[0]} ·{" "}
                    {formatRelativeDate(reply.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.subDrawerEmpty}>No replies yet.</p>
          )}

          <form className={styles.replyForm} onSubmit={handleReplySubmit}>
            <input
              type="text"
              className={styles.replyInput}
              maxLength={MAX_REPLY_TEXT_LENGTH}
              placeholder="Write a reply..."
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              disabled={isBusy}
              aria-label="Reply text"
            />
            <button
              type="submit"
              className={styles.replySubmit}
              disabled={isBusy || replyText.trim().length === 0}
            >
              Reply
            </button>
          </form>
        </div>
      ) : null}

      {showHistory && historyCount > 0 ? (
        <div className={styles.subDrawer}>
          <ul className={styles.historyList}>
            {[...(note.history ?? [])].reverse().map((entry, idx) => (
              <li key={`${entry.at}-${idx}`} className={styles.historyItem}>
                <span className={styles.historyAction}>
                  {formatHistoryActionLabel(entry.action)}
                </span>{" "}
                by {(entry.author || "Unknown").split("@")[0]} ·{" "}
                {formatRelativeDate(entry.at)}
                {entry.detail ? ` (${entry.detail})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

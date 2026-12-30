"use client";

import { useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  EditIcon,
  NoteTypeIcon,
  ReopenIcon,
} from "./icons";
import { getDisplayComponentName, isLayoutSplitter } from "./MiniPageMap";
import { findComponentLabel, formatNoteDate } from "./notesUtils";
import { formatRelativeDate, getExpiryBadgeInfo } from "./uiUtils";
import type {
  AudienceOption,
  HandoverNote,
  NoteType,
  PageComponentOption,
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

export function NoteCard({
  note,
  noteNumber,
  components,
  audiences,
  isExpired,
  isBusy,
  onEdit,
  onToggleResolved,
  onOpenComponent,
}: NoteCardProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const isResolved = note.status === "resolved";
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

  const handleCopyDatasourceId = async () => {
    if (!datasourceId) {
      return;
    }
    const ok = await copyTextToClipboard(datasourceId);
    setCopyState(ok ? "copied" : "failed");
    window.setTimeout(() => setCopyState("idle"), 1500);
  };

  const cardClasses = [
    styles.noteCard,
    isResolved ? styles.noteCardResolved : getCardToneClass(note.type),
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article className={cardClasses}>
      <p className={styles.noteText}>{note.text}</p>

      {componentTarget.kind === "found" && onOpenComponent ? (
        <button
          type="button"
          className={styles.componentScopeButton}
          onClick={() => onOpenComponent(componentTarget.component.normalizedId)}
        >
          <NoteTypeIcon type={note.type} width={12} height={12} />
          <span>
            {getDisplayComponentName(
              componentTarget.component,
              nonSplitterComponents,
            )}
          </span>
        </button>
      ) : (
        <p
          className={`${styles.componentScope} ${componentTarget.kind === "missing" ? styles.componentScopeMissing : ""}`}
        >
          <NoteTypeIcon type={note.type} width={12} height={12} />
          <span>
            {componentTarget.kind === "whole-page"
              ? "Whole page"
              : componentTarget.kind === "found"
                ? getDisplayComponentName(
                    componentTarget.component,
                    nonSplitterComponents,
                  )
                : "Component no longer on page"}
          </span>
        </p>
      )}

      {renderingDesign || audienceLabel ? (
        <div className={styles.metaPillsRow}>
          {renderingDesign ? (
            <span className={styles.metaPill}>Design: {renderingDesign}</span>
          ) : null}
          {audienceLabel ? (
            <span className={`${styles.metaPill} ${styles.metaPillAudience}`}>
              Audience: {audienceLabel}
            </span>
          ) : null}
        </div>
      ) : null}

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
          {expiryInfo ? (
            <>
              <span className={styles.footerDot} aria-hidden="true">
                ·
              </span>
              <span
                className={
                  expiryInfo.tone === "expired"
                    ? styles.expiryTextExpired
                    : expiryInfo.tone === "soon"
                      ? styles.expiryTextSoon
                      : styles.footerItem
                }
              >
                {expiryInfo.label}
              </span>
            </>
          ) : null}
        </div>

        <div className={styles.noteActions}>
          {datasourceId ? (
            <button
              type="button"
              className={styles.copyIconButton}
              onClick={handleCopyDatasourceId}
              title={
                copyState === "copied"
                  ? "Copied datasource ID"
                  : copyState === "failed"
                    ? "Copy failed"
                    : `Copy datasource ID: ${datasourceId}`
              }
              aria-label={`Copy datasource ID for note ${noteNumber}`}
            >
              {copyState === "copied" ? (
                <CheckIcon width={12} height={12} />
              ) : (
                <CopyIcon width={12} height={12} />
              )}
              <span>{copyState === "copied" ? "Copied" : "Copy DS"}</span>
            </button>
          ) : null}
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => onEdit(note)}
            disabled={isBusy}
            title="Edit note"
            aria-label={`Edit note ${noteNumber}`}
          >
            <EditIcon width={12} height={12} />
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
              <ReopenIcon width={12} height={12} />
            ) : (
              <CheckIcon width={12} height={12} />
            )}
          </button>
        </div>
      </footer>
    </article>
  );
}

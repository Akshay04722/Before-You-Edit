"use client";

import { useState, type FormEvent } from "react";
import { NoteTypeIcon } from "./icons";
import {
  getQuickExpiryDate,
  matchesComponentInstanceId,
  NOTE_TEMPLATE_PRESETS,
  normalizeGuid,
} from "./notesUtils";
import { RichNoteEditor } from "./RichNoteEditor";
import {
  extractPlainText,
  hasEmbeddedImage,
  sanitizeRichNoteHtml,
} from "./sanitizeHtml";
import {
  MAX_NOTE_TEXT_LENGTH,
  type AudienceOption,
  type NoteType,
  type PageComponentOption,
} from "./types";
import styles from "@/src/app/pages-contextpanel-extension/page.module.css";

const NOTE_TYPE_OPTIONS: ReadonlyArray<NoteType> = [
  "Don't change",
  "Warning",
  "Info",
];

const QUICK_EXPIRY_OPTIONS: ReadonlyArray<{ label: string; days: number }> = [
  { label: "Today", days: 0 },
  { label: "3d", days: 3 },
  { label: "1w", days: 7 },
  { label: "1m", days: 30 },
];

function getTypeButtonActiveClass(type: NoteType): string {
  switch (type) {
    case "Don't change":
      return styles.typeOptionDangerActive;
    case "Warning":
      return styles.typeOptionWarningActive;
    case "Info":
    default:
      return styles.typeOptionInfoActive;
  }
}

export interface NoteFormValues {
  type: NoteType;
  text: string;
  expiresOn?: string;
  componentInstanceId?: string;
  personalizationVariantId?: string;
  language?: string;
  owner?: string;
}

interface NoteFormProps {
  initialValues?: NoteFormValues;
  components: ReadonlyArray<PageComponentOption>;
  audiences: ReadonlyArray<AudienceOption>;
  currentLanguage?: string;
  submitLabel: string;
  isSubmitting: boolean;
  onSubmit: (values: NoteFormValues) => Promise<void> | void;
  onCancel?: () => void;
}

export function NoteForm({
  initialValues,
  components,
  audiences,
  currentLanguage,
  submitLabel,
  isSubmitting,
  onSubmit,
  onCancel,
}: NoteFormProps) {
  const [type, setType] = useState<NoteType>(initialValues?.type ?? "Info");
  const [text, setText] = useState(initialValues?.text ?? "");
  const [expiresOn, setExpiresOn] = useState(initialValues?.expiresOn ?? "");
  const [owner, setOwner] = useState(initialValues?.owner ?? "");
  const [noteLanguage, setNoteLanguage] = useState(
    initialValues ? initialValues.language ?? "" : currentLanguage ?? "",
  );
  const [personalizationVariantId, setPersonalizationVariantId] = useState(
    initialValues?.personalizationVariantId ?? "",
  );
  const [componentInstanceId, setComponentInstanceId] = useState(() => {
    const initial = initialValues?.componentInstanceId;
    if (!initial) {
      return "";
    }
    const matched = components.find((option) =>
      matchesComponentInstanceId(option.instanceId, initial),
    );
    return matched ? matched.instanceId : initial;
  });
  const [validationError, setValidationError] = useState<string | null>(null);

  const selectedIsMissing =
    componentInstanceId.length > 0 &&
    !components.some((option) =>
      matchesComponentInstanceId(option.instanceId, componentInstanceId),
    );

  const selectedAudienceIsMissing =
    personalizationVariantId.length > 0 &&
    !audiences.some((option) => option.id === personalizationVariantId);

  const plainText = extractPlainText(text);
  const hasContent = plainText.length > 0 || hasEmbeddedImage(text);
  const plainLength = plainText.length;
  const remaining = MAX_NOTE_TEXT_LENGTH - plainLength;
  const isSaveDisabled =
    isSubmitting || !hasContent || plainLength > MAX_NOTE_TEXT_LENGTH;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!hasContent) {
      setValidationError("Please enter a note or insert an image before saving.");
      return;
    }

    if (plainLength > MAX_NOTE_TEXT_LENGTH) {
      setValidationError(
        `Notes must be ${MAX_NOTE_TEXT_LENGTH} characters or fewer.`,
      );
      return;
    }

    setValidationError(null);
    const sanitizedHtml = sanitizeRichNoteHtml(text);
    const normalizedComponentId =
      componentInstanceId.trim().length > 0
        ? normalizeGuid(componentInstanceId)
        : undefined;
    const trimmedOwner = owner.trim();

    await onSubmit({
      type,
      text: sanitizedHtml,
      ...(expiresOn.trim().length > 0 ? { expiresOn: expiresOn.trim() } : {}),
      ...(normalizedComponentId
        ? { componentInstanceId: normalizedComponentId }
        : {}),
      ...(personalizationVariantId.trim().length > 0
        ? { personalizationVariantId: personalizationVariantId.trim() }
        : {}),
      ...(noteLanguage.trim().length > 0
        ? { language: noteLanguage.trim() }
        : {}),
      ...(trimmedOwner.length > 0 ? { owner: trimmedOwner } : {}),
    });

    if (!initialValues) {
      setType("Info");
      setText("");
      setExpiresOn("");
      setOwner("");
      setComponentInstanceId("");
      setPersonalizationVariantId("");
      setNoteLanguage(currentLanguage ?? "");
    }
  };

  const fieldIdPrefix = initialValues ? "edit-note" : "new-note";

  return (
    <form
      className={styles.form}
      onSubmit={handleSubmit}
      noValidate
      aria-label={initialValues ? "Edit handover note" : "Add handover note"}
    >
      <div
        className={styles.typeSegmentedRow}
        role="group"
        aria-label="Note type"
      >
        {NOTE_TYPE_OPTIONS.map((option) => {
          const isSelected = type === option;
          return (
            <button
              key={option}
              type="button"
              className={`${styles.typeOptionButton} ${isSelected ? getTypeButtonActiveClass(option) : ""}`}
              onClick={() => setType(option)}
              aria-pressed={isSelected}
              disabled={isSubmitting}
            >
              <NoteTypeIcon type={option} width={12} height={12} />
              <span>{option}</span>
            </button>
          );
        })}
      </div>

      {!initialValues ? (
        <div className={styles.presetRow} aria-label="Quick templates">
          {NOTE_TEMPLATE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={styles.presetChip}
              onClick={() => {
                setType(preset.type);
                setText(preset.text);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              disabled={isSubmitting}
            >
              {preset.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className={styles.fieldRow}>
        <div className={styles.labelRow}>
          <label className={styles.label} htmlFor={`${fieldIdPrefix}-text`}>
            Note
          </label>
          <span
            className={`${styles.charCount} ${remaining < 0 ? styles.charCountError : remaining <= 50 ? styles.charCountWarn : ""}`}
          >
            {plainLength}/{MAX_NOTE_TEXT_LENGTH}
          </span>
        </div>
        <RichNoteEditor
          id={`${fieldIdPrefix}-text`}
          value={text}
          placeholder="Write a note, paste or insert an image..."
          disabled={isSubmitting}
          onChange={(html) => {
            setText(html);
            if (validationError) {
              setValidationError(null);
            }
          }}
        />
      </div>

      <div className={styles.fieldRow}>
        <label className={styles.label} htmlFor={`${fieldIdPrefix}-target`}>
          Applies to
        </label>
        <select
          id={`${fieldIdPrefix}-target`}
          className={styles.select}
          value={componentInstanceId}
          onChange={(e) => setComponentInstanceId(e.target.value)}
          disabled={isSubmitting}
        >
          <option value="">Whole page</option>
          {selectedIsMissing ? (
            <option value={componentInstanceId}>
              Component no longer on page
            </option>
          ) : null}
          {components.map((option) => (
            <option key={option.normalizedId} value={option.instanceId}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.fieldRow}>
        <label className={styles.label} htmlFor={`${fieldIdPrefix}-owner`}>
          Assign / @mention (optional)
        </label>
        <input
          id={`${fieldIdPrefix}-owner`}
          className={styles.input}
          type="text"
          maxLength={80}
          placeholder="e.g. @seo, @legal, jane@company.com"
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          disabled={isSubmitting}
        />
      </div>

      {audiences.length > 0 || selectedAudienceIsMissing ? (
        <div className={styles.fieldRow}>
          <label className={styles.label} htmlFor={`${fieldIdPrefix}-audience`}>
            Audience
          </label>
          <select
            id={`${fieldIdPrefix}-audience`}
            className={styles.select}
            value={personalizationVariantId}
            onChange={(e) => setPersonalizationVariantId(e.target.value)}
            disabled={isSubmitting}
          >
            <option value="">All audiences</option>
            {selectedAudienceIsMissing ? (
              <option value={personalizationVariantId}>
                {personalizationVariantId} (removed)
              </option>
            ) : null}
            {audiences.map((audience) => (
              <option key={audience.id} value={audience.id}>
                {audience.audienceName}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {currentLanguage ? (
        <div className={styles.fieldRow}>
          <label className={styles.label} htmlFor={`${fieldIdPrefix}-language`}>
            Language
          </label>
          <select
            id={`${fieldIdPrefix}-language`}
            className={styles.select}
            value={noteLanguage}
            onChange={(e) => setNoteLanguage(e.target.value)}
            disabled={isSubmitting}
          >
            <option value={currentLanguage}>
              This language ({currentLanguage})
            </option>
            <option value="">All languages</option>
          </select>
        </div>
      ) : null}

      <div className={styles.fieldRow}>
        <div className={styles.labelRow}>
          <label className={styles.label} htmlFor={`${fieldIdPrefix}-expires`}>
            Expires on (optional)
          </label>
          <div className={styles.quickExpiryRow}>
            {QUICK_EXPIRY_OPTIONS.map((opt) => {
              const targetDate = getQuickExpiryDate(opt.days);
              return (
                <button
                  key={opt.label}
                  type="button"
                  className={`${styles.presetChip} ${expiresOn === targetDate ? styles.presetChipActive : ""}`}
                  onClick={() => setExpiresOn(targetDate)}
                  disabled={isSubmitting}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
        <input
          id={`${fieldIdPrefix}-expires`}
          className={styles.input}
          type="date"
          value={expiresOn}
          onChange={(e) => setExpiresOn(e.target.value)}
          disabled={isSubmitting}
        />
      </div>

      {validationError ? (
        <p className={styles.formError} role="alert">
          {validationError}
        </p>
      ) : null}

      <div className={styles.formActions}>
        <button
          type="submit"
          className={styles.primaryButton}
          disabled={isSaveDisabled}
        >
          {isSubmitting ? "Saving..." : submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

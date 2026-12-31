"use client";

import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { isSafeImageSrc, sanitizeRichNoteHtml } from "./sanitizeHtml";
import styles from "@/src/app/pages-contextpanel-extension/page.module.css";

interface RichNoteEditorProps {
  id: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onChange: (html: string) => void;
}

const MAX_IMAGE_WIDTH = 640;

async function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const rawDataUrl =
        typeof reader.result === "string" ? reader.result : "";
      if (!rawDataUrl) {
        reject(new Error("Empty image data."));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const scale =
          img.width > MAX_IMAGE_WIDTH ? MAX_IMAGE_WIDTH / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL("image/jpeg", 0.75);
        resolve(compressed);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function RichNoteEditor({
  id,
  value,
  placeholder = "Leave context for the next editor...",
  disabled = false,
  onChange,
}: RichNoteEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const lastEmittedRef = useRef<string>(value);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) {
      return;
    }
    if (value !== lastEmittedRef.current) {
      el.innerHTML = sanitizeRichNoteHtml(value);
      lastEmittedRef.current = value;
    }
  }, [value]);

  useEffect(() => {
    const el = editorRef.current;
    if (el && value) {
      el.innerHTML = sanitizeRichNoteHtml(value);
    }
    // Only populate initial value on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) {
      return;
    }
    const clean = sanitizeRichNoteHtml(el.innerHTML);
    lastEmittedRef.current = clean;
    onChange(clean);
  };

  const runCommand = (command: string, arg?: string) => {
    if (disabled) {
      return;
    }
    const el = editorRef.current;
    if (!el) {
      return;
    }
    el.focus();
    document.execCommand(command, false, arg);
    emitChange();
  };

  const handleInsertLink = () => {
    if (disabled) {
      return;
    }
    const url = window.prompt("Enter link URL (https://...)");
    if (!url) {
      return;
    }
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      return;
    }
    runCommand("createLink", trimmed);
  };

  const insertImageFile = async (file: File) => {
    setImageError(null);
    if (!file.type.startsWith("image/")) {
      setImageError("Please select an image file.");
      return;
    }
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      if (!isSafeImageSrc(dataUrl)) {
        setImageError("Unsupported image format.");
        return;
      }
      runCommand("insertImage", dataUrl);
    } catch {
      setImageError("Could not insert image.");
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const items = event.clipboardData?.items;
    if (!items) {
      return;
    }
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          void insertImageFile(file);
          return;
        }
      }
    }
  };

  return (
    <div className={styles.rteContainer}>
      <div
        className={styles.rteToolbar}
        role="toolbar"
        aria-label="Text formatting"
      >
        <button
          type="button"
          className={styles.rteButton}
          onMouseDown={(e) => {
            e.preventDefault();
            runCommand("bold");
          }}
          disabled={disabled}
          title="Bold"
          aria-label="Bold"
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={styles.rteButton}
          onMouseDown={(e) => {
            e.preventDefault();
            runCommand("italic");
          }}
          disabled={disabled}
          title="Italic"
          aria-label="Italic"
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={styles.rteButton}
          onMouseDown={(e) => {
            e.preventDefault();
            runCommand("underline");
          }}
          disabled={disabled}
          title="Underline"
          aria-label="Underline"
        >
          <u>U</u>
        </button>
        <button
          type="button"
          className={styles.rteButton}
          onMouseDown={(e) => {
            e.preventDefault();
            runCommand("insertUnorderedList");
          }}
          disabled={disabled}
          title="Bullet list"
          aria-label="Bullet list"
        >
          •
        </button>
        <button
          type="button"
          className={styles.rteButton}
          onMouseDown={(e) => {
            e.preventDefault();
            runCommand("insertOrderedList");
          }}
          disabled={disabled}
          title="Numbered list"
          aria-label="Numbered list"
        >
          1.
        </button>
        <button
          type="button"
          className={styles.rteButton}
          onMouseDown={(e) => {
            e.preventDefault();
            handleInsertLink();
          }}
          disabled={disabled}
          title="Insert link"
          aria-label="Insert link"
        >
          Link
        </button>
        <button
          type="button"
          className={styles.rteButton}
          onMouseDown={(e) => {
            e.preventDefault();
            fileInputRef.current?.click();
          }}
          disabled={disabled}
          title="Insert image"
          aria-label="Insert image"
        >
          Image
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className={styles.rteHiddenFile}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void insertImageFile(file);
            }
            e.target.value = "";
          }}
        />
      </div>

      <div
        id={id}
        ref={editorRef}
        className={styles.rteEditor}
        contentEditable={!disabled}
        role="textbox"
        aria-multiline="true"
        aria-label="Note content"
        data-placeholder={placeholder}
        onInput={emitChange}
        onPaste={handlePaste}
        suppressContentEditableWarning
      />

      {imageError ? (
        <p className={styles.rteError} role="alert">
          {imageError}
        </p>
      ) : null}
    </div>
  );
}

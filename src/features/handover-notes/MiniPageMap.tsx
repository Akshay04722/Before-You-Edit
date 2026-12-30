"use client";

import { useMemo } from "react";
import { NoteTypeIcon } from "./icons";
import { matchesComponentInstanceId } from "./notesUtils";
import type { HandoverNote, NoteType, PageComponentOption } from "./types";
import styles from "@/src/app/pages-contextpanel-extension/page.module.css";

interface MiniPageMapProps {
  components: ReadonlyArray<PageComponentOption>;
  openNotes: ReadonlyArray<HandoverNote>;
  onSelectComponent: (normalizedId: string) => void;
}

export function isLayoutSplitter(componentName: string): boolean {
  const lower = componentName.toLowerCase().replace(/[\s_-]+/g, "");
  return lower === "rowsplitter" || lower === "columnsplitter";
}

function formatBaseName(componentName: string): string {
  return componentName
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
}

export function getDisplayComponentName(
  component: PageComponentOption,
  allComponents: ReadonlyArray<PageComponentOption>,
): string {
  const key = component.componentName.trim().toLowerCase();
  const sameType = allComponents.filter(
    (item) => item.componentName.trim().toLowerCase() === key,
  );
  const baseName =
    formatBaseName(component.componentName) || component.componentName;

  if (sameType.length > 1) {
    const position =
      sameType.findIndex(
        (item) => item.normalizedId === component.normalizedId,
      ) + 1;
    return `${baseName} ${position} of ${sameType.length}`;
  }

  return baseName;
}

function getColumnGroupKey(rawPlaceholder: string | undefined): string | null {
  if (!rawPlaceholder) {
    return null;
  }
  const segments = rawPlaceholder
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const last = segments[segments.length - 1];
  if (!last) {
    return null;
  }
  const match = /^column-(\d+)-(.+)$/i.exec(last);
  if (!match) {
    return null;
  }
  return match[2].toLowerCase();
}

function buildCompactPageMapRows(
  components: ReadonlyArray<PageComponentOption>,
): PageComponentOption[][] {
  const visible = components.filter((c) => !isLayoutSplitter(c.componentName));

  // Count how many distinct column items share each column group key.
  const groupCounts = new Map<string, number>();
  for (const comp of visible) {
    const groupKey = getColumnGroupKey(comp.rawPlaceholder);
    if (groupKey) {
      groupCounts.set(groupKey, (groupCounts.get(groupKey) ?? 0) + 1);
    }
  }

  const rows: PageComponentOption[][] = [];
  let index = 0;

  while (index < visible.length) {
    const current = visible[index];
    const groupKey = getColumnGroupKey(current.rawPlaceholder);

    if (groupKey && (groupCounts.get(groupKey) ?? 0) === 2) {
      const next = visible[index + 1];
      const nextGroupKey = next ? getColumnGroupKey(next.rawPlaceholder) : null;
      if (next && nextGroupKey === groupKey) {
        rows.push([current, next]);
        index += 2;
        continue;
      }
    }

    rows.push([current]);
    index += 1;
  }

  return rows;
}

function getHighestNoteType(notes: ReadonlyArray<HandoverNote>): NoteType | null {
  if (notes.some((n) => n.type === "Don't change")) {
    return "Don't change";
  }
  if (notes.some((n) => n.type === "Warning")) {
    return "Warning";
  }
  if (notes.length > 0) {
    return "Info";
  }
  return null;
}

function getBlockToneClass(highestType: NoteType | null): string {
  switch (highestType) {
    case "Don't change":
      return styles.mapBlockDanger;
    case "Warning":
      return styles.mapBlockWarning;
    case "Info":
      return styles.mapBlockInfo;
    default:
      return "";
  }
}

function getSnippet(component: PageComponentOption): string | null {
  const parts = component.label.split(" — ");
  const candidate =
    parts.length > 1
      ? parts.slice(1).join(" — ").trim()
      : component.datasourceName?.trim() || "";

  if (!candidate) {
    return null;
  }

  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  if (norm(candidate) === norm(component.componentName)) {
    return null;
  }

  return candidate;
}

function BlockIcon() {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 9h10" />
      <path d="M7 13h6" />
    </svg>
  );
}

export function MiniPageMap({
  components,
  openNotes,
  onSelectComponent,
}: MiniPageMapProps) {
  const visibleComponents = useMemo(
    () => components.filter((c) => !isLayoutSplitter(c.componentName)),
    [components],
  );

  const rows = useMemo(() => buildCompactPageMapRows(components), [components]);

  if (visibleComponents.length === 0) {
    return null;
  }

  return (
    <section className={styles.pageMapSection} aria-label="Page map">
      <h2 className={styles.sectionHeading}>Page map</h2>
      <div className={styles.mapRows}>
        {rows.map((row, rowIndex) => (
          <div
            key={`map-row-${rowIndex}`}
            className={row.length === 2 ? styles.mapRowPair : styles.mapRowSingle}
          >
            {row.map((component) => {
              const matchingNotes = openNotes.filter((note) =>
                matchesComponentInstanceId(
                  note.componentInstanceId,
                  component.normalizedId,
                ),
              );
              const highestType = getHighestNoteType(matchingNotes);
              const displayName = getDisplayComponentName(
                component,
                visibleComponents,
              );
              const snippet = getSnippet(component);

              const blockClasses = [
                styles.mapBlock,
                getBlockToneClass(highestType),
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <button
                  key={component.normalizedId}
                  type="button"
                  className={blockClasses}
                  onClick={() => onSelectComponent(component.normalizedId)}
                  title={snippet ? `${displayName} — ${snippet}` : displayName}
                >
                  <div className={styles.mapBlockTop}>
                    <span className={styles.mapBlockTitle}>
                      <span className={styles.mapBlockIcon}>
                        {highestType ? (
                          <NoteTypeIcon type={highestType} width={12} height={12} />
                        ) : (
                          <BlockIcon />
                        )}
                      </span>
                      <span className={styles.mapBlockName}>{displayName}</span>
                    </span>
                    {matchingNotes.length > 0 ? (
                      <span className={styles.mapBlockCount}>
                        {matchingNotes.length}
                      </span>
                    ) : null}
                  </div>
                  {snippet ? (
                    <span className={styles.mapBlockSnippet}>{snippet}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

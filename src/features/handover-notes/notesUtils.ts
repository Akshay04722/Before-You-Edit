import { extractPlainText, hasEmbeddedImage } from "./sanitizeHtml";
import {
  MAX_NOTE_TEXT_LENGTH,
  MAX_REPLY_TEXT_LENGTH,
  type BlueprintNode,
  type BlueprintSection,
  type BlueprintSlot,
  type HandoverNote,
  type NoteHistoryAction,
  type NoteHistoryEntry,
  type NoteReply,
  type NoteStatus,
  type NoteTemplatePreset,
  type NoteType,
  type PageComponentOption,
  type ParseNotesResult,
  type PlaceholderComponentGroup,
} from "./types";

const NOTE_TYPES: ReadonlyArray<NoteType> = ["Info", "Warning", "Don't change"];
const NOTE_STATUSES: ReadonlyArray<NoteStatus> = ["open", "resolved"];
const NOTE_HISTORY_ACTIONS: ReadonlyArray<NoteHistoryAction> = [
  "created",
  "edited",
  "resolved",
  "reopened",
  "pinned",
  "unpinned",
  "replied",
  "snoozed",
];

export const NOTE_TEMPLATE_PRESETS: ReadonlyArray<NoteTemplatePreset> = [
  {
    id: "seo-locked",
    label: "SEO locked",
    type: "Don't change",
    text: "SEO approved — do not change the heading or meta copy.",
  },
  {
    id: "legal-review",
    label: "Legal review",
    type: "Warning",
    text: "Legal review is pending. Confirm before publishing changes.",
  },
  {
    id: "campaign-ends",
    label: "Campaign ending",
    type: "Warning",
    text: "Campaign ends soon — remember to revert this section after expiry.",
  },
  {
    id: "a11y-note",
    label: "Accessibility",
    type: "Info",
    text: "Accessibility checked. Keep heading hierarchy and alt text intact.",
  },
];

export function isSafeHttpUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function getQuickExpiryDate(
  daysFromNow: number,
  referenceDate: Date = new Date(),
): string {
  const target = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + daysFromNow,
  );
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, "0");
  const day = String(target.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function matchesSearchQuery(
  note: HandoverNote,
  query: string,
  componentName?: string,
): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return true;
  }
  const haystack = [
    extractPlainText(note.text),
    note.author,
    note.owner ?? "",
    note.type,
    componentName ?? "",
    ...(note.replies ?? []).map((reply) => `${reply.text} ${reply.author}`),
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(trimmed);
}
const HEADING_FIELD_NAMES: ReadonlyArray<string> = [
  "heading",
  "title",
  "headline",
  "header",
];

export interface RawPageComponent {
  id: string;
  componentName: string;
  dataSource?: string | null;
  placeholder?: string | null;
  parameters?: {
    GridParameters?: string | null;
    DynamicPlaceholderId?: string | null;
    FieldNames?: string | null;
  } | null;
  componentDetails?: {
    itemId?: string | null;
    name?: string | null;
    displayName?: string | null;
    path?: string | null;
    fields?: {
      nodes?: ReadonlyArray<{
        name?: string | null;
        value?: string | null;
      }> | null;
    } | null;
  } | null;
}

export function normalizeGuid(id: string): string {
  return id.trim().replace(/^[{}]+|[{}]+$/g, "").toLowerCase();
}

export function matchesComponentInstanceId(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (!a || !b) {
    return false;
  }
  const normalizedA = normalizeGuid(a);
  const normalizedB = normalizeGuid(b);
  return normalizedA.length > 0 && normalizedA === normalizedB;
}

export function formatPlaceholderName(
  placeholder: string | null | undefined,
): string {
  const raw = placeholder?.trim();
  if (!raw) {
    return "Page";
  }

  const segments = raw.split("/").filter((seg) => seg.trim().length > 0);
  const lastSegment = segments[segments.length - 1] ?? raw;
  const cleaned = lastSegment
    .replace(/^headless[-_]/i, "")
    .replace(/[-_]+/g, " ")
    .trim();

  if (!cleaned) {
    return "Page";
  }

  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function formatComponentDisplayName(componentName: string): string {
  return componentName
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
}

function extractComponentContextLabel(component: RawPageComponent): string | null {
  const fields = component.componentDetails?.fields?.nodes ?? [];
  for (const fieldName of HEADING_FIELD_NAMES) {
    const match = fields.find(
      (field) => field.name?.trim().toLowerCase() === fieldName,
    );
    const value = match?.value?.trim();
    if (value) {
      const stripped = value.replace(/<[^>]*>/g, "").trim();
      if (stripped.length > 0) {
        return stripped.length > 48 ? `${stripped.slice(0, 45)}...` : stripped;
      }
    }
  }

  const displayName = component.componentDetails?.displayName?.trim();
  if (displayName) {
    return displayName;
  }

  const name = component.componentDetails?.name?.trim();
  if (name) {
    return name;
  }

  return null;
}

function extractDatasourceInfo(component: RawPageComponent): {
  datasourceName?: string;
  datasourcePath?: string;
  datasourceId?: string;
} {
  const details = component.componentDetails;
  const datasourceName =
    details?.displayName?.trim() || details?.name?.trim() || undefined;
  const datasourcePath = details?.path?.trim() || undefined;
  const rawSource = component.dataSource?.trim() || undefined;
  const datasourceId =
    details?.itemId?.trim() ||
    (rawSource && !rawSource.startsWith("local:") ? rawSource : undefined);

  return {
    ...(datasourceName ? { datasourceName } : {}),
    ...(datasourcePath ? { datasourcePath } : {}),
    ...(datasourceId ? { datasourceId } : {}),
  };
}

function extractColumnSpan(gridParams: string | null | undefined): number | undefined {
  if (!gridParams) {
    return undefined;
  }
  const match =
    /\bcol-(?:md-|lg-|sm-)?(\d{1,2})\b/i.exec(gridParams) ??
    /\bbasis-(\d+)\/(\d+)\b/i.exec(gridParams);
  if (!match) {
    return undefined;
  }
  if (match[2]) {
    const num = Number(match[1]);
    const den = Number(match[2]);
    if (den > 0 && num > 0) {
      return Math.max(1, Math.min(12, Math.round((num / den) * 12)));
    }
    return undefined;
  }
  const value = Number(match[1]);
  return value >= 1 && value <= 12 ? value : undefined;
}

export function buildBlueprintRows(
  components: ReadonlyArray<PageComponentOption>,
): PageComponentOption[][] {
  const rows: PageComponentOption[][] = [];
  let currentRow: PageComponentOption[] = [];
  let currentSpan = 0;

  for (const component of components) {
    const span = component.columnSpan ?? 12;
    const isColumnSibling =
      span < 12 &&
      currentRow.length > 0 &&
      currentSpan + span <= 12;

    if (isColumnSibling) {
      currentRow.push(component);
      currentSpan += span;
    } else {
      if (currentRow.length > 0) {
        rows.push(currentRow);
      }
      currentRow = [component];
      currentSpan = span;
    }
  }

  if (currentRow.length > 0) {
    rows.push(currentRow);
  }

  return rows;
}

export function buildComponentOptions(
  components: ReadonlyArray<RawPageComponent>,
): PageComponentOption[] {
  const totals = new Map<string, number>();
  for (const component of components) {
    const key = component.componentName.trim().toLowerCase();
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }

  const seen = new Map<string, number>();
  return components.map((component) => {
    const key = component.componentName.trim().toLowerCase();
    const index = (seen.get(key) ?? 0) + 1;
    seen.set(key, index);
    const total = totals.get(key) ?? 1;

    const baseName =
      formatComponentDisplayName(component.componentName) ||
      component.componentName;
    const positionLabel = `${baseName} ${index} of ${total}`;
    const placeholder = formatPlaceholderName(component.placeholder);
    const contextLabel = extractComponentContextLabel(component);
    const label = contextLabel
      ? `${positionLabel} — ${contextLabel}`
      : positionLabel;
    const datasource = extractDatasourceInfo(component);
    const rawPlaceholder = component.placeholder?.trim() || undefined;
    const columnSpan = extractColumnSpan(component.parameters?.GridParameters);
    const dynamicPlaceholderId =
      component.parameters?.DynamicPlaceholderId?.trim() || undefined;
    const renderingVariant =
      component.parameters?.FieldNames?.trim() || undefined;

    return {
      instanceId: component.id,
      normalizedId: normalizeGuid(component.id),
      componentName: component.componentName,
      positionLabel,
      placeholder,
      label,
      ...datasource,
      ...(rawPlaceholder ? { rawPlaceholder } : {}),
      ...(columnSpan !== undefined ? { columnSpan } : {}),
      ...(dynamicPlaceholderId ? { dynamicPlaceholderId } : {}),
      ...(renderingVariant ? { renderingVariant } : {}),
    };
  });
}

export function groupComponentsByPlaceholder(
  components: ReadonlyArray<PageComponentOption>,
): PlaceholderComponentGroup[] {
  const groups = new Map<string, PageComponentOption[]>();
  for (const component of components) {
    const existing = groups.get(component.placeholder);
    if (existing) {
      existing.push(component);
    } else {
      groups.set(component.placeholder, [component]);
    }
  }
  return Array.from(groups.entries()).map(([placeholder, items]) => ({
    placeholder,
    components: items,
  }));
}

interface ParsedDynamicSlot {
  slotType: "row" | "column" | "nested";
  index: number;
  parentDynamicId: string;
  key: string;
  label: string;
}

function parseDynamicSlot(
  rawPlaceholder: string | undefined,
): ParsedDynamicSlot | null {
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

  const colMatch = /^column-(\d+)-(.+)$/i.exec(last);
  if (colMatch) {
    return {
      slotType: "column",
      index: Number(colMatch[1]),
      parentDynamicId: colMatch[2],
      key: last.toLowerCase(),
      label: `Column ${colMatch[1]}`,
    };
  }

  const rowMatch = /^row-(\d+)-(.+)$/i.exec(last);
  if (rowMatch) {
    return {
      slotType: "row",
      index: Number(rowMatch[1]),
      parentDynamicId: rowMatch[2],
      key: last.toLowerCase(),
      label: `Row ${rowMatch[1]}`,
    };
  }

  const containerMatch = /^container-(.+)$/i.exec(last);
  if (containerMatch) {
    return {
      slotType: "nested",
      index: 1,
      parentDynamicId: containerMatch[1],
      key: last.toLowerCase(),
      label: "Container",
    };
  }

  return null;
}

function isSplitterOrContainer(componentName: string): boolean {
  const lower = componentName.toLowerCase();
  return (
    lower.includes("splitter") ||
    lower.includes("container") ||
    lower.includes("column") ||
    lower.includes("row")
  );
}

export function buildBlueprintTree(
  components: ReadonlyArray<PageComponentOption>,
): BlueprintSection[] {
  // Map dynamic placeholder ID -> parent component normalizedId
  const ownerByDynamicId = new Map<string, string>();
  const componentById = new Map<string, PageComponentOption>();

  for (const component of components) {
    componentById.set(component.normalizedId, component);
    if (component.dynamicPlaceholderId) {
      ownerByDynamicId.set(
        component.dynamicPlaceholderId,
        component.normalizedId,
      );
    }
  }

  // Fallback: if a component has no explicit DynamicPlaceholderId, infer ownership
  // from the nearest preceding splitter/container component for dynamic slots.
  const childrenByOwner = new Map<
    string,
    Map<string, { slot: ParsedDynamicSlot; items: PageComponentOption[] }>
  >();
  const attachedIds = new Set<string>();

  for (let i = 0; i < components.length; i += 1) {
    const component = components[i];
    const parsed = parseDynamicSlot(component.rawPlaceholder);
    if (!parsed) {
      continue;
    }

    let ownerId = ownerByDynamicId.get(parsed.parentDynamicId);

    // If not explicitly mapped, look backward for a matching splitter/container
    if (!ownerId) {
      for (let j = i - 1; j >= 0; j -= 1) {
        const candidate = components[j];
        if (!isSplitterOrContainer(candidate.componentName)) {
          continue;
        }
        const candLower = candidate.componentName.toLowerCase();
        if (parsed.slotType === "column" && candLower.includes("column")) {
          ownerId = candidate.normalizedId;
          ownerByDynamicId.set(parsed.parentDynamicId, ownerId);
          break;
        }
        if (parsed.slotType === "row" && candLower.includes("row")) {
          ownerId = candidate.normalizedId;
          ownerByDynamicId.set(parsed.parentDynamicId, ownerId);
          break;
        }
        if (parsed.slotType === "nested" && candLower.includes("container")) {
          ownerId = candidate.normalizedId;
          ownerByDynamicId.set(parsed.parentDynamicId, ownerId);
          break;
        }
      }
    }

    if (!ownerId || ownerId === component.normalizedId) {
      continue;
    }

    attachedIds.add(component.normalizedId);
    let slotMap = childrenByOwner.get(ownerId);
    if (!slotMap) {
      slotMap = new Map();
      childrenByOwner.set(ownerId, slotMap);
    }
    const existingSlot = slotMap.get(parsed.key);
    if (existingSlot) {
      existingSlot.items.push(component);
    } else {
      slotMap.set(parsed.key, { slot: parsed, items: [component] });
    }
  }

  const buildNode = (
    component: PageComponentOption,
    visited: Set<string>,
  ): BlueprintNode => {
    if (visited.has(component.normalizedId)) {
      return { component, slots: [] };
    }
    visited.add(component.normalizedId);

    const slotMap = childrenByOwner.get(component.normalizedId);
    const slots: BlueprintSlot[] = slotMap
      ? Array.from(slotMap.values())
          .sort((a, b) => a.slot.index - b.slot.index)
          .map(({ slot, items }) => ({
            key: slot.key,
            label: slot.label,
            kind: slot.slotType,
            order: slot.index,
            nodes: items.map((item) => buildNode(item, visited)),
          }))
      : [];

    return { component, slots };
  };

  const sectionMap = new Map<string, BlueprintNode[]>();
  const visited = new Set<string>();

  for (const component of components) {
    if (attachedIds.has(component.normalizedId)) {
      continue;
    }
    const node = buildNode(component, visited);
    const existing = sectionMap.get(component.placeholder);
    if (existing) {
      existing.push(node);
    } else {
      sectionMap.set(component.placeholder, [node]);
    }
  }

  return Array.from(sectionMap.entries()).map(([placeholder, nodes]) => ({
    placeholder,
    nodes,
  }));
}

export function findComponentLabel(
  componentInstanceId: string | undefined,
  components: ReadonlyArray<PageComponentOption>,
):
  | { kind: "whole-page" }
  | { kind: "found"; label: string; component: PageComponentOption }
  | { kind: "missing" } {
  if (!componentInstanceId || componentInstanceId.trim().length === 0) {
    return { kind: "whole-page" };
  }

  const match = components.find((option) =>
    matchesComponentInstanceId(option.instanceId, componentInstanceId),
  );
  if (match) {
    return { kind: "found", label: match.label, component: match };
  }

  return { kind: "missing" };
}

export function isNoteType(value: unknown): value is NoteType {
  return typeof value === "string" && NOTE_TYPES.includes(value as NoteType);
}

export function isNoteStatus(value: unknown): value is NoteStatus {
  return (
    typeof value === "string" && NOTE_STATUSES.includes(value as NoteStatus)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidReply(value: unknown): value is NoteReply {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.text === "string" &&
    value.text.trim().length > 0 &&
    value.text.length <= MAX_REPLY_TEXT_LENGTH &&
    typeof value.author === "string" &&
    typeof value.createdAt === "string"
  );
}

function isValidHistoryEntry(value: unknown): value is NoteHistoryEntry {
  if (!isRecord(value)) {
    return false;
  }
  if (
    typeof value.action !== "string" ||
    !NOTE_HISTORY_ACTIONS.includes(value.action as NoteHistoryAction) ||
    typeof value.author !== "string" ||
    typeof value.at !== "string"
  ) {
    return false;
  }
  if (value.detail !== undefined && typeof value.detail !== "string") {
    return false;
  }
  return true;
}

function isValidNote(value: unknown): value is HandoverNote {
  if (!isRecord(value)) {
    return false;
  }

  const {
    id,
    type,
    text,
    author,
    createdAt,
    updatedAt,
    expiresOn,
    status,
    componentInstanceId,
    personalizationVariantId,
    language,
    owner,
    pinned,
    imageUrl,
    replies,
    history,
  } = value;

  const plainText = typeof text === "string" ? extractPlainText(text) : "";
  const hasContent =
    typeof text === "string" &&
    (plainText.length > 0 || hasEmbeddedImage(text));

  if (
    typeof id !== "string" ||
    id.trim().length === 0 ||
    !isNoteType(type) ||
    typeof text !== "string" ||
    !hasContent ||
    plainText.length > MAX_NOTE_TEXT_LENGTH ||
    typeof author !== "string" ||
    typeof createdAt !== "string" ||
    typeof updatedAt !== "string" ||
    !isNoteStatus(status)
  ) {
    return false;
  }

  if (expiresOn !== undefined && typeof expiresOn !== "string") {
    return false;
  }

  if (
    componentInstanceId !== undefined &&
    typeof componentInstanceId !== "string"
  ) {
    return false;
  }

  if (
    personalizationVariantId !== undefined &&
    typeof personalizationVariantId !== "string"
  ) {
    return false;
  }

  if (language !== undefined && typeof language !== "string") {
    return false;
  }

  if (owner !== undefined && typeof owner !== "string") {
    return false;
  }

  if (pinned !== undefined && typeof pinned !== "boolean") {
    return false;
  }

  if (imageUrl !== undefined && typeof imageUrl !== "string") {
    return false;
  }

  if (replies !== undefined) {
    if (!Array.isArray(replies) || !replies.every(isValidReply)) {
      return false;
    }
  }

  if (history !== undefined) {
    if (!Array.isArray(history) || !history.every(isValidHistoryEntry)) {
      return false;
    }
  }

  return true;
}

export function parseHandoverNotes(
  rawValue: string | null | undefined,
): ParseNotesResult {
  if (rawValue === null || rawValue === undefined || rawValue.trim() === "") {
    return { status: "empty", notes: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawValue);
  } catch {
    return {
      status: "invalid",
      error:
        "The Handover Notes field contains invalid JSON. Existing content was not modified.",
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      status: "invalid",
      error:
        "The Handover Notes field must contain a JSON array of notes. Existing content was not modified.",
    };
  }

  const notes: HandoverNote[] = [];
  for (let index = 0; index < parsed.length; index += 1) {
    const entry = parsed[index];
    if (!isValidNote(entry)) {
      return {
        status: "invalid",
        error: `Note at position ${index + 1} has an invalid format. Existing content was not modified.`,
      };
    }
    const normalizedComponentId =
      entry.componentInstanceId && entry.componentInstanceId.trim().length > 0
        ? normalizeGuid(entry.componentInstanceId)
        : undefined;
    const normalizedPersonalizationId =
      entry.personalizationVariantId &&
      entry.personalizationVariantId.trim().length > 0
        ? entry.personalizationVariantId.trim()
        : undefined;
    const normalizedLanguage =
      entry.language && entry.language.trim().length > 0
        ? entry.language.trim()
        : undefined;
    const normalizedOwner =
      entry.owner && entry.owner.trim().length > 0
        ? entry.owner.trim()
        : undefined;
    const normalizedImageUrl =
      entry.imageUrl && isSafeHttpUrl(entry.imageUrl)
        ? entry.imageUrl.trim()
        : undefined;

    notes.push({
      id: entry.id,
      type: entry.type,
      text: entry.text,
      author: entry.author,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      ...(entry.expiresOn !== undefined ? { expiresOn: entry.expiresOn } : {}),
      ...(normalizedComponentId !== undefined
        ? { componentInstanceId: normalizedComponentId }
        : {}),
      ...(normalizedPersonalizationId !== undefined
        ? { personalizationVariantId: normalizedPersonalizationId }
        : {}),
      ...(normalizedLanguage !== undefined
        ? { language: normalizedLanguage }
        : {}),
      ...(normalizedOwner !== undefined ? { owner: normalizedOwner } : {}),
      ...(entry.pinned === true ? { pinned: true } : {}),
      ...(normalizedImageUrl !== undefined
        ? { imageUrl: normalizedImageUrl }
        : {}),
      ...(entry.replies && entry.replies.length > 0
        ? { replies: entry.replies }
        : {}),
      ...(entry.history && entry.history.length > 0
        ? { history: entry.history }
        : {}),
      status: entry.status,
    });
  }

  return notes.length === 0
    ? { status: "empty", notes: [] }
    : { status: "ok", notes };
}

export function formatNoteDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const NOTE_TYPE_PRIORITY: Record<NoteType, number> = {
  "Don't change": 0,
  Warning: 1,
  Info: 2,
};

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isNoteExpired(
  note: Pick<HandoverNote, "expiresOn">,
  referenceDate: Date = new Date(),
): boolean {
  const expiresOn = note.expiresOn?.trim();
  if (!expiresOn) {
    return false;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) {
    return expiresOn < toLocalDateKey(referenceDate);
  }

  const expiryTime = Date.parse(expiresOn);
  if (Number.isNaN(expiryTime)) {
    return false;
  }

  return expiryTime < referenceDate.getTime();
}

export function sortHandoverNotes(
  notes: ReadonlyArray<HandoverNote>,
): HandoverNote[] {
  return [...notes].sort((a, b) => {
    const statusDiff =
      (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1);
    if (statusDiff !== 0) {
      return statusDiff;
    }

    // Pinned open notes always appear at the top.
    if (a.status === "open") {
      const pinDiff = (a.pinned === true ? 0 : 1) - (b.pinned === true ? 0 : 1);
      if (pinDiff !== 0) {
        return pinDiff;
      }
    }

    const typeDiff = NOTE_TYPE_PRIORITY[a.type] - NOTE_TYPE_PRIORITY[b.type];
    if (typeDiff !== 0) {
      return typeDiff;
    }

    const timeA = Date.parse(a.updatedAt);
    const timeB = Date.parse(b.updatedAt);
    const safeA = Number.isNaN(timeA) ? 0 : timeA;
    const safeB = Number.isNaN(timeB) ? 0 : timeB;
    return safeB - safeA;
  });
}

export function filterVisibleNotes(
  notes: ReadonlyArray<HandoverNote>,
  showResolved: boolean,
): HandoverNote[] {
  return showResolved
    ? [...notes]
    : notes.filter((note) => note.status === "open");
}

export function filterNotesByLanguage(
  notes: ReadonlyArray<HandoverNote>,
  language: string | undefined,
): HandoverNote[] {
  if (!language || language.trim().length === 0) {
    return [...notes];
  }
  const target = language.trim().toLowerCase();
  return notes.filter(
    (note) =>
      !note.language ||
      note.language.trim().length === 0 ||
      note.language.trim().toLowerCase() === target,
  );
}

export const HANDOVER_NOTES_FIELD_NAME = "Handover Notes";
export const MAX_NOTE_TEXT_LENGTH = 500;
export const MAX_REPLY_TEXT_LENGTH = 300;
export const STORAGE_ROOT_PATH = "/sitecore/system/Modules/BeforeYouEdit";
export const STORAGE_PAGES_PATH = `${STORAGE_ROOT_PATH}/Pages`;
export const STORAGE_TEMPLATE_NAME = "Handover Notes Store";
export const STORAGE_TEMPLATE_PATH = `${STORAGE_ROOT_PATH}/${STORAGE_TEMPLATE_NAME}`;

export type NoteType = "Info" | "Warning" | "Don't change";
export type NoteStatus = "open" | "resolved";

export type NoteHistoryAction =
  | "created"
  | "edited"
  | "resolved"
  | "reopened"
  | "pinned"
  | "unpinned"
  | "replied"
  | "snoozed";

export interface NoteReply {
  id: string;
  text: string;
  author: string;
  createdAt: string;
}

export interface NoteHistoryEntry {
  action: NoteHistoryAction;
  author: string;
  at: string;
  detail?: string;
}

export interface NoteTemplatePreset {
  id: string;
  label: string;
  type: NoteType;
  text: string;
}

export interface HandoverNote {
  id: string;
  type: NoteType;
  text: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  expiresOn?: string;
  status: NoteStatus;
  componentInstanceId?: string;
  personalizationVariantId?: string;
  language?: string;
  owner?: string;
  pinned?: boolean;
  imageUrl?: string;
  replies?: NoteReply[];
  history?: NoteHistoryEntry[];
}

export interface AudienceOption {
  id: string;
  name: string;
  audienceName: string;
}

export interface PageComponentOption {
  instanceId: string;
  normalizedId: string;
  componentName: string;
  positionLabel: string;
  placeholder: string;
  label: string;
  datasourceName?: string;
  datasourcePath?: string;
  datasourceId?: string;
  rawPlaceholder?: string;
  columnSpan?: number;
  dynamicPlaceholderId?: string;
  renderingVariant?: string;
}

export interface BlueprintSlot {
  key: string;
  label: string;
  kind: "row" | "column" | "nested";
  order: number;
  nodes: BlueprintNode[];
}

export interface BlueprintNode {
  component: PageComponentOption;
  slots: BlueprintSlot[];
}

export interface BlueprintSection {
  placeholder: string;
  nodes: BlueprintNode[];
}

export interface PlaceholderComponentGroup {
  placeholder: string;
  components: PageComponentOption[];
}

export interface PageTarget {
  itemId: string;
  language: string;
  version?: number;
}

export type ParseNotesResult =
  | { status: "empty"; notes: HandoverNote[] }
  | { status: "ok"; notes: HandoverNote[] }
  | { status: "invalid"; error: string };

export type ReadNotesResult =
  | { status: "ok"; notes: HandoverNote[]; resolvedVersion?: number }
  | { status: "empty"; notes: HandoverNote[]; resolvedVersion?: number }
  | { status: "needs-setup" }
  | { status: "missing-field"; resolvedVersion?: number }
  | {
      status: "invalid-json";
      error: string;
      rawValue: string;
      resolvedVersion?: number;
    };

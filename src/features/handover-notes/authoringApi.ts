import type {
  ApplicationContext,
  ClientSDK,
} from "@sitecore-marketplace-sdk/client";
import {
  buildComponentOptions,
  normalizeGuid,
  parseHandoverNotes,
  type RawPageComponent,
} from "./notesUtils";
import {
  HANDOVER_NOTES_FIELD_NAME,
  STORAGE_PAGES_PATH,
  STORAGE_ROOT_PATH,
  STORAGE_TEMPLATE_NAME,
  STORAGE_TEMPLATE_PATH,
  type AudienceOption,
  type HandoverNote,
  type PageComponentOption,
  type PageTarget,
  type ReadNotesResult,
} from "./types";

// Standard Sitecore built-in template IDs
const FOLDER_TEMPLATE_ID = "{A87A00B1-E6DB-45AB-8B54-636FEC3B5523}";
const TEMPLATE_TEMPLATE_ID = "{AB86861A-6030-46C5-B394-E8F99E8B87DB}";
const TEMPLATE_SECTION_TEMPLATE_ID = "{E269FBB5-3750-427A-9149-7AA950B49301}";
const TEMPLATE_FIELD_TEMPLATE_ID = "{455A3E98-A627-4B40-8035-E683A0331AC7}";
const MODULES_ROOT_PATH = "/sitecore/system/Modules";
const STORAGE_SECTION_NAME = "Data";
const STORAGE_LANGUAGE = "en";

const GET_ITEM_BY_PATH_QUERY = `
  query GetItemByPath($path: String!, $language: String!) {
    item(where: { path: $path, language: $language }) {
      itemId
      name
    }
  }
`;

const GET_STORAGE_NOTES_QUERY = `
  query GetStorageNotes($path: String!, $language: String!, $fieldName: String!) {
    item(where: { path: $path, language: $language }) {
      itemId
      field(name: $fieldName) {
        name
        value
      }
    }
  }
`;

const CREATE_ITEM_MUTATION = `
  mutation CreateStorageItem(
    $name: String!
    $templateId: ID!
    $parent: ID!
    $language: String!
    $fields: [FieldValueInput!]
  ) {
    createItem(
      input: {
        name: $name
        templateId: $templateId
        parent: $parent
        language: $language
        fields: $fields
      }
    ) {
      item {
        itemId
        name
      }
    }
  }
`;

const UPDATE_HANDOVER_NOTES_MUTATION = `
  mutation UpdateHandoverNotes($itemId: ID!, $language: String!, $fields: [FieldValueInput!]!) {
    updateItem(
      input: {
        itemId: $itemId
        language: $language
        fields: $fields
      }
    ) {
      item {
        itemId
      }
    }
  }
`;

interface GraphqlError {
  message?: string;
}

interface GraphqlResponseEnvelope {
  data?: Record<string, unknown>;
  errors?: GraphqlError[];
}

interface StorageItemRef {
  itemId: string;
  name?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getPreviewContextId(
  appContext: ApplicationContext | null,
): string | null {
  const previewId = appContext?.resourceAccess?.[0]?.context?.preview;
  if (typeof previewId === "string" && previewId.trim().length > 0) {
    return previewId;
  }
  return null;
}

function extractGraphqlEnvelope(response: unknown): GraphqlResponseEnvelope {
  if (!isRecord(response)) {
    return {};
  }
  const inner = response.data;
  if (isRecord(inner)) {
    return {
      data: isRecord(inner.data) ? inner.data : undefined,
      errors: Array.isArray(inner.errors)
        ? (inner.errors as GraphqlError[])
        : undefined,
    };
  }
  return {};
}

function getFirstErrorMessage(
  errors: GraphqlError[] | undefined,
): string | null {
  const message = errors?.[0]?.message;
  return typeof message === "string" && message.trim().length > 0
    ? message
    : null;
}

function getPageStoragePath(pageItemId: string): string {
  return `${STORAGE_PAGES_PATH}/${normalizeGuid(pageItemId)}`;
}

async function queryItemByPath(
  client: ClientSDK,
  sitecoreContextId: string,
  path: string,
): Promise<StorageItemRef | null> {
  const response = await client.mutate("xmc.authoring.graphql", {
    params: {
      query: { sitecoreContextId },
      body: {
        query: GET_ITEM_BY_PATH_QUERY,
        variables: { path, language: STORAGE_LANGUAGE },
      },
    },
  });

  const envelope = extractGraphqlEnvelope(response);
  const errorMessage = getFirstErrorMessage(envelope.errors);
  if (errorMessage) {
    throw new Error(errorMessage);
  }

  const item = envelope.data?.item;
  if (!isRecord(item) || typeof item.itemId !== "string") {
    return null;
  }

  return {
    itemId: item.itemId,
    name: typeof item.name === "string" ? item.name : undefined,
  };
}

async function createItem(
  client: ClientSDK,
  sitecoreContextId: string,
  input: {
    name: string;
    templateId: string;
    parent: string;
    fields?: Array<{ name: string; value: string }>;
  },
): Promise<StorageItemRef> {
  const response = await client.mutate("xmc.authoring.graphql", {
    params: {
      query: { sitecoreContextId },
      body: {
        query: CREATE_ITEM_MUTATION,
        variables: {
          name: input.name,
          templateId: input.templateId,
          parent: input.parent,
          language: STORAGE_LANGUAGE,
          ...(input.fields ? { fields: input.fields } : {}),
        },
      },
    },
  });

  const envelope = extractGraphqlEnvelope(response);
  const errorMessage = getFirstErrorMessage(envelope.errors);
  if (errorMessage) {
    throw new Error(errorMessage);
  }

  const created = envelope.data?.createItem;
  if (!isRecord(created) || !isRecord(created.item)) {
    throw new Error(`Sitecore could not create "${input.name}".`);
  }

  const itemId = created.item.itemId;
  if (typeof itemId !== "string") {
    throw new Error(`Sitecore did not return an ID for "${input.name}".`);
  }

  return {
    itemId,
    name: typeof created.item.name === "string" ? created.item.name : undefined,
  };
}

/**
 * One-time setup creating the app-owned storage folder and template under
 * /sitecore/system/Modules/BeforeYouEdit with a single Shared field so all
 * languages and versions share one item per page (without modifying any
 * customer page template or Standard Template).
 */
export async function setupStorageInfrastructure(
  client: ClientSDK,
  sitecoreContextId: string,
): Promise<{ pagesFolderId: string; templateId: string }> {
  const modulesFolder = await queryItemByPath(
    client,
    sitecoreContextId,
    MODULES_ROOT_PATH,
  );
  if (!modulesFolder) {
    throw new Error(
      `Could not find ${MODULES_ROOT_PATH}. Check your Sitecore permissions.`,
    );
  }

  let rootFolder = await queryItemByPath(
    client,
    sitecoreContextId,
    STORAGE_ROOT_PATH,
  );
  if (!rootFolder) {
    rootFolder = await createItem(client, sitecoreContextId, {
      name: "BeforeYouEdit",
      templateId: FOLDER_TEMPLATE_ID,
      parent: modulesFolder.itemId,
    });
  }

  let storeTemplate = await queryItemByPath(
    client,
    sitecoreContextId,
    STORAGE_TEMPLATE_PATH,
  );
  if (!storeTemplate) {
    storeTemplate = await createItem(client, sitecoreContextId, {
      name: STORAGE_TEMPLATE_NAME,
      templateId: TEMPLATE_TEMPLATE_ID,
      parent: rootFolder.itemId,
    });
  }

  const sectionPath = `${STORAGE_TEMPLATE_PATH}/${STORAGE_SECTION_NAME}`;
  let dataSection = await queryItemByPath(
    client,
    sitecoreContextId,
    sectionPath,
  );
  if (!dataSection) {
    dataSection = await createItem(client, sitecoreContextId, {
      name: STORAGE_SECTION_NAME,
      templateId: TEMPLATE_SECTION_TEMPLATE_ID,
      parent: storeTemplate.itemId,
    });
  }

  const fieldPath = `${sectionPath}/${HANDOVER_NOTES_FIELD_NAME}`;
  const existingField = await queryItemByPath(
    client,
    sitecoreContextId,
    fieldPath,
  );
  if (!existingField) {
    await createItem(client, sitecoreContextId, {
      name: HANDOVER_NOTES_FIELD_NAME,
      templateId: TEMPLATE_FIELD_TEMPLATE_ID,
      parent: dataSection.itemId,
      fields: [
        { name: "Type", value: "Multi-Line Text" },
        { name: "Shared", value: "1" },
      ],
    });
  }

  let pagesFolder = await queryItemByPath(
    client,
    sitecoreContextId,
    STORAGE_PAGES_PATH,
  );
  if (!pagesFolder) {
    pagesFolder = await createItem(client, sitecoreContextId, {
      name: "Pages",
      templateId: FOLDER_TEMPLATE_ID,
      parent: rootFolder.itemId,
    });
  }

  return {
    pagesFolderId: pagesFolder.itemId,
    templateId: storeTemplate.itemId,
  };
}

export async function readHandoverNotes(
  client: ClientSDK,
  sitecoreContextId: string,
  target: PageTarget,
): Promise<ReadNotesResult> {
  const [pagesFolder, storeTemplate] = await Promise.all([
    queryItemByPath(client, sitecoreContextId, STORAGE_PAGES_PATH),
    queryItemByPath(client, sitecoreContextId, STORAGE_TEMPLATE_PATH),
  ]);

  if (!pagesFolder || !storeTemplate) {
    return { status: "needs-setup" };
  }

  const pageStoragePath = getPageStoragePath(target.itemId);
  const response = await client.mutate("xmc.authoring.graphql", {
    params: {
      query: { sitecoreContextId },
      body: {
        query: GET_STORAGE_NOTES_QUERY,
        variables: {
          path: pageStoragePath,
          language: STORAGE_LANGUAGE,
          fieldName: HANDOVER_NOTES_FIELD_NAME,
        },
      },
    },
  });

  const envelope = extractGraphqlEnvelope(response);
  const errorMessage = getFirstErrorMessage(envelope.errors);
  if (errorMessage) {
    throw new Error(errorMessage);
  }

  const item = envelope.data?.item;
  if (!isRecord(item)) {
    // Storage is ready, just no notes created for this page yet.
    return { status: "empty", notes: [] };
  }

  const field = item.field;
  if (field === null || field === undefined || !isRecord(field)) {
    return { status: "missing-field" };
  }

  const rawValue = typeof field.value === "string" ? field.value : "";
  const parsed = parseHandoverNotes(rawValue);

  if (parsed.status === "invalid") {
    return {
      status: "invalid-json",
      error: parsed.error,
      rawValue,
    };
  }

  if (parsed.status === "empty") {
    return { status: "empty", notes: [] };
  }

  return { status: "ok", notes: parsed.notes };
}

export type SaveNotesResult =
  | { status: "ok"; notes: HandoverNote[] }
  | { status: "needs-setup" }
  | { status: "missing-field" }
  | { status: "invalid-json"; error: string };

export async function updateHandoverNotesSafely(
  client: ClientSDK,
  sitecoreContextId: string,
  target: PageTarget,
  updater: (currentNotes: HandoverNote[]) => HandoverNote[],
): Promise<SaveNotesResult> {
  // Re-read the field right before saving so another editor's notes are not overwritten.
  const latest = await readHandoverNotes(client, sitecoreContextId, target);

  if (latest.status === "needs-setup") {
    return { status: "needs-setup" };
  }

  if (latest.status === "missing-field") {
    return { status: "missing-field" };
  }

  if (latest.status === "invalid-json") {
    return { status: "invalid-json", error: latest.error };
  }

  const nextNotes = updater(latest.notes);
  const serialized = JSON.stringify(nextNotes);
  const pageStoragePath = getPageStoragePath(target.itemId);

  let storageItem = await queryItemByPath(
    client,
    sitecoreContextId,
    pageStoragePath,
  );

  if (!storageItem) {
    const [pagesFolder, storeTemplate] = await Promise.all([
      queryItemByPath(client, sitecoreContextId, STORAGE_PAGES_PATH),
      queryItemByPath(client, sitecoreContextId, STORAGE_TEMPLATE_PATH),
    ]);
    if (!pagesFolder || !storeTemplate) {
      return { status: "needs-setup" };
    }

    storageItem = await createItem(client, sitecoreContextId, {
      name: normalizeGuid(target.itemId),
      templateId: storeTemplate.itemId,
      parent: pagesFolder.itemId,
      fields: [{ name: HANDOVER_NOTES_FIELD_NAME, value: serialized }],
    });

    return { status: "ok", notes: nextNotes };
  }

  const response = await client.mutate("xmc.authoring.graphql", {
    params: {
      query: { sitecoreContextId },
      body: {
        query: UPDATE_HANDOVER_NOTES_MUTATION,
        variables: {
          itemId: storageItem.itemId,
          language: STORAGE_LANGUAGE,
          fields: [{ name: HANDOVER_NOTES_FIELD_NAME, value: serialized }],
        },
      },
    },
  });

  const envelope = extractGraphqlEnvelope(response);
  const errorMessage = getFirstErrorMessage(envelope.errors);
  if (errorMessage) {
    throw new Error(errorMessage);
  }

  const updatedItem = envelope.data?.updateItem;
  if (!isRecord(updatedItem) || !isRecord(updatedItem.item)) {
    throw new Error(
      "Sitecore did not confirm that the handover notes were saved.",
    );
  }

  return { status: "ok", notes: nextNotes };
}

export async function getComponentsOnPage(
  client: ClientSDK,
  sitecoreContextId: string,
  target: PageTarget,
): Promise<PageComponentOption[]> {
  const response = await client.query("xmc.agent.pagesGetComponentsOnPage", {
    params: {
      path: { pageId: target.itemId },
      query: {
        sitecoreContextId,
        language: target.language,
        ...(typeof target.version === "number"
          ? { version: target.version }
          : {}),
      },
    },
  });

  const payload = response.data?.data;
  const rawComponents = payload?.components;
  if (!Array.isArray(rawComponents)) {
    return [];
  }

  return buildComponentOptions(rawComponents as RawPageComponent[]);
}

export async function getPersonalizationAudiences(
  client: ClientSDK,
  sitecoreContextId: string,
  target: PageTarget,
): Promise<AudienceOption[]> {
  const response = await client.query(
    "xmc.agent.personalizationGetPersonalizationVersionsByPage",
    {
      params: {
        path: { pageId: target.itemId },
        query: {
          sitecoreContextId,
          language: target.language,
        },
      },
    },
  );

  const items = response.data?.data;
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .map((entry) => {
      const name = entry.variant_name?.trim() || "";
      const audienceName = entry.audience_name?.trim() || name;
      if (!name) {
        return null;
      }
      return {
        id: name,
        name,
        audienceName,
      };
    })
    .filter((item): item is AudienceOption => item !== null);
}

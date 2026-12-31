import { describe, it, expect } from "vitest";
import {
  buildBlueprintRows,
  buildBlueprintTree,
  buildComponentOptions,
  filterNotesByLanguage,
  filterVisibleNotes,
  findComponentLabel,
  formatPlaceholderName,
  getQuickExpiryDate,
  groupComponentsByPlaceholder,
  isNoteExpired,
  isSafeHttpUrl,
  matchesComponentInstanceId,
  matchesSearchQuery,
  normalizeGuid,
  parseHandoverNotes,
  sortHandoverNotes,
} from "./notesUtils";
import type { HandoverNote } from "./types";

function makeNote(overrides: Partial<HandoverNote> = {}): HandoverNote {
  return {
    id: "note-1",
    type: "Info",
    text: "Sample handover note",
    author: "Alice Editor",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    status: "open",
    ...overrides,
  };
}

describe("parseHandoverNotes", () => {
  it("returns empty for null, undefined, or blank strings", () => {
    expect(parseHandoverNotes(null)).toEqual({ status: "empty", notes: [] });
    expect(parseHandoverNotes(undefined)).toEqual({
      status: "empty",
      notes: [],
    });
    expect(parseHandoverNotes("   ")).toEqual({ status: "empty", notes: [] });
  });

  it("returns empty for an empty JSON array", () => {
    expect(parseHandoverNotes("[]")).toEqual({ status: "empty", notes: [] });
  });

  it("returns invalid for malformed JSON", () => {
    const result = parseHandoverNotes("{not valid json");
    expect(result.status).toBe("invalid");
  });

  it("returns invalid when JSON is not an array", () => {
    const result = parseHandoverNotes(JSON.stringify({ id: "1" }));
    expect(result.status).toBe("invalid");
  });

  it("returns invalid when a note has an unsupported type or status", () => {
    const badType = JSON.stringify([
      makeNote({ type: "Urgent" as HandoverNote["type"] }),
    ]);
    expect(parseHandoverNotes(badType).status).toBe("invalid");

    const badStatus = JSON.stringify([
      makeNote({ status: "archived" as HandoverNote["status"] }),
    ]);
    expect(parseHandoverNotes(badStatus).status).toBe("invalid");
  });

  it("returns invalid when note text exceeds 500 characters", () => {
    const tooLong = JSON.stringify([makeNote({ text: "a".repeat(501) })]);
    expect(parseHandoverNotes(tooLong).status).toBe("invalid");
  });

  it("parses valid notes including optional expiresOn", () => {
    const note = makeNote({
      id: "note-2",
      type: "Don't change",
      expiresOn: "2026-12-31",
    });
    const result = parseHandoverNotes(JSON.stringify([note]));
    expect(result).toEqual({ status: "ok", notes: [note] });
  });
});

describe("sortHandoverNotes", () => {
  it("sorts open Don't change first, then Warning, then Info, then resolved", () => {
    const notes: HandoverNote[] = [
      makeNote({ id: "resolved-danger", type: "Don't change", status: "resolved" }),
      makeNote({ id: "open-info", type: "Info", status: "open" }),
      makeNote({ id: "open-warning", type: "Warning", status: "open" }),
      makeNote({ id: "open-danger", type: "Don't change", status: "open" }),
      makeNote({ id: "resolved-info", type: "Info", status: "resolved" }),
    ];

    const sortedIds = sortHandoverNotes(notes).map((n) => n.id);
    expect(sortedIds).toEqual([
      "open-danger",
      "open-warning",
      "open-info",
      "resolved-danger",
      "resolved-info",
    ]);
  });

  it("orders notes of the same status and type by updatedAt descending", () => {
    const notes: HandoverNote[] = [
      makeNote({ id: "older", updatedAt: "2026-12-01T08:00:00.000Z" }),
      makeNote({ id: "newer", updatedAt: "2026-12-10T12:00:00.000Z" }),
    ];

    const sortedIds = sortHandoverNotes(notes).map((n) => n.id);
    expect(sortedIds).toEqual(["newer", "older"]);
  });

  it("does not mutate the input array", () => {
    const notes: HandoverNote[] = [
      makeNote({ id: "info", type: "Info" }),
      makeNote({ id: "danger", type: "Don't change" }),
    ];
    sortHandoverNotes(notes);
    expect(notes.map((n) => n.id)).toEqual(["info", "danger"]);
  });
});

describe("filterVisibleNotes", () => {
  it("hides resolved notes when showResolved is false", () => {
    const notes: HandoverNote[] = [
      makeNote({ id: "open-1", status: "open" }),
      makeNote({ id: "resolved-1", status: "resolved" }),
    ];

    expect(filterVisibleNotes(notes, false).map((n) => n.id)).toEqual([
      "open-1",
    ]);
    expect(filterVisibleNotes(notes, true).map((n) => n.id)).toEqual([
      "open-1",
      "resolved-1",
    ]);
  });
});

describe("isNoteExpired", () => {
  it("returns false when expiresOn is missing or empty", () => {
    expect(isNoteExpired({ expiresOn: undefined })).toBe(false);
    expect(isNoteExpired({ expiresOn: "" })).toBe(false);
  });

  it("marks date-only expiresOn before today as expired", () => {
    const ref = new Date(2026, 11, 29, 12, 0, 0); // 2026-12-29 local
    expect(isNoteExpired({ expiresOn: "2026-12-28" }, ref)).toBe(true);
    expect(isNoteExpired({ expiresOn: "2026-12-29" }, ref)).toBe(false);
    expect(isNoteExpired({ expiresOn: "2026-12-30" }, ref)).toBe(false);
  });

  it("returns false for invalid date strings", () => {
    expect(isNoteExpired({ expiresOn: "not-a-date" })).toBe(false);
  });

  it("handles full ISO timestamps", () => {
    const ref = new Date("2026-12-29T12:00:00.000Z");
    expect(isNoteExpired({ expiresOn: "2026-12-29T11:59:59.000Z" }, ref)).toBe(
      true,
    );
    expect(isNoteExpired({ expiresOn: "2026-12-29T12:00:01.000Z" }, ref)).toBe(
      false,
    );
  });
});

describe("component instance ID matching and labels", () => {
  it("normalizes GUIDs ignoring case and braces", () => {
    expect(normalizeGuid("{ABCD1234-5678-90EF-1234-567890ABCDEF}")).toBe(
      "abcd1234-5678-90ef-1234-567890abcdef",
    );
    expect(
      matchesComponentInstanceId(
        "{ABCD1234-5678-90EF-1234-567890ABCDEF}",
        "abcd1234-5678-90ef-1234-567890abcdef",
      ),
    ).toBe(true);
    expect(matchesComponentInstanceId(undefined, "abc")).toBe(false);
  });

  it("parses old notes without componentInstanceId and normalizes ones with it", () => {
    const legacy = makeNote({ id: "legacy" });
    const scoped = makeNote({
      id: "scoped",
      componentInstanceId: "{ABCDEF12-3456-7890-ABCD-EF1234567890}",
    });

    const result = parseHandoverNotes(JSON.stringify([legacy, scoped]));
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.notes[0].componentInstanceId).toBeUndefined();
      expect(result.notes[1].componentInstanceId).toBe(
        "abcdef12-3456-7890-abcd-ef1234567890",
      );
    }
  });

  it("builds component labels with position and heading or datasource name", () => {
    const options = buildComponentOptions([
      {
        id: "{11111111-1111-1111-1111-111111111111}",
        componentName: "HeroBanner",
        componentDetails: {
          displayName: "Hero DS 1",
          fields: {
            nodes: [{ name: "Heading", value: "<h1>Summer Launch</h1>" }],
          },
        },
      },
      {
        id: "{22222222-2222-2222-2222-222222222222}",
        componentName: "HeroBanner",
        componentDetails: {
          displayName: "Promo Banner",
          fields: { nodes: [] },
        },
      },
    ]);

    expect(options[0].label).toBe("Hero Banner 1 of 2 — Summer Launch");
    expect(options[1].label).toBe("Hero Banner 2 of 2 — Promo Banner");

    expect(
      findComponentLabel("22222222-2222-2222-2222-222222222222", options),
    ).toMatchObject({
      kind: "found",
      label: "Hero Banner 2 of 2 — Promo Banner",
    });
    expect(findComponentLabel("99999999-9999-9999-9999-999999999999", options))
      .toEqual({ kind: "missing" });
    expect(findComponentLabel(undefined, options)).toEqual({
      kind: "whole-page",
    });
  });

  it("formats placeholder names, maps datasource metadata, and groups by placeholder", () => {
    expect(formatPlaceholderName("headless-main")).toBe("Main");
    expect(formatPlaceholderName("/main/sxa-content/row-1")).toBe("Row 1");
    expect(formatPlaceholderName(null)).toBe("Page");

    const options = buildComponentOptions([
      {
        id: "{aaaa1111-1111-1111-1111-111111111111}",
        componentName: "OurProducts",
        placeholder: "headless-main",
        dataSource: "{dddd1111-1111-1111-1111-111111111111}",
        componentDetails: {
          itemId: "{dddd1111-1111-1111-1111-111111111111}",
          displayName: "Featured Products DS",
          path: "/sitecore/content/Site/Data/Featured Products DS",
        },
      },
      {
        id: "{bbbb2222-2222-2222-2222-222222222222}",
        componentName: "FooterLinks",
        placeholder: "headless-footer",
      },
    ]);

    expect(options[0].placeholder).toBe("Main");
    expect(options[0].datasourceName).toBe("Featured Products DS");
    expect(options[0].datasourcePath).toBe(
      "/sitecore/content/Site/Data/Featured Products DS",
    );
    expect(options[0].datasourceId).toBe(
      "{dddd1111-1111-1111-1111-111111111111}",
    );

    const groups = groupComponentsByPlaceholder(options);
    expect(groups.map((g) => g.placeholder)).toEqual(["Main", "Footer"]);
    expect(groups[0].components).toHaveLength(1);
    expect(groups[1].components).toHaveLength(1);
  });

  it("groups side-by-side components into the same blueprint row from GridParameters", () => {
    const options = buildComponentOptions([
      {
        id: "1",
        componentName: "CardLeft",
        parameters: { GridParameters: "col-6" },
      },
      {
        id: "2",
        componentName: "CardRight",
        parameters: { GridParameters: "col-6" },
      },
      {
        id: "3",
        componentName: "Banner",
        parameters: { GridParameters: "col-12" },
      },
    ]);

    const rows = buildBlueprintRows(options);
    expect(rows).toHaveLength(2);
    expect(rows[0].map((c) => c.componentName)).toEqual([
      "CardLeft",
      "CardRight",
    ]);
    expect(rows[1].map((c) => c.componentName)).toEqual(["Banner"]);
  });

  it("nests Row Splitter -> Column Splitter -> side-by-side Columns inside blueprint tree", () => {
    const options = buildComponentOptions([
      {
        id: "main-1",
        componentName: "OurProducts",
        placeholder: "headless-main",
      },
      {
        id: "row-splitter",
        componentName: "RowSplitter",
        placeholder: "headless-main",
        parameters: { DynamicPlaceholderId: "2" },
      },
      {
        id: "col-splitter",
        componentName: "ColumnSplitter",
        placeholder: "/headless-main/row-1-2",
        parameters: { DynamicPlaceholderId: "3" },
      },
      {
        id: "img-1",
        componentName: "Image",
        placeholder: "/headless-main/row-1-2/column-1-3",
      },
      {
        id: "rt-1",
        componentName: "RichText",
        placeholder: "/headless-main/row-1-2/column-2-3",
      },
    ]);

    const tree = buildBlueprintTree(options);
    expect(tree).toHaveLength(1);
    expect(tree[0].placeholder).toBe("Main");
    expect(tree[0].nodes.map((n) => n.component.componentName)).toEqual([
      "OurProducts",
      "RowSplitter",
    ]);

    const rowSplitterNode = tree[0].nodes[1];
    expect(rowSplitterNode.slots).toHaveLength(1);
    expect(rowSplitterNode.slots[0].kind).toBe("row");

    const colSplitterNode = rowSplitterNode.slots[0].nodes[0];
    expect(colSplitterNode.component.componentName).toBe("ColumnSplitter");
    expect(colSplitterNode.slots).toHaveLength(2);
    expect(colSplitterNode.slots[0].kind).toBe("column");
    expect(colSplitterNode.slots[0].nodes[0].component.componentName).toBe(
      "Image",
    );
    expect(colSplitterNode.slots[1].kind).toBe("column");
    expect(colSplitterNode.slots[1].nodes[0].component.componentName).toBe(
      "RichText",
    );
  });

  it("keeps renderingVariant (Design) separate from personalizationVariantId (Audience)", () => {
    const options = buildComponentOptions([
      {
        id: "hero-1",
        componentName: "HeroBanner",
        parameters: { FieldNames: "SplitImage" },
      },
    ]);
    expect(options[0].renderingVariant).toBe("SplitImage");

    const audienceNote = makeNote({
      id: "aud-1",
      personalizationVariantId: "VIP Customers",
    });
    const parsed = parseHandoverNotes(JSON.stringify([audienceNote]));
    expect(parsed.status).toBe("ok");
    if (parsed.status === "ok") {
      expect(parsed.notes[0].personalizationVariantId).toBe("VIP Customers");
    }

    const invalid = JSON.stringify([
      { ...makeNote({ id: "aud-2" }), personalizationVariantId: 123 },
    ]);
    expect(parseHandoverNotes(invalid).status).toBe("invalid");
  });

  it("parses optional language and filters notes by current language plus all-language notes", () => {
    const enNote = makeNote({ id: "en-1", language: "en" });
    const frNote = makeNote({ id: "fr-1", language: "fr" });
    const allNote = makeNote({ id: "all-1" });

    const parsed = parseHandoverNotes(JSON.stringify([enNote, frNote, allNote]));
    expect(parsed.status).toBe("ok");
    if (parsed.status === "ok") {
      expect(filterNotesByLanguage(parsed.notes, "en").map((n) => n.id)).toEqual([
        "en-1",
        "all-1",
      ]);
      expect(filterNotesByLanguage(parsed.notes, "FR").map((n) => n.id)).toEqual([
        "fr-1",
        "all-1",
      ]);
      expect(filterNotesByLanguage(parsed.notes, undefined)).toHaveLength(3);
    }

    const invalid = JSON.stringify([
      { ...makeNote({ id: "lang-bad" }), language: 42 },
    ]);
    expect(parseHandoverNotes(invalid).status).toBe("invalid");
  });

  it("sorts pinned open notes above unpinned notes of higher type", () => {
    const notes: HandoverNote[] = [
      makeNote({ id: "danger-unpinned", type: "Don't change", status: "open" }),
      makeNote({ id: "info-pinned", type: "Info", status: "open", pinned: true }),
      makeNote({ id: "resolved-pinned", type: "Don't change", status: "resolved", pinned: true }),
    ];

    expect(sortHandoverNotes(notes).map((n) => n.id)).toEqual([
      "info-pinned",
      "danger-unpinned",
      "resolved-pinned",
    ]);
  });

  it("validates safe URLs, quick expiry dates, and search queries including replies", () => {
    expect(isSafeHttpUrl("https://example.com/img.png")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);

    const ref = new Date(2026, 11, 29);
    expect(getQuickExpiryDate(0, ref)).toBe("2026-12-29");
    expect(getQuickExpiryDate(7, ref)).toBe("2027-01-05");

    const note = makeNote({
      id: "search-1",
      text: "Do not modify hero",
      owner: "@legal",
      replies: [
        {
          id: "r1",
          text: "Waiting for Sarah",
          author: "Bob",
          createdAt: "2026-12-29T10:00:00.000Z",
        },
      ],
    });
    expect(matchesSearchQuery(note, "legal")).toBe(true);
    expect(matchesSearchQuery(note, "sarah")).toBe(true);
    expect(matchesSearchQuery(note, "footer")).toBe(false);
  });

  it("parses replies, history, owner, pinned, and strips unsafe image URLs", () => {
    const note = makeNote({
      id: "rich-1",
      owner: "@seo",
      pinned: true,
      imageUrl: "javascript:alert(1)",
      replies: [
        {
          id: "r1",
          text: "Checked!",
          author: "Alice",
          createdAt: "2026-12-29T10:00:00.000Z",
        },
      ],
      history: [
        {
          action: "created",
          author: "Alice",
          at: "2026-12-29T09:00:00.000Z",
        },
      ],
    });

    const parsed = parseHandoverNotes(JSON.stringify([note]));
    expect(parsed.status).toBe("ok");
    if (parsed.status === "ok") {
      expect(parsed.notes[0].owner).toBe("@seo");
      expect(parsed.notes[0].pinned).toBe(true);
      expect(parsed.notes[0].imageUrl).toBeUndefined();
      expect(parsed.notes[0].replies).toHaveLength(1);
      expect(parsed.notes[0].history).toHaveLength(1);
    }
  });
});

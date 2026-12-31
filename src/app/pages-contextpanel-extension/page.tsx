"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import type {
  ApplicationContext,
  PagesContext,
  UserInfo,
} from "@sitecore-marketplace-sdk/client";
import { useMarketplaceClient } from "@/src/utils/hooks/useMarketplaceClient";
import {
  getComponentsOnPage,
  getPersonalizationAudiences,
  getPreviewContextId,
  readHandoverNotes,
  setupStorageInfrastructure,
  updateHandoverNotesSafely,
} from "@/src/features/handover-notes/authoringApi";
import {
  CheckIcon,
  NoteEmptyIcon,
  PlusIcon,
  SearchIcon,
} from "@/src/features/handover-notes/icons";
import {
  getDisplayComponentName,
  isLayoutSplitter,
  MiniPageMap,
} from "@/src/features/handover-notes/MiniPageMap";
import { NoteCard } from "@/src/features/handover-notes/NoteCard";
import {
  NoteForm,
  type NoteFormValues,
} from "@/src/features/handover-notes/NoteForm";
import {
  filterNotesByLanguage,
  filterVisibleNotes,
  getQuickExpiryDate,
  isNoteExpired,
  matchesComponentInstanceId,
  matchesSearchQuery,
  sortHandoverNotes,
} from "@/src/features/handover-notes/notesUtils";
import {
  STORAGE_ROOT_PATH,
  type AudienceOption,
  type HandoverNote,
  type NoteHistoryAction,
  type NoteHistoryEntry,
  type NoteType,
  type PageComponentOption,
} from "@/src/features/handover-notes/types";
import styles from "./page.module.css";

type PanelView = "main" | "map" | "component";

type NotesViewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "needs-setup" }
  | { status: "empty"; notes: HandoverNote[] }
  | { status: "ok"; notes: HandoverNote[] }
  | { status: "missing-field" }
  | { status: "invalid-json"; error: string }
  | { status: "error"; error: string };

function createNoteId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function resolveAuthorName(user: UserInfo | null): string {
  const name = user?.name?.trim();
  if (name) {
    return name;
  }
  const email = user?.email?.trim();
  if (email) {
    return email;
  }
  return "Unknown editor";
}

function LoadingSkeletons() {
  return (
    <div
      className={styles.noteList}
      aria-label="Loading notes"
      aria-busy="true"
    >
      {[0, 1].map((item) => (
        <div key={item} className={styles.skeletonCard} aria-hidden="true">
          <div className={`${styles.skeleton} ${styles.skeletonLine}`} />
          <div className={`${styles.skeleton} ${styles.skeletonLineMedium}`} />
          <div className={`${styles.skeleton} ${styles.skeletonLineShort}`} />
        </div>
      ))}
    </div>
  );
}

function PagesContextPanel() {
  const { client, error, isLoading, isInitialized } = useMarketplaceClient();
  const [appContext, setAppContext] = useState<ApplicationContext | null>(null);
  const [currentUser, setCurrentUser] = useState<UserInfo | null>(null);
  const [pagesContext, setPagesContext] = useState<PagesContext | null>(null);
  const [components, setComponents] = useState<PageComponentOption[]>([]);
  const [audiences, setAudiences] = useState<AudienceOption[]>([]);
  const [selectedAudienceFilter, setSelectedAudienceFilter] = useState<
    string | null
  >(null);
  const [contextError, setContextError] = useState<string | null>(null);
  const [notesState, setNotesState] = useState<NotesViewState>({
    status: "idle",
  });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSettingUp, setIsSettingUp] = useState(false);
  const [view, setView] = useState<PanelView>("main");
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(
    null,
  );
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<NoteType | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyAssignedToMe, setOnlyAssignedToMe] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const successTimerRef = useRef<number | null>(null);

  const showSuccess = useCallback((message: string) => {
    setSuccessMessage(message);
    if (successTimerRef.current !== null) {
      window.clearTimeout(successTimerRef.current);
    }
    successTimerRef.current = window.setTimeout(() => {
      setSuccessMessage(null);
      successTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isInitialized || !client || error) {
      return;
    }

    let isActive = true;
    let unsubscribe: (() => void) | undefined;

    client
      .query("application.context")
      .then((res) => {
        if (isActive && res.data) {
          setAppContext(res.data);
        }
      })
      .catch((err: unknown) => {
        if (isActive) {
          const message =
            err instanceof Error
              ? err.message
              : "Failed to load application context.";
          setContextError(message);
        }
      });

    client
      .query("host.user")
      .then((res) => {
        if (isActive && res.data) {
          setCurrentUser(res.data);
        }
      })
      .catch(() => {
        // Non-fatal: falls back to "Unknown editor" when creating notes.
      });

    client
      .query("pages.context", {
        subscribe: true,
        onSuccess: (res) => {
          if (isActive) {
            setPagesContext(res);
            setContextError(null);
          }
        },
        onError: (err) => {
          if (isActive) {
            setContextError(err.message || "Failed to load page context.");
          }
        },
      })
      .then((result) => {
        unsubscribe = result.unsubscribe;
        if (isActive && result.data) {
          setPagesContext(result.data);
          setContextError(null);
        }
      })
      .catch((err: unknown) => {
        if (isActive) {
          const message =
            err instanceof Error ? err.message : "Failed to load page context.";
          setContextError(message);
        }
      });

    return () => {
      isActive = false;
      unsubscribe?.();
    };
  }, [client, error, isInitialized]);

  const pageInfo = pagesContext?.pageInfo;
  const pageName = pageInfo?.displayName || pageInfo?.name || "Untitled page";
  const pageId = pageInfo?.id;
  const language = pageInfo?.language;
  const version = pageInfo?.version;
  const sitecoreContextId = getPreviewContextId(appContext);

  const handleRefresh = useCallback(() => {
    setSaveError(null);
    setSuccessMessage(null);
    setEditingNoteId(null);
    setReloadTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!isInitialized || !client || error || !pageId || !language) {
      return;
    }

    if (!appContext) {
      setNotesState({ status: "loading" });
      return;
    }

    if (!sitecoreContextId) {
      setNotesState({
        status: "error",
        error:
          "Missing Sitecore preview context ID. Check the app's resource access configuration.",
      });
      return;
    }

    let isActive = true;
    // Return to the main screen whenever the page changes.
    setView("main");
    setSelectedComponentId(null);
    setNotesState({ status: "loading" });
    setSaveError(null);
    setSuccessMessage(null);
    setIsAddingNote(false);
    setEditingNoteId(null);
    setSelectedTypeFilter(null);
    setSelectedAudienceFilter(null);
    setSearchQuery("");
    setOnlyAssignedToMe(false);

    const target = { itemId: pageId, language, version };

    getComponentsOnPage(client, sitecoreContextId, target)
      .then((loadedComponents) => {
        if (isActive) {
          setComponents(loadedComponents);
        }
      })
      .catch(() => {
        if (isActive) {
          setComponents([]);
        }
      });

    getPersonalizationAudiences(client, sitecoreContextId, target)
      .then((loadedAudiences) => {
        if (isActive) {
          setAudiences(loadedAudiences);
        }
      })
      .catch(() => {
        if (isActive) {
          setAudiences([]);
        }
      });

    readHandoverNotes(client, sitecoreContextId, target)
      .then((result) => {
        if (!isActive) {
          return;
        }
        if (result.status === "needs-setup") {
          setNotesState({ status: "needs-setup" });
        } else if (result.status === "missing-field") {
          setNotesState({ status: "missing-field" });
        } else if (result.status === "invalid-json") {
          setNotesState({ status: "invalid-json", error: result.error });
        } else if (result.status === "empty") {
          setNotesState({ status: "empty", notes: [] });
        } else {
          setNotesState({ status: "ok", notes: result.notes });
        }
      })
      .catch((err: unknown) => {
        if (!isActive) {
          return;
        }
        const message =
          err instanceof Error ? err.message : "Failed to read handover notes.";
        setNotesState({ status: "error", error: message });
      });

    return () => {
      isActive = false;
    };
  }, [
    appContext,
    client,
    error,
    isInitialized,
    language,
    pageId,
    reloadTick,
    sitecoreContextId,
    version,
  ]);

  const reloadCanvasSafely = useCallback(async () => {
    if (!client) {
      return;
    }
    try {
      await client.mutate("pages.reloadCanvas");
    } catch {
      // Non-fatal: notes are already saved to Sitecore.
    }
  }, [client]);

  const applyUpdate = useCallback(
    async (
      updater: (latestNotes: HandoverNote[]) => HandoverNote[],
      successText: string,
      onSuccess?: () => void,
    ) => {
      if (!client || !sitecoreContextId || !pageId || !language) {
        setSaveError("Cannot save note: missing page or Sitecore context.");
        return;
      }

      setIsSaving(true);
      setSaveError(null);

      try {
        const result = await updateHandoverNotesSafely(
          client,
          sitecoreContextId,
          { itemId: pageId, language, version },
          updater,
        );

        if (result.status === "needs-setup") {
          setNotesState({ status: "needs-setup" });
          setIsAddingNote(false);
          setEditingNoteId(null);
          return;
        }

        if (result.status === "missing-field") {
          setNotesState({ status: "missing-field" });
          setIsAddingNote(false);
          setEditingNoteId(null);
          return;
        }

        if (result.status === "invalid-json") {
          setNotesState({ status: "invalid-json", error: result.error });
          setIsAddingNote(false);
          setEditingNoteId(null);
          return;
        }

        setNotesState(
          result.notes.length === 0
            ? { status: "empty", notes: [] }
            : { status: "ok", notes: result.notes },
        );
        onSuccess?.();
        showSuccess(successText);
        await reloadCanvasSafely();
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Failed to save note.";
        setSaveError(message);
      } finally {
        setIsSaving(false);
      }
    },
    [
      client,
      language,
      pageId,
      reloadCanvasSafely,
      showSuccess,
      sitecoreContextId,
      version,
    ],
  );

  const appendHistory = useCallback(
    (
      existing: ReadonlyArray<NoteHistoryEntry> | undefined,
      action: NoteHistoryAction,
      detail?: string,
    ): NoteHistoryEntry[] => [
      ...(existing ?? []),
      {
        action,
        author: resolveAuthorName(currentUser),
        at: new Date().toISOString(),
        ...(detail ? { detail } : {}),
      },
    ],
    [currentUser],
  );

  const handleAddNote = useCallback(
    async (values: NoteFormValues) => {
      const now = new Date().toISOString();
      const authorName = resolveAuthorName(currentUser);
      const newNote: HandoverNote = {
        id: createNoteId(),
        type: values.type,
        text: values.text,
        author: authorName,
        createdAt: now,
        updatedAt: now,
        ...(values.expiresOn ? { expiresOn: values.expiresOn } : {}),
        ...(values.componentInstanceId
          ? { componentInstanceId: values.componentInstanceId }
          : {}),
        ...(values.personalizationVariantId
          ? { personalizationVariantId: values.personalizationVariantId }
          : {}),
        ...(values.language ? { language: values.language } : {}),
        ...(values.owner ? { owner: values.owner } : {}),
        history: [{ action: "created", author: authorName, at: now }],
        status: "open",
      };

      await applyUpdate(
        (latestNotes) => [newNote, ...latestNotes],
        "Note added.",
        () => setIsAddingNote(false),
      );
    },
    [applyUpdate, currentUser],
  );

  const handleEditNote = useCallback(
    async (noteId: string, values: NoteFormValues) => {
      const now = new Date().toISOString();

      await applyUpdate(
        (latestNotes) =>
          latestNotes.map((note) => {
            if (note.id !== noteId) {
              return note;
            }
            const updated: HandoverNote = {
              id: note.id,
              type: values.type,
              text: values.text,
              author: note.author,
              createdAt: note.createdAt,
              updatedAt: now,
              status: note.status,
              ...(values.expiresOn ? { expiresOn: values.expiresOn } : {}),
              ...(values.componentInstanceId
                ? { componentInstanceId: values.componentInstanceId }
                : {}),
              ...(values.personalizationVariantId
                ? { personalizationVariantId: values.personalizationVariantId }
                : {}),
              ...(values.language ? { language: values.language } : {}),
              ...(values.owner ? { owner: values.owner } : {}),
              ...(note.pinned === true ? { pinned: true } : {}),
              ...(note.replies ? { replies: note.replies } : {}),
              history: appendHistory(note.history, "edited"),
            };
            return updated;
          }),
        "Changes saved.",
        () => setEditingNoteId(null),
      );
    },
    [appendHistory, applyUpdate],
  );

  const handleToggleResolved = useCallback(
    async (targetNote: HandoverNote) => {
      const nextStatus = targetNote.status === "resolved" ? "open" : "resolved";
      const now = new Date().toISOString();

      await applyUpdate(
        (latestNotes) =>
          latestNotes.map((note) =>
            note.id === targetNote.id
              ? {
                  ...note,
                  status: nextStatus,
                  updatedAt: now,
                  history: appendHistory(
                    note.history,
                    nextStatus === "resolved" ? "resolved" : "reopened",
                  ),
                }
              : note,
          ),
        nextStatus === "resolved" ? "Note resolved." : "Note reopened.",
      );
    },
    [appendHistory, applyUpdate],
  );

  const handleTogglePin = useCallback(
    async (targetNote: HandoverNote) => {
      const nextPinned = targetNote.pinned !== true;
      const now = new Date().toISOString();

      await applyUpdate(
        (latestNotes) =>
          latestNotes.map((note) => {
            if (note.id !== targetNote.id) {
              return note;
            }
            const { pinned: _removed, ...rest } = note;
            return {
              ...rest,
              ...(nextPinned ? { pinned: true } : {}),
              updatedAt: now,
              history: appendHistory(
                note.history,
                nextPinned ? "pinned" : "unpinned",
              ),
            };
          }),
        nextPinned ? "Note pinned." : "Note unpinned.",
      );
    },
    [appendHistory, applyUpdate],
  );

  const handleSnooze = useCallback(
    async (targetNote: HandoverNote, days: number) => {
      const nextDate = getQuickExpiryDate(days);
      const now = new Date().toISOString();

      await applyUpdate(
        (latestNotes) =>
          latestNotes.map((note) =>
            note.id === targetNote.id
              ? {
                  ...note,
                  expiresOn: nextDate,
                  updatedAt: now,
                  history: appendHistory(
                    note.history,
                    "snoozed",
                    `until ${nextDate}`,
                  ),
                }
              : note,
          ),
        `Reminder set for ${nextDate}.`,
      );
    },
    [appendHistory, applyUpdate],
  );

  const handleAddReply = useCallback(
    async (targetNote: HandoverNote, replyText: string) => {
      const now = new Date().toISOString();
      const authorName = resolveAuthorName(currentUser);
      const reply = {
        id: createNoteId(),
        text: replyText,
        author: authorName,
        createdAt: now,
      };

      await applyUpdate(
        (latestNotes) =>
          latestNotes.map((note) =>
            note.id === targetNote.id
              ? {
                  ...note,
                  updatedAt: now,
                  replies: [...(note.replies ?? []), reply],
                  history: appendHistory(note.history, "replied"),
                }
              : note,
          ),
        "Reply added.",
      );
    },
    [appendHistory, applyUpdate, currentUser],
  );

  const nonSplitterComponents = useMemo(
    () => components.filter((c) => !isLayoutSplitter(c.componentName)),
    [components],
  );

  const sortedNotes = useMemo(() => {
    if (notesState.status !== "ok") {
      return [];
    }
    return sortHandoverNotes(filterNotesByLanguage(notesState.notes, language));
  }, [notesState, language]);

  const noteNumberById = useMemo(() => {
    const map = new Map<string, number>();
    sortedNotes.forEach((note, index) => {
      map.set(note.id, index + 1);
    });
    return map;
  }, [sortedNotes]);

  const openNotes = useMemo(
    () => sortedNotes.filter((note) => note.status === "open"),
    [sortedNotes],
  );

  const selectedComponent = useMemo(
    () =>
      selectedComponentId
        ? (components.find((c) =>
            matchesComponentInstanceId(c.normalizedId, selectedComponentId),
          ) ?? null)
        : null,
    [components, selectedComponentId],
  );

  const scopedNotes = useMemo(() => {
    if (view === "component" && selectedComponentId) {
      return sortedNotes.filter((note) =>
        matchesComponentInstanceId(
          note.componentInstanceId,
          selectedComponentId,
        ),
      );
    }
    return sortedNotes;
  }, [sortedNotes, view, selectedComponentId]);

  const scopedResolvedCount = useMemo(
    () => scopedNotes.filter((note) => note.status === "resolved").length,
    [scopedNotes],
  );

  const visibleNotes = useMemo(() => {
    let list = filterVisibleNotes(scopedNotes, showResolved);
    if (view === "main" && selectedTypeFilter) {
      list = list.filter((note) => note.type === selectedTypeFilter);
    }
    if (selectedAudienceFilter) {
      // Notes without personalizationVariantId apply to All audiences.
      list = list.filter(
        (note) =>
          !note.personalizationVariantId ||
          note.personalizationVariantId === selectedAudienceFilter,
      );
    }
    if (onlyAssignedToMe && currentUser) {
      const nameLower = currentUser.name?.trim().toLowerCase() || "";
      const emailLower = currentUser.email?.trim().toLowerCase() || "";
      list = list.filter((note) => {
        const ownerLower = note.owner?.trim().toLowerCase() || "";
        if (!ownerLower) {
          return false;
        }
        return (
          (nameLower.length > 0 && ownerLower.includes(nameLower)) ||
          (emailLower.length > 0 && ownerLower.includes(emailLower))
        );
      });
    }
    if (searchQuery.trim().length > 0) {
      list = list.filter((note) => {
        const component = note.componentInstanceId
          ? components.find((c) =>
              matchesComponentInstanceId(
                c.normalizedId,
                note.componentInstanceId,
              ),
            )
          : undefined;
        return matchesSearchQuery(note, searchQuery, component?.componentName);
      });
    }
    return list;
  }, [
    scopedNotes,
    showResolved,
    view,
    selectedTypeFilter,
    selectedAudienceFilter,
    onlyAssignedToMe,
    currentUser,
    searchQuery,
    components,
  ]);

  const editingNote = useMemo(
    () =>
      editingNoteId
        ? (sortedNotes.find((note) => note.id === editingNoteId) ?? null)
        : null,
    [sortedNotes, editingNoteId],
  );

  const canModifyNotes =
    notesState.status === "empty" || notesState.status === "ok";
  const isFormOpen = canModifyNotes && (isAddingNote || editingNote !== null);
  const errorMessage = error?.message ?? contextError;

  const handleSetupStorage = useCallback(async () => {
    if (!client || !sitecoreContextId) {
      setSaveError("Cannot set up storage: missing Sitecore context.");
      return;
    }

    setIsSettingUp(true);
    setSaveError(null);
    try {
      await setupStorageInfrastructure(client, sitecoreContextId);
      showSuccess("Storage set up.");
      setReloadTick((prev) => prev + 1);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not set up storage. Check template permissions.";
      setSaveError(message);
    } finally {
      setIsSettingUp(false);
    }
  }, [client, showSuccess, sitecoreContextId]);

  const openAddForm = useCallback(() => {
    setSaveError(null);
    setSuccessMessage(null);
    setEditingNoteId(null);
    setIsAddingNote(true);
  }, []);

  const handleBackToMain = useCallback(() => {
    setIsAddingNote(false);
    setEditingNoteId(null);
    setSelectedComponentId(null);
    setView("main");
  }, []);

  const handleOpenComponent = useCallback((normalizedId: string) => {
    setIsAddingNote(false);
    setEditingNoteId(null);
    setSelectedComponentId(normalizedId);
    setView("component");
  }, []);

  return (
    <main className={styles.panel}>
      {errorMessage ? (
        <div className={`${styles.statusBox} ${styles.errorBox}`} role="alert">
          <p className={styles.statusTitle}>Connection error</p>
          <p className={styles.statusText}>{errorMessage}</p>
        </div>
      ) : isLoading || !isInitialized ? (
        <LoadingSkeletons />
      ) : !pageInfo || !pageId ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon}>
            <NoteEmptyIcon />
          </div>
          <p className={styles.emptyTitle}>No page selected</p>
          <p className={styles.emptyText}>
            Select a page in Page Builder to read or add handover notes.
          </p>
        </div>
      ) : (
        <>
          {view !== "component" && canModifyNotes ? (
            <nav className={styles.tabsBar} aria-label="Panel views" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={view === "main"}
                className={`${styles.tabPill} ${view === "main" ? styles.tabPillActive : ""}`}
                onClick={() => {
                  setIsAddingNote(false);
                  setEditingNoteId(null);
                  setSelectedComponentId(null);
                  setView("main");
                }}
              >
                <span>Notes</span>
                <span className={styles.tabCount}>{openNotes.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "map"}
                className={`${styles.tabPill} ${view === "map" ? styles.tabPillActive : ""}`}
                onClick={() => {
                  setIsAddingNote(false);
                  setEditingNoteId(null);
                  setView("map");
                }}
              >
                <span>Page map</span>
                <span className={styles.tabCount}>
                  {nonSplitterComponents.length}
                </span>
              </button>
            </nav>
          ) : null}

          {view === "component" ? (
            <div className={styles.backBar}>
              <button
                type="button"
                className={styles.backButton}
                onClick={() => {
                  setIsAddingNote(false);
                  setEditingNoteId(null);
                  setView("map");
                }}
              >
                ← Page map
              </button>
            </div>
          ) : null}

          <header className={styles.header}>
            <div className={styles.headerTitleBlock}>
              {view === "component" && selectedComponent ? (
                <h1 className={styles.viewTitle}>
                  {getDisplayComponentName(
                    selectedComponent,
                    nonSplitterComponents,
                  )}
                </h1>
              ) : (
                <p className={styles.pageSubtitle} title={pageName}>
                  {pageName}
                  {language ? ` · ${language}` : ""}
                </p>
              )}
            </div>

            {canModifyNotes && !isFormOpen ? (
              <button
                type="button"
                className={styles.addNoteButton}
                onClick={openAddForm}
                disabled={isSaving}
              >
                <PlusIcon width={12} height={12} />
                <span>Add note</span>
              </button>
            ) : null}
          </header>

          {successMessage ? (
            <div className={styles.successBanner} role="status">
              <CheckIcon width={13} height={13} />
              <span>{successMessage}</span>
            </div>
          ) : null}

          {saveError ? (
            <div
              className={`${styles.statusBox} ${styles.errorBox}`}
              role="alert"
            >
              <p className={styles.statusTitle}>Could not save note</p>
              <p className={styles.statusText}>{saveError}</p>
            </div>
          ) : null}

          {isFormOpen ? (
            editingNote ? (
              <NoteForm
                key={editingNote.id}
                components={components}
                audiences={audiences}
                currentLanguage={language}
                initialValues={{
                  type: editingNote.type,
                  text: editingNote.text,
                  expiresOn: editingNote.expiresOn,
                  componentInstanceId: editingNote.componentInstanceId,
                  personalizationVariantId:
                    editingNote.personalizationVariantId,
                  language: editingNote.language,
                  owner: editingNote.owner,
                }}
                submitLabel="Save"
                isSubmitting={isSaving}
                onSubmit={(values) => handleEditNote(editingNote.id, values)}
                onCancel={() => {
                  setSaveError(null);
                  setEditingNoteId(null);
                }}
              />
            ) : (
              <NoteForm
                key={selectedComponent?.instanceId ?? "new-whole-page"}
                components={components}
                audiences={audiences}
                currentLanguage={language}
                initialValues={
                  view === "component" && selectedComponent
                    ? {
                        type: "Info",
                        text: "",
                        componentInstanceId: selectedComponent.instanceId,
                        ...(selectedAudienceFilter
                          ? { personalizationVariantId: selectedAudienceFilter }
                          : {}),
                      }
                    : selectedAudienceFilter
                      ? {
                          type: "Info",
                          text: "",
                          personalizationVariantId: selectedAudienceFilter,
                        }
                      : undefined
                }
                submitLabel="Save"
                isSubmitting={isSaving}
                onSubmit={handleAddNote}
                onCancel={() => {
                  setSaveError(null);
                  setIsAddingNote(false);
                }}
              />
            )
          ) : view === "map" ? (
            nonSplitterComponents.length > 0 ? (
              <MiniPageMap
                components={components}
                openNotes={openNotes}
                onSelectComponent={handleOpenComponent}
              />
            ) : (
              <div className={styles.emptyState}>
                <p className={styles.emptyTitle}>No components on this page</p>
                <p className={styles.emptyText}>
                  Components placed on this page will appear here.
                </p>
              </div>
            )
          ) : (
            <>
              <section
                className={styles.notesSection}
                aria-label={
                  view === "component" ? "Component notes" : "All notes"
                }
              >
                {scopedResolvedCount > 0 ? (
                  <div className={styles.sectionHeaderRow}>
                    <span className={styles.sectionCaption}>
                      {view === "component"
                        ? `${scopedNotes.length} total`
                        : `${openNotes.length} open`}
                    </span>
                    <label className={styles.toggleLabel}>
                      <input
                        type="checkbox"
                        checked={showResolved}
                        onChange={(e) => setShowResolved(e.target.checked)}
                      />
                      Show resolved ({scopedResolvedCount})
                    </label>
                  </div>
                ) : null}

                {!language ? (
                  <div className={styles.statusBox}>
                    Waiting for the page language context...
                  </div>
                ) : notesState.status === "loading" ||
                  notesState.status === "idle" ? (
                  <LoadingSkeletons />
                ) : notesState.status === "needs-setup" ? (
                  <div className={styles.emptyState}>
                    <div className={styles.emptyIcon}>
                      <NoteEmptyIcon />
                    </div>
                    <p className={styles.emptyTitle}>First-time setup</p>
                    <p className={styles.emptyText}>
                      Create the app storage folder under{" "}
                      <code>{STORAGE_ROOT_PATH}</code>. No page templates will
                      be modified.
                    </p>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={handleSetupStorage}
                      disabled={isSettingUp}
                    >
                      {isSettingUp ? "Setting up..." : "Set up storage"}
                    </button>
                  </div>
                ) : notesState.status === "missing-field" ? (
                  <div
                    className={`${styles.statusBox} ${styles.warningBox}`}
                    role="status"
                  >
                    <p className={styles.statusTitle}>Storage field missing</p>
                    <p className={styles.statusText}>
                      The app storage template under {STORAGE_ROOT_PATH} is
                      missing its Handover Notes field. Click below to repair
                      it.
                    </p>
                    <div className={styles.statusAction}>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={handleSetupStorage}
                        disabled={isSettingUp}
                      >
                        {isSettingUp ? "Setting up..." : "Repair storage"}
                      </button>
                    </div>
                  </div>
                ) : notesState.status === "invalid-json" ? (
                  <div
                    className={`${styles.statusBox} ${styles.errorBox}`}
                    role="alert"
                  >
                    <p className={styles.statusTitle}>Invalid notes data</p>
                    <p className={styles.statusText}>{notesState.error}</p>
                  </div>
                ) : notesState.status === "error" ? (
                  <div
                    className={`${styles.statusBox} ${styles.errorBox}`}
                    role="alert"
                  >
                    <p className={styles.statusTitle}>Could not load notes</p>
                    <p className={styles.statusText}>{notesState.error}</p>
                    <div className={styles.statusAction}>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={handleRefresh}
                      >
                        Retry
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {sortedNotes.length > 0 ? (
                      <div className={styles.searchBar}>
                        <SearchIcon className={styles.searchIcon} />
                        <input
                          type="search"
                          className={styles.searchInput}
                          placeholder="Search notes, @mentions, authors..."
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          aria-label="Search handover notes"
                        />
                      </div>
                    ) : null}

                    {(view === "main" && sortedNotes.length > 3) ||
                    audiences.length > 0 ||
                    (currentUser &&
                      sortedNotes.some((n) => Boolean(n.owner))) ? (
                      <div className={styles.toolbarRow}>
                        {audiences.length > 0 ? (
                          <select
                            className={styles.compactSelect}
                            aria-label="Filter by audience"
                            value={selectedAudienceFilter ?? ""}
                            onChange={(e) =>
                              setSelectedAudienceFilter(
                                e.target.value ? e.target.value : null,
                              )
                            }
                          >
                            <option value="">All audiences</option>
                            {audiences.map((audience) => (
                              <option key={audience.id} value={audience.id}>
                                {audience.audienceName}
                              </option>
                            ))}
                          </select>
                        ) : null}
                        {view === "main" && sortedNotes.length > 3 ? (
                          <select
                            className={styles.compactSelect}
                            aria-label="Filter by note type"
                            value={selectedTypeFilter ?? ""}
                            onChange={(e) =>
                              setSelectedTypeFilter(
                                e.target.value
                                  ? (e.target.value as NoteType)
                                  : null,
                              )
                            }
                          >
                            <option value="">All types</option>
                            <option value="Don't change">
                              Don&apos;t change
                            </option>
                            <option value="Warning">Warning</option>
                            <option value="Info">Info</option>
                          </select>
                        ) : null}
                        {currentUser &&
                        sortedNotes.some((n) => Boolean(n.owner)) ? (
                          <button
                            type="button"
                            className={`${styles.presetChip} ${onlyAssignedToMe ? styles.presetChipActive : ""}`}
                            onClick={() => setOnlyAssignedToMe((prev) => !prev)}
                            aria-pressed={onlyAssignedToMe}
                          >
                            Assigned to me
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {notesState.status === "empty" ||
                    (view === "component" && scopedNotes.length === 0) ? (
                      <div className={styles.emptyState}>
                        <div className={styles.emptyIcon}>
                          <NoteEmptyIcon />
                        </div>
                        <p className={styles.emptyTitle}>
                          {view === "component"
                            ? "No notes for this component yet"
                            : "No notes for this page yet"}
                        </p>
                        <button
                          type="button"
                          className={styles.primaryButton}
                          onClick={openAddForm}
                        >
                          <PlusIcon width={12} height={12} />
                          <span>Add note</span>
                        </button>
                      </div>
                    ) : visibleNotes.length === 0 ? (
                      <div className={styles.statusBox}>
                        {selectedTypeFilter
                          ? "No notes match this filter."
                          : 'All notes are resolved. Turn on "Resolved" to view them.'}
                      </div>
                    ) : (
                      <div className={styles.noteList}>
                        {visibleNotes.map((note) => (
                          <NoteCard
                            key={note.id}
                            note={note}
                            noteNumber={noteNumberById.get(note.id) ?? 0}
                            components={components}
                            audiences={audiences}
                            isExpired={isNoteExpired(note)}
                            isBusy={isSaving}
                            onEdit={(target) => {
                              setSaveError(null);
                              setSuccessMessage(null);
                              setIsAddingNote(false);
                              setEditingNoteId(target.id);
                            }}
                            onToggleResolved={handleToggleResolved}
                            onTogglePin={handleTogglePin}
                            onSnooze={handleSnooze}
                            onAddReply={handleAddReply}
                            onOpenComponent={
                              view === "main" ? handleOpenComponent : undefined
                            }
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
    </main>
  );
}

export default PagesContextPanel;

# Before You Edit

> *Read the notes before you change the page.*

**Before You Edit** is a SitecoreAI Marketplace app for the **Page Builder context panel**. Editors can leave page-level handover notes (`Info`, `Warning`, or `Don't change`) directly on the page item so other editors see important context before making changes.

No external database is required and **no customer page templates are modified**. On first use, click **Set up storage** to create a single app-owned folder under `/sitecore/system/Modules/BeforeYouEdit`:

- `Handover Notes Store` template with a single **Shared** `Multi-Line Text` field (`Handover Notes`)
- `Pages/{normalizedPageId}` item storing JSON notes for that page across **all languages and versions** (lazily created on first save)

Notes are tagged with an optional `language` field (`This language` or `All languages`) and shared across versions (`v1`, `v2`, `v3`) automatically.

## Features

- Shows the current page name, ID, and language; refreshes automatically when switching pages
- Whole-page and component-level notes (`componentInstanceId` matched ignoring case and braces)
- Add, edit, resolve, and reopen notes (reloads the Page Builder canvas via `pages.reloadCanvas`)
- Note types: **Info**, **Warning**, **Don't change**
- Each note stores `id`, `type`, `text` (max 500 chars), `author`, `createdAt`, `updatedAt`, optional `expiresOn`, and `status`
- Sorts open **Don't change** notes first, then **Warning**, then **Info**, then resolved notes
- Marks expired notes and hides resolved notes behind a toggle
- Re-reads the field right before every save so another editor's notes are not overwritten
- Handles loading, empty (*"No notes for this page yet"*), error, missing field, and invalid JSON states (never overwrites invalid JSON)
- Renders all note text as plain text (never as HTML)
- Saves only the `Handover Notes` field on the current language version; never publishes items

## Setup

### 1. First-Time Storage Setup

No manual template edits are required. When you first open **Before You Edit** in Page Builder, click **Set up storage** to create `/sitecore/system/Modules/BeforeYouEdit` once for the environment.

### 2. Install & Run Locally

```bash
npm install
npm run dev
```

The app runs at `http://localhost:3000`.

### 3. Register in SitecoreAI Marketplace

1. Create a Marketplace app configured with the **Pages Context Panel** extension point pointing to:
   `http://localhost:3000/pages-contextpanel-extension`
2. Grant access to the **SitecoreAI Authoring API** (`xmc.authoring.graphql`).
3. Install the app into your environment and open the panel inside Page Builder.

## Scripts

```bash
npm run dev    # Start local Next.js dev server
npm run build  # Production build
npm run lint   # Run ESLint / TypeScript check
npm test       # Run unit tests with Vitest
```

## Front-End Component Outline Wrapper (Optional)

A drop-in shared wrapper is provided at `docs/frontend-wrapper/HandoverNotesWrapper.tsx` so you do **not** need to modify individual components in your SitecoreAI head app:

- In **editing mode only** (`isEditing === true`), wraps each rendered component once.
- Matches `rendering.uid` against open notes' `componentInstanceId` (ignoring case and braces).
- Outlines matching components (red for **Don't change**, amber for **Warning**, blue for **Info**) and shows the matching note number (`Note #1`, etc.) matching the panel's sorted order.

```tsx
<HandoverNotesWrapper
  isEditing={isEditing}
  renderingUid={rendering.uid}
  handoverNotesJson={pageFields["Handover Notes"]?.value}
>
  <RenderedComponent {...props} />
</HandoverNotesWrapper>
```

## Notes Data Shape

```json
[
  {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "type": "Don't change",
    "text": "Hero copy is locked until the Q1 launch announcement.",
    "author": "Jane Editor",
    "createdAt": "2026-12-29T10:00:00.000Z",
    "updatedAt": "2026-12-29T10:00:00.000Z",
    "expiresOn": "2027-01-15",
    "componentInstanceId": "11111111-2222-3333-4444-555555555555",
    "status": "open"
  }
]
```

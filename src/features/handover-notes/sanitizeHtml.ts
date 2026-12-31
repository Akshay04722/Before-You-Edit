const ALLOWED_TAGS = new Set([
  "b",
  "strong",
  "i",
  "em",
  "u",
  "br",
  "p",
  "div",
  "ul",
  "ol",
  "li",
  "a",
  "img",
]);

const SAFE_IMAGE_DATA_URL = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i;

function isSafeLinkUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim();
  if (SAFE_IMAGE_DATA_URL.test(trimmed)) {
    return true;
  }
  return isSafeLinkUrl(trimmed);
}

export function extractPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|div|li)>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasEmbeddedImage(html: string): boolean {
  return /<img\b[^>]*src\s*=/i.test(html);
}

function sanitizeElement(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return doc.createTextNode(node.textContent ?? "");
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (tag === "script" || tag === "style" || tag === "iframe" || tag === "object") {
    return null;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const fragment = doc.createDocumentFragment();
    for (const child of Array.from(el.childNodes)) {
      const cleanChild = sanitizeElement(child, doc);
      if (cleanChild) {
        fragment.appendChild(cleanChild);
      }
    }
    return fragment;
  }

  if (tag === "br") {
    return doc.createElement("br");
  }

  if (tag === "img") {
    const src = el.getAttribute("src") ?? "";
    if (!isSafeImageSrc(src)) {
      return null;
    }
    const cleanImg = doc.createElement("img");
    cleanImg.setAttribute("src", src.trim());
    const alt = el.getAttribute("alt")?.trim();
    cleanImg.setAttribute("alt", alt || "Note image");
    return cleanImg;
  }

  const cleanEl = doc.createElement(tag);
  if (tag === "a") {
    const href = el.getAttribute("href") ?? "";
    if (isSafeLinkUrl(href)) {
      cleanEl.setAttribute("href", href.trim());
      cleanEl.setAttribute("target", "_blank");
      cleanEl.setAttribute("rel", "noopener noreferrer");
    }
  }

  for (const child of Array.from(el.childNodes)) {
    const cleanChild = sanitizeElement(child, doc);
    if (cleanChild) {
      cleanEl.appendChild(cleanChild);
    }
  }

  return cleanEl;
}

/**
 * Strips scripts, iframes, inline event handlers, styles, and unsafe URLs
 * before storing or rendering rich note HTML.
 */
export function sanitizeRichNoteHtml(html: string): string {
  if (!html || html.trim().length === 0) {
    return "";
  }

  if (typeof DOMParser === "undefined") {
    // Minimal SSR/Node fallback: strip dangerous tags and event handlers.
    return html
      .replace(/<(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/javascript:/gi, "");
  }

  const parser = new DOMParser();
  const parsed = parser.parseFromString(html, "text/html");
  const outputDoc = document.implementation.createHTMLDocument("");
  const container = outputDoc.createElement("div");

  for (const child of Array.from(parsed.body.childNodes)) {
    const cleanChild = sanitizeElement(child, outputDoc);
    if (cleanChild) {
      container.appendChild(cleanChild);
    }
  }

  return container.innerHTML;
}

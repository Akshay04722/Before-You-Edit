export function getAuthorInitials(author: string): string {
  const cleaned = author.trim();
  if (!cleaned) {
    return "?";
  }

  const localPart = cleaned.includes("@") ? cleaned.split("@")[0] : cleaned;
  const parts = localPart
    .split(/[\s._-]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return "?";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatRelativeDate(
  value: string,
  referenceDate: Date = new Date(),
): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return value;
  }

  const diffSeconds = Math.round((referenceDate.getTime() - timestamp) / 1000);
  if (diffSeconds < 45) {
    return "just now";
  }

  const diffMinutes = Math.round(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }

  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }

  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 30) {
    return `${diffDays}d ago`;
  }

  const diffMonths = Math.round(diffDays / 30);
  if (diffMonths < 12) {
    return `${diffMonths}mo ago`;
  }

  const diffYears = Math.round(diffDays / 365);
  return `${diffYears}y ago`;
}

export interface ExpiryBadgeInfo {
  label: string;
  tone: "expired" | "soon" | "future";
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function getExpiryBadgeInfo(
  expiresOn: string | undefined,
  isExpired: boolean,
  referenceDate: Date = new Date(),
): ExpiryBadgeInfo | null {
  const raw = expiresOn?.trim();
  if (!raw) {
    return null;
  }

  if (isExpired) {
    return { label: "Expired", tone: "expired" };
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) {
    return { label: `Expires ${raw}`, tone: "future" };
  }

  const expiryDay = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  const today = startOfLocalDay(referenceDate);
  const msPerDay = 86_400_000;
  const daysRemaining = Math.round(
    (expiryDay.getTime() - today.getTime()) / msPerDay,
  );

  if (daysRemaining <= 0) {
    return { label: "Expires today", tone: "soon" };
  }
  if (daysRemaining === 1) {
    return { label: "Expires tomorrow", tone: "soon" };
  }
  if (daysRemaining <= 7) {
    return { label: `Expires in ${daysRemaining} days`, tone: "soon" };
  }
  return { label: `Expires ${raw}`, tone: "future" };
}

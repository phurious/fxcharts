export const SCRIPT_CATEGORIES = ['Moving averages', 'Oscillators', 'Trend analysis', 'Volatility', 'Volume', 'Momentum', 'Support and resistance', 'Market structure', 'Crypto'] as const;
export type ScriptPrivacy = 'public' | 'private';
export type ScriptAccess = 'open' | 'protected' | 'invite-only';
export type PublicationAuthor = { id: string; username: string; displayName: string };
export type PublicationChart = { symbol: string; interval: string; image: string };
export type PublishedReference = { id: string; version: number };
export type PublicationVersion = { number: number; source: string; sourceHash: string; notes: string; createdAt: number };
export type PublicationGrant = { userId: string; username: string; expiresAt: number | null; createdAt: number };
export type PublicationComment = { id: string; author: PublicationAuthor; text: string; parentId: string | null; createdAt: number; deleted?: boolean };
export type PublicationRecord = {
  id: string; author: PublicationAuthor; scriptId: string; requestId: string; creationHash: string;
  title: string; description: string; privacy: ScriptPrivacy; access: ScriptAccess; categories: string[]; tags: string[]; instructions: string; license: string;
  chart: PublicationChart; createdAt: number; updatedAt: number; currentVersion: number; revision: number;
  status: 'published' | 'hidden' | 'deleted'; moderationReason?: string;
  versions: PublicationVersion[]; grants: PublicationGrant[]; boosts: string[]; favorites: string[]; comments: PublicationComment[];
  requests: { userId: string; username: string; createdAt: number; status: 'pending' | 'granted' | 'declined' }[];
  reports: { id: string; userId: string; reason: string; createdAt: number }[];
};
export type PublicationSummary = Pick<PublicationRecord, 'id' | 'author' | 'title' | 'description' | 'privacy' | 'access' | 'categories' | 'tags' | 'createdAt' | 'updatedAt' | 'currentVersion' | 'status'> & {
  chart: { symbol: string; interval: string }; boostCount: number; commentCount: number; owned: boolean; boosted: boolean; favorite: boolean; canUse: boolean;
};
export type PublicationDetail = PublicationSummary & {
  instructions: string; license: string; source?: string; selectedVersion: number; revision: number; canEdit: boolean; canDelete: boolean; moderator: boolean; moderationReason?: string;
  versions: Omit<PublicationVersion, 'source' | 'sourceHash'>[]; comments: PublicationComment[];
  grants?: PublicationGrant[]; requests?: PublicationRecord['requests']; reports?: PublicationRecord['reports'];
};
export type NewPublication = { scriptId: string; source: string; title: string; description: string; privacy: ScriptPrivacy; access: ScriptAccess; categories: string[]; tags: string[]; instructions: string; license: string; chart: PublicationChart; requestId: string; acknowledged: boolean };
export const PUBLIC_EDIT_WINDOW = 15 * 60 * 1000;
export const OPAQUE_CUSTOM_SCRIPT_SOURCE = 'export default { kind: "firstchartview.private-script" };';
export const publicationId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
export function publicationText(value: unknown, name: string, min: number, max: number): string {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw new Error(name + ' must contain ' + min + '–' + max + ' characters.');
  return value.trim();
}
export function publicationTags(value: unknown, categories = false): string[] {
  if (!Array.isArray(value) || value.length > (categories ? 3 : 10)) throw new Error(categories ? 'Select up to three categories.' : 'Add up to ten tags.');
  const tags = [...new Set(value.map(v => publicationText(v, categories ? 'Category' : 'Tag', 1, 40)))];
  if (categories && tags.some(v => !(SCRIPT_CATEGORIES as readonly string[]).includes(v))) throw new Error('Choose a supported category.');
  return tags;
}
export function canUsePublication(record: PublicationRecord, userId?: string | null, now = Date.now()) {
  if (record.status !== 'published') return false;
  return record.access !== 'invite-only' || record.author.id === userId || record.grants.some(g => g.userId === userId && (g.expiresAt === null || g.expiresAt > now));
}

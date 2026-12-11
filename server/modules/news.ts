import { Router } from 'express';
import crypto from 'node:crypto';
import type { RssNewsItemView } from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import { createAuthMiddleware, rateLimit, type AuthenticatedRequest } from '../middleware/security.ts';

interface FeedSource {
  name: string;
  category: string;
  url: string;
  keywords: string[];
}

const RSS_ALLOWLIST: FeedSource[] = [
  {
    name: 'Hacker News',
    category: 'Tech & Engineering',
    url: 'https://hnrss.org/frontpage?count=10',
    keywords: ['software', 'tech', 'ai', 'algorithms', 'systems', 'open source', 'programming', 'csc', 'engineering'],
  },
  {
    name: 'Dev.to',
    category: 'Developer & Careers',
    url: 'https://dev.to/feed',
    keywords: ['javascript', 'typescript', 'web', 'career', 'internships', 'backend', 'cloud', 'product design'],
  },
  {
    name: 'BBC Africa',
    category: 'Nigeria & Africa',
    url: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml',
    keywords: ['nigeria', 'africa', 'education', 'university', 'economy', 'energy', 'campus'],
  },
  {
    name: 'ScienceDaily CS',
    category: 'Research & Science',
    url: 'https://www.sciencedaily.com/rss/computers_math/computer_science.xml',
    keywords: ['science', 'research', 'robotics', 'math', 'data', 'medicine', 'physics', 'biology'],
  },
];

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n) || 32))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = regex.exec(block);
  return match ? decodeXmlEntities(match[1]) : '';
}

function extractAtomLink(block: string): string {
  const linkHref = /<link[^>]+href=["']([^"']+)["'][^>]*>/i.exec(block);
  if (linkHref?.[1]) return linkHref[1].trim();
  return extractTag(block, 'link');
}

function isSafeHttpsLink(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

async function fetchSingleFeed(source: FeedSource): Promise<
  Array<{
    id: string;
    title: string;
    link: string;
    summary: string;
    source: string;
    category: string;
    keywords: string[];
    publishedAt: string;
  }>
> {
  try {
    const res = await fetch(source.url, {
      headers: {
        'User-Agent': 'UniLinkCampusRSS/2.0',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const itemMatches = xml.match(/<(?:item|entry)(?:\s[^>]*)?>[\s\S]*?<\/(?:item|entry)>/gi) ?? [];
    const parsed: Array<{
      id: string;
      title: string;
      link: string;
      summary: string;
      source: string;
      category: string;
      keywords: string[];
      publishedAt: string;
    }> = [];

    for (const block of itemMatches.slice(0, 6)) {
      const title = extractTag(block, 'title').slice(0, 160);
      const link = extractAtomLink(block);
      const summary =
        (extractTag(block, 'description') || extractTag(block, 'summary') || extractTag(block, 'content')).slice(
          0,
          240,
        );
      const rawDate = extractTag(block, 'pubDate') || extractTag(block, 'published') || extractTag(block, 'updated');
      const parsedDate = rawDate && !Number.isNaN(Date.parse(rawDate)) ? new Date(rawDate).toISOString() : new Date().toISOString();

      if (!title || !link || !isSafeHttpsLink(link)) continue;
      const tokenWords = `${title} ${summary}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3);
      const keywords = Array.from(new Set([...source.keywords, ...tokenWords.slice(0, 12)]));

      parsed.push({
        id: `rss_${crypto.createHash('sha1').update(link).digest('hex').slice(0, 12)}`,
        title,
        link,
        summary: summary || `Read full story on ${source.name}.`,
        source: source.name,
        category: source.category,
        keywords,
        publishedAt: parsedDate,
      });
    }
    return parsed;
  } catch {
    return [];
  }
}

export async function refreshDailyRssCache(store: DatabaseStore, force = false): Promise<void> {
  const last = store.data.rssNewsCache.lastFetchedAt
    ? new Date(store.data.rssNewsCache.lastFetchedAt).getTime()
    : 0;
  if (!force && store.data.rssNewsCache.items.length > 0 && Date.now() - last < ONE_DAY_MS) {
    return;
  }

  const results = await Promise.all(RSS_ALLOWLIST.map((src) => fetchSingleFeed(src)));
  const combined = results.flat().sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  if (combined.length > 0) {
    store.data.rssNewsCache = {
      lastFetchedAt: new Date().toISOString(),
      items: combined.slice(0, 32),
    };
    await store.commit();
  }
}

export function recordHashtagInteraction(
  store: DatabaseStore,
  userId: string,
  hashtags: string[],
  kind: 'watch' | 'like',
): void {
  if (!userId || hashtags.length === 0) return;
  let record = store.data.userInteractions.find((u) => u.userId === userId);
  if (!record) {
    record = {
      userId,
      watchedHashtags: {},
      likedHashtags: {},
      updatedAt: new Date().toISOString(),
    };
    store.data.userInteractions.push(record);
  }
  const bucket = kind === 'watch' ? record.watchedHashtags : record.likedHashtags;
  for (const tag of hashtags) {
    const norm = tag.toLowerCase().trim();
    if (!norm) continue;
    bucket[norm] = (bucket[norm] ?? 0) + (kind === 'watch' ? 2 : 1);
  }
  record.updatedAt = new Date().toISOString();
}

export function createNewsRouter(store: DatabaseStore): Router {
  const router = Router();
  const { optionalAuth } = createAuthMiddleware(store);

  router.get('/news', optionalAuth, async (req: AuthenticatedRequest, res) => {
    await refreshDailyRssCache(store, false);

    const viewerId = req.auth?.sub;
    const profile = viewerId ? store.data.userProfiles.find((p) => p.userId === viewerId) : null;
    const dept = profile ? store.data.departments.find((d) => d.id === profile.departmentId) : null;
    const interactions = viewerId ? store.data.userInteractions.find((u) => u.userId === viewerId) : null;

    // Build weighted interest map from profile + watch/reaction history
    const weightedSignals = new Map<string, { weight: number; label: string }>();
    for (const interest of profile?.interests ?? []) {
      for (const word of interest.toLowerCase().split(/\s+/)) {
        if (word.length >= 3) weightedSignals.set(word, { weight: 3, label: `Interest: ${interest}` });
      }
    }
    if (dept) {
      for (const word of dept.name.toLowerCase().split(/\s+/)) {
        if (word.length >= 3) weightedSignals.set(word, { weight: 2.5, label: `Department: ${dept.name}` });
      }
    }
    for (const [tag, count] of Object.entries(interactions?.watchedHashtags ?? {})) {
      weightedSignals.set(tag, { weight: 3 + Math.min(5, count), label: `Videos you watch (#${tag})` });
    }
    for (const [tag, count] of Object.entries(interactions?.likedHashtags ?? {})) {
      const existing = weightedSignals.get(tag);
      weightedSignals.set(tag, {
        weight: (existing?.weight ?? 0) + 2 + Math.min(4, count),
        label: existing?.label ?? `Posts you like (#${tag})`,
      });
    }

    const items: RssNewsItemView[] = store.data.rssNewsCache.items
      .map((item, idx) => {
        let score = Math.max(0, 10 - idx * 0.25);
        let bestReason = 'Daily Web & Campus Digest';
        let bestMatchWeight = 0;

        const haystack = `${item.title} ${item.summary} ${item.category} ${item.keywords.join(' ')}`.toLowerCase();
        for (const [signal, meta] of weightedSignals.entries()) {
          if (haystack.includes(signal)) {
            score += meta.weight;
            if (meta.weight > bestMatchWeight) {
              bestMatchWeight = meta.weight;
              bestReason = meta.label;
            }
          }
        }

        return {
          score,
          view: {
            id: item.id,
            title: item.title,
            link: item.link,
            summary: item.summary,
            source: item.source,
            category: item.category,
            publishedAt: item.publishedAt,
            relevanceReason: bestReason,
          },
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 16)
      .map((x) => x.view);

    res.json({
      items,
      lastFetchedAt: store.data.rssNewsCache.lastFetchedAt,
    });
  });

  router.post('/news/refresh', optionalAuth, rateLimit(6, 60_000), async (_req, res) => {
    await refreshDailyRssCache(store, true);
    res.json({
      ok: true,
      lastFetchedAt: store.data.rssNewsCache.lastFetchedAt,
      count: store.data.rssNewsCache.items.length,
    });
  });

  return router;
}

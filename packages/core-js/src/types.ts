export type Meta = { title: string; description: string; image: string }

export type Organization = {
  name: string; logo: string; sameAs: string[]; phone: string; email: string
  address: string; hours: string; type: string
}

export type PageTypeDefaults = { titleTemplate: string; schemaType: string; changefreq: string; priority: number }

/** UA names, not booleans: each one gets its own `User-agent:` block in robots.txt. */
export type CrawlerPolicy = { allow: string[]; disallow: string[] }

export type Author = { slug: string; name: string; title: string; credentials: string; sameAs: string[]; bio: string }

/** `answerHtml` is pre-rendered, trusted HTML from the hub — rendered as-is, like an article's `bodyHtml`. */
export type HelpEntry = { slug: string; lang: string; question: string; answerHtml: string; moneyPageUrl: string; updatedAt: string }

/** The interactive kit ships separately; the runtime renders a placeholder container plus the methodology block. */
export type Tool = { slug: string; lang: string; kind: string; config: Record<string, unknown>; methodologyHtml: string; dataSource: string; asOf: string }

export type Verification = { googleMeta?: string; bingMeta?: string }

/** A country+language a site serves, for region-coded hreflang and per-market currency (ticket V2-PHASE-8). */
export type Market = { country: string; lang: string; currency?: string }

/**
 * v2 fields (Phase 5). All optional and all live inside `settings` — the one JSON blob every
 * store already persists as a single field/option/column — so no store, migration or WordPress
 * option schema needed a change to carry them. `sanitizeSnapshot` (sync.ts) is what validates
 * `entity` before it is ever rendered.
 */
export type Settings = {
  baseUrls: Record<string, string>
  indexingEnabled: boolean
  brandSuffix: string
  defaultOgImage: string
  organization: Organization
  robotsExtra: string[]
  pageDefaults: Record<string, PageTypeDefaults>
  reservedPrefixes: string[]
  twitterHandle: string
  crawlerPolicy?: CrawlerPolicy
  /** A JSON-LD object rendered on `/` and `/about` (or every page with no route awareness). Dropped unless schema.org-shaped. */
  entity?: Record<string, unknown> | null
  authors?: Author[]
  helpEntries?: HelpEntry[]
  tools?: Tool[]
  verification?: Verification
  /** Serves `/{key}.txt` with the key as the body. */
  indexNowKey?: string
  ga4MeasurementId?: string
  /** Country+language markets this site serves (hub `markets[]`, country/lang/currency only — no rules/glossary, those stay hub-side). */
  markets?: Market[]
  /** Pre-rendered, trusted HTML from the hub — rendered as-is, like a help entry's `answerHtml`. */
  editorialGuidelinesHtml?: string
}

export type PageSeo = {
  seoTitle: string; metaDescription: string; canonical: string
  index: boolean; follow: boolean; includeInSitemap: boolean; priority: number
  og: Meta; twitter: Meta; schemaType: string
  structuredData: Record<string, unknown>[]; faq: { q: string; a: string }[]
  /**
   * Hub contract 1.28.0, optional: which version of its group this page is, when the group holds
   * several of one language (a per-country article). `locale` is the version's locale (`ar-EG`);
   * `lead: false` marks a version that is not its language's lead; `source: true` the version the
   * others were translated from. Inside `seo` because every store keeps that record whole.
   */
  hreflang?: { locale: string; lead?: boolean; source?: boolean }
}

export type SnapshotPage = {
  key: string; type: string; lang: string; path: string; group: string
  title: string; updatedAt: string; seo: PageSeo
}

export type StoredRedirect = { source: string; destination: string; type: number; active: boolean }

export type StoredArticle = {
  externalId: number; lang: string; slug: string; title: string
  metaTitle: string; metaDescription: string; bodyMd: string; bodyHtml: string
  faq: { q: string; a: string }[]; schemaJsonld: Record<string, unknown>[]
  imageUrl: string | null; imageAlt: string | null
  authorName: string | null; authorCredentials: string | null
  references: { title: string; url: string }[]
  og: Meta
  /**
   * Every spec-1 payload field that has no column of its own: `reviewer`, `reviewedAt`,
   * `checklist`, `cta`, `plannedUpdateAt`, `secondaryKeywords`, `searchIntent`, `sections`.
   * Kept verbatim rather than dropped, because a site whose articles live in this store
   * (Nishany) would otherwise lose exactly the fields spec 1 added.
   */
  extra: Record<string, unknown>
  publishedAt: string; updatedAt: string
  /**
   * 0.2.0, per-country pages (hub contract 1.20.0). Optional so a row written by 0.1.x — or by a
   * site's own `SeoStore` that predates them — still type-checks; read them through
   * `localeOf`/`isLead` (locale.ts), which supply the defaults (`locale` = `lang`, `lead` = true).
   *
   * `locale`: the version's canonical locale (`ar-AE`). Storage is keyed by (externalId, locale).
   * `lead`: the first version of its language in the payload; it keeps `articlePath(lang, slug)`.
   * Every other version of that language is served under a lowercase locale prefix.
   * `hreflang`: absolute URLs for every version of this externalId, computed at ingest.
   */
  locale?: string
  lead?: boolean
  hreflang?: Record<string, string>
}

/**
 * The snapshot carries NO articles. Articles arrive only through `POST /api/articles`; nothing
 * in any runtime applies articles from a snapshot, and keeping them out is what holds the body
 * under the 2 MB limit for a site with thousands of published articles.
 */
export type Snapshot = {
  version: number; siteSlug: string; settings: Settings
  pages: SnapshotPage[]; redirects: StoredRedirect[]
}

/**
 * Query, hash and trailing slash never take part in a lookup. Lives here, in the module with no
 * imports, because `resolve.ts` and `redirects.ts` both need it and neither may own it.
 */
export function normalizePath(p: string): string {
  const bare = String(p ?? '').split('#')[0].split('?')[0].trim()
  const withSlash = bare.startsWith('/') ? bare : `/${bare}`
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : '/'
}

/** Where this site serves an article. Per-site, because no two of the four agree. */
export type ArticlePath = (lang: string, slug: string) => string

export const DEFAULT_ARTICLE_PATH: ArticlePath = (lang, slug) => `/${lang}/blog/${slug}`

export type ResolvedSeo = {
  title: string; description: string; canonical: string
  robots: { index: boolean; follow: boolean }
  alternates: Record<string, string>
  og: Meta; twitter: Meta
  jsonld: Record<string, unknown>[]
  /** v2, carried straight from settings so every stack's head-tag renderer has it without a second fetch. */
  verification?: Verification
  ga4MeasurementId?: string
}

export const EMPTY_META: Meta = { title: '', description: '', image: '' }

export const EMPTY_SETTINGS: Settings = {
  baseUrls: {}, indexingEnabled: true, brandSuffix: '', defaultOgImage: '',
  organization: { name: '', logo: '', sameAs: [], phone: '', email: '', address: '', hours: '', type: 'Organization' },
  robotsExtra: [], pageDefaults: {}, reservedPrefixes: ['/api', '/admin'], twitterHandle: '',
}

export const DEFAULT_PAGE_DEFAULTS: PageTypeDefaults = { titleTemplate: '%s', schemaType: 'WebPage', changefreq: 'monthly', priority: 0.5 }

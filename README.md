# seo-runtime

Per-stack SEO runtimes for the [seo-hub](https://github.com/doitrous/seohub) platform. The hub
decides page SEO, redirects, sitemap and robots; these packages pull that decision into a local
store and render it — rendering never talks to the network. See `packages/CONTRACT.md` for the
behaviour every package implements and `packages/conformance/` for the suite that proves it.

| Package | Stack | Install |
|---|---|---|
| `@omary98/seo-runtime-core` | any JS | `npm i @omary98/seo-runtime-core` |
| `@omary98/seo-runtime-next` | Next.js 14+ app router | `npm i @omary98/seo-runtime-next` |
| `@omary98/seo-runtime-express` | Express 4/5 | `npm i @omary98/seo-runtime-express` |
| `doitrous/seo-runtime-laravel` | Laravel 10+ | composer, VCS repository (below) |
| `doitrous-seo` | WordPress 6+ | plugin zip from the GitHub releases |

`packages/conformance` is a stack-agnostic HTTP test suite: it drives each package's demo app
through the same checks and is the arbiter of any disagreement between `CONTRACT.md` and an
implementation.

## Configuration

Every runtime reads exactly three values — nothing else:

- `SEO_HUB_URL` — the hub's base URL
- `SEO_HUB_SECRET` — this site's Bearer secret, issued per site by the hub
- `SEO_SITE_SLUG` — this site's slug on the hub; optional once a snapshot has synced at least
  once (the stored snapshot carries its own slug), required before that on a cold store

Anything else a package needs — `store`, `pages`, `supported`, `onArticle`, `articlePath` — is a
code-level option passed at setup, never an environment variable.

## Install: Next.js (app router)

```
npm i @omary98/seo-runtime-next
```

Call `createSeo({ store, pages, supported, articlePath })` once and wire its pieces into the app
router's conventions (`generateMetadata`, `app/sitemap.ts`, `app/robots.ts`) — see
`examples/next-demo`. Redirects run from a `proxy.ts` at the project root built on
`withSeoRedirects`, imported from `@omary98/seo-runtime-next/edge` — never from the package root,
which pulls Node-only modules into the proxy bundle and fails the build.

Next's own router issues a 308 that strips a trailing slash *before* `proxy.ts` ever runs, which
pre-empts a real redirect on any source path with a trailing slash. Set this in `next.config.ts`
so trailing-slash handling goes through `withSeoRedirects` instead:

```ts
const nextConfig: NextConfig = { skipTrailingSlashRedirect: true }
```

## Install: Express

```
npm i @omary98/seo-runtime-express
```

```js
seoRuntime({ store, pages, supported, articlePath })(app)
```

Register it **before** any session or auth middleware: `seoRuntime(...)` reads its own request
bodies (redirects, `POST /api/seo/sync`, `POST /api/articles`) with its own 2 MB stream cap, and
mounting it first means it sees the raw stream rather than one already consumed downstream. See
`examples/express-demo`.

The package also registers `GET /seo-admin`: a minimal panel listing pending hub-approval jobs
with Preview/Approve/Reject/Publish-now buttons. It is secret-protected the same way every other
route is, but since a plain browser visit can't set a custom header, it also accepts the secret
as a query string: `GET /seo-admin?secret=...` (or `Authorization: Bearer ...`). Treat that URL
like a password — it belongs behind an internal link, never a public one.

## Install: Laravel

Composer resolves the package straight from this repository's VCS tag — no separate Packagist
publish:

```
composer config repositories.seo-runtime vcs https://github.com/doitrous/seo-runtime
composer require doitrous/seo-runtime-laravel:^0.2
```

The service provider (`SeoRuntimeServiceProvider`) and the `Seo` facade auto-discover; nothing to
register by hand. Prepend the `seo.redirects` middleware to the `web` group so redirects apply
before the framework's own session/auth stack ever sees the request — in `bootstrap/app.php`
(Laravel 11+):

```php
->withMiddleware(fn (Middleware $m) => $m->prependToGroup('web', \Doitrous\SeoRuntime\Http\Middleware\SeoRedirects::class))
```

The provider registers the hub pull (every 6 h) and the health ping (hourly) on Laravel's own
scheduler — a running `php artisan schedule:work` (or the standard cron entry) is all a host needs;
there is no separate worker to deploy. The first pull happens automatically, on boot, the first
time the app serves a request after migrating (guarded so `artisan` commands and PHPUnit never
trigger it) — `php artisan seo-runtime:pull` still exists if you want to pull on demand.

## Install: WordPress

1. Download `doitrous-seo.zip` from this repository's [releases](../../releases), then upload it
   under Plugins → Add New → Upload Plugin, and activate it.
2. Define the three config values in `wp-config.php`:

   ```php
   define('SEO_HUB_URL', 'https://hub.example.com');
   define('SEO_HUB_SECRET', '...');
   define('SEO_SITE_SLUG', 'my-site');
   ```

3. Apache/FPM on most shared hosts strip the incoming `Authorization` header before PHP sees it.
   If every authenticated route 401s despite a correct secret, add this to `.htaccess`:

   ```
   SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1
   ```

4. Low-traffic sites: the six-hourly snapshot pull and the health ping run on wp-cron, which only
   fires when someone visits. Disable the visit-triggered cron and run a real one instead:

   ```php
   define('DISABLE_WP_CRON', true);   // wp-config.php
   ```

   ```
   */5 * * * * curl -fsS https://my-site.example/wp-cron.php?doing_wp_cron >/dev/null 2>&1
   ```

   (or `*/5 * * * * cd /path/to/wordpress && wp cron event run --due-now`).

5. nginx + PHP-FPM has the same stripped-`Authorization` problem as Apache. Pass the header
   through in the `location ~ \.php$` block:

   ```
   fastcgi_param HTTP_AUTHORIZATION $http_authorization;
   ```

### Receiving articles from the hub

The plugin accepts the hub's `POST /api/articles`, but whether the hub sends articles that way
depends on the adapter the site is configured with on the hub (Dashboard → site → adapter).
Pick one:

- **Adapter type `custom`, URL = the site's root URL.** The hub POSTs every language version to
  `<site URL>/api/articles` with this site's runtime secret (the same `SEO_HUB_SECRET` the plugin
  already has). The plugin stores the article in its own table and lists it in the sitemap; the
  theme renders the page (`doitrous_seo_get_article()`, which also resolves `/<locale>/…` URLs — see "Per-country pages"). A 404/405 from the hub's job
  page means the plugin is not active or the URL is wrong; a 401/403 means the secret differs.
- **Adapter type `wordpress` (site URL, WordPress user, application password, category).** The
  hub publishes real WordPress posts over the REST API (`/wp-json/wp/v2`), writing the
  Yoast/RankMath meta and a per-post hreflang map. Articles do **not** go through the plugin's
  `/api/articles` here, so in this mode the plugin only serves meta/head tags, redirects,
  sitemap/robots and hreflang for what WordPress already owns. Create the application password
  under Users → your admin user → Application Passwords. The plugin registers those meta keys for
  the REST API (WordPress drops unregistered ones) and, from 0.2.3, on a Polylang site sets each
  post's language from `seo_hub_lang` and links the languages as translations from
  `seo_hub_translations` (Polylang free takes no language over REST on its own).

## Per-country pages (0.2.0)

From 0.2.0 a site can serve one page per country for countries that share a language (ar-SA,
ar-AE, ar-LY, ar-EG), each with its own native keyword. The hub turns this on per site (its
`localeUrls` flag) only after the runtime advertises `features: ["localeUrls"]` on the health
ping, which every 0.2.0 package does. Until then nothing changes: a payload without `locale`
behaves exactly as 0.1.6. See `packages/CONTRACT.md`'s "Per-country pages" section for the full
rules.

- The **lead** version of each language (the first one the hub sends, the source) keeps today's
  URL: `/ar/blog/<slug>`, or whatever `articlePath` says.
- Every **other** version of that language is served under the lowercase locale in place of the
  language: `/ar-ae/blog/<slug>`, `/ar-ly/blog/<slug>`. A language served unprefixed gets the
  locale prepended (`/blog/x` → `/en-us/blog/x`). Override with `articleLocalePath(locale, slug)`
  (Laravel `seo-runtime.article_locale_path`, WordPress the `doitrous_seo_article_locale_path`
  filter).
- The runtime stores every version, computes hreflang for all of them (every locale, each
  language → its lead, `x-default` → the source) and lists each in the sitemap.

**What the host site must do:** route `/<locale>/…` to its article view, exactly like
`/<lang>/…`, and look the article up with the runtime's helper, passing the first path segment
unchanged. It returns the lead for a plain language, the locale's own version for a locale, and
null (answer 404) otherwise — including for a lead requested by its locale, which lives at the
language URL only.

| Stack | Article lookup | Path parsing / URL |
|---|---|---|
| core-js | `getArticle(store, langOrLocale, slug)` | `parseLocalePrefix(pathname, supported?)`, `articleVersionPath(article, articlePath, articleLocalePath?)` |
| Next | `seo.article(params.lang, params.slug)`; `seo.articleMetadata(params.lang, params.slug)` for `generateMetadata` (canonical + hreflang) | `parseLocalePrefix` (also from `/edge`), `seo.articleHref(article)` |
| Express | `res.locals.getArticle(req.params.lang, req.params.slug)` | `parseLocalePrefix`, `res.locals.articleHref(article)` |
| Laravel | `Seo::article($lang, $slug)` | `Seo::parseLocalePrefix($path)`, `Seo::articleHref($article)` |
| WordPress | `doitrous_seo_get_article($lang, $slug)` | `doitrous_seo_parse_locale_prefix($path)`, `doitrous_seo_article_version_path($article)` |

A Next `app/[lang]/blog/[slug]/page.tsx` already receives `ar-ae` as `params.lang`; an Express
`app.get('/:lang/blog/:slug', …)` or a Laravel `Route::get('/{lang}/blog/{slug}', …)` likewise —
the only change is to stop treating that segment as a language and pass it to the helper (and,
when the site validates it against its language list, accept a locale whose language is listed;
`parseLocalePrefix(path, supported)` does exactly that check). Render the stored article's
`hreflang` map as the page's alternates (Next's `articleMetadata` does it for you).

A site that keeps articles in its own `SeoStore` must key them by `(externalId, locale)` and make
`findArticleBySlug(langOrLocale, slug)` accept a locale before the hub's flag is turned on.

## IndexNow and the web-vitals beacon

Every package registers `POST /api/seo/indexnow` (this site's own secret): the hub calls it after
publishing a page, and the runtime forwards `{urlList}` to `https://api.indexnow.org/indexnow`
with `settings.indexNowKey` as the key — the runtime never calls IndexNow on its own, and this is
the *only* thing that calls it, so a hub that also called IndexNow directly would double-submit.
(The alternative the ticket allows — the hub calling IndexNow itself — is not implemented here.)

The web-vitals beacon is opt-in and never wired into the head automatically. Include it wherever
you want a page instrumented:

```js
// Express / plain HTML
res.send(html + webVitalsSnippet())   // webVitalsSnippet from @omary98/seo-runtime-core
```

```tsx
// Next
import { SeoWebVitals } from '@omary98/seo-runtime-next'
<SeoWebVitals />
```

```blade
{{-- Laravel --}}
{!! \Doitrous\SeoRuntime\Support\Entities::webVitalsSnippet() !!}
```

```php
<?php echo doitrous_seo_web_vitals_snippet(); ?>
```

It posts LCP/CLS/best-effort INP to this site's own `POST /api/seo/vitals` — a deliberately
anonymous route (a real visitor's browser is not a place to keep this site's secret) — which
attaches the secret server-side and relays the sample to the hub.

## Help index, editorial guidelines and the share block

Express and Laravel render two more pages, unconditionally: `GET /help` (an index of
`settings.helpEntries[]` for the requested language, filterable client-side, with a FAQPage
block) and `GET /editorial-guidelines` (the hub's pre-rendered `settings.editorialGuidelinesHtml`,
or a placeholder when unset). Laravel hosts that already have their own route at either path can
skip registering the package's own by setting `seo-runtime.routes.help` / `.editorial_guidelines`
to `false` in `config/seo-runtime.php` — see CONTRACT.md for the exact contract. Next doesn't
render pages itself; it exports `helpIndexBodyHtml`/`editorialBodyHtml` so a site can render its
own `/help` and `/editorial-guidelines` routes with them, the same way it uses `helpBodyHtml`.

Every author/help/tool page these packages render also gets a server-rendered share block
(WhatsApp/X/Facebook/LinkedIn/copy-link, `navigator.share` as a progressive upgrade) appended to
the body. Express and Laravel default this to `true` (`share: false` / `seo-runtime.share =
false` opts out) since they render the block themselves and can see it's wired in. Next has no
way to verify a site actually included `<ShareBlock/>`, so its `share` option — reported on the
health ping only — **defaults to `false`**; pass `share: true` to `createSeo` once `<ShareBlock/>`
is in place.

## Embeddable tools

`settings.tools[]` pages (`/tools/{slug}`) render a placeholder container the interactive
calculator kit auto-initialises (`.seo-tool-placeholder[data-kind][data-config]`) — copy
`public/seo-tools.js` from [site-template](https://github.com/doitrous/site-template) into the
site's own `public/`; the tool page's body already loads it (`<script src="/seo-tools.js"
defer>`).

The Express and Laravel packages render the same "Embed this calculator" section below every
tool page (once a snapshot has synced — a cold store has no origin to build an absolute iframe
`src` from, so the section is omitted) plus a matching `GET /tools/{slug}/embed` route: the
iframe-able view a copied snippet points at, `noindex, follow` with a canonical back to the real
`/tools/{slug}` page so the embed never competes with it for ranking, and no
`X-Frame-Options`/`frame-ancestors` — any origin may frame it, the browser default. Both the
snippet format and the embed page's resize protocol are copied byte-for-byte from
site-template's `packages/tools/embed.ts` and `app/tools/[slug]/embed/page.tsx`, so a page
embedded from any of these sites behaves identically.

## Releasing

1. Bump the version in `packages/core-js` (`package.json` and `RUNTIME_VERSION` in
   `src/index.ts`), `packages/next`, `packages/express`, `packages/conformance`,
   `packages/laravel/src/SeoManager.php` (`VERSION`) and `packages/wordpress/doitrous-seo.php`
   (header + `DOITROUS_SEO_VERSION`, and `readme.txt`'s stable tag) — one version number across
   all of them, and the same number in the `@omary98/seo-runtime-core` dependency of `-next`,
   `-express` and the examples. Add a `CHANGELOG.md` entry.
2. `git tag vX.Y.Z && git push --tags`. The `publish-npm` workflow tests, builds and publishes the
   three npm packages in dependency order (core, then next, then express), and refuses to publish
   if the tag doesn't match every package's version. The `release-wp` workflow builds
   `doitrous-seo.zip` from `packages/wordpress` and attaches it to the GitHub release for that
   tag, creating the release if it doesn't already exist.
3. Composer needs nothing further: sites already pointed at this VCS repository resolve the new
   tag as soon as they `composer update`.

Publishing uses npm trusted publishing, so there is no npm token to keep or renew. One-time setup,
per package (`@omary98/seo-runtime-core`, `-next`, `-express`): on npmjs.com, open the package's
Settings, and under Trusted Publisher choose GitHub Actions with organization or user `doitrous`,
repository `seo-runtime` and workflow filename `publish-npm.yml`. To re-publish a tag whose
publish failed, run the `publish-npm` workflow by hand from `main` (Actions → publish-npm → Run
workflow) with that tag. The packages publish under `@omary98`, the scope every npm account owns
automatically for its own username, so no organization is needed — `publishConfig.access: public`
in each `package.json` makes the first publish public rather than a paid private package.

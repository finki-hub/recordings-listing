import type { HeadConfig, MarkdownRenderer } from 'vitepress';

import {
  isLanguage,
  languageFromPath,
  languageLocales,
  localizedPath,
  stripLanguagePrefix,
  translations,
} from './i18n.ts';
import { shouldShowLearnifyCallout } from './theme/learnify-callout.ts';

const permalinkPattern = /^Permalink to “(?<capture1>.*)”$/u;
const leadingSlashesPattern = /^\/+/u;
const markdownExtensionPattern = /\.md$/iu;
const coursePagePattern = /^courses\/semester-\d+\/(?!index\.md$)[^/]+\.md$/u;
const indexHtmlPattern = /(?<=^|\/)index\.html$/u;
const semesterPattern = /^courses\/semester-(?<number>\d+)\//u;
const htmlExtensionPattern = /\.html$/u;

const productionOrigin = 'https://recordings.finki-hub.com';

// Cloudflare Pages answers `/page.html` and `/dir/index.html` with a redirect to
// `/page` and `/dir/`, so published URLs use those forms.
export const cleanUrl = (url: string): string =>
  url.replace(indexHtmlPattern, '').replace(htmlExtensionPattern, '');

type SitemapLink = {
  hreflang?: string;
  lang: string;
  url: string;
};

// Sitemap entries use the same URLs and language alternates as the page heads.
export const cleanSitemapItems = <
  T extends { links?: SitemapLink[]; url: string },
>(
  items: T[],
): T[] =>
  items.map((item) => {
    const links = item.links?.map((link) => ({
      ...link,
      url: cleanUrl(link.url),
    }));
    const fallback = links?.find((link) => link.lang === 'mk');
    return {
      ...item,
      links:
        links && fallback
          ? [
              ...links,
              { ...fallback, hreflang: 'x-default', lang: 'x-default' },
            ]
          : links,
      url: cleanUrl(item.url),
    };
  });

export const addFrontmatterKeywords = (md: MarkdownRenderer) => {
  md.core.ruler.push('localized-permalink-labels', (state) => {
    const env = state.env as { relativePath?: string };
    const t = translations[languageFromPath(env.relativePath ?? '')];
    for (const token of state.tokens) {
      if (token.type !== 'inline') continue;
      const children = token.children ?? [];
      for (const child of children) {
        if (!(
          child.type === 'link_open' &&
          child.attrGet('class') === 'header-anchor'
        )) {
          continue;
        }

        const title = String(child.attrGet('aria-label') ?? '').replace(
          permalinkPattern,
          '$<capture1>',
        );
        child.attrSet(
          'aria-label',
          t.theme.permalink.replace('{title}', () => title),
        );
      }
    }
  });
  md.core.ruler.push('frontmatter-keywords', (state) => {
    const env = state.env as { frontmatter?: { keywords?: unknown } };
    const keywords = env.frontmatter?.keywords;
    if (!Array.isArray(keywords) || keywords.length === 0) return;

    // Keep aliases in the page-level search section instead of the final one
    // (often Notes), while hiding them from the rendered course page.
    const headingCloseIndex = state.tokens.findIndex(
      (token) => token.type === 'heading_close' && token.tag === 'h1',
    );
    if (headingCloseIndex === -1) return;

    const insertedToken = new state.Token('html_block', '', 0);
    insertedToken.content = `<div style="display:none">${keywords.join(' ')}</div>`;
    state.tokens.splice(headingCloseIndex + 1, 0, insertedToken);
  });

  md.core.ruler.push('learnify-callout-after-title', (state) => {
    if (
      !shouldShowLearnifyCallout(
        (state.env as { relativePath?: string }).relativePath,
      )
    )
      return;

    const headingCloseIndex = state.tokens.findIndex(
      (token) => token.type === 'heading_close' && token.tag === 'h1',
    );
    if (headingCloseIndex === -1) return;

    const insertedToken = new state.Token('html_block', '', 0);
    insertedToken.content = '<LearnifyCourseCallout />\n';
    state.tokens.splice(headingCloseIndex + 1, 0, insertedToken);
  });
};

// A course page describes its own recordings; other pages use the site's text.
export const pageDescription = (
  relativePath: string,
  title: string | undefined,
): string => {
  const language = languageFromPath(relativePath);
  const t = translations[language];
  const route = stripLanguagePrefix(relativePath.replaceAll('\\', '/'));
  return title && coursePagePattern.test(route)
    ? t.coursePage.replace('{course}', () => title)
    : t.description;
};

// Social titles match the document title: `Page · Site`, or the site alone.
export const pageTitle = (
  relativePath: string,
  title: string | undefined,
): string => {
  const t = translations[languageFromPath(relativePath)];
  return title && title !== t.title ? `${title} · ${t.title}` : t.title;
};

// Home > Semester N > Course, for course pages; nothing for other pages.
const breadcrumbTags = (
  relativePath: string,
  title: string | undefined,
  url: string,
): HeadConfig[] => {
  const language = languageFromPath(relativePath);
  const route = stripLanguagePrefix(relativePath.replaceAll('\\', '/'));
  const semester = semesterPattern.exec(route)?.groups?.['number'];
  if (!title || !semester || !coursePagePattern.test(route)) return [];

  const t = translations[language];
  const items = [
    [t.title, productionOrigin + localizedPath('/', language)],
    [
      t.semester.replace('{number}', () => semester),
      productionOrigin +
        localizedPath(`/courses/semester-${semester}/`, language),
    ],
    [title, url],
  ];
  const breadcrumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, item], index) => ({
      '@type': 'ListItem',
      item,
      name,
      position: index + 1,
    })),
  };
  // `<` becomes its JSON escape, so the data cannot end the script element.
  const json = JSON.stringify(breadcrumbs).replaceAll('<', () => '\\u003C');
  return [['script', { type: 'application/ld+json' }, json]];
};

export const pageHeadTags = (
  relativePath: string,
  title?: string,
): HeadConfig[] => {
  const route = relativePath
    .replaceAll('\\', '/')
    .replace(leadingSlashesPattern, '')
    .replace(markdownExtensionPattern, '.html');
  const alternateRoute = `/${cleanUrl(stripLanguagePrefix(route))}`;
  const url =
    productionOrigin +
    localizedPath(alternateRoute, languageFromPath(relativePath));

  const language = languageFromPath(relativePath);
  const t = translations[language];
  const socialTitle = pageTitle(relativePath, title);
  const description = pageDescription(relativePath, title);
  return [
    ['meta', { content: t.brand, name: 'author' }],
    ['meta', { content: t.brand, property: 'og:site_name' }],
    ['meta', { content: socialTitle, property: 'og:title' }],
    ['meta', { content: description, property: 'og:description' }],
    [
      'meta',
      {
        content: languageLocales[language].replace('-', '_'),
        property: 'og:locale',
      },
    ],
    ['meta', { content: socialTitle, name: 'twitter:title' }],
    ['meta', { content: description, name: 'twitter:description' }],
    ...Object.keys(translations)
      .filter(isLanguage)
      .map((code): HeadConfig => [
        'link',
        {
          href: productionOrigin + localizedPath(alternateRoute, code),
          hreflang: code,
          rel: 'alternate',
        },
      ]),
    [
      'link',
      {
        href: productionOrigin + localizedPath(alternateRoute, 'mk'),
        hreflang: 'x-default',
        rel: 'alternate',
      },
    ],
    ['link', { href: url, rel: 'canonical' }],
    ['meta', { content: url, property: 'og:url' }],
    ...breadcrumbTags(relativePath, title, url),
  ];
};

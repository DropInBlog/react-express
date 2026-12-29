import { Request, Response, NextFunction, RequestHandler } from 'express';
import {
  createDropInBlogCore,
  DropInBlogConfig,
  buildHeadDescriptors,
  normalizePathname,
  type HeadDescriptor,
} from '@dropinblog/react-core';
import { renderHeadTags } from './utils';

export interface DropInBlogExpressOptions extends DropInBlogConfig {
  /** Public URL of the blog, for when a proxy changes the Host header. Defaults to DROPINBLOG_BLOG_URL. */
  blogUrl?: string;
  renderHtml?: (options: {
    content: string;
    headDescriptors: HeadDescriptor[];
    pathname: string;
  }) => string;
  onError?: (error: Error, req: Request, res: Response) => void;
  notFoundHandler?: RequestHandler;
}

function getRequestOrigin(req: Request): string | undefined {
  const host = req.get('host');
  if (!host) return undefined;
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  // Chained proxies can send a list, such as "https, http"; the first is the visitor's
  const proto = req.get('x-forwarded-proto')?.split(',')[0].trim() || (isLocal ? 'http' : 'https');
  return `${proto}://${host}`;
}

export function createDropInBlogExpressMiddleware(
  options: DropInBlogExpressOptions = {}
): RequestHandler {
  const {
    renderHtml,
    onError,
    notFoundHandler,
    blogUrl: configuredBlogUrl = process.env.DROPINBLOG_BLOG_URL,
    ...config
  } = options;
  let core = createDropInBlogCore(config);
  let coreBlogUrl: string | undefined;
  const resolvedConfig = core.config;

  // The API builds every link from the blog's address and saves it as the Blog URL
  // when none is set, so every request sends it. A new address gets a new core, so
  // the cache never serves a page whose links point at another host.
  const getCore = (req: Request) => {
    const origin = getRequestOrigin(req);
    const blogUrl = configuredBlogUrl || (origin && `${origin}${resolvedConfig.basePath}`);
    if (blogUrl && blogUrl !== coreBlogUrl) {
      core = createDropInBlogCore({
        ...config,
        fetchImpl: (input, init) => {
          const url = new URL(input as string);
          url.searchParams.set('blogurl', blogUrl);
          return resolvedConfig.fetchImpl(url.toString(), init);
        },
      });
      coreBlogUrl = blogUrl;
    }
    return core;
  };

  const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const basePathPattern = escapeRegExp(resolvedConfig.basePath);
  const sitemapPath = normalizePathname(`${resolvedConfig.basePath}/sitemap.xml`);
  const feedPattern = new RegExp(
    `^${basePathPattern}/feed(?:\\.(?:xml|rss))?/?$`,
    'i'
  );
  const categoryFeedPattern = new RegExp(
    `^${basePathPattern}/feed/category/([^/]+)(?:\.(?:xml|rss))?/?$`,
    'i'
  );
  const authorFeedPattern = new RegExp(
    `^${basePathPattern}/feed/author/([^/]+)(?:\.(?:xml|rss))?/?$`,
    'i'
  );

  return async (req: Request, res: Response, next: NextFunction) => {
    const { router, client } = getCore(req);
    const rawPath = req.originalUrl?.split('?')[0] ?? req.path;
    const pathname = normalizePathname(rawPath);

    const sendXmlResponse = async (
      fetcher: () => Promise<{
        content_type?: string;
        sitemap?: string;
        feed?: string;
        body_html?: string;
      }>,
      notFoundMessage: string
    ) => {
      const payload = await fetcher();
      const content = payload.sitemap ?? payload.feed ?? payload.body_html;
      if (!content) {
        res.status(404).send(notFoundMessage);
        return true;
      }
      res.setHeader(
        'Content-Type',
        payload.content_type ?? 'application/xml; charset=utf-8'
      );
      res.send(content);
      return true;
    };

    try {
      if (pathname === sitemapPath) {
        await sendXmlResponse(() => client.fetchSitemap(), 'Sitemap not available');
        return;
      }

      if (feedPattern.test(pathname)) {
        await sendXmlResponse(() => client.fetchFeed(), 'Feed not available');
        return;
      }

      const categoryFeedMatch = categoryFeedPattern.exec(pathname);
      if (categoryFeedMatch) {
        const slug = decodeURIComponent(categoryFeedMatch[1]);
        await sendXmlResponse(
          () => client.fetchCategoryFeed(slug),
          `No feed available for category "${slug}"`
        );
        return;
      }

      const authorFeedMatch = authorFeedPattern.exec(pathname);
      if (authorFeedMatch) {
        const slug = decodeURIComponent(authorFeedMatch[1]);
        await sendXmlResponse(
          () => client.fetchAuthorFeed(slug),
          `No feed available for author "${slug}"`
        );
        return;
      }

      const match = router.match(pathname);

      if (!match) {
        if (notFoundHandler) {
          return notFoundHandler(req, res, next);
        }
        return next();
      }

      // ?preview carries the token from the admin's Preview Post link for a draft or scheduled post
      const preview = typeof req.query.preview === 'string' ? req.query.preview : undefined;
      const payload =
        preview && match.kind === 'post' && match.params?.slug
          ? await client.fetchPost(match.params.slug, { preview })
          : (await router.resolve(pathname)).payload;

      const content = payload.body_html ?? '';
      const headDescriptors = buildHeadDescriptors(
        payload.head_data,
        payload.head_items
      );

      if (renderHtml) {
        const html = renderHtml({ content, headDescriptors, pathname });
        res.setHeader('Content-Type', 'text/html');
        return res.send(html);
      }

      const headTags = renderHeadTags(headDescriptors);

      const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    ${headTags}
  </head>
  <body>
    <div id="dropinblog-content">${content}</div>
  </body>
</html>`;

      res.setHeader('Content-Type', 'text/html');
      res.send(html);
    } catch (error) {
      // The core client throws `DropInBlog request failed (404): ...` for a missing
      // post, category or author (or a draft without a valid preview token); treat
      // it like an unmatched path instead of a server error
      if (error instanceof Error && /\(404\)/.test(error.message)) {
        if (notFoundHandler) {
          return notFoundHandler(req, res, next);
        }
        return next();
      }

      if (onError) {
        return onError(error as Error, req, res);
      }

      console.error('DropInBlog SSR error:', error);
      res.status(500).send('Internal Server Error');
    }
  };
}

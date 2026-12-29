# @dropinblog/react-express

Express SSR middleware for integrating DropInBlog with your Express application.

## Features

- **Server-side rendering** – Render DropInBlog content on the server for SEO and performance
- **Express middleware** – Easy integration with Express apps
- **Customizable HTML** – Full control over rendered HTML templates
- **Automatic routing** – Handles blog routes automatically
- **Built on react-core** – Uses `@dropinblog/react-core` under the hood

## Installation

```bash
npm install @dropinblog/react-express @dropinblog/react-core
# or
yarn add @dropinblog/react-express @dropinblog/react-core
```

Your project also needs `express`, `react` and `react-dom`.

## Configuration

Set your credentials in the environment (recommended):

```bash
DROPINBLOG_BLOG_ID=your_dropinblog_blog_id
DROPINBLOG_API_KEY=your_dropinblog_api_key
```

Use a public API key, and don't add the `VITE_` prefix: only your server reads these variables.

Express doesn't read `.env` files on its own. Start your server with Node's `--env-file` option (Node.js 20.6 or later):

```bash
node --env-file=.env server.js
```

Or install the [dotenv](https://www.npmjs.com/package/dotenv) package and add `import 'dotenv/config';` at the top of your server file. Without the variables, the server stops at startup with `A DropInBlog blogId is required`.

## Basic Usage

Add the middleware before any route that serves your React app's `index.html`. Otherwise, that route answers `/blog` first and visitors never see the blog.

```typescript
// server.js
import path from 'node:path';
import express from 'express';
import { createDropInBlogExpressMiddleware } from '@dropinblog/react-express';

const app = express();

// Add DropInBlog middleware for all /blog routes
app.use('/blog', createDropInBlogExpressMiddleware({
  basePath: '/blog',
  notFoundHandler: (req, res) => {
    res.status(404).send('Page not found');
  },
}));

// Then serve your built React app
app.use(express.static('dist'));
app.use((req, res) => res.sendFile(path.resolve('dist/index.html')));

app.listen(3000);
```

The package renders only the blog pages, not your React app. Each blog page is its own HTML document with the post and its SEO tags, without your site's header, navigation or styles. To add them, use a [custom HTML template](#custom-html-template). Link to the blog with a plain `<a href="/blog">`, not a client-side router link, so the browser requests the page from your server.

### Blog URL

DropInBlog builds your blog's links, feeds and sitemap from its public address. If your blog has no Blog URL yet, DropInBlog saves the first public address that loads the blog, so open it on your real domain first.

The middleware reads the address from the request's `Host` and `X-Forwarded-Proto` headers. If your proxy changes the `Host` header, as nginx does by default, set the address yourself:

```bash
DROPINBLOG_BLOG_URL=https://www.example.com/blog
```

## Advanced Usage

### Custom HTML Template

Provide your own HTML rendering function:

```typescript
import { createDropInBlogExpressMiddleware, renderHeadTags } from '@dropinblog/react-express';

app.use('/blog', createDropInBlogExpressMiddleware({
  basePath: '/blog',
  renderHtml: ({ content, headDescriptors, pathname }) => {
    const headTags = renderHeadTags(headDescriptors);

    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    ${headTags}
    <link rel="stylesheet" href="/styles.css">
  </head>
  <body>
    <header>
      <nav>
        <a href="/">Home</a>
        <a href="/blog">Blog</a>
      </nav>
    </header>
    <main>
      <div id="dropinblog-content">${content}</div>
    </main>
    <footer>
      <p>&copy; 2024 My Company</p>
    </footer>
    <script src="/app.js"></script>
  </body>
</html>`;
  }
}));
```

### Error Handling

Handle errors with a custom error handler:

```typescript
app.use('/blog', createDropInBlogExpressMiddleware({
  basePath: '/blog',
  onError: (error, req, res) => {
    console.error('DropInBlog error:', error);
    res.status(500).render('error', {
      message: 'Failed to load blog content',
      error
    });
  }
}));
```

### Custom 404 Handler

Provide a custom handler for non-matching routes and for posts, categories or authors that don't exist. Without one, those requests fall through to `next()`, so your app's own 404 handling applies. If your app serves `index.html` for every other path, set a handler, or a missing post shows your React app with a `200` status:

```typescript
app.use('/blog', createDropInBlogExpressMiddleware({
  basePath: '/blog',
  notFoundHandler: (req, res, next) => {
    res.status(404).render('404', {
      path: req.path
    });
  }
}));
```

## API Reference

### `createDropInBlogExpressMiddleware(options)`

Creates an Express middleware function for rendering DropInBlog content.

#### Options

- `basePath` (string, optional): Base path for blog routes. Default: `/blog`
- `blogId` (string, optional): Your DropInBlog blog ID. Defaults to `DROPINBLOG_BLOG_ID` env var
- `apiKey` (string, optional): Your DropInBlog API key. Defaults to `DROPINBLOG_API_KEY` env var
- `blogUrl` (string, optional): Public URL of your blog, such as `https://www.example.com/blog`. Defaults to `DROPINBLOG_BLOG_URL` env var, then to the address of the request
- `cacheTtlMs` (number, optional): Cache TTL in milliseconds. Default: `300000` (5 minutes)
- `renderHtml` (function, optional): Custom HTML rendering function
- `onError` (function, optional): Custom error handler
- `notFoundHandler` (RequestHandler, optional): Custom 404 handler, also used when the API returns 404 (defaults to `next()`)

### Utility Functions

#### `renderHeadTags(descriptors: HeadDescriptor[]): string`

Converts head descriptors to HTML string.

#### `renderHtmlTemplate(options: HtmlTemplateOptions): string`

Renders a complete HTML document with the provided options.

#### `escapeHtml(str: string): string`

Escapes HTML special characters.

## Supported Routes

The middleware automatically handles these route patterns (with `/blog` as the base path):

- `/blog` - Main blog listing
- `/blog/page/{page}` - Paginated blog listing
- `/blog/category/{slug}` - Category listing
- `/blog/category/{slug}/page/{page}` - Paginated category listing
- `/blog/author/{slug}` - Author listing
- `/blog/author/{slug}/page/{page}` - Paginated author listing
- `/blog/{post-slug}` - Individual blog post
- `/blog/sitemap.xml` - XML sitemap generated by DropInBlog
- `/blog/feed` - Main RSS feed
- `/blog/feed/category/{slug}` - Category RSS feed
- `/blog/feed/author/{slug}` Author RSS feed

## Requirements

- Node.js >= 18
- React >= 18.2
- Express >= 4.18

## License

MIT © DropInBlog

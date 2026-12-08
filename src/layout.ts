export const SITE_URL = "https://statuscode.app";
export const SITE_NAME = "statuscode.app";
export const GITHUB_URL = "https://github.com/armiiller/http-status-codes-hono";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const ICON_COPY = `<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path fill="currentColor" d="M5 1.5A1.5 1.5 0 0 1 6.5 0h7A1.5 1.5 0 0 1 15 1.5v7a1.5 1.5 0 0 1-1.5 1.5H12V8.5h1.5v-7h-7V3H5V1.5Z"/><path fill="currentColor" d="M1 6.5A1.5 1.5 0 0 1 2.5 5h7A1.5 1.5 0 0 1 11 6.5v7A1.5 1.5 0 0 1 9.5 15h-7A1.5 1.5 0 0 1 1 13.5v-7Zm1.5 0v7h7v-7h-7Z"/></svg>`;
const ICON_GITHUB = `<svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>`;

export function copyButton(text: string, label: string, id?: string): string {
  const idAttr = id ? ` id="${id}"` : "";
  return `<button type="button" class="icon-btn"${idAttr} data-copy="${escapeHtml(text)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${ICON_COPY}</button>`;
}

export function codeBlock(command: string): string {
  return `<div class="snippet"><pre><code>${escapeHtml(command)}</code></pre>${copyButton(command, "Copy command")}</div>`;
}

// Any element with data-copy="..." copies that text when clicked.
const COPY_SCRIPT = `
document.addEventListener("click", function (e) {
  var btn = e.target.closest("[data-copy]");
  if (!btn) return;
  var text = btn.getAttribute("data-copy");
  if (!navigator.clipboard) return;
  navigator.clipboard.writeText(text).then(function () {
    btn.classList.add("copied");
    setTimeout(function () { btn.classList.remove("copied"); }, 1200);
  }, function () {});
});
`;

export interface NavLink {
  href: string;
  label: string;
}

export interface LayoutOptions {
  title: string;
  description: string;
  // Path for the canonical/og:url link, e.g. "/" or "/dynamic".
  path: string;
  nav: NavLink[];
  main: string;
  script?: string;
  jsonLd?: string;
  noindex?: boolean;
}

export function renderLayout(options: LayoutOptions): string {
  const { title, description, path, nav, main, script, jsonLd, noindex } = options;
  const url = `${SITE_URL}${path}`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <meta name="description" content="${description}">
    <meta name="color-scheme" content="light dark">${noindex ? `\n    <meta name="robots" content="noindex">` : ""}
    <link rel="canonical" href="${url}" />
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="manifest" href="/site.webmanifest" />

    <meta property="og:type" content="website">
    <meta property="og:site_name" content="${SITE_NAME}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:url" content="${url}">

    <meta name="twitter:card" content="summary">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">

    <link rel="stylesheet" href="/app.css" />${jsonLd ? `\n    <script type="application/ld+json">${jsonLd}</script>` : ""}
  </head>
  <body>
    <a class="skip" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="wrap header-inner">
        <a class="brand" href="/" aria-label="statuscode.app home">
          <span class="brand-mark" aria-hidden="true">200</span>
          <span>statuscode<span class="muted">.app</span></span>
        </a>
        <nav aria-label="Primary">
          ${nav.map((link) => `<a href="${link.href}">${link.label}</a>`).join("\n          ")}
          <a class="nav-gh" href="${GITHUB_URL}" rel="noopener">${ICON_GITHUB}<span>GitHub</span></a>
        </nav>
      </div>
    </header>

    <main id="main">
${main}
    </main>

    <footer class="site-footer">
      <div class="wrap footer-inner">
        <p>Built by <a href="https://austinmiller.dev">Austin Miller</a>. Runs on <a href="https://workers.cloudflare.com" rel="noopener">Cloudflare Workers</a>. Source on <a href="${GITHUB_URL}" rel="noopener">GitHub</a>.</p>
        <p class="muted"><a href="/llms.txt">llms.txt</a> &middot; No request data stored</p>
      </div>
    </footer>

    <script>${COPY_SCRIPT}${script ?? ""}</script>
  </body>
</html>`;
}

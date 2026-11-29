'use strict';
// Browser-only rendering; no Node or IPC bridge access needed.
(() => {
const { marked, hljs, DOMPurify } = window;
marked.setOptions({
  gfm: true,
  breaks: false,
});

// Links that keep a target attribute must not expose window.opener.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('target')) {
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

// Custom renderer: syntax-highlight fenced code blocks with highlight.js.
// marked v18's Renderer.code receives a single token: { text, lang, escaped }.
const renderer = new marked.Renderer();
renderer.code = ({ text: code, lang: infoString }) => {
  const lang = (infoString || '').trim().split(/\s+/)[0];
  let highlighted;
  let langClass = 'hljs';
  if (lang && hljs.getLanguage(lang)) {
    highlighted = hljs.highlight(code, { language: lang }).value;
    langClass += ` language-${lang.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  } else {
    highlighted = hljs.highlightAuto(code).value;
  }
  const label = lang ? `<span class="code-lang">${escapeHtml(lang)}</span>` : '';
  // Copy is wired via delegated click handling in app.js (reading this
  // button's sibling <code> textContent) rather than an inline handler —
  // the app's CSP has no 'unsafe-inline' for script-src.
  const copyBtn =
    '<button type="button" class="code-copy-btn" aria-label="Copy code"><svg viewBox="0 0 24 24" width="13" height="13"><path d="M8 8V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3M8 8H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3M8 8h7a1 1 0 0 1 1 1v7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
  return `<div class="code-block"><div class="code-block-header">${label}${copyBtn}</div><pre class="${langClass}"><code>${highlighted}</code></pre></div>`;
};

function renderMarkdown(text) {
  const raw = marked.parse(text ?? '', { renderer });
  return DOMPurify.sanitize(raw, { ADD_ATTR: ['target'] });
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}


window.markdown = Object.freeze({ renderMarkdown, escapeHtml });
})();

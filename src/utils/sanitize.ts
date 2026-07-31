/**
 * Sanitização defensiva pra qualquer HTML que vai pro v-html.
 *
 * Conteúdo do banco (storeIcon, banner, blog, página Sobre) é editado pelo
 * admin do tenant via ERP. Sem sanitização, um admin malicioso (ou um admin
 * comprometido) poderia injetar `<script>` no storefront público e roubar
 * sessão/cookies/cartões de TODOS os clientes finais.
 *
 * Dois presets:
 *  - `sanitizeIcon`: SVG inline simples (sem JS, sem foreignObject).
 *  - `sanitizeRich`:  HTML rich text de banner/blog/página (tags semânticas,
 *                     sem <script>, <iframe>, on*, javascript:).
 */
import DOMPurify from 'dompurify';

const SVG_ALLOWED = [
  'svg', 'path', 'g', 'circle', 'rect', 'ellipse', 'line', 'polyline', 'polygon',
  'defs', 'linearGradient', 'radialGradient', 'stop', 'mask', 'use', 'title',
];
const SVG_ALLOWED_ATTRS = [
  'viewBox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
  'points', 'transform', 'opacity', 'class', 'id', 'offset', 'stop-color', 'stop-opacity',
  'gradientUnits', 'xmlns',
];

const RICH_ALLOWED_TAGS = [
  'p', 'br', 'strong', 'em', 'b', 'i', 'u', 'a', 'img', 'span', 'div',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote',
  'code', 'pre', 'hr', 'figure', 'figcaption',
];
const RICH_ALLOWED_ATTRS = ['href', 'src', 'alt', 'title', 'class', 'target', 'rel'];

export function sanitizeIcon(html: string): string {
  if (!html) return '';
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS:  SVG_ALLOWED,
    ALLOWED_ATTR:  SVG_ALLOWED_ATTRS,
    USE_PROFILES:  { svg: true, svgFilters: false },
    FORBID_TAGS:   ['script', 'foreignObject', 'iframe'],
    FORBID_ATTR:   ['onload', 'onerror', 'onclick'],
  });
}

export function sanitizeRich(html: string): string {
  if (!html) return '';
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: RICH_ALLOWED_TAGS,
    ALLOWED_ATTR: RICH_ALLOWED_ATTRS,
    FORBID_TAGS:  ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR:  ['onload', 'onerror', 'onclick', 'onmouseover', 'style'],
    ALLOW_DATA_ATTR: false,
  });
}

/**
 * Sanitização para descrição rica de produto (PDP).
 * Permite as tags semânticas + <img> + <iframe> de YouTube/Vimeo.
 *
 * Usa hook do DOMPurify pra restringir iframes apenas a domínios trusted —
 * sem isso o admin poderia embutir iframe de qualquer lugar (clickjacking,
 * tracking, malware).
 */
const PRODUCT_ALLOWED_TAGS = [
  ...RICH_ALLOWED_TAGS,
  'iframe', 'video', 'source',
];
const PRODUCT_ALLOWED_ATTRS = [
  ...RICH_ALLOWED_ATTRS,
  'width', 'height', 'frameborder', 'allow', 'allowfullscreen',
  'controls', 'poster', 'loop', 'muted', 'autoplay', 'preload', 'type',
];

const TRUSTED_IFRAME_HOSTS = [
  'www.youtube.com', 'youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com',
  'player.vimeo.com', 'vimeo.com',
];

let _hookRegistered = false;
function ensureIframeHook() {
  if (_hookRegistered) return;
  _hookRegistered = true;
  DOMPurify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName === 'iframe') {
      const src = (node as HTMLIFrameElement).getAttribute('src') || '';
      try {
        const u = new URL(src);
        if (!TRUSTED_IFRAME_HOSTS.includes(u.hostname)) {
          // Domínio não confiável → remove o iframe inteiro
          node.parentNode?.removeChild(node);
        }
      } catch {
        // src inválido → remove
        node.parentNode?.removeChild(node);
      }
    }
  });
}

export function sanitizeProduct(html: string): string {
  if (!html) return '';
  ensureIframeHook();
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: PRODUCT_ALLOWED_TAGS,
    ALLOWED_ATTR: PRODUCT_ALLOWED_ATTRS,
    FORBID_TAGS:  ['script', 'object', 'embed', 'form', 'input', 'button'],
    FORBID_ATTR:  ['onload', 'onerror', 'onclick', 'onmouseover', 'style'],
    ALLOW_DATA_ATTR: false,
  });
}

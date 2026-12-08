// Reads a mark: a minimal XML tokenizer that re-serialises the SVG's content, no DOM.

export class MarkError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
    this.name = "MarkError";
  }
}

export interface Mark {
  viewBox: [number, number, number, number];
  inner: string;
  ids: string[];
}

const REFUSED: Record<string, string> = {
  text: "<text> needs fonts the renderer does not have; convert the text to outlines",
  tspan: "<tspan> needs fonts the renderer does not have; convert the text to outlines",
  textPath: "<textPath> needs fonts the renderer does not have; convert the text to outlines",
  script: "<script> is not allowed in a mark",
  foreignObject: "<foreignObject> cannot be rendered; draw it as SVG shapes",
};
// Root attributes that paint, moved onto a wrapper <g> so they still apply.
const INHERITED =
  /^(fill|fill-opacity|fill-rule|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|stroke-dasharray|stroke-dashoffset|stroke-opacity|opacity|color|style|clip-rule|shape-rendering|vector-effect)$/;

interface Attr {
  name: string;
  value: string; // raw, entities kept, safe inside double quotes
}

// The ">" that ends the tag at i; a ">" inside a quoted attribute value is legal XML and does not.
function tagEnd(text: string, i: number): number {
  let quote = "";
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j]!;
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === ">") return j;
  }
  return -1;
}

function parseAttrs(src: string, path: string): Attr[] {
  const attrs: Attr[] = [];
  const re = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = re.exec(src))) {
    if (src.slice(last, m.index).trim() !== "") throw new MarkError(path, `cannot read the attributes "${src.trim()}"`);
    const value = m[3] ?? m[4]!.replace(/"/g, "&quot;");
    attrs.push({ name: m[1]!, value });
    last = re.lastIndex;
  }
  if (src.slice(last).trim() !== "") throw new MarkError(path, `cannot read the attributes "${src.trim()}"`);
  return attrs;
}

function checkUrls(text: string, path: string): void {
  if (/@import/i.test(text)) throw new MarkError(path, "@import in <style> loads an outside file; inline it");
  if (/url\(\s*['"]?(?!#)/i.test(text))
    throw new MarkError(path, "url(...) points outside the file; only url(#id) works");
}

function serialiseAttrs(attrs: Attr[]): string {
  return attrs.map((a) => ` ${a.name}="${a.value}"`).join("");
}

function numbers(s: string): number[] {
  return s
    .trim()
    .split(/[\s,]+/)
    .map(Number);
}

function length(v: string | undefined): number | null {
  if (v === undefined) return null;
  const m = /^\s*([0-9.eE+-]+)\s*(px)?\s*$/.exec(v);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseMark(text: string, path: string): Mark {
  let i = 0;
  let out = "";
  const stack: string[] = [];
  const ids: string[] = [];
  let rootAttrs: Attr[] | null = null;
  let rootDone = false;
  let skip = 0; // depth inside an element dropped for its namespace prefix
  let inStyle = false;
  while (i < text.length) {
    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end < 0) throw new MarkError(path, "a comment is not closed");
      i = end + 3;
      continue;
    }
    if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i + 2);
      if (end < 0) throw new MarkError(path, "a <? ?> declaration is not closed");
      i = end + 2;
      continue;
    }
    if (text.startsWith("<![CDATA[", i)) {
      const end = text.indexOf("]]>", i);
      if (end < 0) throw new MarkError(path, "a CDATA section is not closed");
      const chunk = text.slice(i, end + 3);
      if (inStyle) checkUrls(chunk, path);
      if (rootAttrs && !rootDone && skip === 0) out += chunk;
      i = end + 3;
      continue;
    }
    if (text.startsWith("<!", i)) {
      const end = text.indexOf(">", i);
      const decl = text.slice(i, end + 1);
      if (end < 0 || decl.includes("[")) throw new MarkError(path, "a DOCTYPE with entities is not allowed");
      i = end + 1;
      continue;
    }
    if (text[i] === "<") {
      const end = tagEnd(text, i);
      if (end < 0) throw new MarkError(path, "a tag is not closed");
      const raw = text.slice(i + 1, end);
      i = end + 1;
      if (raw.startsWith("/")) {
        const name = raw.slice(1).trim();
        const open = stack.pop();
        if (open !== name) throw new MarkError(path, `</${name}> closes <${open ?? "nothing"}>`);
        if (name === "style") inStyle = false;
        if (stack.length === 0) {
          rootDone = true;
          continue;
        }
        if (skip > 0) {
          if (stack.length < skip) skip = 0;
          continue;
        }
        out += `</${name}>`;
        continue;
      }
      const selfClosing = raw.endsWith("/");
      const body = selfClosing ? raw.slice(0, -1) : raw;
      const nameMatch = /^([^\s/>]+)/.exec(body);
      if (!nameMatch) throw new MarkError(path, `cannot read the tag <${raw}>`);
      const name = nameMatch[1]!;
      const attrs = parseAttrs(body.slice(name.length), path);
      if (rootDone) throw new MarkError(path, "content after the closing </svg>");
      if (!rootAttrs) {
        if (name !== "svg") throw new MarkError(path, `the root element is <${name}>, not <svg>`);
        rootAttrs = attrs;
        if (selfClosing) rootDone = true;
        else stack.push(name);
        continue;
      }
      const refused = REFUSED[name];
      if (refused) throw new MarkError(path, refused);
      if (!selfClosing) stack.push(name);
      if (skip > 0) continue;
      if (name.includes(":")) {
        // Editor metadata such as <sodipodi:namedview>: no namespace for it in the output.
        if (!selfClosing) skip = stack.length;
        continue;
      }
      const kept: Attr[] = [];
      for (const a of attrs) {
        if (a.name === "xlink:href") a.name = "href";
        if (a.name.includes(":") && !a.name.startsWith("xml:")) continue;
        if (a.name === "href" && !/^(#|data:image\/(png|jpeg);base64,)/.test(a.value.trim()))
          throw new MarkError(path, `href="${a.value}" points outside the file; embed it or reference an id`);
        if (a.name === "id") ids.push(a.value);
        if (a.name === "style" || /url\(/i.test(a.value)) checkUrls(a.value, path);
        kept.push(a);
      }
      if (name === "style" && !selfClosing) inStyle = true;
      out += `<${name}${serialiseAttrs(kept)}${selfClosing ? "/>" : ">"}`;
      continue;
    }
    const next = text.indexOf("<", i);
    const chunk = text.slice(i, next < 0 ? text.length : next);
    i = next < 0 ? text.length : next;
    if (!rootAttrs) {
      if (chunk.trim() !== "") throw new MarkError(path, "text before the <svg> element");
      continue;
    }
    if (inStyle) checkUrls(chunk, path);
    if (!rootDone && skip === 0) out += chunk;
  }
  if (!rootAttrs) throw new MarkError(path, "no <svg> element");
  if (!rootDone) throw new MarkError(path, "<svg> is not closed");

  const attr = (n: string) => rootAttrs!.find((a) => a.name === n)?.value;
  let viewBox: [number, number, number, number];
  const vb = attr("viewBox");
  if (vb !== undefined) {
    const n = numbers(vb);
    if (n.length !== 4 || !n.every(Number.isFinite) || n[2]! <= 0 || n[3]! <= 0)
      throw new MarkError(path, `viewBox="${vb}" is not four numbers with a positive width and height`);
    viewBox = n as [number, number, number, number];
  } else {
    const w = length(attr("width"));
    const h = length(attr("height"));
    if (w === null || h === null) throw new MarkError(path, "the SVG has no viewBox and no numeric width/height");
    viewBox = [0, 0, w, h];
  }
  for (const a of rootAttrs) if (a.name === "style" || /url\(/i.test(a.value)) checkUrls(a.value, path);
  const paint = rootAttrs.filter((a) => INHERITED.test(a.name));
  const inner = out.trim();
  return { viewBox, inner: paint.length > 0 ? `<g${serialiseAttrs(paint)}>${inner}</g>` : inner, ids };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Prefixes every id and every reference to one, so several copies can share a document.
export function embedMark(mark: Mark, prefix: string): string {
  let s = mark.inner.replace(/(\sid=")([^"]*)"/g, (_, a: string, id: string) => `${a}${prefix}${id}"`);
  s = s.replace(/url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g, (_, q: string, id: string) => `url(${q}#${prefix}${id}${q})`);
  s = s.replace(/(\shref=")#([^"]*)"/g, (_, a: string, id: string) => `${a}#${prefix}${id}"`);
  if (mark.ids.length > 0 && s.includes("<style")) {
    const ids = [...mark.ids].sort((a, b) => b.length - a.length).map(escapeRe);
    const re = new RegExp(`#(${ids.join("|")})(?![\\w-])`, "g");
    s = s.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/g, (_, open: string, css: string, close: string) => {
      return open + css.replace(re, (_m, id: string) => `#${prefix}${id}`) + close;
    });
  }
  return s;
}

// Width, height and colour type from a PNG's IHDR.
export function readPngHeader(bytes: Uint8Array, path = "PNG"): { width: number; height: number; colourType: number } {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 33 || !sig.every((b, i) => bytes[i] === b)) throw new MarkError(path, "is not a PNG file");
  const u32 = (o: number) => ((bytes[o]! << 24) | (bytes[o + 1]! << 16) | (bytes[o + 2]! << 8) | bytes[o + 3]!) >>> 0;
  return { width: u32(16), height: u32(20), colourType: bytes[25]! };
}

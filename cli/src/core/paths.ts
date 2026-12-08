// Path helpers for core and the demo: "/" and "\\" both separate; results use "/".

export function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function splitRoot(p: string): [string, string] {
  const s = toPosix(p);
  const drive = /^[A-Za-z]:\//.exec(s);
  if (drive) return [drive[0], s.slice(3)];
  if (s.startsWith("/")) return ["/", s.slice(1)];
  return ["", s];
}

export function isAbsolutePath(p: string): boolean {
  return splitRoot(p)[0] !== "" || /^[A-Za-z]:$/.test(p);
}

function normalize(p: string): string {
  const [root, rest] = splitRoot(p);
  const out: string[] = [];
  for (const part of rest.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && out.length > 0 && out[out.length - 1] !== "..") out.pop();
    else if (part !== ".." || root === "") out.push(part);
  }
  const body = out.join("/");
  if (root) return root + body;
  return body || ".";
}

export function joinPath(...parts: string[]): string {
  let acc = "";
  for (const part of parts) {
    if (part === "") continue;
    acc = acc === "" || isAbsolutePath(part) ? part : acc + "/" + part;
  }
  return normalize(acc || ".");
}

export function dirnamePath(p: string): string {
  const n = normalize(p);
  const [root, rest] = splitRoot(n);
  const i = rest.lastIndexOf("/");
  if (i < 0) return root || (rest === ".." ? "../.." : ".");
  return root + rest.slice(0, i);
}

// Both paths relative to the same base, or both absolute.
export function relativePath(from: string, to: string): string {
  const [fr, fp] = splitRoot(normalize(from));
  const [tr, tp] = splitRoot(normalize(to));
  if (fr !== tr) return normalize(to);
  const a = fp === "." || fp === "" ? [] : fp.split("/");
  const b = tp === "." || tp === "" ? [] : tp.split("/");
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const up = a.slice(i).map(() => "..");
  return [...up, ...b.slice(i)].join("/") || ".";
}

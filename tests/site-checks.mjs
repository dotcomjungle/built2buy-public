// The checks that stand between an edit and a world-readable page.
//
// This site is hand-written static HTML with no build step and no login, so these
// functions read the files exactly as Vercel will serve them. Each returns a list of
// findings (plain sentences); an empty list means the check passed. They use nothing
// but Node's own modules, so the suite needs no package.json and no install, and
// Vercel's deploy of this repository stays a plain static deploy.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ORIGIN = "https://site.invalid";

// ---------------------------------------------------------------- the pages

// Every page Vercel serves: the .html files at the top of the repository and
// deliverables/<slug>/index.html. Each comes back with the URL path it is served at
// under cleanUrls (no extension, no trailing slash).
export function listPages(root) {
  const pages = [];
  for (const name of readdirSync(root).sort()) {
    if (!name.endsWith(".html")) continue;
    const url = name === "index.html" ? "/" : "/" + name.slice(0, -".html".length);
    pages.push({ file: name, url });
  }
  const dir = join(root, "deliverables");
  if (existsSync(dir)) {
    for (const slug of readdirSync(dir).sort()) {
      const file = join("deliverables", slug, "index.html");
      if (existsSync(join(root, file))) pages.push({ file, url: `/deliverables/${slug}` });
    }
  }
  return pages;
}

export function readPage(root, page) {
  return readFileSync(join(root, page.file), "utf8");
}

// ---------------------------------------------------------------- the basics

// What every page here needs so it renders and scales on a phone.
export function checkBasics(html, name) {
  const findings = [];
  if (!/^\s*<!DOCTYPE html>/i.test(html)) findings.push(`${name}: does not start with <!DOCTYPE html>`);
  if (!/<html[^>]*\slang="[^"]+"/i.test(html)) findings.push(`${name}: <html> has no lang attribute`);
  if (!/<meta\s+charset="utf-8"/i.test(html)) findings.push(`${name}: has no <meta charset="UTF-8">`);
  if (!/<meta\s+name="viewport"[^>]*width=device-width/i.test(html)) {
    findings.push(`${name}: has no viewport meta tag with width=device-width`);
  }
  const title = html.match(/<title>([^<]*)<\/title>/i);
  if (!title || !title[1].trim()) findings.push(`${name}: has no <title>, or an empty one`);
  if (!/<\/html>\s*$/i.test(html)) findings.push(`${name}: does not end with </html>`);
  return findings;
}

// ---------------------------------------------------------------- links

// Every href and src value in a page, in order.
export function extractLinks(html) {
  const links = [];
  for (const m of html.matchAll(/\s(?:href|src)="([^"]*)"/gi)) links.push(m[1]);
  return links;
}

// Every id (and old-style <a name>) a fragment link can land on.
export function extractIds(html) {
  const ids = new Set();
  for (const m of html.matchAll(/\sid="([^"]+)"/gi)) ids.add(m[1]);
  for (const m of html.matchAll(/<a\s[^>]*name="([^"]+)"/gi)) ids.add(m[1]);
  return ids;
}

function isExternal(link) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(link);
}

// The file Vercel serves for a URL path under cleanUrls, or null if none would be.
export function fileForPath(root, path) {
  if (path === "/") return existsSync(join(root, "index.html")) ? "index.html" : null;
  const bare = decodeURIComponent(path.replace(/^\//, ""));
  const candidates = [`${bare}.html`, join(bare, "index.html")];
  for (const candidate of candidates) {
    const full = join(root, candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
  }
  // A plain asset served as itself, such as an image.
  const asset = join(root, bare);
  if (bare && existsSync(asset) && statSync(asset).isFile() && !bare.endsWith(".html")) return bare;
  return null;
}

// Internal links must use the served form and land on something that exists;
// a fragment must land on an id in its page.
export function checkLinks(root, page, html) {
  const findings = [];
  const name = page.file;
  for (const link of extractLinks(html)) {
    if (link === "") { findings.push(`${name}: has an empty href or src`); continue; }
    if (isExternal(link)) continue;
    const url = new URL(link, ORIGIN + page.url);
    const path = url.pathname;
    if (/\.html$/i.test(path)) {
      findings.push(`${name}: link "${link}" ends in .html; cleanUrls serves it without the extension`);
      continue;
    }
    if (path.startsWith("/pages/")) {
      findings.push(`${name}: link "${link}" has a /pages/ prefix, which this site does not use`);
      continue;
    }
    if (path !== "/" && path.endsWith("/")) {
      findings.push(`${name}: link "${link}" ends in a slash; trailingSlash is off`);
      continue;
    }
    const target = fileForPath(root, path);
    if (!target) {
      findings.push(`${name}: link "${link}" points at ${path}, which no file in the repository serves`);
      continue;
    }
    const fragment = decodeURIComponent(url.hash.replace(/^#/, ""));
    if (fragment) {
      const targetHtml = target === page.file ? html : readFileSync(join(root, target), "utf8");
      if (!extractIds(targetHtml).has(fragment)) {
        findings.push(`${name}: link "${link}" points at #${fragment}, which ${target} does not have`);
      }
    }
  }
  return findings;
}

// A deliverable nobody can reach is published and invisible at once.
export function checkDeliverablesLinked(root) {
  const findings = [];
  const dir = join(root, "deliverables");
  if (!existsSync(dir)) return findings;
  const index = existsSync(join(root, "index.html")) ? readFileSync(join(root, "index.html"), "utf8") : "";
  const linked = new Set(
    extractLinks(index)
      .filter((link) => !isExternal(link))
      .map((link) => new URL(link, ORIGIN + "/").pathname),
  );
  for (const slug of readdirSync(dir).sort()) {
    if (!statSync(join(dir, slug)).isDirectory()) continue;
    if (!linked.has(`/deliverables/${slug}`)) {
      findings.push(`deliverables/${slug}: is not linked from index.html`);
    }
  }
  return findings;
}

// ---------------------------------------------------------------- leaks

// Things that must never appear on a world-readable page: the commit attribution
// line, Bridge crew meta tags, a crew-persona byline, and internal identifiers.
// This list is the one home of these patterns; /verify § 3 points here.
export const LEAKS = [
  { what: "the commit attribution line", pattern: /Ideated And Architected/i },
  { what: "a crewmate or teammate meta tag", pattern: /name="(?:crewmate|teammate)"/i },
  {
    what: "a crew-persona byline",
    pattern: /\b(?:Dax|Kira|Bellana|Saavik|Seven|Uhura|Troi|Guinan|Sato|Janeway|Nahla) says\b/i,
  },
  {
    what: "an internal identifier",
    pattern: /dry-hill-|gentle-bar-|neon\.tech|vercel\.app\/api|postgres(?:ql)?:\/\/|DATABASE_URL/i,
  },
];

export function checkLeaks(html, name) {
  const findings = [];
  for (const { what, pattern } of LEAKS) {
    const m = html.match(pattern);
    if (m) findings.push(`${name}: contains ${what} ("${m[0]}")`);
  }
  return findings;
}

// ---------------------------------------------------------------- settings

// The two settings files that decide what the site serves and in what URL form.
export const MUST_IGNORE = [".claude", "CLAUDE.md", "AGENTS.md", ".github", "tests"];

export function checkConfig(root) {
  const findings = [];
  let config = null;
  try {
    config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
  } catch (error) {
    findings.push(`vercel.json: cannot be read as JSON (${error.message})`);
  }
  if (config) {
    if (config.cleanUrls !== true) findings.push("vercel.json: cleanUrls is not true");
    if (config.trailingSlash !== false) findings.push("vercel.json: trailingSlash is not false");
  }
  let ignore = "";
  try {
    ignore = readFileSync(join(root, ".vercelignore"), "utf8");
  } catch {
    findings.push(".vercelignore: is missing");
  }
  const entries = new Set(
    ignore.split("\n").map((line) => line.trim().replace(/\/$/, "")).filter((line) => line && !line.startsWith("#")),
  );
  for (const entry of MUST_IGNORE) {
    if (!entries.has(entry)) findings.push(`.vercelignore: does not list ${entry}, so it would be served`);
  }
  return findings;
}

// ---------------------------------------------------------------- everything

export function checkSite(root) {
  const findings = [];
  const pages = listPages(root);
  if (pages.length === 0) findings.push("the repository has no pages");
  for (const page of pages) {
    const html = readPage(root, page);
    findings.push(...checkBasics(html, page.file));
    findings.push(...checkLinks(root, page, html));
    findings.push(...checkLeaks(html, page.file));
  }
  findings.push(...checkDeliverablesLinked(root));
  findings.push(...checkConfig(root));
  return findings;
}

// Proves each check catches a bad page and passes a good one, against small sites
// built in a temporary folder. Nothing here reads the real site.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  checkBasics,
  checkConfig,
  checkDeliverablesLinked,
  checkLeaks,
  checkLinks,
  checkSite,
  extractIds,
  extractLinks,
  fileForPath,
  listPages,
  MUST_IGNORE,
} from "./site-checks.mjs";

const page = (body, head = "") => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fixture</title>
${head}
</head>
<body>
${body}
</body>
</html>
`;

// tests/ written with a trailing slash, as a person might, to show both forms match.
const GOOD_IGNORE = [...MUST_IGNORE.filter((entry) => entry !== "tests"), "tests/", ".vercelignore"].join("\n");
const GOOD_CONFIG = JSON.stringify({ cleanUrls: true, trailingSlash: false });

// Builds a small site: files maps a path to its text. Returns the folder.
function site(t, files) {
  const root = mkdtempSync(join(tmpdir(), "b2bp-site-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const all = { "vercel.json": GOOD_CONFIG, ".vercelignore": GOOD_IGNORE, ...files };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function good(t) {
  return site(t, {
    "index.html": page(
      '<a href="/about">About</a> <a href="/deliverables/demo-2026-01-01">Demo</a> ' +
        '<a href="#top">Top</a> <a href="/about#team">Team</a> ' +
        '<a href="https://built2buy.com">Brand</a> <a href="mailto:hello@example.com">Mail</a>',
      '<link href="https://fonts.googleapis.com/css2?family=Inter&display=swap" rel="stylesheet">',
    ).replace("<body>", '<body id="top">'),
    "about.html": page('<h2 id="team">Team</h2> <a href="/">Home</a> <img src="/logo.png" alt="Logo">'),
    "logo.png": "not really a png",
    "deliverables/demo-2026-01-01/index.html": page('<a href="/">Home</a> <a href="../../about">About</a>'),
  });
}

test("a good site passes every check", (t) => {
  assert.deepEqual(checkSite(good(t)), []);
});

test("listPages finds top-level pages and deliverables at their served URLs", (t) => {
  const urls = listPages(good(t)).map((p) => `${p.file} ${p.url}`);
  assert.deepEqual(urls, [
    "about.html /about",
    "index.html /",
    "deliverables/demo-2026-01-01/index.html /deliverables/demo-2026-01-01",
  ]);
});

test("listPages copes with a site that has no deliverables folder", (t) => {
  const root = site(t, { "index.html": page("") });
  assert.deepEqual(listPages(root).map((p) => p.url), ["/"]);
});

test("a site with no pages is a finding", (t) => {
  const root = site(t, {});
  assert.ok(checkSite(root).includes("the repository has no pages"));
});

// ---------------------------------------------------------------- basics

test("checkBasics passes a complete page", () => {
  assert.deepEqual(checkBasics(page("hi"), "p.html"), []);
});

for (const [missing, broken] of [
  ["doctype", page("hi").replace("<!DOCTYPE html>", "")],
  ["lang", page("hi").replace(' lang="en"', "")],
  ["charset", page("hi").replace('<meta charset="UTF-8">', "")],
  ["viewport", page("hi").replace(/<meta name="viewport"[^>]*>/, "")],
  ["title", page("hi").replace("<title>Fixture</title>", "<title> </title>")],
  ["closing html", page("hi").replace("</html>", "")],
]) {
  test(`checkBasics catches a page with no ${missing}`, () => {
    const findings = checkBasics(broken, "p.html");
    assert.equal(findings.length, 1, findings.join("; "));
    assert.match(findings[0], /^p\.html: /);
  });
}

// ---------------------------------------------------------------- links

test("extractLinks reads href and src values", () => {
  assert.deepEqual(extractLinks('<a href="/a">x</a><img src="/b.png"><link href="c">'), ["/a", "/b.png", "c"]);
});

test("extractIds reads ids and named anchors", () => {
  assert.deepEqual([...extractIds('<h2 id="x">a</h2><a name="y"></a>')].sort(), ["x", "y"]);
});

test("fileForPath maps served paths to files the way cleanUrls does", (t) => {
  const root = good(t);
  assert.equal(fileForPath(root, "/"), "index.html");
  assert.equal(fileForPath(root, "/about"), "about.html");
  assert.equal(fileForPath(root, "/deliverables/demo-2026-01-01"), join("deliverables", "demo-2026-01-01", "index.html"));
  assert.equal(fileForPath(root, "/logo.png"), "logo.png");
  assert.equal(fileForPath(root, "/missing"), null);
  assert.equal(fileForPath(root, "/deliverables"), null);
});

function linkFindings(t, body) {
  const root = good(t);
  writeFileSync(join(root, "index.html"), page(body));
  return checkLinks(root, { file: "index.html", url: "/" }, page(body));
}

test("checkLinks passes good internal, fragment, asset and external links", (t) => {
  assert.deepEqual(
    linkFindings(t, '<a id="top" href="#top">t</a><a href="/about#team">a</a><img src="/logo.png"><a href="https://x.test/y.html">e</a>'),
    [],
  );
});

for (const [kind, href, says] of [
  ["a missing page", "/no-such-page", /no file in the repository serves/],
  ["a .html extension", "/about.html", /ends in \.html/],
  ["a /pages/ prefix", "/pages/about", /\/pages\/ prefix/],
  ["a trailing slash", "/about/", /ends in a slash/],
  ["a missing fragment on this page", "#nowhere", /#nowhere, which index\.html does not have/],
  ["a missing fragment on another page", "/about#nowhere", /#nowhere, which about\.html does not have/],
  ["an empty href", "", /empty href or src/],
]) {
  test(`checkLinks catches ${kind}`, (t) => {
    const findings = linkFindings(t, `<a href="${href}">x</a>`);
    assert.equal(findings.length, 1, findings.join("; "));
    assert.match(findings[0], says);
  });
}

test("checkLinks resolves relative links from a deliverable's own URL", (t) => {
  const root = good(t);
  const deliverable = { file: "deliverables/demo-2026-01-01/index.html", url: "/deliverables/demo-2026-01-01" };
  assert.deepEqual(checkLinks(root, deliverable, page('<a href="../../about">a</a>')), []);
  const findings = checkLinks(root, deliverable, page('<a href="sibling">s</a>'));
  assert.equal(findings.length, 1);
  assert.match(findings[0], /\/deliverables\/sibling/);
});

// ---------------------------------------------------------------- deliverables

test("checkDeliverablesLinked passes when every deliverable is on the front page", (t) => {
  assert.deepEqual(checkDeliverablesLinked(good(t)), []);
});

test("checkDeliverablesLinked catches a deliverable the front page does not link", (t) => {
  const root = good(t);
  mkdirSync(join(root, "deliverables", "hidden-2026-02-02"));
  writeFileSync(join(root, "deliverables", "hidden-2026-02-02", "index.html"), page(""));
  assert.deepEqual(checkDeliverablesLinked(root), ["deliverables/hidden-2026-02-02: is not linked from index.html"]);
});

test("checkDeliverablesLinked ignores a stray file in the deliverables folder", (t) => {
  const root = good(t);
  writeFileSync(join(root, "deliverables", ".DS_Store"), "finder");
  assert.deepEqual(checkDeliverablesLinked(root), []);
});

test("checkDeliverablesLinked reports every deliverable when there is no index.html", (t) => {
  const root = good(t);
  rmSync(join(root, "index.html"));
  mkdirSync(join(root, "deliverables", "second-2026-03-03"));
  assert.deepEqual(checkDeliverablesLinked(root), [
    "deliverables/demo-2026-01-01: is not linked from index.html",
    "deliverables/second-2026-03-03: is not linked from index.html",
  ]);
});

test("checkDeliverablesLinked has nothing to say when there is no deliverables folder", (t) => {
  assert.deepEqual(checkDeliverablesLinked(site(t, { "index.html": page("") })), []);
});

// ---------------------------------------------------------------- leaks

test("checkLeaks passes ordinary page text", () => {
  assert.deepEqual(checkLeaks(page("<p>Seven ways to sell more. Dax and Kira said hello.</p>"), "p.html"), []);
});

for (const [kind, text] of [
  ["the attribution line", "<footer>Ideated And Architected By Steve Rice</footer>"],
  ["a crewmate meta tag", '<meta name="crewmate" content="dax">'],
  ["a teammate meta tag", '<meta name="teammate" content="kira">'],
  ["a persona byline", "<p><strong>Janeway says:</strong> hello</p>"],
  ["a Neon project id", "<!-- dry-hill-00000000 -->"],
  ["a Neon host", "<script>fetch('https://ep-x.neon.tech')</script>"],
  ["an internal API path", '<a href="https://example.vercel.app/api/x">x</a>'],
  ["a connection string", "<pre>postgresql://user@host/db</pre>"],
  ["a DATABASE_URL", "<pre>DATABASE_URL=</pre>"],
]) {
  test(`checkLeaks catches ${kind}`, () => {
    const findings = checkLeaks(page(text), "p.html");
    assert.equal(findings.length, 1, findings.join("; "));
    assert.match(findings[0], /^p\.html: contains /);
  });
}

// ---------------------------------------------------------------- settings

test("checkConfig passes the right settings", (t) => {
  assert.deepEqual(checkConfig(good(t)), []);
});

test("checkConfig catches cleanUrls and trailingSlash set wrong", (t) => {
  const root = site(t, { "vercel.json": JSON.stringify({ cleanUrls: false, trailingSlash: true }) });
  assert.deepEqual(checkConfig(root), ["vercel.json: cleanUrls is not true", "vercel.json: trailingSlash is not false"]);
});

test("checkConfig catches a vercel.json that is not JSON", (t) => {
  const findings = checkConfig(site(t, { "vercel.json": "{ not json" }));
  assert.equal(findings.length, 1);
  assert.match(findings[0], /cannot be read as JSON/);
});

test("checkConfig catches a .vercelignore that lets tooling through", (t) => {
  const root = site(t, { ".vercelignore": "# only a comment\n.claude\nCLAUDE.md\n" });
  assert.deepEqual(checkConfig(root), [
    ".vercelignore: does not list AGENTS.md, so it would be served",
    ".vercelignore: does not list .github, so it would be served",
    ".vercelignore: does not list tests, so it would be served",
  ]);
});

test("checkConfig catches a missing .vercelignore", (t) => {
  const root = site(t, {});
  rmSync(join(root, ".vercelignore"));
  assert.ok(checkConfig(root).includes(".vercelignore: is missing"));
});

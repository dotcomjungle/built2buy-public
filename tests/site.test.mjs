// Runs every check against the real site in this repository.

import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  checkBasics,
  checkConfig,
  checkDeliverablesLinked,
  checkLeaks,
  checkLinks,
  listPages,
  readPage,
} from "./site-checks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pages = listPages(root);

test("the site has its front page and both calculators", () => {
  const urls = pages.map((page) => page.url);
  for (const url of ["/", "/dials-to-deals-calculator", "/sales-rep-commission-calculator"]) {
    assert.ok(urls.includes(url), `${url} is missing`);
  }
});

for (const page of pages) {
  test(`${page.file} has the page basics`, () => {
    assert.deepEqual(checkBasics(readPage(root, page), page.file), []);
  });

  test(`${page.file} links only to pages and ids that exist`, () => {
    assert.deepEqual(checkLinks(root, page, readPage(root, page)), []);
  });

  test(`${page.file} leaks nothing internal`, () => {
    assert.deepEqual(checkLeaks(readPage(root, page), page.file), []);
  });
}

test("every deliverable is linked from the front page", () => {
  assert.deepEqual(checkDeliverablesLinked(root), []);
});

test("vercel.json and .vercelignore keep the URL form and keep tooling off the site", () => {
  assert.deepEqual(checkConfig(root), []);
});

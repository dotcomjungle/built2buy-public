// Runs every check against the real site in this repository. checkSite is the one
// list of what the site must pass, so a check added there runs here too.

import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { checkSite, listPages } from "./site-checks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("the site has its front page and both calculators", () => {
  const urls = listPages(root).map((page) => page.url);
  for (const url of ["/", "/dials-to-deals-calculator", "/sales-rep-commission-calculator"]) {
    assert.ok(urls.includes(url), `${url} is missing`);
  }
});

test("the site passes every check", () => {
  assert.deepEqual(checkSite(root), []);
});

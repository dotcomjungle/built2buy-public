# The site checks

This site is hand-written static HTML with no build step and no login, so these
checks read the files exactly as Vercel serves them. They need nothing but Node:
no `package.json`, no install, and no change to how Vercel deploys the site.

```sh
node --test 'tests/*.test.mjs'
```

GitHub runs the same command on every pull request, on every push to `main` and by
hand (`.github/workflows/test.yml`).

## What they check

`site-checks.mjs` holds the checks. Each returns a list of plain-sentence findings,
and an empty list means it passed.

- **Page basics.** Every page starts with a doctype, has a `lang`, a UTF-8 charset,
  a phone viewport and a title, and ends with `</html>`.
- **Links.** Every internal link uses the form `cleanUrls` serves (no `.html`, no
  `/pages/`, no trailing slash) and points at a file that exists. Every fragment
  points at an id that exists.
- **Deliverables.** Every folder under `deliverables/` is linked from `index.html`.
- **Leaks.** No page carries the commit attribution line, a `crewmate` or
  `teammate` meta tag, a crew-persona byline or an internal identifier.
- **Settings.** `vercel.json` keeps `cleanUrls` on and `trailingSlash` off, and
  `.vercelignore` keeps `.claude`, `CLAUDE.md`, `AGENTS.md`, `.github` and `tests`
  off the site.

`site.test.mjs` runs every check against the real pages. `checks.test.mjs` runs
each check against small sites it builds in a temporary folder, so every check is
shown to catch a bad page and to pass a good one.

## What they cannot check

Whether a page looks right, fits a phone screen, uses the brand fonts and colours,
or says something that should not be public. Those stay with `/verify` § 4 and the
`publish-review` skill, by hand, every time.

## Coverage

Measured 2026-12-28 with Node 24:

```sh
node --test --experimental-test-coverage --test-coverage-include='tests/site-checks.mjs' 'tests/*.test.mjs'
```

`site-checks.mjs`, both test files run together: 100% of lines, 100% of branches,
100% of functions. Split by file: `checks.test.mjs` alone 100% of lines and 98.78% of
branches; `site.test.mjs` alone 81.33% of lines and 52.54% of branches, since the real
pages are clean and never reach the code that reports a finding.

Coverage is a floor, not proof: each check's own tests assert what it reports, not
only that it ran.

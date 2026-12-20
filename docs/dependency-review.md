# Dependency review

## December 2026 security refresh: Next.js 16.4.6, Vitest 5.0.5 and three overrides

Reviewed on 20 December 2026. New GitHub Advisory Database entries made the required audit step (`pnpm audit --audit-level=high`) fail on every branch, including `main`: two critical and two high. They are `GHSA-ghv9-86vm-4v8m`, `GHSA-m6qr-m48x-3xhh` and `GHSA-w3gc-668g-rf8f` (command and argument injection in `cross-spawn` on Windows, fixed in 7.1.1) and `GHSA-p4f5-76q4-ffq7` (a network-exposed development server in `vite`, fixed in 8.3.7). `cross-spawn` is reached only through `cross-env`, which runs the build and start scripts; `vite` only through `vitest` (test tooling). Neither is part of a shipped bundle. Seven moderate advisories on `next` 16.0.0–16.4.4 (cache disclosure and poisoning in `use cache` and Cache Components, response injection in self-hosted setups, an SVG check bypass in image optimization, a cookie header exposure on the Edge runtime) name 16.4.5 as patched. The site does not use `use cache`, Cache Components or `next/image`, so no advisory described a path in this product; the update is made because the audit and good practice require it.

Changes, all patch-level and all MIT-licensed:

- `next` and `eslint-config-next` 16.4.2 to **16.4.6**, the latest 16.4 patch (published 9 November 2026). I could not read its release notes from this environment; the update is a patch inside the same minor line, and the full test suites pass on it.
- `vitest` 5.0.1 to **5.0.5** in `apps/web` and `packages/pdf-browser` (test tooling), which also clears two moderate `@vitest/mocker` advisories.
- Override `vite` 8.3.4 to **8.3.8**; the lockfile moves `rolldown` and its bindings to match.
- New override `cross-spawn` **7.1.2** (published 29 November 2026). Remove it when `cross-env` ships a release that resolves a patched `cross-spawn` itself.
- New overrides `semver` 7.8.6 and 6.3.2 for `GHSA-rfgr-cjwv-66j6` (moderate, range-parsing denial of service), reached through Next's `sharp` and `styled-jsx`; both are patch bumps inside the ranges those packages accept.

The lockfile also adds the small transitive packages the new Vitest and Vite need (`chai`, `magic-string`, `obug`, `std-env`, `tinybench`, `tinyexec`, `why-is-node-running`, `@emnapi/*`, `@napi-rs/wasm-runtime`, a newer `postcss` for Vite); all are MIT. No application code changes, and no route, capability, document-processing path, infrastructure or licence category is added. `pnpm audit --audit-level=high` reports no known vulnerabilities. Two moderate advisories remain (`minimatch` 10.2.6, `GHSA-g3hv-75wg-m249` and `GHSA-c859-jr93-m5j4`, fixed only in the 11 line): they sit under `eslint-config-next` in lint tooling, which never runs in production, and need a major-version change, so they are left for a later update.

## M5A Compress PDF

Reviewed on 21 October 2026. M5A adds **no production or development dependency** and does not change either lockfile. The on-device engine reuses the reviewed `pdf-lib@1.17.1` and `fflate@0.8.3` (its streaming `Inflate` and `zlibSync`) plus the browser's `createImageBitmap`, `OffscreenCanvas` and Blob APIs. Ghostscript, PyMuPDF and every other AGPL engine remain excluded. The engine is a dedicated worker chunk requested only when the Compress workflow starts. The benchmark tooling (`pikepdf`, Pillow, NumPy, scikit-image, fontTools, python-docx, pypdfium2, qpdf) is installed on demand with `uv run --with` for benchmarking only; it is not part of the product, the web build or either lockfile.

## vite advisory override (GHSA-587h-7wmj-h5pm)

Reviewed on 21 October 2026. The CI step `pnpm audit --audit-level=high` began failing on every branch, including `main`, because of a new high-severity advisory on `vite` 8.3.0–8.3.2 (the `launch-editor` existence check can be bypassed on Windows). `vite` is a transitive **development** dependency, reached only through `vitest@5.0.1` and `@vitest/mocker@5.0.1`; it is not part of any production bundle or runtime. A pnpm override pins `vite` to **8.3.4** (patched from 8.3.3; MIT; inside vitest's accepted `^6.4 || ^7 || ^8` range), published 8 October 2026, so it satisfies the repository's minimum release age without an exclusion (8.3.5 was under a day old). The lockfile also moves `rolldown`, its native bindings and `@oxc-project/types` to the versions vite 8.3.4 requires. No application code changes. After the change `pnpm audit --audit-level=high` reports no known vulnerabilities, and format, lint, typecheck and all unit tests pass. Remove the override when `vitest` ships a release that resolves a patched `vite` by itself.

## M3B.4 Remove PDF Metadata

Reviewed on 12 October 2026. M3B.4 adds no production or development dependency and does not change the lockfile. The local route reuses the reviewed `pdf-lib@1.17.1` worker engine through the shared `readPageInput` validation and `PDFDocument.load`/`save` round-trip. Metadata removal uses only pdf-lib's existing public primitives (`PDFDict.delete`, `PDFContext.trailerInfo`, `catalog.delete`) and `PDFName.of`. The engine performs its own independent reopen-and-verify step on the saved bytes with the same package. No XMP or metadata-specific third-party library, no PDF parsing library beyond pdf-lib, no server document engine, no AGPL package, no persistence or analytics integration is introduced. Trailer `/ID` removal is implemented as a SPIKE per the owner's M3B.4 brief: the engine reports `trailerIdControllable` truthfully from the save round-trip, and the UI only claims removal when the reopened bytes confirm it. Existing notices, PDF.js asset verification and locked JavaScript/Python audits remain applicable. ADR-020 records the engine strategy, independent verification, trailer-/ID spike handling, not-secure-redaction disclosure and privacy canary set.

## M3B.3 PDF to Text

Reviewed on 11 October 2026. M3B.3 adds no production or development dependency and does not change the lockfile. The local route reuses the reviewed `pdfjs-dist@6.3.289` preview document, the first-party PDF.js assets, the shared `pdf-lib@1.17.1` validation path (through `readPageInput`) and the browser `TextEncoder`, Clipboard and Blob APIs. Text assembly uses PDF.js's `page.getTextContent({ includeMarkedContent: false })` call and its explicit `item.str` / `item.hasEOL` fields; no NLP, OCR, text-layout, HTML or Markdown package is introduced. No alternate PDF engine, server document engine, AGPL package, persistence or analytics integration is added. Existing notices, PDF.js asset verification and locked JavaScript/Python audits remain applicable. ADR-019 records the extraction strategy, assembly rules, no-text/partial-text handling, preview cap, Copy/Download semantics and lifecycle decisions.

## M3B.2 PDF to JPG

Reviewed on 10 October 2026. M3B.2 adds no production or development dependency and does not change the lockfile. The local route reuses the reviewed `pdfjs-dist@6.3.289` preview document, first-party PDF.js/OFL assets and existing dynamically loaded `fflate@0.8.3`. JPEG encoding uses the browser canvas API. No image codec package, alternate PDF engine, server document engine, AGPL package, persistence or analytics integration is introduced. Existing notices, asset verification and locked JavaScript/Python audits remain applicable. ADR-018 records the rendering, output-validation, archive, lifecycle and measured-limit decisions.

## M7 security refresh: Next.js 16.4.2

Reviewed on 22 October 2026 after new GitHub Advisory Database entries made the required audit reject `next@16.3.8`: two critical (`GHSA-2464-fhr4-w9xw`, unauthenticated remote code execution in the Image Optimization API when SVG files are used; `GHSA-673q-mjm6-r5xr`, unauthenticated remote code execution in `use cache` functions returning typed arrays) and one high (`GHSA-p3m5-59mp-jv5r`, denial of service in the App Router using Server Actions). All three affect Next.js 16.0.0 through 16.4.0 and name 16.4.1 as patched. The web runtime and matching lint configuration now use exact `next@16.4.2` and `eslint-config-next@16.4.2`, the latest 16.4 patch release (its published notes list bug fixes and backports only). The lockfile changes only the Next.js family of packages (`next`, `@next/env`, the platform SWC packages, `eslint-config-next`, `@next/eslint-plugin-next`). The site does not use `use cache`, Server Actions or `next/image`, so these advisories did not describe a path in this product; the update is made because the required audit and good practice demand it. It adds no route, product capability, document-processing path, infrastructure or license category. The locked audit at the `high` level reports no known vulnerabilities. Two moderate Vitest advisories remain (fixed in Vitest 5.0.3, a development-only tool); they do not fail the gate and are left for a separate update.

## M3B.1 post-acceptance CI security closeout

Reviewed on 8 October 2026 after GitHub Advisory Database update `GHSA-cjq9-62q9-8jv4` caused the required audit to reject `next@16.3.6`. The advisory affects Next.js versions from 16.0.0 through 16.3.7 and identifies 16.3.8 as patched. The web runtime and matching lint configuration now use exact `next@16.3.8` and `eslint-config-next@16.3.8`; the lockfile records the registry integrity values and matching platform SWC packages. The update adds no route, product capability, document-processing path, infrastructure or license category. The locked audit reports no known vulnerabilities.

## M3B.1 Images to PDF

Reviewed on 7 October 2026. M3B.1 adds no production or development dependency and does not change the lockfile. The local route reuses the reviewed `pdf-lib@1.17.1` worker engine plus browser `createImageBitmap`, `OffscreenCanvas` and Blob APIs. JPEG/PNG header and EXIF-orientation inspection is implemented in the first-party browser package. No EXIF library, image codec package, drag library, server document engine, AGPL package, persistence or analytics integration is introduced. Existing notices and locked JavaScript/Python audits remain applicable. ADR-017 records the processing, output-validation, lifecycle and measured-limit decisions.

## M3A.3 CI security closeout

Reviewed on 6 October 2026 after GitHub Advisory Database update GHSA-wq5f-xc86-pv6w caused the required audit to reject `sharp@0.35.4` through Next.js. The advisory affects versions below 0.35.5. Next 16.3.6 declares compatible optional range `sharp@^0.35.4`; the workspace override now selects exact `sharp@0.35.5` (Apache-2.0, Node >=20.9.0, npm integrity `sha512-Ywn4OnzGukp7CDMrp08RQ50YKmuwG47brZgIVPTvBaaAfQlRlygrRqSrxdCiL9M+LlzLBiJ68IR1QqvzHyjC7g==`). The upstream release updates its libvips binaries to the patched line. This lockfile security refresh adds no product capability or document-processing path.

## M3A.3 Split PDF

Reviewed on 6 October 2026. The only new runtime dependency is exact `fflate@0.8.3`, sourced from the npm registry and upstream `https://github.com/101arrowz/fflate`. Its installed manifest declares MIT, no runtime dependencies and browser ESM entry `esm/browser.js`. The npm archive integrity is `sha512-tbZNuJrLwGUp3zshBtdy4W+ORxZuIh8a5ilyIEQDC5rY1f3U20JMry0Ll3WBzU58EZKsEuJFXhb5gwv8CsPvgA==`; the reviewed archive SHA-256 is `38C2CD824402407B43153C782274AEC2EA83EA688E4AA0B743C5F2C305857D92`. The installed browser entry SHA-256 is `B7CA4450B19559A1D50EB381ADCEE94B82449674BE4CD17789D9BEBA7E6122A1`.

The preserved MIT notice is copyright 2026 Arjun Barrett; its SHA-256 is `0A1DF3A083D0C010560AA342E87959C8C1070E6FD54545741F083F22D0C8B551`. Exact-version advisory review returned no finding. There is no transitive graph, AGPL or unknown license. The package is imported dynamically inside the Split worker only after multiple PDF outputs validate. Bundle and browser checks prove the archive chunk is absent from unrelated routes and single-output generation. Stored ZIP entries avoid spending CPU recompressing already-compressed PDFs. Existing PDF.js, OFL-font and pdf-lib review remains unchanged.

Reproduce metadata with `pnpm view fflate@0.8.3 version license dependencies dist.integrity dist.tarball --json`, inspect the installed package and notice, run the locked audits, build, and run the Split product/isolation browser suites.

## M3A.2 post-acceptance CI security closeout

Reviewed on 6 October 2026 after GitHub Advisory Database update GHSA-68fv-2mgg-jv7q caused the required audit to reject the previously locked `source-map-js@1.2.1`. The advisory affects versions from 1.0.0 through 1.2.1 and identifies 1.2.2 as patched. The workspace override now resolves every Next/PostCSS, Tailwind and test-tooling path to exact `source-map-js@1.2.2` (BSD-3-Clause, no dependencies, npm integrity `sha512-KGj/8Y43x35aZVDtt+J4mK1hoLGHULMYfSkODJNQjNDC3oW1PqPoxMwo0pLUsWM/UEGzON/NxeHywEfNXNP3Vw==`). This is a same-line transitive security update and adds no product capability or infrastructure.

The preceding closeout also retained the reviewed local `braces@3.0.4-document-platform.0` lint-tool patch for GHSA-vfj7-8cjw-p6xm because no upstream patched version exists. Its MIT source provenance, integrity, preserved license and bounded nesting change are recorded in `vendor/braces/SECURITY-PATCH.md`; `scripts/test-braces-security.mjs` covers the security behavior. Neither package is a document-processing engine, and no AGPL or unknown license is introduced.

## M3A.2 Extract, Delete and Rotate PDF pages

Reviewed on 29 September 2026. M3A.2 adds no production or development dependency and does not change the lockfile. The three local product routes reuse the reviewed `pdfjs-dist@6.3.289` preview assets and `pdf-lib@1.17.1` structural worker from M2B/M2A. No range/archive package, drag library, second PDF engine, server document engine, AGPL package, persistence or analytics integration is introduced. Existing notices, PDF.js asset verification and locked JavaScript/Python audits remain applicable.

## M3A.1 Organize PDF

Reviewed on 29 September 2026. M3A.1 adds no production or development dependency and does not change the lockfile. The product route reuses the reviewed `pdfjs-dist@6.3.289` preview assets and `pdf-lib@1.17.1` structural worker from M2B/M2A. No drag library, archive library, server document engine, AGPL package or analytics integration is introduced. Existing notices, asset verification and locked audits remain applicable.

## M2B PDF.js and the approved OFL font alternative

Reviewed on 27 September 2026. `pdfjs-dist@6.3.289` is pinned; its runtime is Apache-2.0 and is imported lazily by the preview entry point. The package-specific override `pdfjs-dist@6.3.289>@napi-rs/canvas: "-"` excludes only its unused optional Node canvas dependency. Existing versions and the workspace install-script allowlist are unchanged.

Package metadata alone does not describe all bundled asset licenses. The explicit experiment subset includes Adobe CMaps, PDFium/Foxit standard fonts, JBIG2/OpenJPEG/qcms codecs and an ICC profile, with their notices. The four bundled LiberationSans TTFs and `LICENSE_LIBERATION` remain excluded from served assets: their GPLv2 terms with font exceptions require an owner decision. QuickJS, viewer/sandbox, legacy bundles and all other non-allowlisted files are also excluded. The installed package still contains its original vendor files; exclusion concerns served/distributed application assets, not rewriting the installed package.

The [initial inventory](benchmarks/M2B-font-assets.json) and [initial gate report](reports/M2B-font-license-gate.md) retain the failed Helvetica clipping evidence. Following explicit owner authorization, **unmodified Liberation Sans 2.1.5 from the official release** passed the [alternative compatibility gate](benchmarks/M2B-ofl-fonts.md). Only Regular, Bold, Italic and BoldItalic plus the original SIL OFL 1.1 notice are supplied separately. Exact upstream/archive/file hashes, metadata and copyright notices are retained in `packages/pdf-browser/assets/liberation-sans/2.1.5/`. This does not authorize redistribution of the bundled GPL version. [ADR-013](adr/013-m2b-page-foundation.md) records the deliberate substitution and supported glyph-path rendering configuration.

The build prepares 198 reviewed asset files plus the PDF.js root license and generated manifest. `scripts/check-pdfjs-assets.mjs` verifies every hash, exact output inventory, four OFL font hashes and notices, and byte inequality with the bundled GPL fonts. No CDN or system font dependency is used. Generated public assets are ignored; installation/build reproduces them from locked dependencies and the four reviewed vendored files. Font/CMap/codec assets load only when needed by a local preview. The synthetic fixtures embed a pinned OFL-1.1 Noto Sans subset with its notice; this remains a fixture control. Poppler, ReportLab and pypdf are verification/fixture-authoring tools, not product dependencies.

## M2A Merge PDF

Reviewed on 25 September 2026 against the installed graph, lockfile, published package metadata and license inventory. The only new runtime engine is **pdf-lib 1.17.1 (MIT)**, isolated behind `packages/pdf-browser`. Its newly resolved dependencies are `@pdf-lib/standard-fonts@1.0.0` (MIT), `@pdf-lib/upng@1.0.1` (MIT), `pako@1.0.11` (MIT AND Zlib), and `tslib@1.14.1` (0BSD). The existing tslib 2.8.1 remains used elsewhere. Retain all bundled notices. No PDF.js or AGPL dependency is added.

The Windows license inventory has 407 package-name records (some contain multiple resolved versions), versus 403 in M1. The lockfile adds five package resolutions and workspace wiring; existing external versions are unchanged. `pnpm audit --audit-level=high` found no known vulnerabilities. The unchanged Python graph passed `uv audit --locked`, with no known vulnerabilities or adverse statuses in 28 packages. Audits are point-in-time dependency checks, not proof that untrusted PDFs are safe.

Review implementation details against the installed pdf-lib sources. Its ES5 `EncryptedPDFError` loses its prototype in this runtime; safe mapping matches the library's fixed message as well as its class. Its parser can emit document-derived diagnostics; production execution is confined to a dedicated worker whose console methods discard those diagnostics. No raw parser cause is exposed. Encryption bypass is disabled, invalid objects fail strict parsing, and the output is reopened and counted before a Blob is returned.

Optional fixture authoring uses the already available local ReportLab 4.4.9 (BSD), pypdf 6.10.0 (BSD-3-Clause), cryptography 50.0.1 (Apache-2.0 OR BSD-3-Clause), and Pillow 12.3.0 (MIT-CMU) for the ignored benchmark image corpus. These tools are not installed into the application, processor or CI. Synthetic fixture provenance and hashes are in `tests/fixtures/pdf/manifest.json`; the self-signed fixture key is generated in memory and never retained. Poppler and external PDF readers are verification tools only.

Reproduce with `pnpm view pdf-lib@1.17.1 version license dependencies --json`, `pnpm licenses list --json`, the five installed manifests, and both locked audits. Required CI names and existing security checks remain unchanged.

## M1 product shell

Reviewed on 24 September 2026. The sole new third-party package is the development-only `@axe-core/playwright@4.13.0` adapter, published and installed under MPL-2.0. Its `axe-core@4.13.0` dependency was already locked in M0, and it reuses Playwright Core 1.63.0. No existing external dependency versions changed. Retain the bundled license notices; the adapter is not part of the production application bundle.

The registry is a private, dependency-free workspace package. UI adds a registry workspace reference, React peer declaration, and the already-used React types version; web references the registry. These are local package wiring changes, not new application frameworks.

The installed Windows inventory now contains 403 JavaScript package records. The license categories are unchanged from M0; no AGPL or unknown categories appeared. `pnpm audit --audit-level=high` found no known vulnerabilities. The unchanged locked Python environment passed `uv audit --locked` with no known vulnerabilities or adverse statuses in 28 packages.

Verify with `pnpm view @axe-core/playwright@4.13.0 version license dependencies --json`, the installed package manifest, `pnpm licenses list --json`, and the locked dependency audits. The adapter supplies automated accessibility rules beyond Playwright interaction assertions. Keyboard, reflow and manual visual review remain required; axe does not establish full WCAG conformance.

## M0 foundation

Reviewed on 24 September 2026 against `pnpm-lock.yaml`, `services/processor/uv.lock`, installed package metadata, and the architecture's licensing rules. This records the M0 dependency selection; future dependency changes require another review.

| Area              | Selected tools                                                         | Declared licenses |
| ----------------- | ---------------------------------------------------------------------- | ----------------- |
| Web runtime       | Next.js 16.4.2, React/React DOM 19.3.0, cross-env 10.1.0               | MIT               |
| Styling           | Tailwind CSS/PostCSS integration 4.3.3, PostCSS 8.5.28                 | MIT               |
| Type checking     | TypeScript 5.9.3                                                       | Apache-2.0        |
| Web quality       | ESLint 9.39.5, Next ESLint config 16.4.2, Prettier 3.9.9, Vitest 5.0.1 | MIT               |
| Browser checks    | Playwright 1.63.0                                                      | Apache-2.0        |
| Processor runtime | FastAPI 0.141.1, Pydantic 2.13.5; Uvicorn 0.53.0                       | MIT; BSD-3-Clause |
| Python quality    | Ruff 0.16.8, mypy 1.20.2, pytest 9.1.1; HTTPX2 2.13.1                  | MIT; BSD-3-Clause |

The installed Windows inventory contained 402 JavaScript package records and 27 Python distributions. No AGPL license identifiers or unknown license categories appeared. JavaScript inventory categories were MIT, MIT-0, Apache-2.0, Apache-2.0 AND LGPL-3.0-or-later, Python-2.0, MPL-2.0, CC-BY-4.0, BSD-2-Clause, ISC, BSD-3-Clause, CC0-1.0, BlueOak-1.0.0, and 0BSD. Python inventory additionally included PSF-2.0 and dual Apache/BSD terms. Counts vary by operating system because native optional packages differ.

Retain the notices shipped with dependencies and containers. In particular, Next.js's optional Sharp binary includes LGPL terms; Lightning CSS, axe-core, and Python's development dependency pathspec include MPL terms. None is an AGPL document engine. PyMuPDF, Ghostscript, PDF libraries, and Office conversion engines are not part of M0.

ESLint remains on the deprecated 9.x line because the installed Next.js React/import plugins declare support through ESLint 9. TypeScript 5.9 is within the installed TypeScript ESLint parser's supported range. The dependency audit found no known vulnerabilities; reevaluate this compatibility constraint when the lint plugins support ESLint 10. Do not force incompatible peers or suppress lint checks.

Reproduce the metadata review with `pnpm licenses list --json` and `importlib.metadata` inside the processor's locked environment. Run `pnpm audit --audit-level=high` and `uv audit --locked --project services/processor` for current vulnerability results. The pinned uv release exposes its audit command as experimental; its results and exit status remain part of the M0 CI check.

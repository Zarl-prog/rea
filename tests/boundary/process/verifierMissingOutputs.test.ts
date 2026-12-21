import { copyFile, mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, onTestFinished } from "vitest";

import { createVerifierCommands } from "../../../scripts/lib/verify-commands.mjs";
import { createTestTempDirectory } from "../../fixtures/temporaryDirectory.js";
import { runningTestDeadline } from "../../support/runningTestDeadline.js";

const verifierFixture = async () => {
  const cwd = await createTestTempDirectory("rea-verifier-missing-output-");
  const commands = await createVerifierCommands();
  onTestFinished(() => commands.close());
  const run = (script: string, ...args: string[]) =>
    commands.exec(process.execPath, [script, ...args], {
      cwd,
      timeout: runningTestDeadline(),
    });
  return { cwd, run };
};

const docsVerifierFixture = async () => {
  const { cwd, run } = await verifierFixture();
  const scripts = join(cwd, "scripts");
  await mkdir(scripts);
  const verifier = join(scripts, "verify-documentation-routes.mjs");
  await copyFile(
    new URL(
      "../../../scripts/verify-documentation-routes.mjs",
      import.meta.url,
    ),
    verifier,
  );
  return { cwd, run, verifier };
};

it("explains how to build missing rendered docs and preserves missing route errors", async () => {
  const { cwd, run, verifier } = await docsVerifierFixture();
  await expect(run(verifier)).rejects.toMatchObject({
    code: 1,
    snapshot: {
      stderr: {
        text: expect.stringContaining("Run npm run docs:build first."),
      },
    },
  });
  await mkdir(join(cwd, "docs", ".vitepress", "dist"), { recursive: true });
  const incomplete = await run(verifier).catch((cause: unknown) => cause);
  expect(incomplete).toMatchObject({
    code: 1,
    snapshot: {
      stderr: {
        text: expect.stringContaining("adb-device-analysis.html"),
      },
    },
  });
  expect(incomplete).toMatchObject({
    snapshot: {
      stderr: {
        text: expect.not.stringContaining("Run npm run docs:build first."),
      },
    },
  });
});

it.each([
  ["<a href='missing'>Read</a>", "broken rendered target missing"],
  [
    '<a href="#setup">Read</a><div data-id="setup"></div>',
    "missing rendered anchor #setup",
  ],
  [
    "<a href='#manual%26setup'>Read</a><h2 id='manual&amp;setup'>Setup</h2>",
    "adb-device-analysis.html",
  ],
])(
  "checks rendered documentation references in %s",
  async (html, diagnostic) => {
    const { cwd, run, verifier } = await docsVerifierFixture();
    const output = join(cwd, "docs", ".vitepress", "dist");
    await mkdir(output, { recursive: true });
    await symlink(
      fileURLToPath(new URL("../../../node_modules/", import.meta.url)),
      join(cwd, "node_modules"),
      "junction",
    );
    await writeFile(join(output, "index.html"), html);
    await expect(run(verifier)).rejects.toMatchObject({
      code: 1,
      snapshot: { stderr: { text: expect.stringContaining(diagnostic) } },
    });
  },
);

it("explains how to build the default fixture manifest and preserves caller paths", async () => {
  const { run } = await verifierFixture();
  const verifier = fileURLToPath(
    new URL(
      "../../../scripts/verify-conformance-fixtures.mjs",
      import.meta.url,
    ),
  );

  await expect(run(verifier)).rejects.toMatchObject({
    code: 1,
    snapshot: {
      stderr: {
        text: expect.stringContaining("Run npm run build:fixtures first."),
      },
    },
  });
  const custom = await run(verifier, "named-manifest.json").catch(
    (cause: unknown) => cause,
  );
  expect(custom).toMatchObject({
    code: 1,
    snapshot: {
      stderr: {
        text: expect.stringContaining("named-manifest.json"),
      },
    },
  });
  expect(custom).toMatchObject({
    snapshot: {
      stderr: {
        text: expect.not.stringContaining("Run npm run build:fixtures first."),
      },
    },
  });
});

import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const routes = `
adb-device-analysis android-analysis apktool-resource-analysis apple-application-analysis
binary-diagnostics browser-observation browser-scenario-contract cli client-configuration
client-verification electron-observation evm-bytecode firmware-analysis flutter-analysis
frida-instrumentation ghidra-dos ghidra-mips ghidra-nativeaot ghidra-provider ghidra-psp
ghidra-riscv go-binaries harmony-analysis http3-capture-lab ida-provider installation
javascript-application-graph javascript-application-workflows javascript-artifact-reconstruction
javascript-recovery javascript-runtime-observation javascript-runtime-reconciliation
jeb-analysis managed-code-analysis mcp-contracts mcp-prompts migration-6.2
native-investigation packet-captures pcap-analysis process-capture raw-binary reconstruction-obligation-ledgers
reconstruction-readiness recorded-crashes releasing signal-recordings sqlite-databases
testing tool-design wasm-artifacts web-network-captures web-runtime web-source-location
website-module-trace website-script-export windows-ghidra-p0
binary-hardening desktop-application-capture desktop-application-export desktop-application-state
desktop-application-tasks desktop-build-computer desktop-build-witness ines-containers
design/limits-and-recovery linux-auditd-logs
`
  .trim()
  .split(/\s+/u);
assert.equal(routes.length, 67);
assert.equal(new Set(routes).size, routes.length);

const documentation = resolve(
  fileURLToPath(new URL("../docs/", import.meta.url)),
);
const output = resolve(documentation, ".vitepress/dist");
await stat(output).catch((cause) => {
  if (cause?.code !== "ENOENT") throw cause;
  throw new Error(
    `Rendered documentation is missing at ${output}. Run npm run docs:build first.`,
    { cause },
  );
});
const origin = "https://documentation.invalid";
const checked = new Set();
let internalTargets = 0;
let sourceLinks = 0;
const htmlPages = [];
const directories = [output];
while (directories.length > 0) {
  const directory = directories.pop();
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) directories.push(path);
    else if (entry.isFile() && entry.name.endsWith(".html"))
      htmlPages.push(path);
  }
}
htmlPages.sort();
const READ_CONCURRENCY = 32;
/** @type {Map<string, Awaited<ReturnType<typeof readPublishedPage>>>} */
const pages = new Map();
let nextPageIndex = 0;
await Promise.all(
  Array.from(
    { length: Math.min(READ_CONCURRENCY, htmlPages.length) },
    async () => {
      while (nextPageIndex < htmlPages.length) {
        const page = htmlPages[nextPageIndex++];
        pages.set(page, await readPublishedPage(page));
      }
    },
  ),
);
for (const page of htmlPages) {
  const route = page
    .slice(output.length + 1)
    .split(sep)
    .join("/");
  const references = pages.get(page);
  assert.ok(references !== undefined, route + ": missing cached HTML page");
  if (route !== "404.html" && route !== "index.html") {
    const source = physicalEditSource(references.links, route);
    assert.ok(
      (await stat(source)).isFile(),
      route + ": edit link source is missing",
    );
    sourceLinks++;
  }
  for (const destination of references.links) {
    const url = new URL(destination, origin + "/rea/" + route);
    if (url.origin !== origin) continue;
    assert.ok(
      url.pathname.startsWith("/rea/"),
      route + ": local link escaped site base " + destination,
    );
    const key = url.pathname + url.hash;
    if (checked.has(key)) continue;
    checked.add(key);
    let target = decodeURIComponent(url.pathname.slice("/rea/".length));
    if (!target || target.endsWith("/")) target += "index.html";
    else if (!basename(target).includes(".")) target += ".html";
    const physical = resolve(output, target);
    assert.ok(
      physical.startsWith(output + sep),
      destination + ": published path escaped site output",
    );
    const cachedTarget = pages.get(physical);
    if (cachedTarget === undefined) {
      const targetStat = await stat(physical).catch((cause) => {
        if (cause?.code !== "ENOENT" && cause?.code !== "ENOTDIR") throw cause;
      });
      assert.ok(
        targetStat?.isFile(),
        route + ": broken rendered target " + destination,
      );
    }
    if (url.hash && target.endsWith(".html")) {
      const fragment = decodeURIComponent(url.hash.slice(1));
      const targetPage = cachedTarget ?? (await readPublishedPage(physical));
      assert.ok(
        targetPage.ids.has(fragment),
        route + ": missing rendered anchor " + destination,
      );
    }
    internalTargets++;
  }
}
for (const route of routes) {
  const path = resolve(output, route + ".html");
  const references = pages.get(path) ?? (await readPublishedPage(path));
  const edit = physicalEditSource(references.links, route);
  assert.equal(basename(edit), basename(route) + ".md");
}

async function readPublishedPage(path) {
  const html = await readFile(path, "utf8");
  const { parse, defaultTreeAdapter } = await import("parse5");
  const links = [];
  const ids = new Set();
  /** @type {import("parse5").DefaultTreeAdapterTypes.Node[]} */
  const nodes = [parse(html)];
  for (let node = nodes.pop(); node !== undefined; node = nodes.pop()) {
    if (defaultTreeAdapter.isElementNode(node)) {
      const id = node.attrs.find(({ name }) => name === "id");
      if (id !== undefined) ids.add(id.value);
      const attribute =
        node.tagName === "a"
          ? "href"
          : node.tagName === "img"
            ? "src"
            : undefined;
      const target = node.attrs.find(({ name }) => name === attribute);
      if (target !== undefined) links.push(target.value);
    }
    if ("childNodes" in node) {
      for (let index = node.childNodes.length - 1; index >= 0; index--)
        nodes.push(node.childNodes[index]);
    }
  }
  return { links, ids };
}

function physicalEditSource(links, route) {
  const prefix = "https://github.com/morluto/rea/edit/main/docs/";
  const edit = links.find(
    (link) => link.startsWith(prefix) && link.length > prefix.length,
  );
  assert.ok(edit, route + ": missing physical-source edit link");
  const source = resolve(
    documentation,
    decodeURIComponent(edit.slice(prefix.length)),
  );
  assert.ok(
    source.startsWith(documentation + sep),
    route + ": source escaped documentation root",
  );
  return source;
}
console.log(
  JSON.stringify({
    ok: true,
    published_routes: routes.length,
    html_pages: htmlPages.length,
    physical_edit_links: sourceLinks,
    distinct_internal_targets_and_anchors: internalTargets,
    scope:
      "actual generated HTML, local guide routes/edit sources/images and anchors; external network links are not fetched",
  }),
);

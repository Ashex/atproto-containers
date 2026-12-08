// Builder-stage tool for tests/support/pds-stage/Dockerfile. It transpiles the
// two patched @atproto/pds sources (no type check, no project build) with the
// toolchain the atproto tag resolves, and checks the result against stage.json.
//
//   reproduce <stage.json> <packageRoot> <sourceDir> <imageDist>
//       Transpile the UNPATCHED sources and require the .js and .js.map to be
//       byte-identical to the recorded image's own files. Proves the transpile
//       step reproduces the published build before it is trusted for the patch.
//   build <stage.json> <packageRoot> <sourceDir> <outDir>
//       Transpile the patched sources into outDir (mode 0644) and require every
//       overlay file to carry the sha256 recorded in stage.json.
//
// <packageRoot> is packages/pds of the fetched atproto tree; <sourceDir> holds
// the sources under the same relative paths as packages/pds (src/...).
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "@typescript/typescript6";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function compilerOptions(packageRoot) {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    join(packageRoot, "tsconfig.build.json"),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(diagnostic) {
        throw new Error(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
        );
      },
    },
  );
  // transpileModule cannot see the package's "type": "module", so NodeNext
  // would emit CommonJS. The package is ESM.
  return { ...parsed.options, module: ts.ModuleKind.ESNext };
}

/** Map of `dist/...` path to emitted bytes for the given sources. */
function transpileSources(stage, packageRoot, sourceDir) {
  const options = compilerOptions(packageRoot);
  const emitted = new Map();
  for (const source of stage.sources) {
    const result = ts.transpileModule(
      readFileSync(join(sourceDir, source), "utf8"),
      {
        compilerOptions: options,
        // The path decides the relative `sources` entry of the source map.
        fileName: join(packageRoot, source),
        reportDiagnostics: true,
      },
    );
    // Option diagnostics (module NodeNext/ESNext mismatch) have no file and
    // are expected; syntax errors in the source are not.
    const syntax = (result.diagnostics ?? []).filter((item) => item.file);
    if (syntax.length) {
      throw new Error(`${source}: syntax errors`);
    }
    const target = source.replace(/^src\//, "dist/").replace(/\.ts$/, ".js");
    emitted.set(target, Buffer.from(result.outputText));
    emitted.set(`${target}.map`, Buffer.from(result.sourceMapText));
  }
  return emitted;
}

const [command, stagePath, packageRoot, sourceDir, target] =
  process.argv.slice(2);
const stage = JSON.parse(readFileSync(stagePath, "utf8"));
const emitted = transpileSources(
  stage,
  resolve(packageRoot),
  resolve(sourceDir),
);
const byCodeUnit = (a, b) => Number(a > b) - Number(a < b);
const overlayPaths = stage.overlay.map((entry) => entry.path).sort(byCodeUnit);
if (
  JSON.stringify([...emitted.keys()].sort(byCodeUnit)) !==
  JSON.stringify(overlayPaths)
) {
  throw new Error("Emitted files differ from the overlay paths in stage.json");
}

if (command === "reproduce") {
  for (const [path, bytes] of emitted) {
    const image = readFileSync(join(target, path.replace(/^dist\//, "")));
    if (!image.equals(bytes)) {
      throw new Error(`Transpile does not reproduce the image's ${path}`);
    }
    console.log(`reproduced ${path} ${sha256(bytes)}`);
  }
} else if (command === "build") {
  for (const { path, sha256: expected } of stage.overlay) {
    const bytes = emitted.get(path);
    if (sha256(bytes) !== expected) {
      throw new Error(
        `${path} hashes to ${sha256(bytes)}, stage.json names ${expected}`,
      );
    }
    const file = join(target, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    chmodSync(file, 0o644);
    console.log(`wrote ${path} ${expected}`);
  }
} else {
  throw new Error(
    "usage: transpile.mjs <reproduce|build> <stage.json> <packageRoot> <sourceDir> <imageDist|outDir>",
  );
}

// Spike #2272 (throwaway): run babel-plugin-react-compiler over every src/ui/**/*.tsx and
// classify each function the compiler looked at. panicThreshold "none" lets a bad function
// leave an error event instead of failing the whole file.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { transformSync } from "@babel/core";

const root = resolve("src/ui");
const withTests = process.argv.includes("--with-tests");
const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.name.endsWith(".tsx") && (withTests || !/\.test\.tsx$/.test(entry.name)))
      files.push(path);
  }
})(root);

const counts = { CompileSuccess: 0, CompileSkip: 0, CompileError: 0, PipelineError: 0 };
const bails = [];
const perFile = [];

for (const filename of files) {
  const rel = filename.slice(filename.indexOf("src/"));
  const events = [];
  transformSync(readFileSync(filename, "utf8"), {
    filename,
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ["jsx", "typescript"], sourceType: "module" },
    plugins: [
      [
        "babel-plugin-react-compiler",
        {
          panicThreshold: "none",
          logger: {
            logEvent(_file, event) {
              events.push(event);
              counts[event.kind] = (counts[event.kind] ?? 0) + 1;
              if (event.kind === "CompileError" || event.kind === "PipelineError") {
                // The compiler reports one function many times; its payload sits under detail.options.
                const detail = event.detail?.options;
                const first = detail?.details?.[0];
                const bail = {
                  file: rel,
                  fnLine: event.fnLoc?.start?.line,
                  at: first?.loc?.start?.line ?? event.fnLoc?.start?.line,
                  kind: event.kind,
                  category: detail?.category,
                  reason: detail?.reason ?? String(event.data ?? ""),
                  message: first?.message,
                };
                if (
                  !bails.some(
                    (b) =>
                      b.file === bail.file &&
                      b.fnLine === bail.fnLine &&
                      b.message === bail.message &&
                      b.reason === bail.reason,
                  )
                )
                  bails.push(bail);
              } else if (event.kind === "CompileSkip") {
                bails.push({
                  file: rel,
                  fnLine: event.fnLoc?.start?.line,
                  at: event.fnLoc?.start?.line,
                  kind: "CompileSkip",
                  reason: event.detail?.options?.reason ?? event.reason,
                  message: event.detail?.options?.description ?? event.description,
                });
              }
            },
          },
        },
      ],
    ],
    code: false,
    ast: false,
  });
  const compiled = events.filter((e) => e.kind === "CompileSuccess").length;
  const total = events.length;
  if (total > 0) perFile.push({ file: rel, compiled, total });
}

const compiled = counts.CompileSuccess;
const total =
  counts.CompileSuccess + counts.CompileSkip + counts.CompileError + counts.PipelineError;
// A bail-out is re-reported for every body it stops at, so count distinct functions.
const failedFns = new Set(bails.map((b) => `${b.file}:${b.fnLine}`));
console.log(
  JSON.stringify(
    {
      files: files.length,
      events: counts,
      compiled,
      failedFunctions: failedFns.size,
      total,
      bails,
      perFile,
    },
    null,
    2,
  ),
);
console.error(
  `compiled ${compiled} of ${compiled + failedFns.size} functions (${failedFns.size} bailed) in ${files.length} .tsx files`,
);

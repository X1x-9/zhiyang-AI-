import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, resolve) {
    if (specifier.startsWith("@/") || (specifier.startsWith(".") && context.parentURL?.startsWith(root.href) && !context.parentURL.includes("node_modules/"))) {
      const url = specifier.startsWith("@/") ? new URL(specifier.slice(2), root) : new URL(specifier, context.parentURL);
      const file = fileURLToPath(url);
      const path = file.endsWith(".ts") ? file : file + ".ts";
      if (existsSync(path)) return { url: pathToFileURL(path).href, shortCircuit: true };
    }
    return resolve(specifier, context);
  },
  load(url, context, load) {
    if (!url.startsWith(root.href) || !url.endsWith(".ts") || url.includes("node_modules/")) return load(url, context);
    const source = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      fileName: fileURLToPath(url),
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText;
    return { source, format: "commonjs", shortCircuit: true };
  },
});

/**
 * Standard HamkareBlazor JS build. The version-pinned Highcharts dependency is
 * resolved at build time; consumers never need a separate script URL.
 */
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const project = path.dirname(fileURLToPath(import.meta.url));
const installed = path.join(project, "..", "node_modules", "highcharts");
// The local directory is retained only for isolated synthetic helper tests.
const root = fs.existsSync(path.join(installed, "package.json")) ? installed : path.join(project, "Vendor", "Highcharts");
const output = path.join(project, "wwwroot", "HamkareBlazor.min.js");
const marker = path.join(project, ".licensed-highcharts-output");
const cssMarker = path.join(project, ".licensed-highcharts-css-complete");
const cssOutput = path.join(project, "wwwroot", "HamkareBlazor.min.css");
const common = ["drilldown", "exporting", "export-data", "accessibility"];
const allowedProducts = ["stock", "map", "gantt"];
const optionalModules = ["more", "3d", "annotations", "no-data", "boost"];

function localContent(name) {
    const filename = path.join(root, name);
    if (!fs.existsSync(filename) || !fs.statSync(filename).isFile())
        throw new Error("Missing Highcharts build input (restore pinned npm dependencies): " + name);
    // Do not follow symlinks outside the publisher's fixed input directory.
    const realRoot = fs.realpathSync(root);
    const realPath = fs.realpathSync(filename);
    if (!realPath.startsWith(realRoot + path.sep))
        throw new Error("Highcharts input is outside the local vendor directory: " + name);
    return fs.readFileSync(realPath, "utf8");
}

function localScript(name) {
    const content = localContent(name);
    // Match official distribution license banners; fail closed if the version is absent.
    const version = content.slice(0, 2048).match(/(?:Highcharts(?:\s+(?:Stock|Maps|Gantt))?|Highstock|Highmaps)(?:\s+JS)?\s+v(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)/i)?.[1];
    if (!version) throw new Error("Highcharts version banner is missing: " + name);
    return { name, version, content: content.replace(/^\uFEFF/, "").replace(/^\s*\/\/[@#]\s*sourceMappingURL=.*$/gm, "") };
}

export function readLicensedHighcharts(products, modules = "") {
    const selected = products.split(",").map(x => x.trim()).filter(Boolean);
    if (new Set(selected).size !== selected.length || selected.some(x => !allowedProducts.includes(x)))
        throw new Error("Highcharts products must be a comma-separated subset of stock,map,gantt.");
    const extras = modules.split(",").map(x => x.trim()).filter(Boolean);
    if (new Set(extras).size !== extras.length || extras.some(x => !optionalModules.includes(x)))
        throw new Error("Highcharts modules must be a comma-separated subset of more,3d,annotations,no-data,boost.");
    const scripts = [localScript("highcharts.js"),
        ...["more", "3d"].filter(x => extras.includes(x)).map(x => localScript("highcharts-" + x + ".js")),
        ...allowedProducts.filter(x => selected.includes(x)).map(x => localScript("modules/" + x + ".js")),
        ...["annotations", "no-data"].filter(x => extras.includes(x)).map(x => localScript("modules/" + (x === "no-data" ? "no-data-to-display" : x) + ".js")),
        ...common.map(x => localScript("modules/" + x + ".js")),
        ...(extras.includes("boost") ? [localScript("modules/boost.js")] : [])];
    const version = scripts[0].version;
    if (scripts.some(x => x.version !== version))
        throw new Error("All selected Highcharts scripts must have the same version as highcharts.js.");
    const manifest = JSON.parse(localContent("package.json"));
    if (manifest.name !== "highcharts" || manifest.version !== version)
        throw new Error("Highcharts package.json must match the selected distribution version.");
    const css = localContent("css/highcharts.css");
    if (!css.trim()) throw new Error("Highcharts stylesheet is empty.");
    // The official styled-mode stylesheet is self-contained; never introduce runtime imports.
    if (/@import\s|url\s*\(/i.test(css)) throw new Error("Highcharts stylesheet must be self-contained.");
    const license = localContent("LICENSE.txt");
    if (!license.trim()) throw new Error("Highcharts license notice is missing.");
    return { version, products: allowedProducts.filter(x => selected.includes(x)), modules: optionalModules.filter(x => extras.includes(x)), scripts, css };
}

export async function buildStandardJS({ licensed = false, products = "", modules = "" } = {}) {
    if (!licensed && (products || modules)) throw new Error("Highcharts products/modules require explicit licensed build opt-in.");
    // Validate all selected files before touching previous generated assets.
    const vendor = licensed ? readLicensedHighcharts(products, modules) : null;
    const entry = path.join(project, "TScripts", "entrypoint.js");
    if (!fs.existsSync(entry)) throw new Error("JS entrypoint missing: " + entry);
    if (vendor) {
        // Set the guard before modifying the standard output. Failed licensed builds cannot
        // accidentally be packed as the public/default package.
        fs.rmSync(cssMarker, { force: true });
        fs.writeFileSync(marker, JSON.stringify({ version: vendor.version, products: vendor.products, modules: vendor.modules, cssIncluded: false }));
    }
    const result = await Bun.build({
        entrypoints: [entry],
        outdir: path.dirname(output),
        minify: true,
        format: "iife",
        target: "browser",
        naming: { entry: path.basename(output) },
        sourcemap: "linked"
    });
    if (!result.success) throw new Error("HamkareBlazor JS bundling failed.");
    if (vendor) {
        // Preserve the official script contents/license banners and UMD globals. The standard
        // Hamkare wrapper IIFE follows all vendor scripts; there is still just one browser JS.
        const bridge = fs.readFileSync(output, "utf8").replace(/^\s*\/\/[@#]\s*sourceMappingURL=.*$/gm, "");
        fs.writeFileSync(output, vendor.scripts.map(x => x.content).join("\n;\n") + "\n;\n" + bridge);
    }
    // Only the completed stylesheet build may clear a licensed marker.
}

// Called only after Sass successfully generates the standard Hamkare stylesheet.
export function finishStandardCSS({ licensed = false, products = "", modules = "" } = {}) {
    if (!licensed) {
        fs.rmSync(marker, { force: true });
        fs.rmSync(cssMarker, { force: true });
        return;
    }
    const vendor = readLicensedHighcharts(products, modules);
    const expected = { version: vendor.version, products: vendor.products, modules: vendor.modules, cssIncluded: false };
    const previous = JSON.parse(fs.readFileSync(marker, "utf8"));
    if (JSON.stringify(previous) !== JSON.stringify(expected))
        throw new Error("Build the matching licensed JavaScript before the stylesheet.");
    fs.appendFileSync(cssOutput, "\n/* Highcharts styled-mode stylesheet, separately licensed. */\n" + vendor.css);
    fs.writeFileSync(marker, JSON.stringify({ ...expected, cssIncluded: true }));
    const digest = filename => createHash("sha256").update(fs.readFileSync(filename)).digest("hex").toUpperCase();
    fs.writeFileSync(cssMarker, digest(output) + "\n" + digest(cssOutput) + "\n");
}

if (import.meta.main) {
    const licensed = process.argv.includes("--licensed-highcharts");
    const products = process.argv.find(x => x.startsWith("--highcharts-products="))?.split("=", 2)[1] ?? "";
    const modules = process.argv.find(x => x.startsWith("--highcharts-modules="))?.split("=", 2)[1] ?? "";
    await buildStandardJS({ licensed, products, modules });
}

/**
 * Standard HamkareBlazor JS build. The optional local Highcharts input is
 * intentionally publisher-only; consumers never need a separate script URL.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const project = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(project, "Vendor", "Highcharts");
const output = path.join(project, "wwwroot", "HamkareBlazor.min.js");
const marker = path.join(project, ".licensed-highcharts-output");
const common = ["drilldown", "exporting", "export-data", "accessibility"];
const allowedProducts = ["stock", "map", "gantt"];
const optionalModules = ["more", "3d", "annotations", "no-data", "boost"];

function localScript(name) {
    const filename = path.join(root, name);
    if (!fs.existsSync(filename) || !fs.statSync(filename).isFile())
        throw new Error("Missing licensed Highcharts build input: " + name);
    // Do not follow symlinks outside the publisher's fixed input directory.
    const realRoot = fs.realpathSync(root);
    const realPath = fs.realpathSync(filename);
    if (!realPath.startsWith(realRoot + path.sep))
        throw new Error("Highcharts input is outside the local vendor directory: " + name);
    const content = fs.readFileSync(realPath, "utf8");
    // Match official distribution license banners; fail closed if the version is absent.
    const version = content.slice(0, 2048).match(/Highcharts(?:\s+(?:JS|Stock|Maps|Gantt))?\s+v(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)/i)?.[1];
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
    return { version, products: allowedProducts.filter(x => selected.includes(x)), modules: optionalModules.filter(x => extras.includes(x)), scripts };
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
        fs.writeFileSync(marker, JSON.stringify({ version: vendor.version, products: vendor.products, modules: vendor.modules }));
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
    } else {
        // Never clear the marker until a clean default bundle has actually been generated.
        fs.rmSync(marker, { force: true });
    }
}

if (import.meta.main) {
    const licensed = process.argv.includes("--licensed-highcharts");
    const products = process.argv.find(x => x.startsWith("--highcharts-products="))?.split("=", 2)[1] ?? "";
    const modules = process.argv.find(x => x.startsWith("--highcharts-modules="))?.split("=", 2)[1] ?? "";
    await buildStandardJS({ licensed, products, modules });
}

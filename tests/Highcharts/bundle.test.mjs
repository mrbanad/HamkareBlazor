// MIT-only synthetic build test; no third-party engine is accessed.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// Build the real bridge sources in an isolated fixture, leaving the actual
// licensed build output untouched even when this test runs after Pack.
const baseline = fs.mkdtempSync(path.join(os.tmpdir(), "hamkare-baseline-test-"));
let fullBundle;
try {
    const source = fileURLToPath(new URL("../../src/HamkareBlazor/", import.meta.url));
    fs.cpSync(path.join(source, "TScripts"), path.join(baseline, "TScripts"), { recursive: true });
    fs.copyFileSync(path.join(source, "build-js.mjs"), path.join(baseline, "build-js.mjs"));
    fs.mkdirSync(path.join(baseline, "wwwroot"));
    const baselineBuild = Bun.spawnSync([process.execPath, path.join(baseline, "build-js.mjs")]);
    assert.equal(baselineBuild.exitCode, 0, baselineBuild.stderr.toString());
    fullBundle = fs.readFileSync(path.join(baseline, "wwwroot/HamkareBlazor.min.js"), "utf8");
} finally {
    fs.rmSync(baseline, { recursive: true, force: true });
}
const browser = vm.createContext({
    console, setTimeout, clearTimeout,
    getComputedStyle() { return { getPropertyValue() { return ""; } }; },
    document: { addEventListener() {}, removeEventListener() {}, documentElement: {}, body: {}, querySelector() { return null; } },
    navigator: {}, addEventListener() {}, removeEventListener() {},
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; }
});
browser.window = browser;
vm.runInContext(fullBundle, browser);
const fullBridge = browser.hamkareHighcharts;
assert.equal(typeof fullBridge.create, "function");
assert.equal(typeof browser.hamkareResizeObserver, "object");
assert.equal(browser.Highcharts, undefined);
vm.runInContext(fullBundle, browser);
assert.equal(browser.hamkareHighcharts, fullBridge);

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "hamkare-bundle-test-"));
try {
    const source = new URL("../../src/HamkareBlazor/", import.meta.url);
    for (const dir of ["TScripts", "wwwroot", "Vendor/Highcharts/modules", "Vendor/Highcharts/css"])
        fs.mkdirSync(path.join(temp, dir), { recursive: true });
    fs.copyFileSync(new URL("build-js.mjs", source), path.join(temp, "build-js.mjs"));
    fs.copyFileSync(new URL("TScripts/HamkareHighcharts.js", source), path.join(temp, "TScripts/HamkareHighcharts.js"));
    fs.writeFileSync(path.join(temp,"TScripts/entrypoint.js"), 'import "./HamkareHighcharts";');
    const base = path.join(temp,"Vendor/Highcharts");
    const put = (name, body, version = "12.4.0", banner = "Highcharts JS") => fs.writeFileSync(path.join(base,name),
        "/* " + banner + " v" + version + " - synthetic test */\n" + body);
    put("highcharts.js","globalThis.Highcharts = { order: ['core'] };");
    for (const name of ["stock","map","gantt","drilldown","exporting","export-data","accessibility","annotations","no-data-to-display","boost","extra"])
        put("modules/"+name+".js","globalThis.Highcharts.order.push("+JSON.stringify(name)+");");
    put("highcharts-more.js", "globalThis.Highcharts.order.push('more');");
    put("highcharts-3d.js", "globalThis.Highcharts.order.push('3d');");
    put("modules/stock.js", "globalThis.Highcharts.order.push('stock');", "12.4.0", "Highstock JS");
    put("modules/map.js", "globalThis.Highcharts.order.push('map');", "12.4.0", "Highmaps JS");
    put("modules/gantt.js", "globalThis.Highcharts.order.push('gantt');", "12.4.0", "Highcharts Gantt JS");
    fs.writeFileSync(path.join(base,"package.json"), JSON.stringify({name:"highcharts",version:"12.4.0"}));
    fs.writeFileSync(path.join(base,"LICENSE.txt"), "Synthetic fixture only");
    fs.writeFileSync(path.join(base,"css/highcharts.css"), ".highcharts-root { color: red; }");
    const cssFile = path.join(temp,"wwwroot/HamkareBlazor.min.css");
    const { finishStandardCSS } = await import(path.join(temp,"build-js.mjs"));
    const run = (...args) => Bun.spawnSync([process.execPath, path.join(temp,"build-js.mjs"), ...args]);
    const file = path.join(temp,"wwwroot/HamkareBlazor.min.js");
    const marker = path.join(temp,".licensed-highcharts-output");
    const cssMarker = path.join(temp,".licensed-highcharts-css-complete");
    assert.equal(run().exitCode,0);
    let context = vm.createContext({});
    vm.runInContext(fs.readFileSync(file,"utf8"),context);
    assert.equal(typeof context.hamkareHighcharts.create,"function");
    assert.equal(context.Highcharts,undefined);
    assert.equal(fs.existsSync(marker),false);
    assert.equal(run("--licensed-highcharts","--highcharts-products=gantt,stock","--highcharts-modules=boost,no-data,annotations,3d,more").exitCode,0);
    context = vm.createContext({});
    const licensed = fs.readFileSync(file,"utf8");
    vm.runInContext(licensed,context);
    assert.deepEqual(Array.from(context.Highcharts.order),["core","more","3d","stock","gantt","annotations","no-data-to-display","drilldown","exporting","export-data","accessibility","boost"]);
    const bridge = context.hamkareHighcharts;
    vm.runInContext(licensed,context);
    assert.equal(context.hamkareHighcharts,bridge);
    assert.equal(fs.existsSync(marker),true);
    assert.equal(JSON.parse(fs.readFileSync(marker,"utf8")).cssIncluded,false);
    assert.equal(fs.existsSync(cssMarker),false);
    fs.writeFileSync(cssFile,".hamkare-test { color: blue; }");
    finishStandardCSS({ licensed:true, products:"gantt,stock", modules:"boost,no-data,annotations,3d,more" });
    assert.equal(JSON.parse(fs.readFileSync(marker,"utf8")).cssIncluded,true);
    assert.equal(fs.existsSync(cssMarker),true);
    const sha = filename => createHash("sha256").update(fs.readFileSync(filename)).digest("hex").toUpperCase();
    assert.deepEqual(fs.readFileSync(cssMarker,"utf8").trim().split("\n"),[sha(file),sha(cssFile)]);
    assert.match(fs.readFileSync(cssFile,"utf8"), /hamkare-test.*[\s\S]*highcharts-root/);
    assert.equal(fs.readdirSync(path.join(temp,"wwwroot")).filter(x=>x.endsWith(".js")).length,1);
    put("modules/drilldown.js","", "12.3.0");
    assert.notEqual(run("--licensed-highcharts").exitCode,0);
    assert.equal(fs.existsSync(marker),true);
    assert.equal(run().exitCode,0);
    assert.equal(fs.existsSync(marker),true);
    fs.writeFileSync(cssFile,".hamkare-test { color: blue; }");
    finishStandardCSS();
    assert.equal(fs.existsSync(marker),false);
    assert.equal(fs.existsSync(cssMarker),false);
    assert.doesNotMatch(fs.readFileSync(cssFile,"utf8"), /highcharts-root/);
    context = vm.createContext({});
    vm.runInContext(fs.readFileSync(file,"utf8"),context);
    assert.equal(context.Highcharts,undefined);
    assert.equal(typeof context.hamkareHighcharts.create,"function");
    console.log("Standard one-bundle publisher-mode smoke passed (synthetic vendor only).");
} finally {
    fs.rmSync(temp,{recursive:true,force:true});
}

// MIT-only regression for stale markers and publisher MSBuild asset target execution.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "hamkare-pack-guard-"));
try {
    const source = new URL("../../src/HamkareBlazor/HamkareBlazor.csproj", import.meta.url);
    const project = path.join(temp, "HamkareBlazor.csproj");
    fs.copyFileSync(source, project);
    fs.mkdirSync(path.join(temp, "wwwroot"));
    const js = path.join(temp, "wwwroot/HamkareBlazor.min.js");
    const css = path.join(temp, "wwwroot/HamkareBlazor.min.css");
    const marker = path.join(temp, ".licensed-highcharts-output");
    const complete = path.join(temp, ".licensed-highcharts-css-complete");
    const hash = value => createHash("sha256").update(value).digest("hex").toUpperCase();
    const licensedJs = "/* synthetic licensed JS */", licensedCss = "/* synthetic licensed CSS */";
    fs.writeFileSync(marker, JSON.stringify({cssIncluded:true}));
    fs.writeFileSync(complete, hash(licensedJs) + "\n" + hash(licensedCss) + "\n");
    fs.writeFileSync(js, "/* default JS */");
    fs.writeFileSync(css, "/* default CSS */");
    const run = (target, ...args) => Bun.spawnSync(["dotnet", "msbuild", project, "-t:" + target, "-v:q", ...args]);
    const stale = run("GuardHighchartsPack","-p:IncludeLicensedHighcharts=true");
    assert.notEqual(stale.exitCode,0);
    assert.match(stale.stdout.toString() + stale.stderr.toString(), /hashes do not match/);
    fs.writeFileSync(js, licensedJs);
    fs.writeFileSync(css, licensedCss);
    assert.equal(run("GuardHighchartsPack","-p:IncludeLicensedHighcharts=true").exitCode,0);
    assert.notEqual(run("GuardHighchartsPack").exitCode,0);

    // An incremental marker must not suppress the explicitly opted-in forced target.
    fs.writeFileSync(path.join(temp,"build.mjs"), 'import fs from "node:fs"; fs.writeFileSync("forced-ran","yes");');
    const forced = run("BuildWebAssetsForced","-p:IncludeLicensedHighcharts=true","-p:BunExecutable=" + process.execPath);
    assert.equal(forced.exitCode,0,forced.stdout.toString()+forced.stderr.toString());
    assert.equal(fs.readFileSync(path.join(temp,"forced-ran"),"utf8"),"yes");
    console.log("Publisher pack stale-hash guard and forced target passed.");
} finally {
    fs.rmSync(temp,{recursive:true,force:true});
}

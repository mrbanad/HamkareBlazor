// MIT-only regression for stale markers and publisher MSBuild asset target execution.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "hamkare-pack-guard-"));
try {
    const source = new URL("../../src/HamkareBlazor/HamkareBlazor.csproj", import.meta.url);
    const projectDirectory = path.join(temp, "project");
    fs.mkdirSync(projectDirectory);
    const project = path.join(projectDirectory, "HamkareBlazor.csproj");
    fs.writeFileSync(path.join(temp, "package.json"), '{"name":"test-fixture"}');
    const setup = Bun.spawnSync([process.execPath, "install", "--cwd", temp, "--ignore-scripts"]);
    assert.equal(setup.exitCode,0,setup.stdout.toString()+setup.stderr.toString());
    fs.copyFileSync(source, project);
    fs.mkdirSync(path.join(projectDirectory, "wwwroot"));
    const js = path.join(projectDirectory, "wwwroot/HamkareBlazor.min.js");
    const css = path.join(projectDirectory, "wwwroot/HamkareBlazor.min.css");
    const marker = path.join(projectDirectory, ".licensed-highcharts-output");
    const complete = path.join(projectDirectory, ".licensed-highcharts-css-complete");
    const hash = value => createHash("sha256").update(value).digest("hex").toUpperCase();
    const licensedJs = "/* synthetic licensed JS */", licensedCss = "/* synthetic licensed CSS */";
    fs.writeFileSync(marker, JSON.stringify({cssIncluded:true}));
    fs.writeFileSync(complete, hash(licensedJs) + "\n" + hash(licensedCss) + "\n");
    fs.writeFileSync(js, "/* default JS */");
    fs.writeFileSync(css, "/* default CSS */");
    const run = (target, ...args) => Bun.spawnSync(["dotnet", "msbuild", project, "-t:" + target, "-v:q", ...args]);
    const stale = run("GuardHighchartsPack");
    assert.notEqual(stale.exitCode,0);
    assert.match(stale.stdout.toString() + stale.stderr.toString(), /hashes do not match/);
    fs.writeFileSync(js, licensedJs);
    fs.writeFileSync(css, licensedCss);
    assert.equal(run("GuardHighchartsPack").exitCode,0);
    assert.equal(run("GuardHighchartsPack","-p:IncludeLicensedHighcharts=false").exitCode,0);
    assert.notEqual(run("GuardHighchartsPack","-p:SkipBunCompile=true").exitCode,0);
    fs.rmSync(complete);
    assert.notEqual(run("GuardHighchartsPack").exitCode,0);
    fs.writeFileSync(complete, hash(licensedJs) + "\n" + hash(licensedCss) + "\n");

    // Normal MSBuild must force the full build without a publisher opt-in.
    fs.writeFileSync(path.join(projectDirectory,"build.mjs"), 'import fs from "node:fs"; fs.writeFileSync("forced-ran","yes");');
    const forced = run("BuildWebAssetsForced","-p:BunExecutable=" + process.execPath);
    assert.equal(forced.exitCode,0,forced.stdout.toString()+forced.stderr.toString());
    assert.equal(fs.readFileSync(path.join(projectDirectory,"forced-ran"),"utf8"),"yes");
    console.log("Publisher pack stale-hash guard and forced target passed.");
} finally {
    fs.rmSync(temp,{recursive:true,force:true});
}

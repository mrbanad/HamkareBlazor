// Browser regression: the default native chart follows the HamkareThemeProvider, not the OS.
// Uses only synthetic data and an authorized local Highcharts bundle.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

if (process.env.HAMKARE_TEST_LICENSED_HIGHCHARTS !== "true")
    throw new Error("Run only with an authorized local Highcharts build.");

const project = fileURLToPath(new URL("../../src/HamkareBlazor/", import.meta.url));
const playwright = process.env.HAMKARE_PLAYWRIGHT_MODULE
    ? await import(pathToFileURL(path.resolve(process.env.HAMKARE_PLAYWRIGHT_MODULE)).href)
    : await import("playwright");
const browser = await playwright.chromium.launch({
    executablePath: process.env.HAMKARE_CHROMIUM_PATH || undefined,
    args: JSON.parse(process.env.HAMKARE_CHROMIUM_ARGS || "[]"),
    headless: true
});
try {
    const page = await browser.newPage({ colorScheme: "dark", viewport: { width: 1200, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => route.abort());
    await page.setContent('<html><head><style class="hamkare-theme-provider"></style></head><body>' +
        '<div id="native" class="hamkare-highcharts-host" style="width:500px;height:260px;"></div>' +
        '<div id="styled" class="hamkare-highcharts-host" style="width:500px;height:260px;"></div>' +
        '<div id="raw" style="width:500px;height:260px;"></div>' +
        '<div id="custom" class="hamkare-highcharts-host" style="width:500px;height:260px;"></div></body></html>');
    await page.addStyleTag({ path: path.join(project, "wwwroot/HamkareBlazor.min.css") });
    await page.addScriptTag({ path: path.join(project, "wwwroot/HamkareBlazor.min.js") });
    const seen = await page.evaluate(async () => {
        const themes = {
            light: { surface: "#fafbfc", text: "#212c37", secondary: "#455667", line: "#b8c0c8", divider: "#dce0e4", background: "#f0f3f7", primary: "#1668c0" },
            dark: { surface: "#252a32", text: "#e6e9ec", secondary: "#abb6c2", line: "#586272", divider: "#404853", background: "#1b2027", primary: "#79b9ff" }
        };
        function setTheme(scheme) {
            const p = themes[scheme];
            document.querySelector("style.hamkare-theme-provider").textContent =
                ":root{--hamkare-native-html-color-scheme:" + scheme + ";--hamkare-palette-surface:" + p.surface +
                ";--hamkare-palette-text-primary:" + p.text + ";--hamkare-palette-text-secondary:" + p.secondary +
                ";--hamkare-palette-lines-default:" + p.line + ";--hamkare-palette-divider:" + p.divider +
                ";--hamkare-palette-divider-light:" + p.divider + ";--hamkare-palette-background:" + p.background + ";--hamkare-palette-primary:" + p.primary + ";}";
        }
        const H = window.Highcharts;
        const bridge = window.hamkareHighcharts;
        const host = id => document.getElementById(id);
        const chart = id => H.charts.find(x => x?.renderTo?.id === id);
        function options(styledMode = false) {
            return {
                chart: { type: "column", styledMode, animation: false },
                title: { text: "Synthetic chart" },
                xAxis: { categories: ["2026/12/30"] }, yAxis: { title: { text: "Count" } },
                series: [{ id: "root", data: [{ id: "p", name: "2026/12/30", y: 3, drilldown: "child" }] }],
                drilldown: { animation: false, series: [{ id: "child", data: [4, 5] }] }
            };
        }
        function inspect(id) {
            const h = host(id);
            const read = (selector, property) => getComputedStyle(h.querySelector(selector)).getPropertyValue(property);
            return {
                index: chart(id).index,
                scheme: read(".highcharts-container", "color-scheme"),
                background: read(".highcharts-background", "fill"),
                xLabel: read(".highcharts-xaxis-labels text", "fill"),
                yLabel: read(".highcharts-yaxis-labels text", "fill"),
                axisTitle: read(".highcharts-yaxis .highcharts-axis-title", "fill"),
                credit: read(".highcharts-credits", "display"),
                activeSeries: chart(id).series[0].options.id
            };
        }
        setTheme("light");
        for (const id of ["native", "styled"])
            await bridge.create(host(id), options(id === "styled"), "chart", null, false, null, false, false, false);
        H.chart(host("raw"), options());
        const custom = options();
        custom.palette = { colorScheme: "dark", dark: { backgroundColor: "#123456", neutralColor: "#ffffff" } };
        await bridge.create(host("custom"), custom, "chart", null, false, null, false, false, false);
        const light = { native: inspect("native"), styled: inspect("styled"), raw: inspect("raw"), custom: inspect("custom") };
        const nativeChart = chart("native");
        bridge.drillToPoint(host("native"), "p");
        const drilled = inspect("native");
        setTheme("dark");
        const dark = { native: inspect("native"), styled: inspect("styled"), raw: inspect("raw"), custom: inspect("custom") };
        setTheme("light");
        const backToLight = inspect("native");
        const identicalInstance = nativeChart === chart("native");
        bridge.drillUp(host("native"));
        const up = inspect("native");
        return { light, drilled, dark, backToLight, identicalInstance, up };
    });
    console.log(JSON.stringify({ seen, errors }, null, 2));
    for (const id of ["native", "styled"]) {
        assert.equal(seen.light[id].scheme, "light");
        assert.equal(seen.light[id].background, "rgb(250, 251, 252)");
        assert.equal(seen.light[id].xLabel, "rgb(22, 104, 192)");
        assert.equal(seen.light[id].yLabel, "rgb(33, 44, 55)");
        assert.equal(seen.light[id].axisTitle, "rgb(69, 86, 103)");
        assert.equal(seen.light[id].credit, "none");
        assert.equal(seen.dark[id].scheme, "dark");
        assert.equal(seen.dark[id].background, "rgb(37, 42, 50)");
        assert.equal(seen.dark[id].xLabel, id === "native" ? "rgb(230, 233, 236)" : "rgb(121, 185, 255)");
        assert.equal(seen.dark[id].yLabel, "rgb(230, 233, 236)");
        assert.equal(seen.dark[id].axisTitle, "rgb(171, 182, 194)");
        assert.equal(seen.dark[id].credit, "none");
    }
    assert.notEqual(seen.light.raw.credit, "none");
    assert.equal(seen.light.raw.background, seen.dark.raw.background);
    assert.equal(seen.light.custom.scheme, "dark");
    assert.equal(seen.light.custom.background, "rgb(18, 52, 86)");
    assert.equal(seen.dark.custom.background, "rgb(18, 52, 86)");
    assert.equal(seen.identicalInstance, true);
    assert.equal(seen.drilled.activeSeries, "child");
    assert.equal(seen.dark.native.activeSeries, "child");
    assert.equal(seen.backToLight.activeSeries, "child");
    assert.equal(seen.backToLight.background, "rgb(250, 251, 252)");
    assert.equal(seen.up.activeSeries, "root");
    assert.equal(seen.up.xLabel, "rgb(22, 104, 192)");
    assert.deepEqual(errors, []);
    console.log("Theme synchronization, labels/background, scoped credits and live drilldown passed.");
} finally {
    await browser.close();
}

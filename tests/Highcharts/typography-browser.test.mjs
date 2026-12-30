// Browser regression for scoped, live Hamkare typography. Synthetic chart data only.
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
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => route.abort());
    const ids = ["native", "styled", "outside", "outside-styled", "custom", "raw"];
    await page.setContent('<html><head><style class="hamkare-theme-provider"></style></head><body>' +
        ids.map(id => '<div id="' + id + '" class="' + (id === "raw" ? "" : "highcharts-hamkare-typography hamkare-highcharts-host") +
            '" style="width:500px;height:260px;"></div>').join("") +
        '<p id="ordinary">Ordinary Hamkare text</p></body></html>');
    await page.addStyleTag({ path: path.join(project, "wwwroot/HamkareBlazor.min.css") });
    await page.addScriptTag({ path: path.join(project, "wwwroot/HamkareBlazor.min.js") });
    const result = await page.evaluate(async ids => {
        const H = window.Highcharts, bridge = window.hamkareHighcharts;
        const host = id => document.getElementById(id);
        const chart = id => H.charts.find(c => c?.renderTo?.id === id);
        function font(value) {
            document.querySelector("style.hamkare-theme-provider").textContent =
                ":root{--hamkare-typography-default-family:" + value + ";}";
        }
        function options(id) {
            return {
                chart: { type: "column", styledMode: id.includes("styled"), animation: false },
                title: { text: "Synthetic" },
                xAxis: { categories: ["One", "Two"] }, yAxis: { title: { text: "Count" } },
                legend: { enabled: true },
                tooltip: { outside: id.includes("outside"), animation: false, useHTML: id === "outside" },
                plotOptions: { series: { dataLabels: { enabled: true }, animation: false } },
                series: [{ name: "Series", data: [3, 7] }]
            };
        }
        function inspect(id) {
            const h = host(id), c = chart(id);
            c.tooltip.refresh(c.series[0].points[0]);
            const tooltip = c.tooltip.outside ? c.tooltip.container : h.querySelector(".highcharts-tooltip");
            const tipText = tooltip?.querySelector("text, span");
            const properties = [
                ".highcharts-root", ".highcharts-title", ".highcharts-xaxis-labels text",
                ".highcharts-yaxis-labels text", ".highcharts-yaxis .highcharts-axis-title",
                ".highcharts-data-label text", ".highcharts-legend-item text"
            ];
            const fonts = Object.fromEntries(properties.map(selector => {
                const element = h.querySelector(selector);
                if (!element) throw new Error(id + " missing " + selector);
                return [selector, getComputedStyle(element).fontFamily];
            }));
            if (!tipText) throw new Error(id + " missing tooltip text");
            fonts.tooltip = getComputedStyle(tipText).fontFamily;
            return { fonts, index: c.index };
        }
        font('"Courier New", monospace');
        for (const id of ids) {
            const conf = options(id);
            if (id === "custom") {
                conf.chart.style = { fontFamily: "Arial" };
                conf.title.style = { fontFamily: '"Times New Roman"' };
            }
            if (id === "raw") H.chart(host(id), conf);
            else await bridge.create(host(id), conf, "chart", null, false, null, false, false, false);
        }
        const capture = () => Object.fromEntries(ids.map(id => [id, inspect(id)]));
        const first = capture(), firstBody = getComputedStyle(host("ordinary")).fontFamily;
        font('"Georgia", serif');
        const second = capture(), secondBody = getComputedStyle(host("ordinary")).fontFamily;
        return { first, second, firstBody, secondBody };
    }, ids);
    console.log(JSON.stringify({ result, errors }, null, 2));
    assert.match(result.firstBody, /Courier New/);
    assert.match(result.secondBody, /Georgia/);
    for (const phase of ["first", "second"]) {
        const expected = result[phase + "Body"];
        for (const id of ["native", "styled", "outside", "outside-styled"])
            for (const [selector, actual] of Object.entries(result[phase][id].fonts))
                assert.equal(actual, expected, id + " " + phase + " " + selector);
        assert.match(result[phase].custom.fonts[".highcharts-root"], /Arial/);
        assert.match(result[phase].custom.fonts[".highcharts-title"], /Times New Roman/);
        assert.notEqual(result[phase].raw.fonts[".highcharts-root"], expected);
    }
    for (const id of ids) assert.equal(result.first[id].index, result.second[id].index);
    assert.deepEqual(result.first.raw, result.second.raw);
    assert.deepEqual(errors, []);
    console.log("Scoped live chart/axis/legend/label/tooltip fonts and explicit custom styles passed.");
} finally {
    await browser.close();
}

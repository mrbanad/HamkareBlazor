// Browser regression for native export-menu translations. Synthetic data only.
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
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => route.abort());
    const cultures = [
    [
        "fa-IR",
        {
            "contextButtonTitle": "منوی نمودار",
            "viewFullscreen": "نمایش تمام‌صفحه",
            "exitFullscreen": "خروج از حالت تمام‌صفحه",
            "printChart": "چاپ نمودار",
            "downloadPNG": "دانلود تصویر PNG",
            "downloadJPEG": "دانلود تصویر JPEG",
            "downloadPDF": "دانلود سند PDF",
            "downloadSVG": "دانلود تصویر برداری SVG",
            "downloadCSV": "دانلود فایل CSV",
            "downloadXLS": "دانلود فایل XLS",
            "viewData": "نمایش جدول داده‌ها",
            "hideData": "پنهان کردن جدول داده‌ها",
            "menuButtonLabel": "نمایش منوی نمودار، {chartTitle}"
        }
    ],
    [
        "en-US",
        {
            "contextButtonTitle": "Chart context menu",
            "viewFullscreen": "View in full screen",
            "exitFullscreen": "Exit from full screen",
            "printChart": "Print chart",
            "downloadPNG": "Download PNG image",
            "downloadJPEG": "Download JPEG image",
            "downloadPDF": "Download PDF document",
            "downloadSVG": "Download SVG vector image",
            "downloadCSV": "Download CSV",
            "downloadXLS": "Download XLS",
            "viewData": "View data table",
            "hideData": "Hide data table",
            "menuButtonLabel": "View chart context menu, {chartTitle}"
        }
    ],
    [
        "ar-SA",
        {
            "contextButtonTitle": "قائمة المخطط",
            "viewFullscreen": "عرض بملء الشاشة",
            "exitFullscreen": "الخروج من وضع ملء الشاشة",
            "printChart": "طباعة المخطط",
            "downloadPNG": "تنزيل صورة PNG",
            "downloadJPEG": "تنزيل صورة JPEG",
            "downloadPDF": "تنزيل مستند PDF",
            "downloadSVG": "تنزيل صورة متجهة SVG",
            "downloadCSV": "تنزيل ملف CSV",
            "downloadXLS": "تنزيل ملف XLS",
            "viewData": "عرض جدول البيانات",
            "hideData": "إخفاء جدول البيانات",
            "menuButtonLabel": "عرض قائمة المخطط، {chartTitle}"
        }
    ],
    [
        "tr-TR",
        {
            "contextButtonTitle": "Grafik menüsü",
            "viewFullscreen": "Tam ekranda görüntüle",
            "exitFullscreen": "Tam ekrandan çık",
            "printChart": "Grafiği yazdır",
            "downloadPNG": "PNG görüntüsünü indir",
            "downloadJPEG": "JPEG görüntüsünü indir",
            "downloadPDF": "PDF belgesini indir",
            "downloadSVG": "SVG vektör görüntüsünü indir",
            "downloadCSV": "CSV dosyasını indir",
            "downloadXLS": "XLS dosyasını indir",
            "viewData": "Veri tablosunu göster",
            "hideData": "Veri tablosunu gizle",
            "menuButtonLabel": "Grafik menüsünü görüntüle, {chartTitle}"
        }
    ],
    [
        "fr-FR",
        {
            "contextButtonTitle": "Chart context menu",
            "viewFullscreen": "View in full screen",
            "exitFullscreen": "Exit from full screen",
            "printChart": "Print chart",
            "downloadPNG": "Download PNG image",
            "downloadJPEG": "Download JPEG image",
            "downloadPDF": "Download PDF document",
            "downloadSVG": "Download SVG vector image",
            "downloadCSV": "Download CSV",
            "downloadXLS": "Download XLS",
            "viewData": "View data table",
            "hideData": "Hide data table",
            "menuButtonLabel": "View chart context menu, {chartTitle}"
        }
    ]
];
    const labels = ["viewFullscreen", "printChart", "downloadPNG", "downloadJPEG", "downloadPDF", "downloadSVG", "downloadCSV", "downloadXLS", "viewData"];
    const ids = cultures.map((_, i) => "chart-" + i).concat("custom", "raw");
    await page.setContent('<html><body>' + ids.map(id => '<div id="' + id + '" style="display:inline-block;width:440px;height:250px;"></div>').join("") + '</body></html>');
    await page.addStyleTag({ path: path.join(project, "wwwroot/HamkareBlazor.min.css") });
    await page.addScriptTag({ path: path.join(project, "wwwroot/HamkareBlazor.min.js") });
    const info = await page.evaluate(async ({ cultures, ids, labels }) => {
        const H = window.Highcharts, bridge = window.hamkareHighcharts;
        const defaults = H.getOptions().lang.printChart;
        for (const [i, id] of ids.entries()) {
            const host = document.getElementById(id);
            const opts = {
                chart: { animation: false },
                title: { text: "Synthetic" },
                lang: { decimalPoint: "." },
                exporting: { buttons: { contextButton: { menuItems: labels } } },
                series: [{ data: [2, 4] }]
            };
            if (id === "raw") H.chart(host, opts);
            else {
                if (id === "custom") opts.lang.printChart = "Custom print";
                await bridge.create(host, opts, "chart", null, false, null, false, false, false, id === "custom" ? "fa-IR" : cultures[i][0]);
            }
        }
        return { before: defaults, after: H.getOptions().lang.printChart, count: H.charts.filter(Boolean).length };
    }, { cultures, ids, labels });
    assert.equal(info.before, info.after);
    assert.equal(info.count, ids.length);
    for (const [i, id] of ids.entries()) {
        const expected = id === "custom" ? { ...cultures[0][1], printChart: "Custom print" } :
            id === "raw" ? cultures[1][1] : cultures[i][1];
        const contextButton = page.locator("#" + id + " .highcharts-contextbutton");
        await contextButton.click({ force: true });
        const items = page.locator("#" + id + " .highcharts-menu-item:visible");
        await items.first().waitFor({ state: "visible" });
        const actual = await items.allTextContents();
        assert.deepEqual(actual, labels.map(key => expected[key]), id);
        const options = await page.evaluate(id => {
            const c = Highcharts.charts.find(chart => chart?.renderTo?.id === id);
            return { contextButtonTitle: c.options.lang.contextButtonTitle, exitFullscreen: c.options.lang.exitFullscreen, hideData: c.options.lang.hideData, decimalPoint: c.options.lang.decimalPoint};
        }, id);
        for (const key of ["contextButtonTitle", "exitFullscreen", "hideData"])
            assert.equal(options[key], expected[key], id + ":" + key);
        assert.equal(options.decimalPoint, ".");
        console.log(id, actual.join(" | "));
        await page.mouse.click(1250, 890);
    }
    assert.deepEqual(errors, []);
    console.log("All four native export menus, English fallback, explicit overrides and raw engine isolation passed.");
} finally {
    await browser.close();
}

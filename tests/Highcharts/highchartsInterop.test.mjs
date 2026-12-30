// MIT-licensed tests for the Hamkare bridge. This fake is not a Highcharts implementation.
// No proprietary library is downloaded, rendered or redistributed by these tests.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import "../../src/HamkareBlazor/TScripts/HamkareHighcharts.js";
const bridge = globalThis.hamkareHighcharts;

const turn = () => new Promise(resolve => setImmediate(resolve));
const wait = () => new Promise(resolve => setTimeout(resolve, 25));

const eventListeners = new WeakMap();
function addEvent(target, name, handler) {
    let map = eventListeners.get(target);
    if (!map) eventListeners.set(target, map = new Map());
    let handlers = map.get(name);
    if (!handlers) map.set(name, handlers = new Set());
    handlers.add(handler);
    return () => handlers.delete(handler);
}

function fire(target, name, input = {}) {
    const event = {
        defaultPrevented: false,
        ...input,
        preventDefault() { this.defaultPrevented = true; }
    };
    target.nativeHandler?.(name, event);
    for (const source of [target.constructor, target])
        for (const listener of [...(eventListeners.get(source)?.get(name) || [])])
            listener.call(target, event);
    return event;
}

class FakePoint {
    constructor(series, options, index) {
        this.series = series;
        this.index = index;
        this.options = typeof options === "number" ? { y: options } : options;
        this.id = this.options?.id;
        this.name = this.options?.name;
        this.x = this.options?.x ?? index;
        this.y = this.options?.y;
        this.drilldown = this.options?.drilldown;
    }
    update(options, ...args) { this.updated = [options, ...args]; }
    remove(...args) {
        this.removed = args;
        this.series.points = this.series.points.filter(point => point !== this);
    }
    select(...args) { this.selected = args; }
    doDrilldown() {
        const chart = this.series.chart;
        const seriesOptions = chart.options.drilldown?.series?.find(series => series.id === this.drilldown);
        const event = fire(chart, "drilldown", { point: this, seriesOptions });
        if (seriesOptions && !event.defaultPrevented)
            chart.addSeriesAsDrilldown(this, seriesOptions);
    }
}

class FakeSeries {
    constructor(chart, options) {
        this.chart = chart;
        this.options = options;
        this.name = options.name;
        this.points = (options.data || []).map((point, i) => new FakePoint(this, point, i));
    }
    setData(data, ...args) {
        this.dataCall = [data, ...args];
        this.points = data.map((point, i) => new FakePoint(this, point, i));
    }
    update(...args) { this.updateCall = args; }
    remove(...args) {
        this.removeCall = args;
        this.chart.series = this.chart.series.filter(series => series !== this);
    }
    setVisible(...args) { this.visibleCall = args; }
    addPoint(point, ...args) {
        this.addPointCall = [point, ...args];
        this.points.push(new FakePoint(this, point, this.points.length));
    }
}

class FakeChart {
    constructor(factory, host, options) {
        this.factory = factory;
        this.host = host;
        this.options = options;
        this.series = (options.series || []).map(series => new FakeSeries(this, series));
        this.history = [];
        this.drills = [];
        this.reflows = 0;
        this.destroyed = 0;
        this.loading = false;
        this.nativeHandler("load", {});
    }
    nativeHandler(name, event) {
        if (this.options.chart?.events?.[name]?.call(this, event) === false)
            event.preventDefault?.();
    }
    get(id) {
        return this.series.find(series => series.options.id === id) ||
            this.series.flatMap(series => series.points).find(point => point.id === id) ||
            (id === "axis-id" ? { chart: this } : undefined);
    }
    getOptions() { return this.options; }
    update(options, ...args) {
        this.updateCall = [options, ...args];
        this.options = { ...this.options, ...options };
        if (options.series) this.series = options.series.map(series => new FakeSeries(this, series));
    }
    addSeries(options, ...args) {
        this.addSeriesCall = [options, ...args];
        this.series.push(new FakeSeries(this, options));
    }
    addSeriesAsDrilldown(point, options) {
        this.drills.push([point.id, options.id]);
        this.history.push(this.series);
        this.series = [new FakeSeries(this, options)];
    }
    drillUp() {
        if (!this.history.length) return;
        const seriesOptions = this.series[0].options;
        this.series = this.history.pop();
        fire(this, "drillup", { seriesOptions });
    }
    redraw(...args) { this.redrawCall = args; }
    reflow() { this.reflows++; }
    showLoading() { this.loading = true; }
    hideLoading() { this.loading = false; }
    destroy() { this.destroyed++; }
}

const made = [];
const host = () => ({ isConnected: true });
const options = (data = [{ id: "p", name: "Point", y: 2 }]) => ({
    chart: { type: "column", reflow: true },
    customNativeModuleOptions: { extension: [1, 2] },
    series: [{ id: "series", name: "Root", data }]
});

function enableEngine() {
    globalThis.Highcharts = { Point: FakePoint, addEvent };
    for (const factory of ["chart", "stockChart", "mapChart", "ganttChart"])
        Highcharts[factory] = (target, configuration) => {
            const chart = new FakeChart(factory, target, configuration);
            made.push(chart);
            return chart;
        };
}

function managed() {
    const notifications = [];
    const requests = [];
    const cancellations = [];
    return {
        notifications, requests, cancellations,
        invokeMethodAsync(method, value) {
            if (method === "NotifyHighchartsEventAsync") {
                notifications.push(value);
                return Promise.resolve();
            }
            if (method === "CancelHighchartsDrilldownAsync") {
                cancellations.push(value);
                return Promise.resolve();
            }
            if (method === "ResolveHighchartsDrilldownAsync") {
                return new Promise((resolve, reject) => requests.push({ value, resolve, reject }));
            }
            throw new Error("Unexpected managed callback " + method);
        }
    };
}

const resizeObservers = [];
const removalObservers = [];
globalThis.document = { baseURI: "https://app.example/chart/", documentElement: {} };
globalThis.location = { origin: "https://app.example" };
globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; resizeObservers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
    fire(width, height) { this.callback([{ target: this.target, contentRect: { width, height } }]); }
};
globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; removalObservers.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
    fire() { this.callback([{ removedNodes: [{}] }]); }
};

async function make(target, config = options(), callback = managed(), hasLoader = false, adapter = null, factory = "chart", resize = false, culture = undefined) {
    assert.equal(await bridge.create(target, config, factory, adapter, resize, callback, true, true, hasLoader, culture), true);
    return made.at(-1);
}

// Only the test runtime resolves the same-origin URLs to fake developer modules.
// The production wrapper has no import override and never accepts data URLs.
const testAdapterSource = `
export function buildOptions(_H, options) {
    options.tooltip = { formatter() { return this.y + " synthetic"; } };
    options.chart.events = { load() { this.userLoadCalled = true; } };
    return options;
}
export function onCreated(context) {
    context.emit("custom-ready", { factory: context.chart.factory });
    return () => { context.chart.adapterCleaned = true; };
}
export const commands = {
    arbitraryNativeApi(context, args) {
        context.chart.redraw(false);
        context.emit("custom-command", args);
        return { series: context.chart.series.length, args };
    },
    invalidResult() { const obj = {}; obj.self = obj; return obj; }
};
`;
const slowAdapterSource = `
export async function buildOptions(_H, options) {
    await globalThis.testSlowAdapterGate;
    return options;
}
`;
const moduleHooks = registerHooks({
    resolve(specifier, context, nextResolve) {
        const source = specifier === "https://app.example/chart/adapter.mjs" ? testAdapterSource :
            specifier === "https://app.example/chart/slow.mjs" ? slowAdapterSource : null;
        return source === null
            ? nextResolve(specifier, context)
            : { url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true };
    }
});
test.after(() => moduleHooks.deregister());

test("module is inert without engine; missing products and untrusted URLs fail explicitly", async () => {
    delete globalThis.Highcharts;
    const target = host();
    await assert.rejects(bridge.create(target, options(), "chart", null, false, managed(), true, true, false), /not loaded/);
    enableEngine();
    delete Highcharts.stockChart;
    await assert.rejects(bridge.create(target, options(), "stockChart", null, false, managed(), true, true, false), /product is not loaded/);
    await assert.rejects(bridge.create(target, options(), "constructor", null, false, managed(), true, true, false), /factory/);
    await assert.rejects(bridge.create(target, options(), "chart", "https://other.example/untrusted.mjs", false, managed(), true, true, false), /same-origin/);
    await assert.rejects(bridge.create(target, options(), "chart", "data:text/javascript,alert(1)", false, managed(), true, true, false), /same-origin/);
});

test("Hamkare font is a native default without altering caller chart styles", async () => {
    enableEngine();
    const defaultOptions = { ...options(), chart: { style: { fontSize: "14px" } } };
    const original = structuredClone(defaultOptions);
    const defaultHost = host(), customHost = host();
    const defaultChart = await make(defaultHost, defaultOptions, managed());
    assert.deepEqual(defaultOptions, original);
    assert.equal(defaultChart.options.chart.style.fontFamily, "var(--hamkare-typography-default-family, inherit)");
    assert.equal(defaultChart.options.chart.style.fontSize, "14px");
    const customOptions = { ...options(), chart: { style: { fontFamily: "Arial" } } };
    const customChart = await make(customHost, customOptions, managed());
    assert.deepEqual(customChart.options.chart.style, { fontFamily: "Arial" });
    bridge.destroy(defaultHost);
    bridge.destroy(customHost);
});

test("export menu uses per-chart UI culture and preserves explicit native options", async () => {
    enableEngine();
    const cultures = [["en-US",{"contextButtonTitle":"Chart context menu","viewFullscreen":"View in full screen","exitFullscreen":"Exit from full screen","printChart":"Print chart","downloadPNG":"Download PNG image","downloadJPEG":"Download JPEG image","downloadPDF":"Download PDF document","downloadSVG":"Download SVG vector image","downloadCSV":"Download CSV","downloadXLS":"Download XLS","viewData":"View data table","hideData":"Hide data table","exportInProgress":"Exporting...","chartMenuLabel":"Chart menu","menuButtonLabel":"View chart context menu, {chartTitle}"}],["fa-IR",{"contextButtonTitle":"منوی نمودار","viewFullscreen":"نمایش تمام‌صفحه","exitFullscreen":"خروج از حالت تمام‌صفحه","printChart":"چاپ نمودار","downloadPNG":"دانلود تصویر PNG","downloadJPEG":"دانلود تصویر JPEG","downloadPDF":"دانلود سند PDF","downloadSVG":"دانلود تصویر برداری SVG","downloadCSV":"دانلود فایل CSV","downloadXLS":"دانلود فایل XLS","viewData":"نمایش جدول داده‌ها","hideData":"پنهان کردن جدول داده‌ها","exportInProgress":"در حال تهیه خروجی...","chartMenuLabel":"منوی نمودار","menuButtonLabel":"نمایش منوی نمودار، {chartTitle}"}],["ar-SA",{"contextButtonTitle":"قائمة المخطط","viewFullscreen":"عرض بملء الشاشة","exitFullscreen":"الخروج من وضع ملء الشاشة","printChart":"طباعة المخطط","downloadPNG":"تنزيل صورة PNG","downloadJPEG":"تنزيل صورة JPEG","downloadPDF":"تنزيل مستند PDF","downloadSVG":"تنزيل صورة متجهة SVG","downloadCSV":"تنزيل ملف CSV","downloadXLS":"تنزيل ملف XLS","viewData":"عرض جدول البيانات","hideData":"إخفاء جدول البيانات","exportInProgress":"جارٍ التصدير...","chartMenuLabel":"قائمة المخطط","menuButtonLabel":"عرض قائمة المخطط، {chartTitle}"}],["tr-TR",{"contextButtonTitle":"Grafik menüsü","viewFullscreen":"Tam ekranda görüntüle","exitFullscreen":"Tam ekrandan çık","printChart":"Grafiği yazdır","downloadPNG":"PNG görüntüsünü indir","downloadJPEG":"JPEG görüntüsünü indir","downloadPDF":"PDF belgesini indir","downloadSVG":"SVG vektör görüntüsünü indir","downloadCSV":"CSV dosyasını indir","downloadXLS":"XLS dosyasını indir","viewData":"Veri tablosunu göster","hideData":"Veri tablosunu gizle","exportInProgress":"Dışa aktarılıyor...","chartMenuLabel":"Grafik menüsü","menuButtonLabel":"Grafik menüsünü görüntüle, {chartTitle}"}]];
    const hosts = [];
    for (const [culture, labels] of [...cultures, ["fr-FR", cultures[0][1]], ["", cultures[0][1]], ["FA-ir", cultures[1][1]]]) {
        const h = host();
        hosts.push(h);
        const native = { ...options(), lang: { decimalPoint: ".", accessibility: { announceNewData: { newDataAnnounce: "custom" } } } };
        const original = structuredClone(native);
        const chart = await make(h, native, managed(), false, null, "chart", false, culture);
        const { chartMenuLabel, menuButtonLabel, ...plain } = labels;
        for (const [key, value] of Object.entries(plain))
            assert.equal(chart.options.lang[key], value, culture + ":" + key);
        assert.equal(chart.options.lang.accessibility.exporting.chartMenuLabel, chartMenuLabel);
        assert.equal(chart.options.lang.accessibility.exporting.menuButtonLabel, menuButtonLabel);
        assert.equal(chart.options.lang.accessibility.announceNewData.newDataAnnounce, "custom");
        assert.equal(chart.options.lang.decimalPoint, ".");
        assert.deepEqual(native, original);
    }
    const h = host();
    hosts.push(h);
    const chart = await make(h, { ...options(), lang: { printChart: "Custom print", accessibility: { exporting: { menuButtonLabel: "Custom aria" } } },
        exporting: { buttons: { contextButton: { menuItems: ["printChart"] } } } }, managed(), false, null, "chart", false, "fa-IR");
    assert.equal(chart.options.lang.printChart, "Custom print");
    assert.equal(chart.options.lang.downloadPNG, "دانلود تصویر PNG");
    assert.equal(chart.options.lang.accessibility.exporting.menuButtonLabel, "Custom aria");
    assert.equal(chart.options.lang.accessibility.exporting.chartMenuLabel, "منوی نمودار");
    assert.deepEqual(chart.options.exporting.buttons.contextButton.menuItems, ["printChart"]);
    // All charts coexist; the last creation must not change the previous languages.
    for (let i = 0; i < cultures.length; i++)
        assert.equal(bridge.getOptions(hosts[i]).lang.printChart, cultures[i][1].printChart);
    for (const target of hosts) bridge.destroy(target);
});

test("factory choices, exact JSON options, instance isolation and native method forwarding", async () => {
    enableEngine();
    const target = host(), otherTarget = host(), dotnet = managed(), otherDotnet = managed();
    const native = options();
    const chart = await make(target, native, dotnet);
    const other = await make(otherTarget, options([{ id: "other", y: 42 }]), otherDotnet, false, null, "stockChart");
    assert.equal(other.factory, "stockChart");
    assert.deepEqual(chart.options.customNativeModuleOptions, native.customNativeModuleOptions);
    fire(chart.get("p"), "click");
    assert.equal(dotnet.notifications.length, 1);
    assert.equal(dotnet.notifications[0].point.id, "p");
    assert.equal(otherDotnet.notifications.length, 0);

    bridge.update(target, { title: { text: "New" } }, false, true, false);
    assert.deepEqual(chart.updateCall, [{ title: { text: "New" } }, false, true, false]);
    const data = [{ id: "new", y: 3, custom: { unit: "kg" } }];
    bridge.setSeriesData(target, "series", data, false, false, true);
    assert.deepEqual(chart.series[0].dataCall, [data, false, false, true]);
    bridge.updateSeries(target, "series", { color: "blue" }, false);
    assert.deepEqual(chart.series[0].updateCall, [{ color: "blue" }, false]);
    bridge.setSeriesVisible(target, "series", false, false);
    assert.deepEqual(chart.series[0].visibleCall, [false, false]);
    bridge.addPoint(target, "series", { id: "added", y: 4 }, false, false, true);
    bridge.updatePoint(target, "added", { y: 5 }, false, false);
    assert.deepEqual(chart.get("added").updated, [{ y: 5 }, false, false]);
    bridge.selectPoint(target, "added", true, true);
    assert.deepEqual(chart.get("added").selected, [true, true]);
    bridge.removePoint(target, "added", true, false);
    assert.equal(chart.get("added"), undefined);
    bridge.addSeries(target, { id: "second", data: [1] }, false, false);
    assert.equal(chart.series.length, 2);
    bridge.removeSeries(target, "second", false, false);
    assert.equal(chart.series.length, 1);
    bridge.redraw(target, false);
    assert.deepEqual(chart.redrawCall, [false]);
    bridge.reflow(target);
    assert.equal(chart.reflows, 1);
    assert.equal(bridge.getOptions(target).title.text, "New");
    assert.equal(other.series[0].points[0].y, 42);
    assert.throws(() => bridge.setSeriesData(target, "axis-id", [], true, true, true), /No current chart series/);
    assert.throws(() => bridge.setSeriesData(target, "series", {}, true, true, true), /must be an array/);
    assert.throws(() => bridge.selectPoint(target, "series", true, false), /No current chart point/);

    bridge.destroy(target);
    bridge.destroy(target);
    assert.equal(chart.destroyed, 1);
    assert.equal(other.destroyed, 0);
    fire(other.get("other"), "click");
    assert.equal(otherDotnet.notifications.length, 1);
    assert.throws(() => bridge.reflow(target), /No active/);
    bridge.destroy(otherTarget);

    for (const factory of ["mapChart", "ganttChart"]) {
        const h = host(), c = await make(h, options(), managed(), false, null, factory);
        assert.equal(c.factory, factory);
        bridge.destroy(h);
    }
});

test("native multi-level static drilldown and back retain configured series", async () => {
    enableEngine();
    const target = host(), dotnet = managed();
    const config = options([{ id: "country", y: 12, drilldown: "province-series" }]);
    config.drilldown = { breadcrumbs: { showFullPath: true }, series: [
        { id: "province-series", data: [{ id: "province", y: 12, drilldown: "city-series" }] },
        { id: "city-series", data: [{ id: "city", y: 12 }] }
    ] };
    const chart = await make(target, config, dotnet, true);
    bridge.drillToPoint(target, "country");
    assert.equal(chart.series[0].options.id, "province-series");
    bridge.drillToPoint(target, "province");
    assert.equal(chart.series[0].options.id, "city-series");
    assert.equal(dotnet.requests.length, 0);
    bridge.drillUp(target);
    assert.equal(chart.series[0].options.id, "province-series");
    bridge.drillUp(target);
    assert.equal(chart.series[0].options.id, "series");
    assert.equal(dotnet.notifications.filter(x => x.type === "drilldown").length, 2);
    assert.equal(dotnet.notifications.filter(x => x.type === "drillup").length, 2);
    bridge.destroy(target);
});

test("async nested drilldown uses newest request and rejects stale results after mutations or disposal", async () => {
    enableEngine();
    const target = host(), dotnet = managed();
    const chart = await make(target, options([
        { id: "a", y: 1, drilldown: true }, { id: "b", y: 2, drilldown: true, custom: { key: "B" } }
    ]), dotnet, true);
    bridge.drillToPoint(target, "a");
    assert.equal(chart.loading, true);
    bridge.drillToPoint(target, "b");
    assert.equal(dotnet.requests.length, 2);
    assert.deepEqual(dotnet.cancellations, [dotnet.requests[0].value.requestId]);
    dotnet.requests[0].resolve({ id: "obsolete", data: [1] });
    await turn();
    assert.equal(chart.drills.length, 0);
    dotnet.requests[1].resolve({ id: "b-series", data: [{ id: "b2", y: 2, drilldown: true }] });
    await turn();
    assert.equal(chart.series[0].options.id, "b-series");
    assert.equal(chart.loading, false);
    assert.deepEqual(dotnet.requests[1].value.point.custom, { key: "B" });
    bridge.drillToPoint(target, "b2");
    dotnet.requests[2].resolve({ id: "inner", data: [5] });
    await turn();
    assert.equal(chart.series[0].options.id, "inner");
    bridge.drillUp(target);
    assert.equal(chart.series[0].options.id, "b-series");
    bridge.drillUp(target);
    assert.equal(chart.series[0].options.id, "series");
    bridge.drillToPoint(target, "a");
    bridge.update(target, { title: { text: "Updated" } }, true, true, true);
    dotnet.requests[3].resolve({ id: "stale-update", data: [] });
    await turn();
    assert.equal(chart.drills.length, 2);
    bridge.drillToPoint(target, "b");
    bridge.destroy(target);
    dotnet.requests[4].resolve({ id: "stale-destroy", data: [] });
    await turn();
    assert.equal(chart.drills.length, 2);
    assert.equal(chart.destroyed, 1);
    assert.equal(chart.loading, false);

    // A reply arriving after navigating back must not re-drill into a stale child.
    const backTarget = host(), backDotnet = managed();
    const backChart = await make(backTarget, options([{ id: "root-point", y: 1, drilldown: true }]), backDotnet, true);
    bridge.drillToPoint(backTarget, "root-point");
    backDotnet.requests[0].resolve({ id: "child", data: [{ id: "child-point", y: 1, drilldown: true }] });
    await turn();
    bridge.drillToPoint(backTarget, "child-point");
    bridge.drillUp(backTarget);
    assert.equal(backChart.series[0].options.id, "series");
    backDotnet.requests[1].resolve({ id: "stale-after-back", data: [] });
    await turn();
    assert.equal(backChart.drills.length, 1);
    assert.equal(backChart.series[0].options.id, "series");
    bridge.destroy(backTarget);
});

test("null, malformed, rejected, category-multiple, and missing-module async drilldown cases", async () => {
    enableEngine();
    const target = host(), dotnet = managed();
    const chart = await make(target, options([{ id: "a", y: 1, drilldown: true }]), dotnet, true);
    bridge.drillToPoint(target, "a");
    dotnet.requests[0].resolve(null);
    await turn();
    assert.equal(chart.drills.length, 0);
    assert.equal(chart.loading, false);
    bridge.drillToPoint(target, "a");
    dotnet.requests[1].resolve([1, 2]);
    await turn();
    assert.equal(dotnet.notifications.at(-1).type, "error");
    bridge.drillToPoint(target, "a");
    dotnet.requests[2].reject(new Error("synthetic request failed"));
    await turn();
    assert.match(dotnet.notifications.at(-1).message, /synthetic request failed/);
    const point = chart.get("a");
    fire(chart, "drilldown", { point, category: 1, points: [point, point] });
    assert.match(dotnet.notifications.at(-1).message, /one point at a time/);
    assert.equal(dotnet.requests.length, 3);
    bridge.destroy(target);
    const noModule = host();
    Highcharts.chart = (h, configuration) => {
        const c = new FakeChart("chart", h, configuration);
        c.addSeriesAsDrilldown = undefined;
        made.push(c);
        return c;
    };
    await assert.rejects(bridge.create(noModule, options(), "chart", null, false, managed(), true, true, true), /drilldown module/);
    assert.equal(made.at(-1).destroyed, 1);
});

test("trusted app adapter retains JS callbacks, supports named commands and cleans up", async () => {
    enableEngine();
    const target = host(), dotnet = managed();
    const chart = await make(target, options(), dotnet, false, "./adapter.mjs");
    assert.equal(chart.userLoadCalled, true);
    assert.equal(chart.options.tooltip.formatter.call({ y: 4 }), "4 synthetic");
    assert.equal(dotnet.notifications[0].type, "custom-ready");
    assert.deepEqual(await bridge.invokeAdapter(target, "arbitraryNativeApi", { example: "data" }),
        { series: 1, args: { example: "data" } });
    assert.equal(dotnet.notifications.at(-1).type, "custom-command");
    await assert.rejects(bridge.invokeAdapter(target, "constructor", null), /No registered/);
    await assert.rejects(bridge.invokeAdapter(target, "unknown", null), /No registered/);
    await assert.rejects(bridge.invokeAdapter(target, "invalidResult", null), /circular/i);
    bridge.destroy(target);
    assert.equal(chart.adapterCleaned, true);
});

test("resize coalesces, respects reflow=false, and removed hosts destroy native charts", async () => {
    enableEngine();
    const target = host(), dotnet = managed();
    const chart = await make(target, options(), dotnet, false, null, "chart", true);
    const observer = resizeObservers.at(-1);
    observer.fire(400, 300);
    observer.fire(450, 300);
    await wait();
    assert.equal(chart.reflows, 1);
    observer.fire(450, 300);
    await wait();
    assert.equal(chart.reflows, 1);
    observer.fire(0, 0);
    observer.fire(450, 300);
    await wait();
    assert.equal(chart.reflows, 2);
    bridge.update(target, { chart: { reflow: false } }, true, true, false);
    observer.fire(550, 300);
    await wait();
    assert.equal(chart.reflows, 2);
    target.isConnected = false;
    removalObservers.at(-1).fire();
    assert.equal(chart.destroyed, 1);
    assert.equal(observer.disconnected, true);
    assert.equal(removalObservers.at(-1).disconnected, true);
});

test("destroy or replacement during delayed app module initialization prevents orphaned charts", async () => {
    enableEngine();
    const target = host();
    let unblock;
    globalThis.testSlowAdapterGate = new Promise(resolve => { unblock = resolve; });
    const initial = bridge.create(target, options(), "chart", "./slow.mjs", false, managed(), true, true, false);
    await turn();
    const count = made.length;
    bridge.destroy(target);
    unblock();
    assert.equal(await initial, false);
    assert.equal(made.length, count);

    globalThis.testSlowAdapterGate = new Promise(resolve => { unblock = resolve; });
    const obsolete = bridge.create(target, options(), "chart", "./slow.mjs", false, managed(), true, true, false);
    await turn();
    const current = await make(target);
    unblock();
    assert.equal(await obsolete, false);
    assert.equal(current.destroyed, 0);
    bridge.destroy(target);
    delete globalThis.testSlowAdapterGate;
});

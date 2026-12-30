// Copyright (c) HamkareBlazor 2026. MIT licensed adapter code only.
// No Highcharts engine, modules, assets, or license are included in this module.

// Each host owns its chart, observers, pending drilldown and adapter lifecycle.
const instances = new WeakMap();
const tracked = new Set();
let removalObserver;
let nextRequestId = 0;

// Export-menu translations are component-local defaults. Use .NET UI culture,
// not browser language or formatting culture. Do not touch Highcharts.setOptions.
const exportMenuLanguages = {
    en: {
        contextButtonTitle: "Chart context menu",
        viewFullscreen: "View in full screen",
        exitFullscreen: "Exit from full screen",
        printChart: "Print chart",
        downloadPNG: "Download PNG image",
        downloadJPEG: "Download JPEG image",
        downloadPDF: "Download PDF document",
        downloadSVG: "Download SVG vector image",
        downloadCSV: "Download CSV",
        downloadXLS: "Download XLS",
        viewData: "View data table",
        hideData: "Hide data table",
        exportInProgress: "Exporting...",
        chartMenuLabel: "Chart menu",
        menuButtonLabel: "View chart context menu, {chartTitle}"
    },
    fa: {
        contextButtonTitle: "منوی نمودار",
        viewFullscreen: "نمایش تمام‌صفحه",
        exitFullscreen: "خروج از حالت تمام‌صفحه",
        printChart: "چاپ نمودار",
        downloadPNG: "دانلود تصویر PNG",
        downloadJPEG: "دانلود تصویر JPEG",
        downloadPDF: "دانلود سند PDF",
        downloadSVG: "دانلود تصویر برداری SVG",
        downloadCSV: "دانلود فایل CSV",
        downloadXLS: "دانلود فایل XLS",
        viewData: "نمایش جدول داده‌ها",
        hideData: "پنهان کردن جدول داده‌ها",
        exportInProgress: "در حال تهیه خروجی...",
        chartMenuLabel: "منوی نمودار",
        menuButtonLabel: "نمایش منوی نمودار، {chartTitle}"
    },
    ar: {
        contextButtonTitle: "قائمة المخطط",
        viewFullscreen: "عرض بملء الشاشة",
        exitFullscreen: "الخروج من وضع ملء الشاشة",
        printChart: "طباعة المخطط",
        downloadPNG: "تنزيل صورة PNG",
        downloadJPEG: "تنزيل صورة JPEG",
        downloadPDF: "تنزيل مستند PDF",
        downloadSVG: "تنزيل صورة متجهة SVG",
        downloadCSV: "تنزيل ملف CSV",
        downloadXLS: "تنزيل ملف XLS",
        viewData: "عرض جدول البيانات",
        hideData: "إخفاء جدول البيانات",
        exportInProgress: "جارٍ التصدير...",
        chartMenuLabel: "قائمة المخطط",
        menuButtonLabel: "عرض قائمة المخطط، {chartTitle}"
    },
    tr: {
        contextButtonTitle: "Grafik menüsü",
        viewFullscreen: "Tam ekranda görüntüle",
        exitFullscreen: "Tam ekrandan çık",
        printChart: "Grafiği yazdır",
        downloadPNG: "PNG görüntüsünü indir",
        downloadJPEG: "JPEG görüntüsünü indir",
        downloadPDF: "PDF belgesini indir",
        downloadSVG: "SVG vektör görüntüsünü indir",
        downloadCSV: "CSV dosyasını indir",
        downloadXLS: "XLS dosyasını indir",
        viewData: "Veri tablosunu göster",
        hideData: "Veri tablosunu gizle",
        exportInProgress: "Dışa aktarılıyor...",
        chartMenuLabel: "Grafik menüsü",
        menuButtonLabel: "Grafik menüsünü görüntüle, {chartTitle}"
    }
};

function exportMenuLanguage(cultureName, explicitLang) {
    const language = String(cultureName ?? "").trim().toLowerCase().split(/[-_]/)[0];
    const { chartMenuLabel, menuButtonLabel, ...labels } =
        exportMenuLanguages[Object.hasOwn(exportMenuLanguages, language) ? language : "en"];
    return {
        ...labels,
        ...explicitLang,
        accessibility: {
            ...explicitLang?.accessibility,
            exporting: {
                chartMenuLabel,
                menuButtonLabel,
                ...explicitLang?.accessibility?.exporting
            }
        }
    };
}

function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireObject(value, name) {
    if (!isObject(value)) throw new TypeError(name + " must be an object.");
    return value;
}

function requireArray(value, name) {
    if (!Array.isArray(value)) throw new TypeError(name + " must be an array.");
    return value;
}

function jsonCopy(value) {
    if (value === undefined || value === null) return null;
    const encoded = JSON.stringify(value);
    return encoded === undefined ? null : JSON.parse(encoded);
}

function optionalJson(value) {
    try { return jsonCopy(value); }
    catch { return null; }
}

function asText(value) {
    return typeof value === "string" || typeof value === "number" ? String(value) : null;
}

function asNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function pointInfo(point) {
    if (!point) return null;
    return {
        id: asText(point.id ?? point.options?.id),
        name: asText(point.name),
        seriesId: asText(point.series?.options?.id),
        seriesName: asText(point.series?.name),
        index: Number.isInteger(point.index) ? point.index : null,
        x: asNumber(point.x),
        y: asNumber(point.y),
        drilldownId: asText(point.drilldown ?? point.options?.drilldown),
        custom: optionalJson(point.options?.custom)
    };
}

function live(state) {
    return !state.destroyed && instances.get(state.host) === state;
}

function emit(state, payload, error = false) {
    if (!live(state) || !state.dotnet || (!state.emitEvents && !(error && state.reportErrors))) return;
    // A Blazor event handler may itself invoke a chart method. Do not await notification
    // in a synchronous native event or while a managed chart operation is awaiting JavaScript.
    try {
        Promise.resolve(state.dotnet.invokeMethodAsync("NotifyHighchartsEventAsync", payload))
            .catch(reason => console.warn("HamkareHighcharts event callback failed.", reason));
    } catch (reason) {
        console.warn("HamkareHighcharts event callback failed.", reason);
    }
}

function reportError(state, error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("HamkareHighcharts:", message);
    emit(state, { type: "error", message }, true);
}

function track(state) {
    tracked.add(state);
    if (!removalObserver && typeof MutationObserver !== "undefined" && globalThis.document?.documentElement) {
        removalObserver = new MutationObserver(records => {
            if (!records.some(record => record.removedNodes.length > 0)) return;
            for (const candidate of Array.from(tracked)) {
                if (candidate.host.isConnected === false) destroy(candidate.host);
            }
        });
        removalObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
}

function untrack(state) {
    tracked.delete(state);
    if (!tracked.size && removalObserver) {
        removalObserver.disconnect();
        removalObserver = undefined;
    }
}

function keepCleanup(state, cleanup) {
    if (typeof cleanup === "function") state.cleanup.push(cleanup);
}

function runCleanup(cleanup) {
    try {
        const result = cleanup();
        if (result && typeof result.then === "function")
            Promise.resolve(result).catch(error => console.warn("HamkareHighcharts cleanup failed.", error));
    } catch (error) {
        console.warn("HamkareHighcharts cleanup failed.", error);
    }
}

async function resolveAdapter(path) {
    if (!path) return null;
    const url = new URL(path, document.baseURI);
    // Only a developer-controlled app module is supported; no eval, remote URL, data URL or inline code.
    if (url.origin !== globalThis.location.origin ||
        !["http:", "https:"].includes(url.protocol) || url.username || url.password)
        throw new Error("Highcharts AdapterModule must be a trusted same-origin HTTP(S) module URL.");
    return import(url.href);
}

function engine(factory) {
    const H = globalThis.Highcharts;
    if (!H) throw new Error("Highcharts is not loaded. Install and license the engine in the consuming application.");
    if (!["chart", "stockChart", "mapChart", "ganttChart"].includes(factory))
        throw new Error("Unsupported Highcharts chart factory.");
    if (typeof H[factory] !== "function")
        throw new Error("The selected Highcharts product is not loaded: " + factory + ".");
    if (typeof H.addEvent !== "function")
        throw new Error("The supplied Highcharts engine does not expose addEvent.");
    return H;
}

function chartState(host) {
    const state = instances.get(host);
    if (state && host.isConnected === false) destroy(host);
    if (!state || !live(state) || !state.chart)
        throw new Error("No active HamkareHighcharts instance for this container.");
    return state;
}

function requireMethod(object, method, message) {
    if (typeof object?.[method] !== "function") throw new Error(message || ("Highcharts method unavailable: " + method + "."));
    return object[method].bind(object);
}

function seriesById(state, id) {
    const series = state.chart.get(id);
    if (!series || !state.chart.series.includes(series))
        throw new Error("No current chart series with id: " + id + ".");
    return series;
}

function pointById(state, id) {
    const point = state.chart.get(id);
    if (!point?.series || !state.chart.series.includes(point.series))
        throw new Error("No current chart point with id: " + id + ".");
    return point;
}

function cancelRequest(state, request) {
    if (!request || !state.dotnet) return;
    try {
        Promise.resolve(state.dotnet.invokeMethodAsync("CancelHighchartsDrilldownAsync", request.id))
            .catch(() => { /* Component/circuit may already have gone away. */ });
    } catch { /* Component/circuit may already have gone away. */ }
}

function hideRequestLoading(state) {
    try { state.chart?.hideLoading?.(); }
    catch { /* Destroyed or disconnected chart. */ }
}

function invalidate(state) {
    if (!state.pending) return;
    const request = state.pending;
    state.pending = null;
    cancelRequest(state, request);
    hideRequestLoading(state);
}

function completeRequest(state, request) {
    if (!live(state) || state.pending !== request) return false;
    state.pending = null;
    hideRequestLoading(state);
    return true;
}

async function resolveDrilldown(state, request) {
    let accepted = false;
    try {
        const series = await state.dotnet.invokeMethodAsync("ResolveHighchartsDrilldownAsync", {
            requestId: request.id,
            point: pointInfo(request.point),
            category: request.category
        });
        // A newer click, data mutation, chart replacement, drill-up, disposal or host removal invalidates this request.
        if (!completeRequest(state, request)) return;
        accepted = true;
        if (series === null || series === undefined) return;
        if (!state.chart.series.includes(request.point.series)) return;
        if (Array.isArray(request.point.series.points) && !request.point.series.points.includes(request.point)) return;
        requireObject(series, "Drilldown series");
        requireMethod(state.chart, "addSeriesAsDrilldown", "Load the Highcharts drilldown module.")(request.point, series);
    } catch (error) {
        // A rejected load after supersession/disposal is deliberately ignored.
        if (completeRequest(state, request) || (accepted && live(state))) reportError(state, error);
    }
}

function handleDrilldown(state, event) {
    if (!live(state)) return;
    invalidate(state);
    const requiresLoad = !event.seriesOptions && state.hasLoader && !!event.point;
    emit(state, {
        type: "drilldown", point: pointInfo(event.point),
        category: Number.isInteger(event.category) ? event.category : null,
        isAsync: requiresLoad
    });
    // Preserve preconfigured native drilldown and native option handlers.
    if (!requiresLoad || event.defaultPrevented) return;
    // Native static category drilldown supports several series. The managed async API is
    // intentionally a single-point resolver, not a private Highcharts batch-drilldown API.
    event.preventDefault?.();
    if (Number.isInteger(event.category) && Array.isArray(event.points) && event.points.length > 1) {
        reportError(state, new Error("Managed async drilldown resolves one point at a time. Use static drilldown or a native JavaScript adapter for multi-point category drilldown."));
        return;
    }

    const request = { id: ++nextRequestId, point: event.point, category: Number.isInteger(event.category) ? event.category : null };
    state.pending = request;
    try { state.chart.showLoading?.(); }
    catch (error) { reportError(state, error); }
    // Never return/await a Promise from Highcharts' synchronous event hooks.
    void resolveDrilldown(state, request);
}

function installEvents(state, H) {
    const chart = state.chart;
    if (state.emitEvents && H.Point) {
        keepCleanup(state, H.addEvent(H.Point, "click", function () {
            if (live(state) && this.series?.chart === chart)
                emit(state, { type: "pointClick", point: pointInfo(this) });
        }));
    }
    if (state.hasLoader || state.emitEvents) {
        keepCleanup(state, H.addEvent(chart, "drilldown", event => handleDrilldown(state, event)));
        keepCleanup(state, H.addEvent(chart, "drillup", event => {
            if (!live(state)) return;
            invalidate(state);
            emit(state, { type: "drillup", details: {
                seriesId: asText(event.seriesOptions?.id),
                seriesName: asText(event.seriesOptions?.name)
            } });
        }));
    }
}

function observeResize(state) {
    if (!state.observeResize || typeof ResizeObserver === "undefined") return;
    let frame;
    let previousWidth;
    let previousHeight;
    const schedule = typeof globalThis.requestAnimationFrame === "function"
        ? callback => globalThis.requestAnimationFrame(callback) : callback => setTimeout(callback, 16);
    const cancel = typeof globalThis.cancelAnimationFrame === "function"
        ? id => globalThis.cancelAnimationFrame(id) : id => clearTimeout(id);
    const observer = new ResizeObserver(entries => {
        const entry = entries.find(item => item.target === state.host);
        if (!live(state) || !entry) return;
        const { width, height } = entry.contentRect;
        if (width <= 0 || height <= 0) {
            previousWidth = previousHeight = undefined;
            return;
        }
        if (width === previousWidth && height === previousHeight) return;
        previousWidth = width;
        previousHeight = height;
        if (frame !== undefined) return;
        frame = schedule(() => {
            frame = undefined;
            if (!live(state) || state.chart?.options?.chart?.reflow === false) return;
            try { state.chart?.reflow?.(); }
            catch (error) { reportError(state, error); }
        });
    });
    observer.observe(state.host);
    keepCleanup(state, () => {
        observer.disconnect();
        if (frame !== undefined) cancel(frame);
        frame = undefined;
    });
}

function adapterContext(state) {
    return Object.freeze({
        Highcharts: state.engine, chart: state.chart, host: state.host,
        // Adapter events intentionally expose only serializable data chosen by the developer.
        emit(name, details) {
            if (typeof name !== "string" || !name.trim()) throw new Error("An adapter event requires a name.");
            emit(state, { type: name, details: jsonCopy(details) });
        }
    });
}

async function create(host, options, factory, adapterPath, resize, dotnet, emitEvents, reportErrors, hasLoader, cultureName) {
    destroy(host);
    const H = engine(factory);
    const state = {
        host, engine: H, adapter: null, chart: null, cleanup: [], pending: null, destroyed: false,
        observeResize: resize, dotnet, emitEvents, reportErrors, hasLoader
    };
    instances.set(host, state);
    track(state);
    try {
        const adapter = await resolveAdapter(adapterPath);
        if (!live(state)) return false;
        state.adapter = adapter;
        let nativeOptions = requireObject(options, "Chart options");
        if (adapter?.buildOptions !== undefined) {
            if (typeof adapter.buildOptions !== "function") throw new Error("The adapter buildOptions export must be a function.");
            nativeOptions = requireObject(await adapter.buildOptions(H, nativeOptions), "Adapter options");
        }
        if (!live(state)) return false;
        if (host.isConnected === false) {
            destroy(host);
            return false;
        }
        // Highcharts writes its own default font inline on the normal-mode SVG.
        // Supply the application's typography only as a default, without changing
        // global engine options or overriding an explicit native chart style.
        nativeOptions = {
            ...nativeOptions,
            lang: exportMenuLanguage(cultureName, nativeOptions.lang),
            chart: {
                ...nativeOptions.chart,
                style: {
                    fontFamily: "var(--hamkare-typography-default-family, inherit)",
                    ...nativeOptions.chart?.style
                }
            }
        };
        const chart = H[factory](host, nativeOptions);
        if (!live(state)) {
            runCleanup(() => chart.destroy());
            return false;
        }
        state.chart = chart;
        if (hasLoader && typeof state.chart.addSeriesAsDrilldown !== "function")
            throw new Error("Load the Highcharts drilldown module before using LoadDrilldownAsync.");
        if (Array.isArray(nativeOptions.drilldown?.series) && nativeOptions.drilldown.series.length &&
            typeof state.chart.drillUp !== "function")
            throw new Error("Load the Highcharts drilldown module before configuring drilldown.series.");
        installEvents(state, H);
        observeResize(state);
        if (adapter?.onCreated !== undefined) {
            if (typeof adapter.onCreated !== "function") throw new Error("The adapter onCreated export must be a function.");
            const cleanup = await adapter.onCreated(adapterContext(state));
            if (!live(state)) {
                if (typeof cleanup === "function") runCleanup(cleanup);
                return false;
            }
            keepCleanup(state, cleanup);
        }
        return live(state);
    } catch (error) {
        if (live(state)) destroy(host);
        throw error;
    }
}

function destroy(host) {
    const state = instances.get(host);
    if (!state) return;
    instances.delete(host);
    state.destroyed = true;
    untrack(state);
    invalidate(state);
    for (const cleanup of state.cleanup.reverse()) runCleanup(cleanup);
    state.cleanup.length = 0;
    if (state.chart) {
        runCleanup(() => state.chart.destroy());
        state.chart = null;
    }
    state.dotnet = null;
}

function update(host, options, redraw, oneToOne, animation) {
    const state = chartState(host);
    requireObject(options, "Chart options");
    invalidate(state);
    state.chart.update(options, redraw, oneToOne, animation);
}

function setSeriesData(host, id, data, redraw, animation, updatePoints) {
    const state = chartState(host);
    requireArray(data, "Series data");
    invalidate(state);
    seriesById(state, id).setData(data, redraw, animation, updatePoints);
}

function addSeries(host, options, redraw, animation) {
    const state = chartState(host);
    requireObject(options, "Series options");
    invalidate(state);
    state.chart.addSeries(options, redraw, animation);
}

function updateSeries(host, id, options, redraw) {
    const state = chartState(host);
    requireObject(options, "Series options");
    invalidate(state);
    seriesById(state, id).update(options, redraw);
}

function removeSeries(host, id, redraw, animation) {
    const state = chartState(host);
    invalidate(state);
    seriesById(state, id).remove(redraw, animation);
}

function setSeriesVisible(host, id, visible, redraw) {
    const state = chartState(host);
    invalidate(state);
    seriesById(state, id).setVisible(visible, redraw);
}

function addPoint(host, seriesId, point, redraw, shift, animation) {
    const state = chartState(host);
    invalidate(state);
    seriesById(state, seriesId).addPoint(point, redraw, shift, animation);
}

function updatePoint(host, pointId, point, redraw, animation) {
    const state = chartState(host);
    invalidate(state);
    pointById(state, pointId).update(point, redraw, animation);
}

function removePoint(host, pointId, redraw, animation) {
    const state = chartState(host);
    invalidate(state);
    pointById(state, pointId).remove(redraw, animation);
}

function selectPoint(host, pointId, selected, accumulate) {
    const state = chartState(host);
    pointById(state, pointId).select(selected, accumulate);
}

function drillToPoint(host, pointId) {
    const state = chartState(host);
    invalidate(state);
    const point = pointById(state, pointId);
    if (!(point.drilldown ?? point.options?.drilldown))
        throw new Error("The selected point has no drilldown option.");
    requireMethod(point, "doDrilldown", "Load the Highcharts drilldown module.")();
}

function drillUp(host) {
    const state = chartState(host);
    invalidate(state);
    requireMethod(state.chart, "drillUp", "Load the Highcharts drilldown module.")();
}

function redraw(host, animation) {
    chartState(host).chart.redraw(animation);
}

function reflow(host) {
    chartState(host).chart.reflow();
}

function getOptions(host) {
    const state = chartState(host);
    return jsonCopy(requireMethod(state.chart, "getOptions", "This Highcharts version does not expose chart.getOptions.")());
}

async function invokeAdapter(host, name, args) {
    const state = chartState(host);
    const commands = state.adapter?.commands;
    if (typeof name !== "string" || ["__proto__", "prototype", "constructor"].includes(name) ||
        !commands || !Object.hasOwn(commands, name) || typeof commands[name] !== "function")
        throw new Error("No registered Highcharts adapter command: " + name + ".");
    invalidate(state);
    const result = await commands[name](adapterContext(state), args);
    return live(state) ? jsonCopy(result) : null;
}

// Keep an active bridge intact if the standard bundle is loaded more than once.
globalThis.hamkareHighcharts ??= Object.freeze({
    create, destroy, update, setSeriesData, addSeries, updateSeries, removeSeries, setSeriesVisible, addPoint, updatePoint, removePoint, selectPoint, drillToPoint, drillUp, redraw, reflow, getOptions, invokeAdapter
});

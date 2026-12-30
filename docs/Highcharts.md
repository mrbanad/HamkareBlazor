# HamkareHighcharts

A standalone Blazor component using the **Highcharts engine in the standard HamkareBlazor JS/CSS bundle**.
It is independent from `HamkareChart<T>`, the existing SVG charts, their options, themes, and framework services. The MIT bridge lives in `TScripts/HamkareHighcharts.js` and is bundled through the standard `TScripts/entrypoint.js` into `_content/HamkareBlazor/HamkareBlazor.min.js` (global `hamkareHighcharts`). No standalone interop file is needed. The standard bundle loads the engine; the bridge constructs no chart until a component renders. None of the existing charts need Highcharts.

## Installation and license boundary

**The MIT license of HamkareBlazor covers this wrapper, not the Highcharts engine.**
Every new package includes the official version-pinned Highcharts engine. The source repository declares it as a build dependency; no proprietary vendor source or generated licensed bundles are committed. Publishers and consumers must hold the necessary Highsoft licenses for their use and distribution. HamkareBlazor's MIT license does not cover Highcharts.

Official documentation:

- [Highcharts installation and downloads](https://www.highcharts.com/download/)
- [Highcharts EULA](https://shop.highcharts.com/license-eula-1.0)
- [Commercial licensing terms](https://shop.highcharts.com/license)
- [Native options API](https://api.highcharts.com/highcharts/)
- [Highcharts class API](https://api.highcharts.com/class-reference/)
- [Drilldown guide](https://www.highcharts.com/docs/chart-concepts/drilldown)

### Standard publisher build (one output, no enable switch)

With the appropriate Highcharts publishing license, .NET SDK and Bun 1.3.14 installed (or the existing local Bun tool manifest), run the ordinary command:

```sh
dotnet pack src/HamkareBlazor/HamkareBlazor.csproj -c Release
```

MSBuild restores the pinned official `highcharts@13.1.1` dependency from the existing Bun lockfile and bundles Core, drilldown, exporting, export-data, accessibility, Stock, Maps, Gantt, more, 3D, annotations, no-data and boost, plus the official styled-mode CSS. Only select additional products for which your license grants rights; if needed a publisher may select a subset via `HighchartsProducts` and `HighchartsModules` (Core and common modules are never optional). No separate path, script, configuration setting, or enable flag is needed by a consuming application. The normal HamkareBlazor script and stylesheet are sufficient. The pack guard rejects missing or stale generated assets, including attempts to skip the required bundle build.

Only publish/distribute the output where your license expressly permits. The original vendor license notice is included in the NuGet package. Do not commit generated licensed JS/CSS or node_modules to the public source repository. The standard JS/CSS build always contains the engine, and the bridge-only helper is used only for synthetic regression tests. If a selected module or dependency is unavailable, the build fails rather than silently packaging a bridge-only bundle.

When using Stock, Maps or Gantt, use the corresponding licensed product and its required modules rather than assuming Core contains it:

| Blazor Kind | Native factory |
|---|---|
| `HighchartsKind.Core` (default) | `Highcharts.chart` |
| `HighchartsKind.Stock` | `Highcharts.stockChart` |
| `HighchartsKind.Map` | `Highcharts.mapChart` |
| `HighchartsKind.Gantt` | `Highcharts.ganttChart` |

If the engine or selected factory is missing, the new component reports a clear initialization error instead of silently using a different engine. Existing components remain unaffected.

### Theme and on-screen credits

The wrapper uses the active HamkareThemeProvider CSS variables for background, text, grid lines and color scheme. Light/dark changes apply to existing charts without resetting data or drilldown. Standalone Highcharts and existing Hamkare charts are unaffected. Explicit native palette options can still customize the chart. The on-screen `highcharts-credits` label is hidden only inside this wrapper; original vendor copyright and licensing files remain in the package. Publishers remain responsible for applicable Highcharts and third-party data attribution requirements.

Highcharts inherits the active Hamkare default font family in normal and styled modes, including titles, axes, labels, legends and tooltips. The CSS variable remains live; explicit native font styles in normal mode and custom CSS in styled mode can still customize a chart.

### Export menu localization

The native context/export menu (full screen, print, image/PDF/CSV/XLS downloads, and data table commands when enabled) follows `CultureInfo.CurrentUICulture` in HamkareBlazor: Persian (`fa`), English (`en`), Arabic (`ar`) and Turkish (`tr`), including regional cultures. Unsupported or invariant cultures fall back to English. No consumer-side configuration is required. The translations are per chart, preserve explicitly supplied native `lang` options and do not change the engine's global language, date/number formatting, export configuration or supported formats. If the UI culture changes and the component rerenders, it recreates the root with the new language, just like a root options change.

## Design and API

`Options` is a `System.Text.Json.JsonElement` object carrying **native Highcharts options**. The wrapper does not enumerate or restrict series types/options. It supports arbitrary JSON-compatible native configuration, including axes, chart type, series, point shapes, map data/GeoJSON, annotations, tooltips, legends, styling, accessibility, drilldown, and export settings, subject to the installed engine/modules and official API. `HighchartsJson.Object` and `HighchartsJson.Data` parse and clone ordinary JSON without reflection or evaluating code. Applications may also supply a JSON element produced by their own serializer/source-generated context.

JSON cannot carry JavaScript functions, class instances, or DOM objects; function-valued native callbacks and specialized APIs are available through a trusted application adapter (see below). This is deliberately **not** a claim that all Highcharts products, options or callbacks have individually typed .NET bindings or have been tested against every native module.

### Component parameters

| Parameter | Meaning |
|---|---|
| `Options` | Full options JSON object; changes recreate from the root |
| `Kind` | Native chart constructor/product |
| `Width`, `Height` | CSS host size; defaults 100% / 400px |
| `Class`, `Style`, unmatched HTML attrs | Usual Hamkare component styling/attributes |
| `ObserveResize` | Optional coalesced host ResizeObserver; respects native `chart.reflow:false` |
| `OptionsRevision` | Change to force recreation with the same options |
| `AdapterModule` | Trusted, same-origin app ES module for functions and commands |
| `OnReady` | Interactive chart successfully constructed; imperative calls can now be made |
| `OnEvent` | Compact typed point click, drilldown, drillup, or developer-defined event |
| `OnError` | Initialization or asynchronous bridge error |
| `ErrorContent` | Optional custom render fragment for initialization error |
| `LoadDrilldownAsync` | Optional async one-point resolver returning one native series options JSON object or null |

This is an **interactive Blazor component**. Static prerender does not construct a chart, and no JS interop is attempted until the first interactive render. No script is loaded during ordinary render of any other chart. A complete root options change (or a change of adapter/factory/loader presence, event subscription presence, resize setting, or revision) recreates the chart deterministically, clearing the old drilldown and zoom state. Identical snapshots do not recreate on ordinary parent rerenders. For preserving live state, use the native incremental API below; keep the declarative Options snapshot unchanged while doing so. A later root replacement intentionally starts again from the supplied snapshot.

### Imperative API on the component reference

Use these methods only after `OnReady`; calls before initialization or after disposal fail explicitly. IDs are **native configured IDs**, not array indexes or display names. Configure unique IDs on each series/point that your code will manipulate. Method parameters forward to their corresponding documented native APIs.

| Method | Native action |
|---|---|
| `UpdateOptionsAsync(options, redraw, oneToOne, animation)` | chart.update; object patch |
| `SetSeriesDataAsync(id, data, redraw, animation, updatePoints)` | series.setData; arbitrary native data array |
| `AddSeriesAsync(series, redraw, animation)` | chart.addSeries |
| `UpdateSeriesAsync(id, options, redraw)` | series.update |
| `RemoveSeriesAsync(id, redraw, animation)` | series.remove |
| `SetSeriesVisibleAsync(id, visible, redraw)` | series.setVisible |
| `AddPointAsync(seriesId, point, redraw, shift, animation)` | series.addPoint |
| `UpdatePointAsync(pointId, point, redraw, animation)` | point.update |
| `RemovePointAsync(pointId, redraw, animation)` | point.remove |
| `SelectPointAsync(pointId, selected, accumulate)` | point.select |
| `DrillToPointAsync(pointId)` | point.doDrilldown with the drilldown module |
| `DrillUpAsync()` | chart.drillUp; previous level |
| `RedrawAsync(animation)` | chart.redraw; useful after batched updates |
| `ReflowAsync()` | chart.reflow |
| `GetOptionsAsync()` | JSON-compatible snapshot from native chart.getOptions (availability/version-specific) |
| `InvokeAdapterAsync(name, arguments)` | One developer-registered named adapter command |
| `RetryAsync()` | Schedule recreation from current root; wait for next OnReady |

`IsReady` and `LastError` can be read for status. Initialization errors are rendered and delivered to OnError; imperative errors are returned to the calling .NET task. OnEvent receives a small JSON-safe projection (IDs, point name, numeric x/y, custom JSON, category if supplied). It does not serialize native chart/point/event objects or browser DOM. Use the adapter for native synchronous events and any additional fields.

## Example: native static multi-level drilldown

The drilldown module is bundled by default. Native drilldown and breadcrumbs are configured exactly as Highcharts expects: the parent point's drilldown ID references a series, and each child point may itself reference another series. No .NET API or special DTO is required for additional levels.

```razor
@using System.Text.Json
@using HamkareBlazor

<HamkareHighcharts Options="@_options" Height="600px" Width="100%" />

@code {
    private readonly JsonElement _options = HighchartsJson.Object("""
    {
      "chart": {"type":"column"},
      "title": {"text":"Synthetic stock quantity"},
      "xAxis": {"type":"category"},
      "yAxis": {"title":{"text":"Quantity"}},
      "accessibility": {"enabled":true},
      "series": [{
        "id":"overview", "name":"Region", "data":[
          {"id":"region-a", "name":"Region A", "y":40, "drilldown":"workshops-a"},
          {"id":"region-b", "name":"Region B", "y":20, "drilldown":"workshops-b"}
        ]
      }],
      "drilldown": {
        "breadcrumbs":{"showFullPath":true},
        "series":[
          {"id":"workshops-a","name":"Workshops","data":[
            {"id":"workshop-1","name":"Workshop 1","y":25,"drilldown":"goods-1"},
            {"id":"workshop-2","name":"Workshop 2","y":15}
          ]},
          {"id":"workshops-b","name":"Workshops","data":[{"name":"Workshop 3","y":20}]},
          {"id":"goods-1","name":"Goods","data":[{"name":"Item X","y":10},{"name":"Item Y","y":15}]}
        ]
      }
    }
    """);
}
```

Click Region A, then Workshop 1; use native breadcrumbs to step back. The wrapper also allows calling `DrillToPointAsync("region-a")` on the ready component and `DrillUpAsync()` when in a drilled chart. Native static multi-series/category drilldown is handled by Highcharts itself. Different chart types or mixed series can be supplied by changing the native config; compatibility depends on the installed modules.

## Example: cancellable asynchronous, multi-level drilldown

For points with `"drilldown":true` and no preconfigured drilldown series, provide a .NET resolver. It returns a **single** native series options object or null. Any point in the returned series can be another drilldown point. Use stable IDs or custom data, not display names, as server lookup keys. Validate all data access in your app; the chart is never an authorization boundary.

```razor
@using System.Text.Json
@using HamkareBlazor

<HamkareHighcharts Options="@Root" LoadDrilldownAsync="@LoadDetails"
                    OnError="@((string error) => Console.WriteLine(error))" Height="500px" />

@code {
    private static readonly JsonElement Root = HighchartsJson.Object("""
    {
      "chart":{"type":"column"},
      "title":{"text":"Synthetic deliveries"},
      "xAxis":{"type":"category"},
      "series":[{"id":"root","data":[{"id":"region","name":"Region A","y":30,"drilldown":true}]}],
      "drilldown":{"breadcrumbs":{"showFullPath":true}}
    }
    """);

    private async Task<JsonElement?> LoadDetails(HighchartsDrilldownRequest request, CancellationToken ct)
    {
        await Task.Delay(100, ct); // replace with an authorized app API request, passing ct
        return request.Point.Id switch
        {
            "region" => HighchartsJson.Object("""
                {"id":"workshops","data":[{"id":"workshop","name":"Workshop 1","y":30,"drilldown":true}]}
                """),
            "workshop" => HighchartsJson.Object("""
                {"id":"items","data":[{"name":"Item A","y":12},{"name":"Item B","y":18}]}
                """),
            _ => null
        };
    }
}
```

A newer click supersedes the previous request; a root recreation, drill-up, chart/series/point mutation or disposal invalidates obsolete results. The loader's token is canceled where possible and the JS bridge additionally ignores stale completion even if the application ignored cancellation. Null means stay at the previous level. Rejected/malformed results report failure and release the loading state.

Managed async resolution is intentionally **one point per request**, including any number of nested levels. For a native category click that drills multiple points/series simultaneously, use preconfigured native drilldown series, or implement the native workflow in the developer adapter. The component reports an error instead of incorrectly applying only part of a multiple-point async result. Do not register a competing native async drilldown handler when using LoadDrilldownAsync; an adapter can implement an alternative native workflow by omitting the managed loader.

## Example: updates without losing the chart instance

```razor
<HamkareHighcharts @ref="_chart" Options="@_options" OnReady="@Ready" />
<HamkareButton OnClick="@Refresh" Disabled="@(!_ready)">Refresh</HamkareButton>

@code {
    private HamkareHighcharts? _chart;
    private bool _ready;
    private readonly System.Text.Json.JsonElement _options =
        HighchartsJson.Object("""{"series":[{"id":"stock","data":[10,20,30]}]}""");

    private void Ready() => _ready = true;

    private async Task Refresh()
    {
        if (_chart?.IsReady != true) return;
        await _chart.SetSeriesDataAsync("stock", HighchartsJson.Data("[12,21,29]"), redraw: false);
        await _chart.UpdateOptionsAsync(HighchartsJson.Object("""{"title":{"text":"Updated"}}"""), redraw: false);
        await _chart.RedrawAsync();
    }
}
```

Native incremental update semantics (merge, one-to-one collections, chart reflow, etc.) follow the installed Highcharts version. Changes to root data can supersede async drilldown requests. Explicit `chart.reflow:false` opts out of automatic wrapper resizing; `ReflowAsync` still performs an explicit operation. No need to manually destroy a chart in ordinary component navigation; the bridge disposes chart, event registrations, adapter cleanup and observer, and also observes removed hosts in case server-side Blazor cannot send cleanup after disconnection.

## Escape hatch: trusted native JavaScript adapter

Use an application-owned, same-origin ES module for formatters, synchronous native events, module-specific APIs, and native objects that do not fit JSON. The bridge imports it only when requested by a rendered instance. Never feed URLs, JavaScript source, or method names directly from external users. There is **no eval, inline script evaluation, arbitrary method-chain string, or remote adapter import**.

Example `wwwroot/js/quantity-chart-adapter.mjs` in your app:

```js
export function buildOptions(Highcharts, options) {
    // Use native functions and module configuration in trusted code.
    options.tooltip = {
        ...options.tooltip,
        formatter() { return Highcharts.numberFormat(this.y ?? 0, 0) + " units"; }
    };
    options.chart = {
        ...options.chart,
        events: {
            ...options.chart?.events,
            load() { console.debug("Synthetic chart loaded", this.series.length); }
        }
    };
    return options;
}

export function onCreated(context) {
    // Context contains the native chart, Highcharts namespace, host, and a JSON-safe emit helper.
    // Return cleanup for any registrations/resources the adapter owns.
    return context.Highcharts.addEvent(context.chart, "selection", event => {
        const range = event.xAxis?.[0];
        if (range) context.emit("selectedRange", { min: range.min, max: range.max });
    });
}

export const commands = {
    setTimeRange(context, args) {
        context.chart.xAxis[0].setExtremes(args.min, args.max);
        return { changed: true };
    },
    addAnnotation(context, args) {
        // Requires the official annotations module in the consuming app.
        context.chart.addAnnotation(args);
        return { added: true };
    }
};
```

Then use:

```razor
<HamkareHighcharts @ref="_chart" Options="@_options" AdapterModule="./js/quantity-chart-adapter.mjs" OnEvent="@ObserveEvent" />
```

and call from an interactive event handler after ready:

```csharp
await _chart!.InvokeAdapterAsync("setTimeRange", HighchartsJson.Object("""{"min":0,"max":10}"""));
```

A developer command must be registered as an own function in the adapter's exported `commands` object. The wrapper blocks prototype/constructor-path names, does not expose arbitrary native method strings, and returns only JSON-compatible results. A command may be asynchronous, but it should not retain native chart objects after disposal. Let the component own the native chart lifecycle; adapter cleanup should release only resources/registrations it created, not destroy the chart itself. Use native Highcharts APIs inside your command and return a plain JSON-compatible value or null. The adapter may implement accessibility, annotations, exporting, Stock navigator or Maps APIs, among other module-specific features. Load corresponding modules first and consult the official API. Event objects are not sent to .NET automatically; `context.emit(name, details)` chooses data deliberately and must not include cycles, credentials, private data or native objects.

For exported charts, review the native exporting module's behavior and privacy configuration before deployment; some modes can send chart data to an external export service. Use authorized local/self-hosted export where required for private data. The wrapper does not enable exporting, external requests, or data transfer by itself.

## Regression and acceptance

The repository includes:
- `tests/Highcharts/highchartsInterop.test.mjs`: Node 22.15+ (tested on Node 24) fake engine/lifecycle tests. No Highcharts download, browser chart rendering or commercial assumption.
- `tests/Highcharts/Highcharts.ContractSmoke.csproj`: managed JSON/component public API contract smoke, target .NET 9 and .NET 10. No external test framework or engine.

From repository root:

```sh
node --test tests/Highcharts/highchartsInterop.test.mjs
bun run tests/Highcharts/bundle.test.mjs
bun run tests/Highcharts/publisher-pack-guard.test.mjs
# Optional native smoke after a licensed build with all products and rich modules:
HAMKARE_TEST_LICENSED_HIGHCHARTS=true node tests/Highcharts/native-browser.test.mjs
HAMKARE_TEST_LICENSED_HIGHCHARTS=true node tests/Highcharts/theme-browser.test.mjs
HAMKARE_TEST_LICENSED_HIGHCHARTS=true node tests/Highcharts/typography-browser.test.mjs
HAMKARE_TEST_LICENSED_HIGHCHARTS=true node tests/Highcharts/export-language-browser.test.mjs
dotnet run --project tests/Highcharts/Highcharts.ContractSmoke.csproj --framework net9.0 -p:SkipBunCompile=true
dotnet run --project tests/Highcharts/Highcharts.ContractSmoke.csproj --framework net10.0 -p:SkipBunCompile=true
```

When the toolchain is available, build both library target frameworks and verify the standard `HamkareBlazor.min.js` contains `hamkareHighcharts` and packaging no longer includes a standalone `highchartsInterop.mjs`. Existing SVG chart components remain unchanged. Full acceptance requires running the synthetic examples in an actual interactive Blazor Server/WASM host with the bundled licensed/authorized engine version: verify Core/static and async multi-level drilldown/breadcrumbs, update and point/series events, two independent charts, collapse/reopen/resizes, navigation/disposal, native callbacks, accessibility, and each additional product/module that the app intends to use. The fake-engine tests verify our bridge and race handling, not real native rendering. The optional native browser smoke needs an installed Playwright/Chromium and the authorized standard JS/CSS output including Stock, Map, Gantt and more; it exercises six real synthetic charts, native drilldown/back, async drilldown, CSS, credits and disposal with external requests blocked. Set HAMKARE_PLAYWRIGHT_MODULE to the path to your existing Playwright module if needed; HAMKARE_CHROMIUM_PATH and HAMKARE_CHROMIUM_ARGS optionally specify your existing browser executable/arguments. This is not a license grant, an accessibility certification, or production deployment verification.

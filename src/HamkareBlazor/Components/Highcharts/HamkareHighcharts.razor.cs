// Copyright (c) HamkareBlazor 2026
// HamkareBlazor licenses this file to you under the MIT license.
// Highcharts is supplied and licensed separately by the consuming application.

using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.Extensions.Logging;
using Microsoft.JSInterop;

namespace HamkareBlazor;

/// <summary>
/// A standalone host for an application-supplied Highcharts engine. The native Hamkare charts are unaffected.
/// </summary>
/// <remarks>
/// Only the bridge is included in HamkareBlazor. The application must independently install and license
/// Highcharts and its required modules, and expose the engine as window.Highcharts before rendering.
/// </remarks>
public partial class HamkareHighcharts : IAsyncDisposable
{
    private const string ModulePath = "./_content/HamkareBlazor/highchartsInterop.mjs";
    private static readonly JsonElement EmptyOptions = HighchartsJson.Object("{}");

    [Inject] private IJSRuntime JsRuntime { get; set; } = null!;

    private readonly SemaphoreSlim _interopGate = new(1, 1);
    private readonly object _requestGate = new();
    private ElementReference _host;
    private IJSObjectReference? _module;
    private DotNetObjectReference<HamkareHighcharts>? _callback;
    private Snapshot? _attempted;
    private PendingDrilldown? _pending;
    private int _disposed;

    private bool IsDisposed => Volatile.Read(ref _disposed) != 0;

    /// <summary>
    /// Complete root configuration as ordinary Highcharts JSON. A changed value recreates the root chart;
    /// use the imperative methods for incremental updates.
    /// </summary>
    [Parameter, EditorRequired] public JsonElement Options { get; set; } = EmptyOptions;

    /// <summary>Chart factory; extra products must be provided by the application.</summary>
    [Parameter] public HighchartsKind Kind { get; set; } = HighchartsKind.Core;

    /// <summary>CSS width of the host container.</summary>
    [Parameter] public string Width { get; set; } = "100%";

    /// <summary>CSS height of the host container; percentage height needs a sized parent.</summary>
    [Parameter] public string Height { get; set; } = "400px";

    /// <summary>Observe host dimensions and coalesce native reflow calls; an explicit chart.reflow=false is respected.</summary>
    [Parameter] public bool ObserveResize { get; set; } = true;

    /// <summary>
    /// Optional developer-controlled same-origin ES module URL exporting buildOptions, onCreated, and/or commands.
    /// This must be trusted application code, not a user-supplied URL.
    /// </summary>
    [Parameter] public string? AdapterModule { get; set; }

    /// <summary>Change to recreate the root even if JSON options are unchanged.</summary>
    [Parameter] public long OptionsRevision { get; set; }

    /// <summary>Called after a chart is created successfully. Imperative methods can now be used.</summary>
    [Parameter] public EventCallback OnReady { get; set; }

    /// <summary>Receives compact point, drilldown, drillup and developer-defined adapter events.</summary>
    [Parameter] public EventCallback<HighchartsEvent> OnEvent { get; set; }

    /// <summary>Receives initialization or asynchronous bridge errors. Imperative method errors propagate to their caller.</summary>
    [Parameter] public EventCallback<string> OnError { get; set; }

    /// <summary>Optional fallback UI for an initialization failure.</summary>
    [Parameter] public RenderFragment<string>? ErrorContent { get; set; }

    /// <summary>
    /// Resolves a point whose drilldown option has no preconfigured series. Return one series options object
    /// or null to leave the chart at its current level. The token is canceled on supersession, navigation, or disposal.
    /// </summary>
    [Parameter] public Func<HighchartsDrilldownRequest, CancellationToken, Task<JsonElement?>>? LoadDrilldownAsync { get; set; }

    /// <summary>Whether an interactive chart instance has been successfully initialized.</summary>
    public bool IsReady { get; private set; }

    /// <summary>Last initialization failure, if any. Async point-load failures are reported through OnError.</summary>
    public string? LastError { get; private set; }

    private string ContainerStyle => $"width:{Width};height:{Height};min-width:0;min-height:0;box-sizing:border-box;{Style}";

    private sealed record Snapshot(string OptionsJson, string Constructor, string? AdapterModule, bool ObserveResize,
        bool EmitEvents, bool ReportErrors, bool HasLoader, long Revision);
    private sealed record PendingDrilldown(long Id, CancellationTokenSource Cancellation);

    /// <inheritdoc />
    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        await base.OnAfterRenderAsync(firstRender);
        if (IsDisposed)
            return;

        Snapshot snapshot;
        try
        {
            var options = Options.ValueKind == JsonValueKind.Undefined ? EmptyOptions : HighchartsJson.RequireObject(Options, nameof(Options));
            snapshot = new Snapshot(options.GetRawText(), Kind switch
            {
                HighchartsKind.Core => "chart",
                HighchartsKind.Stock => "stockChart",
                HighchartsKind.Map => "mapChart",
                HighchartsKind.Gantt => "ganttChart",
                _ => throw new ArgumentOutOfRangeException(nameof(Kind))
            }, AdapterModule, ObserveResize, OnEvent.HasDelegate, OnError.HasDelegate, LoadDrilldownAsync is not null, OptionsRevision);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or JsonException)
        {
            await _interopGate.WaitAsync();
            try
            {
                if (IsDisposed)
                    return;
                _attempted = null;
                CancelPendingDrilldown();
                if (IsReady && _module is not null)
                {
                    try { await _module.InvokeVoidAsync("destroy", _host); }
                    catch (JSDisconnectedException) { }
                    catch (JSException cleanupError) { Logger.LogWarning(cleanupError, "Highcharts invalid-options cleanup failed."); }
                    catch (OperationCanceledException) { }
                }
                IsReady = false;
            }
            finally { _interopGate.Release(); }
            if (!string.Equals(LastError, ex.Message, StringComparison.Ordinal))
                await ReportInitializationErrorAsync(ex.Message);
            return;
        }

        string? failure = null;
        var created = false;
        var visualStateChanged = false;
        await _interopGate.WaitAsync();
        try
        {
            if (IsDisposed || Equals(_attempted, snapshot))
                return;

            _attempted = snapshot;
            CancelPendingDrilldown();
            IsReady = false;
            _module ??= await JsRuntime.InvokeAsync<IJSObjectReference>("import", ModulePath);
            if (IsDisposed)
                return;
            _callback ??= DotNetObjectReference.Create(this);

            using var document = JsonDocument.Parse(snapshot.OptionsJson);
            created = await _module.InvokeAsync<bool>("create", _host, document.RootElement, snapshot.Constructor,
                snapshot.AdapterModule, snapshot.ObserveResize, _callback, snapshot.EmitEvents, snapshot.ReportErrors, snapshot.HasLoader);
            if (IsDisposed)
                return;
            if (!created)
                failure = "The Highcharts host is no longer available.";
            else
            {
                IsReady = true;
                visualStateChanged = LastError is not null;
                LastError = null;
            }
        }
        catch (JSDisconnectedException)
        {
            // The interactive server circuit has gone away; disposal remains best effort.
        }
        catch (Exception ex) when (ex is JSException or InvalidOperationException or JsonException or OperationCanceledException)
        {
            failure = ex.Message;
        }
        finally
        {
            _interopGate.Release();
        }

        if (IsDisposed)
            return;
        if (failure is not null)
        {
            await ReportInitializationErrorAsync(failure);
        }
        else if (created)
        {
            if (visualStateChanged)
                await InvokeAsync(StateHasChanged);
            // Invoke the application only after releasing the interop lock; callbacks may use the chart.
            await OnReady.InvokeAsync();
        }
    }

    private async Task ReportInitializationErrorAsync(string message)
    {
        if (IsDisposed)
            return;
        IsReady = false;
        LastError = message;
        Logger.LogWarning("Highcharts initialization failed: {Message}", message);
        await InvokeAsync(StateHasChanged);
        await OnError.InvokeAsync(message);
    }

    /// <summary>Schedules a retry/recreation from the current declarative parameters. Wait for OnReady before using the new chart.</summary>
    public Task RetryAsync() => InvokeAsync(() =>
    {
        ObjectDisposedException.ThrowIf(IsDisposed, this);
        _attempted = null;
        StateHasChanged();
    });

    /// <summary>Updates the current chart using the native chart.update method.</summary>
    public Task UpdateOptionsAsync(JsonElement options, bool redraw = true, bool oneToOne = true, bool animation = true)
        => InvokeVoidAsync("update", HighchartsJson.RequireObject(options, nameof(options)), redraw, oneToOne, animation);

    /// <summary>Replaces data in the series with the given explicitly configured id.</summary>
    public Task SetSeriesDataAsync(string seriesId, JsonElement data, bool redraw = true, bool animation = true, bool updatePoints = true)
        => InvokeVoidAsync("setSeriesData", RequireId(seriesId), HighchartsJson.RequireArray(data, nameof(data)), redraw, animation, updatePoints);

    /// <summary>Adds a native series from any Highcharts series-options object.</summary>
    public Task AddSeriesAsync(JsonElement series, bool redraw = true, bool animation = true)
        => InvokeVoidAsync("addSeries", HighchartsJson.RequireObject(series, nameof(series)), redraw, animation);

    /// <summary>Updates a series using its configured id.</summary>
    public Task UpdateSeriesAsync(string seriesId, JsonElement options, bool redraw = true)
        => InvokeVoidAsync("updateSeries", RequireId(seriesId), HighchartsJson.RequireObject(options, nameof(options)), redraw);

    /// <summary>Removes the series with the given configured id.</summary>
    public Task RemoveSeriesAsync(string seriesId, bool redraw = true, bool animation = true)
        => InvokeVoidAsync("removeSeries", RequireId(seriesId), redraw, animation);

    /// <summary>Changes visibility of an existing series.</summary>
    public Task SetSeriesVisibleAsync(string seriesId, bool visible, bool redraw = true)
        => InvokeVoidAsync("setSeriesVisible", RequireId(seriesId), visible, redraw);

    /// <summary>Adds a point to a series. The point may be a number, a native point array, or a native point object.</summary>
    public Task AddPointAsync(string seriesId, JsonElement point, bool redraw = true, bool shift = false, bool animation = true)
        => InvokeVoidAsync("addPoint", RequireId(seriesId), RequirePoint(point), redraw, shift, animation);

    /// <summary>Updates a point found by its configured id with native point options.</summary>
    public Task UpdatePointAsync(string pointId, JsonElement point, bool redraw = true, bool animation = true)
        => InvokeVoidAsync("updatePoint", RequireId(pointId), RequirePoint(point), redraw, animation);

    /// <summary>Removes a point found by its configured id.</summary>
    public Task RemovePointAsync(string pointId, bool redraw = true, bool animation = true)
        => InvokeVoidAsync("removePoint", RequireId(pointId), redraw, animation);

    /// <summary>Selects or deselects a point found by its configured id.</summary>
    public Task SelectPointAsync(string pointId, bool selected = true, bool accumulate = false)
        => InvokeVoidAsync("selectPoint", RequireId(pointId), selected, accumulate);

    /// <summary>Starts native drilldown for a currently visible point with a configured id and drilldown option.</summary>
    public Task DrillToPointAsync(string pointId)
        => InvokeVoidAsync("drillToPoint", RequireId(pointId));

    /// <summary>Returns to the previous drilldown level through native chart.drillUp (drilldown module required).</summary>
    public Task DrillUpAsync()
        => InvokeVoidAsync("drillUp");

    /// <summary>Redraws after batched mutations.</summary>
    public Task RedrawAsync(bool animation = true)
        => InvokeVoidAsync("redraw", animation);

    /// <summary>Reflows the chart to the current host dimensions.</summary>
    public Task ReflowAsync()
        => InvokeVoidAsync("reflow");

    /// <summary>Returns JSON-compatible native chart.getOptions output, where the engine version supports it.</summary>
    public Task<JsonElement> GetOptionsAsync()
        => InvokeResultAsync<JsonElement>("getOptions");

    /// <summary>
    /// Executes a named command exported in the trusted application adapter's commands object.
    /// No arbitrary JavaScript evaluation or method-path strings are supported.
    /// </summary>
    public Task<JsonElement?> InvokeAdapterAsync(string name, JsonElement? arguments = null)
        => InvokeResultAsync<JsonElement?>("invokeAdapter", RequireId(name), arguments);

    private static string RequireId(string id)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        return id;
    }

    private static JsonElement RequirePoint(JsonElement point) =>
        point.ValueKind is JsonValueKind.Number or JsonValueKind.Array or JsonValueKind.Object or JsonValueKind.Null
            ? point
            : throw new ArgumentException("A point must be a JSON number, array, object, or null.", nameof(point));

    private async Task InvokeVoidAsync(string operation, params object?[] arguments)
    {
        await _interopGate.WaitAsync();
        try
        {
            ObjectDisposedException.ThrowIf(IsDisposed, this);
            if (!IsReady || _module is null)
                throw new InvalidOperationException("Wait for HamkareHighcharts.OnReady before calling chart methods.");
            await _module.InvokeVoidAsync(operation, [_host, .. arguments]);
        }
        finally { _interopGate.Release(); }
    }

    private async Task<T> InvokeResultAsync<T>(string operation, params object?[] arguments)
    {
        await _interopGate.WaitAsync();
        try
        {
            ObjectDisposedException.ThrowIf(IsDisposed, this);
            if (!IsReady || _module is null)
                throw new InvalidOperationException("Wait for HamkareHighcharts.OnReady before calling chart methods.");
            return await _module.InvokeAsync<T>(operation, [_host, .. arguments]);
        }
        finally { _interopGate.Release(); }
    }

    /// <summary>Internal JavaScript callback; use OnEvent and OnError in application code.</summary>
    [JSInvokable]
    public async Task NotifyHighchartsEventAsync(HighchartsEvent args)
    {
        if (IsDisposed)
            return;
        await InvokeAsync(async () =>
        {
            if (IsDisposed)
                return;
            if (args.Type == "error" && args.Message is not null)
                await OnError.InvokeAsync(args.Message);
            await OnEvent.InvokeAsync(args);
        });
    }

    /// <summary>Internal JavaScript callback for asynchronous drilldown.</summary>
    [JSInvokable]
    public async Task<JsonElement?> ResolveHighchartsDrilldownAsync(HighchartsDrilldownRequest request)
    {
        if (IsDisposed || LoadDrilldownAsync is not { } loader)
            return null;

        var pending = new PendingDrilldown(request.RequestId, new CancellationTokenSource());
        PendingDrilldown? previous;
        lock (_requestGate)
        {
            if (IsDisposed)
            {
                pending.Cancellation.Dispose();
                return null;
            }
            previous = _pending;
            _pending = pending;
        }
        Cancel(previous);

        try
        {
            JsonElement? series = null;
            await InvokeAsync(async () => { series = await loader(request, pending.Cancellation.Token); });

            lock (_requestGate)
            {
                if (IsDisposed || !ReferenceEquals(_pending, pending) || pending.Cancellation.IsCancellationRequested)
                    return null;
            }
            return series is JsonElement item && item.ValueKind != JsonValueKind.Null
                ? HighchartsJson.RequireObject(item, nameof(LoadDrilldownAsync)).Clone()
                : null;
        }
        catch (OperationCanceledException) when (pending.Cancellation.IsCancellationRequested)
        {
            return null;
        }
        finally
        {
            lock (_requestGate)
            {
                if (ReferenceEquals(_pending, pending))
                    _pending = null;
            }
            pending.Cancellation.Dispose();
        }
    }

    /// <summary>Internal JavaScript callback that cancels one specific obsolete drilldown request.</summary>
    [JSInvokable]
    public Task CancelHighchartsDrilldownAsync(long requestId)
    {
        PendingDrilldown? pending;
        lock (_requestGate)
        {
            if (_pending?.Id != requestId)
                return Task.CompletedTask;
            pending = _pending;
            _pending = null;
        }
        Cancel(pending);
        return Task.CompletedTask;
    }

    private void CancelPendingDrilldown()
    {
        PendingDrilldown? pending;
        lock (_requestGate)
        {
            pending = _pending;
            _pending = null;
        }
        Cancel(pending);
    }

    private void Cancel(PendingDrilldown? request)
    {
        if (request is null)
            return;
        try { request.Cancellation.Cancel(); }
        catch (ObjectDisposedException) { }
        catch (AggregateException ex) { Logger.LogWarning(ex, "A Highcharts drilldown cancellation handler failed."); }
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
            return;
        CancelPendingDrilldown();
        await _interopGate.WaitAsync();
        try
        {
            IsReady = false;
            if (_module is not null)
            {
                try { await _module.InvokeVoidAsync("destroy", _host); }
                catch (JSDisconnectedException) { }
                catch (JSException ex) { Logger.LogWarning(ex, "Highcharts disposal failed."); }
                catch (OperationCanceledException) { }
                catch (ObjectDisposedException) { }
                try { await _module.DisposeAsync(); }
                catch (JSDisconnectedException) { }
                catch (JSException ex) { Logger.LogWarning(ex, "Highcharts module disposal failed."); }
                catch (OperationCanceledException) { }
                catch (ObjectDisposedException) { }
                _module = null;
            }
        }
        finally
        {
            _callback?.Dispose();
            _callback = null;
            _interopGate.Release();
        }
    }
}

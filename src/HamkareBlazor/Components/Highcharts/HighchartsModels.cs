// Copyright (c) HamkareBlazor 2026
// HamkareBlazor licenses this file to you under the MIT license.
// Highcharts is supplied and licensed separately by the consuming application.

using System.Text.Json;

namespace HamkareBlazor;

/// <summary>The Highcharts factory to invoke. The consuming application must provide the matching product/module.</summary>
public enum HighchartsKind
{
    /// <summary>Highcharts Core (chart).</summary>
    Core,
    /// <summary>Highcharts Stock (stockChart).</summary>
    Stock,
    /// <summary>Highcharts Maps (mapChart).</summary>
    Map,
    /// <summary>Highcharts Gantt (ganttChart).</summary>
    Gantt
}

/// <summary>A small, JSON-safe projection of a Highcharts point. Native point objects stay in JavaScript.</summary>
public sealed class HighchartsPointInfo
{
    /// <summary>Configured point id, when supplied.</summary>
    public string? Id { get; set; }
    /// <summary>Point name.</summary>
    public string? Name { get; set; }
    /// <summary>Configured series id, when supplied.</summary>
    public string? SeriesId { get; set; }
    /// <summary>Series name.</summary>
    public string? SeriesName { get; set; }
    /// <summary>Current point index in its series, when available.</summary>
    public int? Index { get; set; }
    /// <summary>Numeric x value (milliseconds since Unix epoch for datetime axes).</summary>
    public double? X { get; set; }
    /// <summary>Numeric y value, when the selected series has one.</summary>
    public double? Y { get; set; }
    /// <summary>Configured drilldown id, when a point specifies one.</summary>
    public string? DrilldownId { get; set; }
    /// <summary>The point's JSON-compatible custom data, if supplied by the application.</summary>
    public JsonElement? Custom { get; set; }
}

/// <summary>An independent, typed event projection emitted by the wrapper or the application's JavaScript adapter.</summary>
public sealed class HighchartsEvent
{
    /// <summary>Event name: pointClick, drilldown, drillup, error, or a developer-defined adapter event name.</summary>
    public string Type { get; set; } = string.Empty;
    /// <summary>Point information when the event relates to a point.</summary>
    public HighchartsPointInfo? Point { get; set; }
    /// <summary>Category index, if Highcharts provided one.</summary>
    public int? Category { get; set; }
    /// <summary>Whether the drilldown event requested asynchronously supplied series.</summary>
    public bool IsAsync { get; set; }
    /// <summary>Additional JSON-compatible payload from an adapter or drillup event.</summary>
    public JsonElement? Details { get; set; }
    /// <summary>An error message when <see cref="Type"/> is error.</summary>
    public string? Message { get; set; }
}

/// <summary>A cancellable request for one point's asynchronous drilldown series.</summary>
public sealed class HighchartsDrilldownRequest
{
    /// <summary>Unique request id used to discard stale asynchronous results.</summary>
    public long RequestId { get; set; }
    /// <summary>The clicked point, including configured ids and optional custom data.</summary>
    public HighchartsPointInfo Point { get; set; } = new();
    /// <summary>The category index when available.</summary>
    public int? Category { get; set; }
}

/// <summary>Creates detached JSON configuration or data without defining a restrictive subset of Highcharts option models.</summary>
public static class HighchartsJson
{
    /// <summary>Parses a Highcharts options object (not a JavaScript expression).</summary>
    public static JsonElement Object(string json)
    {
        using var document = JsonDocument.Parse(json);
        return RequireObject(document.RootElement, nameof(json)).Clone();
    }

    /// <summary>Parses a Highcharts series data array.</summary>
    public static JsonElement Data(string json)
    {
        using var document = JsonDocument.Parse(json);
        return RequireArray(document.RootElement, nameof(json)).Clone();
    }

    internal static JsonElement RequireObject(JsonElement element, string parameter) =>
        element.ValueKind == JsonValueKind.Object
            ? element
            : throw new ArgumentException("Highcharts options must be a JSON object.", parameter);

    internal static JsonElement RequireArray(JsonElement element, string parameter) =>
        element.ValueKind == JsonValueKind.Array
            ? element
            : throw new ArgumentException("Highcharts series data must be a JSON array.", parameter);
}

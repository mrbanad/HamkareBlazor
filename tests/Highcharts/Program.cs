// A small dependency-free .NET contract smoke test; it does not render Highcharts.
using System.Text.Json;
using HamkareBlazor;

static void Check(bool condition, string message)
{
    if (!condition) throw new InvalidOperationException(message);
}

static void Throws<T>(Action action) where T : Exception
{
    try { action(); }
    catch (T) { return; }
    throw new InvalidOperationException($"Expected {typeof(T).Name}.");
}

var options = HighchartsJson.Object("""
    {"chart":{"type":"waterfall"},"arbitraryModule":{"enabled":true},
     "series":[{"id":"root","data":[{"y":5,"custom":{"key":"test"}}]}]}
    """);
Check(options.GetProperty("arbitraryModule").GetProperty("enabled").GetBoolean(), "Native option disappeared.");
Check(options.GetProperty("series")[0].GetProperty("id").GetString() == "root", "Series id missing.");
var data = HighchartsJson.Data("[1,[2,3],{\"id\":\"p\",\"y\":4},null]");
Check(data.GetArrayLength() == 4, "Native data shapes were narrowed.");
Throws<ArgumentException>(() => HighchartsJson.Object("[]"));
Throws<ArgumentException>(() => HighchartsJson.Data("{}"));
Throws<JsonException>(() => HighchartsJson.Object("{"));

var message = JsonSerializer.Deserialize<HighchartsEvent>("""
    {"type":"pointClick","point":{"id":"p","seriesId":"s","name":"Point","x":1,"y":2,"custom":{"key":"a"}}}
    """, new JsonSerializerOptions(JsonSerializerDefaults.Web));
var info = message?.Point;
Check(message?.Type == "pointClick" && info is not null && info.SeriesId == "s" &&
      info.Custom is JsonElement custom && custom.GetProperty("key").GetString() == "a", "Point event contract mismatch.");
var request = JsonSerializer.Deserialize<HighchartsDrilldownRequest>("""
    {"requestId":42,"point":{"id":"p","drilldownId":"child"},"category":1}
    """, new JsonSerializerOptions(JsonSerializerDefaults.Web));
Check(request is not null && request.RequestId == 42 && request.Point.Id == "p" && request.Category == 1, "Async request contract mismatch.");

await using var chart = new HamkareHighcharts();
Check(!chart.IsReady && chart.Kind == HighchartsKind.Core && chart.ObserveResize, "Unexpected standalone defaults.");
try
{
    await chart.ReflowAsync();
    throw new InvalidOperationException("Uninitialized chart accepted an imperative operation.");
}
catch (InvalidOperationException ex) when (ex.Message.Contains("OnReady", StringComparison.Ordinal)) { }
await chart.DisposeAsync();
await chart.DisposeAsync();
try
{
    await chart.GetOptionsAsync();
    throw new InvalidOperationException("Disposed chart accepted an imperative operation.");
}
catch (ObjectDisposedException) { }

Console.WriteLine("Highcharts managed contract smoke passed (no proprietary engine required).");

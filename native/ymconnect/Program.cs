using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Serialization;
using YMConnect;

// Private JSONL stdio endpoint. Its only robot operation is reading joint angles.
// No controller writes, motion API, parameters, or arbitrary SDK dispatch are exposed.
internal static class Program
{
    private const string SdkVersion = "1.1.10";
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow
    };
    private sealed record Request(int Protocol, int Id, string Operation, string Host, int Group);
    private static MotomanController? controller;
    private static string? endpoint;
    private static readonly Dictionary<int, string> models = new();

    // Do not use SDK 1.1.10 StatusInfo.IsOk(): it returns false for code 0.
    private static void Check(StatusInfo status, string operation)
    {
        if (status.StatusCode != 0) throw new InvalidOperationException($"{operation}: {status.StatusCode} · {status.Message}");
    }
    private static void Close()
    {
        try { controller?.CloseConnection(); }
        finally { controller = null; endpoint = null; models.Clear(); }
    }
    private static object Read(Request request)
    {
        if (request.Protocol != 1 || request.Id < 1 || request.Operation != "readAngles" || request.Group < 1 || request.Group > 8 ||
            !IPAddress.TryParse(request.Host, out var ip) || ip.AddressFamily != AddressFamily.InterNetwork || ip.ToString() != request.Host)
            throw new ArgumentException("Ungültige lesende YMConnect-Anfrage.");
        if (endpoint != request.Host || controller is null)
        {
            Close();
            controller = MotomanController.OpenConnection(request.Host, out var status, 800, 1, false);
            Check(status, "Verbindung");
            if (controller is null) throw new InvalidOperationException("YMConnect hat keine Verbindung geliefert.");
            endpoint = request.Host;
        }
        if (!models.ContainsKey(request.Group))
        {
            var infoStatus = controller.Status.ReadSystemInformation(Enum.Parse<SystemInfoId>($"R{request.Group}"), out var info);
            Check(infoStatus, "Robotertyp lesen");
            models[request.Group] = info.ModelName.Trim();
        }
        var group = (ControlGroupId)request.Group;
        Check(controller.ControlGroup.ReadPositionData(group, CoordinateType.Angle, 0, 0, out var position), "Gelenkwinkel lesen");
        if (position.CoordinateType != CoordinateType.Angle || position.AxisData.Length != 8 || position.AxisData.Any(value => !double.IsFinite(value)))
            throw new InvalidOperationException("Ungültige Gelenkwinkelantwort.");
        return new { protocol = 1, id = request.Id, ok = true, sdk = SdkVersion, group = request.Group, unit = "degree", at = DateTimeOffset.UtcNow,
            model = models[request.Group], degrees = position.AxisData };
    }
    public static int Main(string[] args)
    {
        if (args.SequenceEqual(new[] { "--self-test" }))
        {
            var zero = new StatusInfo { StatusCode = 0 }; Check(zero, "test");
            try { Check(new StatusInfo { StatusCode = 1 }, "test"); return 1; } catch (InvalidOperationException) { }
            Console.WriteLine(JsonSerializer.Serialize(new { protocol = 1, ok = true, sdk = SdkVersion, readOnly = true, zeroStatusAccepted = true }));
            return 0;
        }
        if (!args.SequenceEqual(new[] { "--stdio" })) return 2;
        try
        {
            while (Console.ReadLine() is { } line)
            {
                int id = 0;
                try
                {
                    if (line.Length > 4096) throw new ArgumentException("Anfrage zu groß.");
                    var request = JsonSerializer.Deserialize<Request>(line, Json) ?? throw new ArgumentException("Leere Anfrage.");
                    id = request.Id;
                    Console.WriteLine(JsonSerializer.Serialize(Read(request), Json));
                }
                catch (Exception error)
                {
                    try { Close(); } catch { }
                    Console.WriteLine(JsonSerializer.Serialize(new { protocol = 1, id, ok = false, error = error.Message }, Json));
                }
            }
        }
        finally { try { Close(); } catch { } }
        return 0;
    }
}

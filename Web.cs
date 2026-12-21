using System.Text;
using System.Text.Json.Nodes;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;

namespace JellyHome;

public class Registrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection services, IServerApplicationHost host)
        => services.AddSingleton<IStartupFilter, Inject>();
}

// Adds the script tag to index.html in memory, so no web files are modified.
public class Inject : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(async (ctx, nxt) =>
        {
            var path = ctx.Request.Path.Value ?? "";
            if (ctx.Request.Method != "GET" || !(path.EndsWith("/web/") || path.EndsWith("/web/index.html")))
            {
                await nxt();
                return;
            }

            foreach (var h in new[] { "Accept-Encoding", "If-Modified-Since", "If-None-Match", "Range" })
                ctx.Request.Headers.Remove(h);

            var original = ctx.Response.Body;
            using var buffer = new MemoryStream();
            ctx.Response.Body = buffer;
            try { await nxt(); }
            finally { ctx.Response.Body = original; }

            var bytes = buffer.ToArray();
            if (ctx.Response.StatusCode == 200)
            {
                var build = typeof(Plugin).Assembly.GetName().Version;
                var html = Encoding.UTF8.GetString(bytes)
                    .Replace("</body>", $"<script defer src=\"../JellyHome/home.js?v={build}\"></script></body>");
                bytes = Encoding.UTF8.GetBytes(html);
                ctx.Response.ContentLength = bytes.Length;
                ctx.Response.Headers.CacheControl = "no-store";
            }

            if (bytes.Length > 0) await original.WriteAsync(bytes);
        });
        next(app);
    };
}

[ApiController]
[Route("JellyHome")]
public class HomeController : ControllerBase
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(15) };
    private static Config Cfg => Plugin.Instance.Configuration;

    [AllowAnonymous, HttpGet("home.js")]
    public ActionResult Script()
    {
        Response.Headers.CacheControl = "no-store";
        return File(typeof(Plugin).Assembly.GetManifestResourceStream("home.js"), "application/javascript");
    }

    private static async Task<JsonNode> Seerr(string path)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, Cfg.SeerrUrl.TrimEnd('/') + "/api/v1/" + path);
        req.Headers.Add("X-Api-Key", Cfg.SeerrApiKey);
        using var res = await Http.SendAsync(req);
        res.EnsureSuccessStatusCode();
        return JsonNode.Parse(await res.Content.ReadAsStringAsync());
    }

    private static object Card(JsonNode m, string type, string jellyfinId = null) => new
    {
        type,
        id = (int)m["id"],
        title = (string)(m["title"] ?? m["name"]),
        poster = (string)m["posterPath"],
        jellyfinId,
        url = $"{Cfg.SeerrPublicUrl.TrimEnd('/')}/{type}/{(int)m["id"]}"
    };

    // The signed-in Jellyfin user's own Seerr id, or null.
    private async Task<int?> SeerrUser()
    {
        var me = User.FindFirst("Jellyfin-UserId")?.Value?.Replace("-", "");
        if (string.IsNullOrEmpty(me) || Cfg.SeerrUrl == "") return null;
        var users = (await Seerr("user?take=1000"))["results"].AsArray();
        var u = users.FirstOrDefault(x => string.Equals(
            ((string)x["jellyfinUserId"])?.Replace("-", ""), me, StringComparison.OrdinalIgnoreCase));
        return u is null ? null : (int)u["id"];
    }

    [Authorize, HttpGet("search")]
    public async Task<ActionResult> Search(string q)
    {
        if (Cfg.SeerrUrl == "" || string.IsNullOrWhiteSpace(q)) return Ok(Array.Empty<object>());
        var results = (await Seerr("search?query=" + Uri.EscapeDataString(q)))["results"].AsArray();
        return Ok(results.Where(m => (string)m["mediaType"] is "movie" or "tv")
            .Select(m => Card(m, (string)m["mediaType"], (string)m["mediaInfo"]?["jellyfinMediaId"])));
    }

    [Authorize, HttpGet("options/{type}/{id:int}")]
    public async Task<ActionResult> Options(string type, int id)
    {
        var user = await SeerrUser();
        if (user is null || (type != "movie" && type != "tv")) return BadRequest("No matching Seerr user.");
        var quota = (await Seerr($"user/{user}/quota"))[type];
        var seasons = type == "tv"
            ? (await Seerr($"tv/{id}"))["seasons"].AsArray().Select(s => (int)s["seasonNumber"]).Where(n => n > 0).ToArray()
            : Array.Empty<int>();
        return Ok(new { limit = (int?)quota["limit"], remaining = (int?)quota["remaining"], seasons });
    }

    public record Ask(string Type, int Id, int[] Seasons);

    [Authorize, HttpPost("request")]
    public async Task<ActionResult> Create([FromBody] Ask ask)
    {
        var user = await SeerrUser();
        if (user is null) return BadRequest("No matching Seerr user.");
        var body = new JsonObject { ["mediaType"] = ask.Type, ["mediaId"] = ask.Id };
        if (ask.Type == "tv")
        {
            if (ask.Seasons is not { Length: > 0 }) return BadRequest("Pick at least one season.");
            body["seasons"] = new JsonArray(ask.Seasons.Select(n => (JsonNode)n).ToArray());
        }
        using var req = new HttpRequestMessage(HttpMethod.Post, Cfg.SeerrUrl.TrimEnd('/') + "/api/v1/request");
        req.Headers.Add("X-Api-Key", Cfg.SeerrApiKey);
        // Act as this user so their permissions, approval rules and quota apply.
        req.Headers.Add("X-API-User", user.ToString());
        req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        using var res = await Http.SendAsync(req);
        if (res.StatusCode == System.Net.HttpStatusCode.Created) return Ok(new { message = "Requested." });
        var text = await res.Content.ReadAsStringAsync();
        string why = null;
        try { why = (string)JsonNode.Parse(text)?["message"]; } catch (System.Text.Json.JsonException) { }
        return BadRequest(why ?? "Seerr did not create the request.");
    }

    [Authorize, HttpGet("requests")]
    public async Task<ActionResult> Requests()
    {
        var me = User.FindFirst("Jellyfin-UserId")?.Value?.Replace("-", "");
        if (string.IsNullOrEmpty(me) || Cfg.SeerrUrl == "") return Ok(Array.Empty<object>());

        var users = (await Seerr("user?take=1000"))["results"].AsArray();
        var user = users.FirstOrDefault(u => string.Equals(
            ((string)u["jellyfinUserId"])?.Replace("-", ""), me, StringComparison.OrdinalIgnoreCase));
        // Never fall back to everyone's requests.
        if (user is null) return Ok(Array.Empty<object>());

        var list = (await Seerr($"request?take=20&sort=added&requestedBy={(int)user["id"]}"))["results"].AsArray();
        var cards = list.Select(async r =>
        {
            var media = r["media"];
            var type = (string)media["mediaType"];
            var detail = await Seerr($"{type}/{(int)media["tmdbId"]}");
            return Card(detail, type, (string)media["jellyfinMediaId"]);
        });
        return Ok(await Task.WhenAll(cards));
    }

    // Movies recommended from the given TMDB ids (newest first) that are not downloaded or requested.
    [Authorize, HttpGet("recommended")]
    public async Task<ActionResult> Recommended(string ids)
    {
        if (Cfg.SeerrUrl == "") return Ok(Array.Empty<object>());
        var seeds = (ids ?? "").Split(',').Select(x => int.TryParse(x, out var n) ? n : 0)
            .Where(n => n > 0).Distinct().Take(10).ToArray();
        var lists = await Task.WhenAll(seeds.Select(async id =>
        {
            try { return (await Seerr($"movie/{id}/recommendations"))["results"].AsArray(); }
            catch (HttpRequestException) { return new JsonArray(); }
        }));
        var found = new Dictionary<int, (JsonNode Movie, double Score)>();
        for (var s = 0; s < lists.Length; s++)
            for (var r = 0; r < lists[s].Count; r++)
            {
                var m = lists[s][r];
                var id = (int)m["id"];
                var status = (int?)m["mediaInfo"]?["status"] ?? 1;
                if (seeds.Contains(id) || status is >= 2 and <= 6) continue;
                var score = (1 / (1 + s * 0.2)) * (1 - r / 25.0);
                found[id] = found.TryGetValue(id, out var old) ? (m, old.Score + score) : (m, score);
            }
        return Ok(found.Values.OrderByDescending(x => x.Score).Take(24).Select(x => Card(x.Movie, "movie")));
    }

    [Authorize, HttpGet("discover/{kind}")]
    public async Task<ActionResult> Discover(string kind)
    {
        if ((kind != "movies" && kind != "tv") || Cfg.SeerrUrl == "") return Ok(Array.Empty<object>());
        var results = (await Seerr("discover/" + kind))["results"].AsArray();
        return Ok(results.Where(m => m["mediaInfo"] is null)
            .Select(m => Card(m, kind == "tv" ? "tv" : "movie")));
    }
}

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
                var html = Encoding.UTF8.GetString(bytes)
                    .Replace("</body>", "<script defer src=\"../JellyHome/home.js\"></script></body>");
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
    public ActionResult Script() =>
        File(typeof(Plugin).Assembly.GetManifestResourceStream("home.js"), "application/javascript");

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
        title = (string)(m["title"] ?? m["name"]),
        poster = (string)m["posterPath"],
        jellyfinId,
        url = $"{Cfg.SeerrPublicUrl.TrimEnd('/')}/{type}/{(int)m["id"]}"
    };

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

    [Authorize, HttpGet("discover/{kind}")]
    public async Task<ActionResult> Discover(string kind)
    {
        if ((kind != "movies" && kind != "tv") || Cfg.SeerrUrl == "") return Ok(Array.Empty<object>());
        var results = (await Seerr("discover/" + kind))["results"].AsArray();
        return Ok(results.Where(m => m["mediaInfo"] is null)
            .Select(m => Card(m, kind == "tv" ? "tv" : "movie")));
    }
}

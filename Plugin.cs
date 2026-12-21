using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace JellyHome;

public class Config : BasePluginConfiguration
{
    public string SeerrUrl { get; set; } = "";
    public string SeerrPublicUrl { get; set; } = "";
    public string SeerrApiKey { get; set; } = "";
}

public class Plugin : BasePlugin<Config>, IHasWebPages
{
    public Plugin(IApplicationPaths paths, IXmlSerializer xml) : base(paths, xml) => Instance = this;
    public static Plugin Instance { get; private set; }
    public override string Name => "JellyHome";
    public override Guid Id => Guid.Parse("7b0f3c2a-5d41-4e8b-9a6f-2c1d8e4b7a90");
    public IEnumerable<PluginPageInfo> GetPages() =>
        new[] { new PluginPageInfo { Name = "JellyHome", EmbeddedResourcePath = "config.html" } };
}

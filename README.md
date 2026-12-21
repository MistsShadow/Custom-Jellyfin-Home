# JellyHome (Jellyfin 12.4)

Build (any machine with Docker, run in this folder):

    docker run --rm -v "$PWD":/src -w /src mcr.microsoft.com/dotnet/sdk:10.0 dotnet publish -c Release -o out

Install:
1. Make a folder `JellyHome_1.0.0.0` in Jellyfin's `plugins` directory.
2. Copy `out/JellyHome.dll` into it and make it readable by the jellyfin user.
3. Restart Jellyfin, then hard-refresh the browser.
4. Dashboard > Plugins > JellyHome: enter the Seerr URLs and API key.

Notes: "My list" is your Jellyfin favourites. "Classic home" lasts until you reload.
To remove, delete the plugin folder and restart.

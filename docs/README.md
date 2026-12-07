# Arclight documentation

Arclight is one self-hosted app that finds, requests, downloads, imports and subtitles your TV
shows and movies. It does the jobs of Sonarr, Radarr, Prowlarr, Bazarr and Seerr/Overseerr, and
downloads with its own built-in BitTorrent engine, so no separate download client is needed. It tells Jellyfin, Emby or Plex when new
files arrive. It is **not** a media server.

These docs are written for people who run their own home server and are comfortable copying a
Docker Compose file, but are not developers. Every page is task-oriented: what the thing is, how
to set it up, what can go wrong.

## Start here

1. Check the [requirements](getting-started/requirements.md).
2. Pick the install guide for your device (list below) and follow it from top to bottom.
3. Walk through the [first-run wizard](getting-started/first-run-wizard.md).
4. Read [folders and hard links](getting-started/folders-and-hardlinks.md) before you move any
   media. It is the single most common source of problems.
5. Add a series or movie ([Library](using/library.md)) and watch it in
   [Activity](using/activity.md).
6. If something looks wrong, open [Troubleshooting](TROUBLESHOOTING.md) or the [FAQ](FAQ.md).

## Getting started

| Page | What it covers |
|---|---|
| [Requirements](getting-started/requirements.md) | Hardware, ports, what you need before you begin |
| [Docker Compose on Linux](getting-started/install-docker.md) | The reference install: VPN or no VPN, built-in engine by default (qBittorrent optional), Proton key, `.env` |
| [Synology (Container Manager)](getting-started/install-synology.md) | DSM install |
| [UGREEN NAS (UGOS Docker)](getting-started/install-ugreen-nas.md) | UGOS install |
| [Unraid](getting-started/install-unraid.md) | Template or compose |
| [TrueNAS SCALE](getting-started/install-truenas-scale.md) | Custom app / compose |
| [QNAP (Container Station)](getting-started/install-qnap.md) | QNAP install |
| [Windows](getting-started/install-windows.md) | Docker Desktop, or native |
| [macOS](getting-started/install-macos.md) | Docker Desktop |
| [Raspberry Pi and ARM64](getting-started/install-raspberry-pi.md) | ARM notes |
| [Portainer](getting-started/install-portainer.md) | Deploy as a stack |
| [Platform chooser](getting-started/install-other-platforms.md) | Not sure which guide? Start here |
| [First-run wizard](getting-started/first-run-wizard.md) | Admin account, TMDB key, folders, indexers, client, VPN |
| [Folders and hard links](getting-started/folders-and-hardlinks.md) | The one-share layout and why it matters |
| [Exposing it outside your home](getting-started/exposing-outside-home.md) | Reverse proxy, Cloudflare Tunnel, Tailscale |
| [Hosting under a sub-path](getting-started/sub-path-hosting.md) | `ARCLIGHT_BASE_PATH`, e.g. `https://example.com/arclight/` with Nginx, Caddy, Traefik |
| [Updating](getting-started/updating.md) | Self-update vs notify-only, channels, rollback |
| [Backup and restore](getting-started/backup-restore.md) | What is backed up and how to restore |
| [Moving from Sonarr, Radarr, Prowlarr, Bazarr, Overseerr](getting-started/migrating.md) | The importer |

## Using Arclight

These pages follow the app's navigation.

| Area | Page |
|---|---|
| Universal search and the command palette (/ and Ctrl+K) | [search-and-commands.md](using/search-and-commands.md) |
| Library (TV, Movies, Collections, Add New, Retention, Hygiene) | [library.md](using/library.md) |
| Import lists (TMDB, Trakt, IMDb, Letterboxd, MDBList, anime lists, Simkl, Jellyfin/Emby favourites, custom URLs) | [import-lists.md](using/import-lists.md) |
| Library health scan (Hygiene > Health) | [health-scan.md](using/health-scan.md) |
| Compaction: smaller copies of files you already have, at the same quality | [compaction.md](using/compaction.md) |
| Tags and tag rules (Settings > Tags) | [tags.md](using/tags.md) |
| Discover, Requests (including subtitle and language requests), Issues, Watchlist, Discord bot | [discover-and-requests.md](using/discover-and-requests.md) |
| Calendar | [calendar.md](using/calendar.md) |
| Activity (Queue, History, Blocklist, Pending, Manual import) | [activity.md](using/activity.md) |
| Wanted (Missing, Cutoff unmet, released and upcoming filter) | [wanted.md](using/wanted.md) |
| Books: ebooks, comics, manga and graphic novels (metadata sources, format profiles, naming, library apps, requests) | [books.md](using/books.md) |
| Interactive search and "why this release" | [interactive-search.md](using/interactive-search.md) |
| Subtitles | [subtitles.md](using/subtitles.md) |
| Media management, naming and unreleased items | [media-management.md](using/media-management.md) |
| Hardware transcoding (Quick Sync, VA-API, NVENC) for transcode rules | [hardware-transcoding.md](using/hardware-transcoding.md) |
| Music album-type profiles, edition choice, wanted tracks and artist bios | [music-library.md](using/music-library.md) |
| Music cue sheets, tagging, cover art, ReplayGain and music quality presets | [music-cue-and-tagging.md](using/music-cue-and-tagging.md) |
| Music from Soulseek through your own slskd | [music-soulseek.md](using/music-soulseek.md) |
| Music playlists from Spotify, Deezer, ListenBrainz and Last.fm; similar artists | [music-playlists.md](using/music-playlists.md) |
| Quality profiles, custom formats, TRaSH sync | [quality-profiles.md](using/quality-profiles.md) |
| Indexers, proxies, challenge solver, cross-seed | [indexers.md](using/indexers.md) |
| Download clients and the built-in torrent engine | [download-clients.md](using/download-clients.md) |
| VPN and kill switch | [vpn.md](using/vpn.md) |
| Notifications | [notifications.md](using/notifications.md) |
| Mobile app (pairing, phone notifications) | [mobile-app.md](using/mobile-app.md) |
| Media servers (Jellyfin, Emby, Plex) and the Arclight for Jellyfin plugin | [media-servers.md](using/media-servers.md) |
| Player: listen to your music and audiobooks in the browser (setup, access, controls) | [player.md](using/player.md) |
| Podcasts (subscriptions, episodes, OPML, suggestions) | [podcasts.md](using/podcasts.md) |
| Users and security | [users-and-security.md](using/users-and-security.md) |
| Single sign-on (OpenID Connect, forward-auth), two-factor, passkeys, API keys | [single-sign-on.md](using/single-sign-on.md) |
| System (health, tasks, logs, metrics, config as code) | [system.md](using/system.md) |

## When something goes wrong

- [Troubleshooting](TROUBLESHOOTING.md): organised by symptom, plus one section for every
  health check the app can raise.
- [FAQ](FAQ.md): short answers to the questions people ask most.
- [Glossary](GLOSSARY.md): what "indexer", "hardlink", "cutoff" and "kill switch" mean.
- [Known limitations](qa/99-known-limitations.md).

## Reference and advanced

| Page | For |
|---|---|
| [Operations](OPERATIONS.md) | Config as code, environment overrides, metrics, audit log |
| [Cloudflare challenges](CLOUDFLARE.md) | Indexers behind Cloudflare, FlareSolverr, built-in solver |
| [Remote engine](REMOTE-ENGINE.md) | Running the torrent engine on a different machine |
| [API](API.md) | REST API and the Sonarr/Radarr-compatible API |
| [Themes](THEMES.md) | Choosing a theme, theme pack sync, making and publishing your own |
| [Translating](TRANSLATING.md) | Adding a language |
| [Releasing](RELEASING.md), [Architecture](ARCHITECTURE.md), [Developing](DEVELOPING.md), [Roadmap](ROADMAP.md) | Contributors |
| [Changelog](../CHANGELOG.md) | What changed in each release |
| [QA checklists](qa/README.md) | Manual test procedures |
| [Website](../site/README.md) | How these docs are published at https://arclight.moviemethat.com |

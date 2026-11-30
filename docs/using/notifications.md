# Notifications

Arclight can tell you, or other apps, when something happens: a release was grabbed, a file was imported, a health check failed, a download stalled, someone made a request. This page covers Settings > Notifications (services such as Discord, Slack, Telegram, ntfy, email, Home Assistant, MQTT and many more; notifications that decide which events go where; and the template library), the events you can pick, routing and filters, message and email templates, quiet hours, how delivery is retried and logged, personal destinations for your users, and browser push notifications. Everyone benefits from at least one connection; the health events in particular tell you early when a download client, VPN or disk has a problem.

Three Notification connection types (Jellyfin, Emby and Plex) do a different job: they ask your media server to rescan after an import. Those are covered in [Media servers](media-servers.md).

## Where things live

| What | Where |
|---|---|
| Decide which events go to which services | Settings > Notifications, **Notifications** tab |
| Add, edit, test and delete services (Discord, email, ntfy...) | Settings > Notifications, **Services** tab |
| Change the wording, images and email design per event | Settings > Notifications, **Templates** tab |
| Quiet hours, daily summary and the switch for personal destinations | Settings > Notifications, "Quiet hours and daily summary" |
| Personal destinations (a user's own Telegram, ntfy, Discord and so on) | The user's profile page, or Account in the request portal |
| Browser (web push) notifications, per user | Your profile page, "Show notifications in this browser" |
| Phone notifications (the Arclight mobile app) | Your profile page in the app, "Notifications on this device"; pairing under "Mobile app". See [Mobile app](mobile-app.md) |
| Daily admin digest of pending requests and open issues | Settings > Requests, "Daily digest" |

## How it fits together

Settings > Notifications has three tabs that work together:

- **Services** are where messages can go: a Discord webhook, an email account, an ntfy topic, a Home Assistant instance. A service only holds the connection details (address, token, and for email a fallback recipient list) and its delivery options (attempts and rate limit). It does not decide what it hears about.
- **Notifications** decide what is sent where. A notification picks events (for example "a movie was imported" and "a health check failed"), one or more services to send them through, and optional filters, tags and quiet hours. One notification can send to several services, and one service can be used by several notifications.
- **Templates** decide what the messages look like. There is one template per event (with separate designs for chat messages and for emails), shared by every notification. You only need to touch them if you want different wording, a different image or a different email layout.

If two notifications would send the same event to the same service, the service gets it once: the notification created first wins (its quiet hours and template overrides apply).

## Adding a service

1. Open the **Services** tab and press **Add service**.
2. Choose a type (table below, with a section per service further down).
3. Give it a name and fill in the type's fields.
4. Press **Test**. Arclight sends a test message and reports success or the reason it failed (for example `network` or `unauthorized`).
5. Save.

Services can be switched off without deleting them. Editing a saved service and pressing Test tests the values on screen, including unsaved edits. Secrets (tokens, passwords, webhook URLs) are never shown again after saving; leave the masked value in place to keep the stored one. Deleting a service removes it from every notification that used it.

## Creating a notification

1. Open the **Notifications** tab and press **Add notification**.
2. Give it a name and tick the events you want. Events are grouped (Movies, TV, Music, Audiobooks, Requests & issues, Downloads, System, Podcasts), and media events can be picked per kind: "a movie was imported" and "an album was imported" are separate boxes, so a music channel can hear about albums only.
3. Pick the services it sends through.
4. Optionally set filters, tags, quiet hours and per-event template overrides (see below).
5. Press **Test** to send a test message through each of its services, then save.

Each notification has its own delivery log listing what it sent through which service.

"Everything to a Discord channel, only health problems to my phone" is two notifications: one with every event sending to Discord, and one with the health events sending to your phone's ntfy service.

### Recipients

When a notification sends through an email service (Email or Resend), a **Recipients** section appears under the services. Pick users (only users with an email address are listed) and type or paste any other addresses (press Enter or a comma after each one). So "new requests to the admins, imports to the whole family" is two notifications using the same email service, each with its own recipients.

- Everyone gets the email as a blind copy (Bcc), so recipients never see each other's addresses. The visible To is the service's From address.
- Large lists are sent in batches of 50 recipients per email.
- If you pick nobody, the email service sends to its own To, CC and BCC lists, as before. If the service has no To list either, the delivery fails with "No recipients" in the delivery log, and the form warns you before you save.
- Each address gets an event once per email service, even if several notifications include it: the notification created first wins and the others only send to the addresses it did not cover.
- Recipients only apply to email services. Chat and push services in the same notification are not affected.
- Pressing **Test** sends to the notification's recipients.
- If a picked user is deleted or loses their email address, they are skipped.

### Upgrading from connections

Before this layout each connection chose its own events. When you upgrade, Arclight keeps every connection as a service and creates one notification per connection with the same events, filters, tags, quiet hours and message templates, so everything keeps arriving exactly as before. This happens once. You can then merge or rename the notifications as you like.

Apps and scripts that still create connections with event switches through the API keep working: Arclight makes (or updates) a matching notification for them.

## Connection types

| Type | Delivers to | What you need |
|---|---|---|
| [Discord](#discord) | A channel, as rich embeds with poster, quality, size, links | A channel webhook URL |
| [Slack](#slack) | A Slack channel | An Incoming Webhook URL |
| [Microsoft Teams](#microsoft-teams) | A Teams channel through a Workflows webhook | The Workflows webhook URL |
| [Telegram](#telegram) | A chat, group or channel through a bot | Bot token and chat ID |
| [Matrix](#matrix) | A Matrix room | Homeserver, access token, room |
| [Mattermost](#mattermost) | A Mattermost channel | An incoming webhook URL |
| [Rocket.Chat](#rocketchat) | A Rocket.Chat channel | An incoming webhook URL |
| [Google Chat](#google-chat) | A Google Chat space | A space webhook URL |
| [Signal](#signal) | Signal numbers or groups, through your own signal-cli-rest-api | Server URL, sender number, recipients |
| [ntfy](#ntfy) | Phones and desktops through ntfy | Server and topic |
| [Gotify](#gotify) | Your Gotify server | Server URL and app token |
| [Pushover](#pushover) | The Pushover app | API token and user key |
| [Pushbullet](#pushbullet) | Your devices, a channel or another user | Access token |
| [Prowl](#prowl) | iPhone through Prowl | API key |
| [Bark](#bark) | iPhone through Bark | Device key |
| [Join](#join) | Android devices through Join | API key |
| [SimplePush](#simplepush) | The SimplePush app | Key |
| [Home Assistant](#home-assistant) | A notify service and/or an event on the HA event bus | Base URL and a long-lived token |
| [MQTT](#mqtt) | A topic on an MQTT broker | Broker host (and credentials if needed) |
| [Twilio](#twilio) | SMS or WhatsApp | Account SID, auth token, sender, recipients |
| [Apprise](#apprise) | Anything Apprise supports, through an Apprise API server | Server URL and a config key or Apprise URLs |
| [Notifiarr](#notifiarr) | A Discord channel through Notifiarr | API key and channel ID |
| [LunaSea](#lunasea) | The LunaSea app | The custom notification URL |
| [Email](#email) | One or more addresses over SMTP | An SMTP server |
| [Resend](#resend) | One or more addresses through Resend, with your own Resend templates if you like | A Resend API key and a verified domain |
| [Webhook](#webhook) | Any URL, as a JSON event or your own body | A URL |
| [Custom Script](#custom-script) | A program on the Arclight machine | The script path |
| Jellyfin, Emby, Plex | Rescans a media server library | See [Media servers](media-servers.md) |

Which events each type can receive: nearly every messaging type handles every event except file renames. Webhook, Custom Script and MQTT handle all events, and so does Home Assistant when its mode is Event or Both (in Notify mode it skips renames). Jellyfin and Plex handle only library changes (imports, upgrades, renames, deletions, subtitles, transcodes); Emby handles those too, and with "Notify" on it also handles grabs, imports, upgrades, health issues, application updates and manual-interaction events.

Defaults are shown in brackets in the sections below. Fields marked "required" must be filled in; everything else is optional.

### Discord

A channel receives each event as an embed with poster, quality, size and links.

- **Webhook URL** (required): Channel settings > Integrations > Webhooks in Discord.
- **Username**, **Avatar URL**, **Author** (default: the instance name).
- Fields shown on grab, import/upgrade and manual-interaction embeds: overview, rating, genres, quality, codecs, group, size, languages, subtitles, links, release, poster, fanart, indexer, custom formats, custom format score. Untick the ones you do not want.

### Slack

- **Webhook URL** (required): create a Slack app, turn on Incoming Webhooks and add a webhook for a channel.
- **Channel**, **Username**, **Icon URL**, **Icon emoji**: overrides that only older "legacy" webhooks honour. A modern app webhook always posts to the channel it was created for under the app's own name.

### Microsoft Teams

- **Webhook URL** (required): in Teams, open the channel, add a Workflow from the "Post to a channel when a webhook request is received" template, and copy the URL it gives you.

Teams has retired the old connector webhooks, so this type uses the Workflows (Power Automate) kind. If the workflow is switched off or its owner leaves, the URL stops working and the test fails.

### Telegram

- **Bot token** (required): from @BotFather.
- **Chat ID** (required): negative for groups. A bot such as @userinfobot can tell you yours.
- **Topic ID**: forum groups only.
- **Send silently** (off): deliver without a sound.
- **Include link** (on).

### Matrix

- **Homeserver URL** (`https://matrix.org`): your server's base address.
- **Access token** (required): of the account that posts. A dedicated bot account is best, and it must already be in the room.
- **Room** (required): the room ID (`!abc:example.com`, under Room settings > Advanced) or an alias (`#room:example.com`).
- **Message type** (`m.notice`): a notice is marked as coming from a bot, so clients may not ping for it. `m.text` sends an ordinary message.

### Mattermost

- **Webhook URL** (required): Integrations > Incoming Webhooks > Add.
- **Channel**, **Username**, **Icon URL**: overrides. The server must allow integrations to override usernames and profile pictures for the last two to take effect.

### Rocket.Chat

- **Webhook URL** (required): Administration > Workspace > Integrations > New > Incoming. The URL includes its token.
- **Channel** (`#channel` or `@user`; blank uses the integration's default), **Alias**, **Avatar URL**, **Emoji**.
- **Large poster** (off): show the poster as a large image instead of a thumbnail.

### Google Chat

- **Webhook URL** (required): in the space, Apps & integrations > Webhooks. The URL carries a key and token in its query string, so treat it like a password.
- **Thread key**: post every message into one thread. Blank starts a new thread per message.

### Signal

Signal has no official bot API, so this type talks to a [signal-cli-rest-api](https://github.com/bbernhard/signal-cli-rest-api) server that you run yourself, for example as another container next to Arclight.

- **Server URL** (required): for example `http://signal-api:8080`.
- **Sender number** (required): the number registered or linked in that server, in international format (`+15550100`).
- **Recipients** (required): phone numbers, group IDs (`group.…`, listed by the server's groups endpoint) or account UUIDs.
- **Username** and **Password**: basic auth, only if a proxy in front of the server asks for it. Set both or neither.
- **Attach poster** (on).

### ntfy

- **Server URL** (`https://ntfy.sh`): use your own server, for example `https://ntfy.example.com`, for privacy.
- **Topics** (required).
- **Priority** 1 to 5 (3), **Tags**, **Click URL**.
- **Access token** (preferred) or **Username** and **Password**, for protected topics.

### Gotify

- **Server URL** and **App token** (from the Gotify Apps page).
- **Priority** 0 to 10 (5), **Markdown** (on).

### Pushover

- **API token** and **User key** (30 characters each).
- **Devices** (empty means all), **Priority** -2 to 2 (0), **Retry** (60 s) and **Expire** (3600 s) for emergency priority, **Sound**.

### Pushbullet

- **Access token** (required): Pushbullet Settings > Account.
- Optionally one target: a **Device** (its iden), a **Channel tag** (a channel you own) or an **Email** (another Pushbullet user). With none set, the push goes to all your devices. Setting more than one is rejected.

### Prowl

- **API key** (required): from the Prowl website. Separate several keys with commas to reach several accounts.
- **Priority** -2 to 2 (0).
- **Provider key**: only if Prowl issued you one for higher limits.

### Bark

- **Server URL** (`https://api.day.app`): change it only if you run your own bark-server.
- **Device key** (required): shown in the Bark app.
- **Group** (`Arclight`), **Sound**, **Icon URL** (defaults to the poster).
- **Level**: active (default), time sensitive (can break through Focus), passive (silent) or critical (ignores mute).

### Join

- **API key** (required): in the Join web app under Join API.
- **Device IDs** or **Device names**: which devices to notify. Leave both empty for all; names are used only when no IDs are set.
- **Priority** -2 to 2 (0).

### SimplePush

- **Key** (required): shown in the SimplePush app.
- **Event**: a name, so the app can give Arclight its own ringtone and vibration.

Messages are sent without end-to-end encryption; that mode is not supported.

### Home Assistant

- **Base URL** (required): for example `http://homeassistant.local:8123`.
- **Access token** (required): a long-lived token from your Home Assistant profile (Security).
- **Mode** (Notify): Notify calls a notify service, Event fires an event on the event bus for your automations, Both does each.
- **Notify service** (`notify`): the part after `notify.`, for example `mobile_app_pixel`. Plain `notify` uses the default service.
- **Event type** (`arclight_event`): the event name used in Event mode. The event data carries the title, body, severity, link and the full Arclight event, so an automation can pick fields out of it.

In Notify mode the Companion apps get the poster and up to three action buttons (Approve, Decline, View) on request events.

### MQTT

Publishes each event as JSON to a broker, ready for Home Assistant, Node-RED and similar tools.

- **Host** (required) and **Port** (1883 plain, 8883 TLS), **Use TLS** (off). **Allow invalid certificates** (off) accepts self-signed certificates.
- **Username** and **Password**, if the broker needs them.
- **Client ID**: must be unique per connection on the broker. A random one is filled in for you.
- **Topic** (`arclight/{{eventType}}`): a [template](#message-templates), so the default gives one topic per event type. Wildcard characters are replaced and empty levels dropped.
- **QoS** 0 or 1 (1: wait for the broker to confirm), **Retain** (off), **Timeout** (10000 ms).

The payload contains `eventType`, `title`, `body`, `subject`, `severity`, `link`, `posterUrl` and the raw `event`.

### Twilio

- **Account SID** (starts with `AC`) and **Auth token**: from the Twilio console.
- **From** (required): a sending number in international form (`+15550100`) or a Messaging Service SID (starts with `MG`).
- **To** (required): one or more recipient numbers in international form.
- **Channel** (SMS): SMS, or WhatsApp through Twilio (the sender must be WhatsApp-enabled).
- **Include link** (on), **Attach poster** (off; MMS or WhatsApp only, and MMS needs US or Canadian numbers).

Twilio charges per message, so keep this connection to a few important events, or use a rate limit (see [Reliability](#reliability-retries-rate-limits-and-the-delivery-log)).

### Apprise

[Apprise](https://github.com/caronc/apprise-api) is a gateway that can reach dozens of services. Arclight talks to an Apprise API server you run.

- **Server URL** (required): for example `http://apprise:8000`.
- Exactly one of:
  - **Config key**: a configuration saved on the Apprise server (stateful). **Tags** then limits which of its services are used; empty means all.
  - **Apprise URLs**: the service URLs themselves, for example `tgram://bottoken/ChatID` (stateless).
- **Format** (Markdown): text, Markdown or HTML, for services that care.
- **Attach poster** (off): the server downloads the image from its URL.
- **Username** and **Password**: basic auth if the server sits behind a proxy.

### Notifiarr

Notifiarr relays an embed from its own bot to a Discord channel (passthrough).

- **API key** (required): Notifiarr profile > API keys, with the passthrough integration enabled.
- **Channel ID** (required): the Discord channel number (turn on Developer Mode in Discord, right-click the channel, Copy Channel ID).
- **Colour**: a six-digit hex colour. Blank colours the embed by severity.

### LunaSea

- **Custom notification URL** (required): copied from LunaSea under Settings > Notifications. It ends in `/v1/custom/user/<id>` or `/v1/custom/device/<id>`.

### Email

- **Host**, **Port** (587), **Security**: None, STARTTLS or TLS (STARTTLS).
- **Username** and **Password** (blank means no authentication).
- **From**, and optional **To**, **CC**, **BCC**. These lists are only used by notifications that have no [recipients](#recipients) of their own; leave them empty if every notification picks its recipients.
- **Subject prefix** (`[Arclight]`).
- **Format** (html): **html** sends Arclight's designed email, with a plain-text copy for mail apps that do not show HTML. **text** sends plain text only.

The HTML email has a header in the event's colour (blue for news, green for imports, purple for upgrades, amber for warnings, red for errors), the poster or fanart, the headline and text, a table of details (quality, size, indexer and so on), and buttons: **Open in Arclight** when Settings > General has an application URL, plus **Approve** and **Decline** on request emails. Your [message templates](#message-templates) still apply: a custom title or body shows up in the email.

Any SMTP service works. To use Resend over SMTP: host `smtp.resend.com`, port 465 with Security **TLS** (or 587 with **STARTTLS**), username `resend`, and a Resend API key as the password. The From address must be on a domain you verified in Resend. To design your own emails in Resend, use the [Resend](#resend) connection instead.

### Resend

Sends email through [Resend](https://resend.com)'s API. Each event goes out with a template you designed and published in Resend, or, for events without one, as Arclight's built-in HTML email (the same design as the [Email](#email) connection).

- **API key** (required): a Resend API key with sending access.
- **From** (required): an address on a domain you verified in Resend.
- Optional **To** (at most 50), **CC**, **BCC**, used only by notifications without [recipients](#recipients) of their own, and **Reply to**.
- **Subject prefix** (`[Arclight]`).
- **Templates**: the Resend template ID or alias for each event. The key is an event type (`grab`, `import`, `upgrade`, `healthIssue`, `requestAvailable`, ... as listed under [Events](#events-notify-on)) or `default` for every event without its own. Leave it empty to send only Arclight's built-in email.
- **Use the template's subject** (off): when on, the subject line comes from the Resend template instead of Arclight's "[Arclight] Movie Imported: Title (Year)". The template then needs a default subject.

To set it up:

1. In Resend, add and verify your domain. Resend shows a few DNS records (SPF, DKIM and optionally DMARC) to add where your domain's DNS is hosted.
2. Create an API key with **Sending access**.
3. Optional: build templates in Resend's template editor and **publish** them. Only published templates can be used. Give each one an alias, such as `arclight-import`, so you can change the template without changing Arclight.
4. Add a **Resend** connection in Arclight, choose its events, and press **Test**. The test is sent with the `default` template if you set one.

#### Template variables

Arclight sends every variable below with every templated email, blank when an event has no value for it. In the Resend editor, type `{{` to insert one; in HTML they are written in triple braces, for example `{{{MEDIA_TITLE}}}`. Long values are cut at 2,000 characters (Resend's limit).

| Variable | What it holds |
|---|---|
| `INSTANCE_NAME` | Name of this Arclight instance |
| `APPLICATION_URL` | Public URL of this Arclight |
| `EVENT_TYPE` | Event type, e.g. `grab` or `requestApproved` |
| `TIMESTAMP` | When it happened (ISO-8601) |
| `SUBJECT` | What happened, e.g. "Episode Grabbed" |
| `TITLE` | Headline (title, year, episode); your message template's title if you set one |
| `BODY` | Message text; your message template's body if you set one |
| `SEVERITY` | `info`, `success`, `upgrade`, `warning` or `error` |
| `LINK` | Link to the item |
| `POSTER_URL`, `FANART_URL` | Poster and fanart image URLs |
| `MEDIA_TITLE`, `MEDIA_YEAR`, `MEDIA_TYPE` | Series, movie, artist or author name; release year; `series`, `movie`, `music` or `audiobook` |
| `OVERVIEW` | Plot overview |
| `EPISODE`, `EPISODE_TITLE` | Episode label (S01E02-E03) and episode title(s) |
| `ALBUM`, `BOOK` | Album title (music), book title (audiobooks) |
| `QUALITY`, `SIZE` | Quality (WEBDL-1080p) and size (1.4 GB) |
| `RELEASE_TITLE`, `RELEASE_GROUP`, `INDEXER`, `DOWNLOAD_CLIENT` | Release details |
| `REQUESTED_BY`, `REASON` | Who requested it; the decline reason |
| `ISSUE_TYPE`, `ISSUE_MESSAGE` | Issue type and the report or new comment |
| `HEALTH_MESSAGE` | Health check message |
| `NEW_VERSION` | New version (application update) |
| `MESSAGE` | Free-form message the event carries |
| `FIELDS_TEXT` | Every detail line as "Name: value" |
| `ACTION_LABEL`, `ACTION_URL` | The first action button, e.g. **Approve** on a new request |

Resend refuses a send when the template uses a variable that has no value and no fallback, so give optional variables (such as `POSTER_URL` or `REASON`) a fallback value in Resend, or design around blanks.

Request emails to your users ("your request is available") and the [weekly newsletter](#weekly-newsletter) can also go through a Resend connection. Those always use Arclight's built-in design.

### Webhook

Sends each event to any URL you choose.

- **URL** (required), **Method**: POST, PUT or PATCH (POST).
- **Username** and **Password** for basic auth, and extra **Headers** (for example an API key).
- **Body template** and **Content type** (`application/json`): leave the body blank to send the whole event as JSON (with an `eventType` field and, for request events, an `actions` list of links). Fill it in to send exactly the body the receiving service expects. See [Message templates](#message-templates) for an example.

### Custom Script

- **Path** (absolute), **Arguments** (split on spaces), **Timeout** (60000 ms, 1000 to 3600000).
- The event is passed as `ARCLIGHT_*` environment variables, starting with `ARCLIGHT_EVENT_TYPE`; lists are joined with `|`.

A script runs with Arclight's own permissions. In Docker the script must exist inside the container. A script that hangs is killed after the timeout.

The script gets a reduced environment: the standard variables a program needs (`PATH`, `HOME`, `USER`, `LANG`, `LC_*`, `TZ`, `TEMP`/`TMP`/`TMPDIR`, `PUID`/`PGID`, and on Windows `SystemRoot`, `ComSpec`, `PATHEXT`, `USERPROFILE`, `APPDATA` and the other system folders) plus the event's `ARCLIGHT_*` variables. Other variables of the Arclight server, which can hold passwords or keys, are not passed on. If a script needs one of them, list its name in the server variable `ARCLIGHT_SCRIPT_ENV` (names separated by commas or spaces; `*` passes the whole environment, as before 0.24).

## Events

The table lists every event with the name of its old switch. In a notification you pick them from the grouped list. Events about media can be picked per kind: grab, import, upgrade and file deleted come per movie, episode, album and book; added and deleted come per movie, series, artist and author. Ticking the whole group (for example **All movie events**) covers every kind at once.


| Switch | Fires when | Notes |
|---|---|---|
| On grab | A release is sent to a download client | |
| On download | A download was imported into the library | New files only |
| On upgrade | An imported file replaces a worse one | |
| On rename | Files were renamed | Also fires when a transcode rule rewrites a file in place |
| On series add | A series was added to the library | |
| On movie add | A movie was added to the library | |
| On series delete | A series was deleted | Also used for retention sweep summaries |
| On movie delete | A movie was deleted | Also used for retention sweep summaries |
| On file delete | A file was deleted (including replaced by an upgrade) | |
| On health issue | A health check started failing | Errors only, unless "Include health warnings" is on. Also carries **Health scan found problems**: a library [health scan](health-scan.md) found new broken or wrong files (sent whatever their severity) |
| On health restored | A failing health check recovered | Same rule for warnings |
| On application update | Arclight was updated | |
| On manual interaction required | An import needs you (unknown series, unmatched file, and so on) | See [Activity](activity.md) |
| On request created | A new request needs attention | Sitewide: admins hear about every user's requests |
| On request approved | A request was approved | |
| On request declined | A request was declined | |
| On request available | A requested title is now available | Subtitle and audio language requests use the request events too (created, approved, declined, completed), with the language in the title, for example "The Matrix (Spanish subtitles)". They have no failed event |
| On issue created | A user reported a problem with a title | |
| On issue updated | An issue changed | |
| Download stalled | A download has stopped making progress | Download problems group |
| Kill switch paused downloads | The VPN kill switch paused downloads | One alert per lockdown, with the reason. If it lasts 30 minutes you get an urgent reminder |
| Kill switch released | Downloads resumed after a lockdown | |
| Import problem | An import failed or was blocked | Includes the message |
| Disk space low | A disk-space health check went to warning or error | Errors are urgent |
| Download recovered or replaced | Any other noteworthy download event, such as a stalled download recovering or a release being replaced | |
| Daily summary | The [daily summary](#daily-summary) was built | |
| New podcast episodes | A podcast feed has new episodes | Only while [Podcasts](podcasts.md) are on. Not sent when you subscribe |
| Podcast episode downloaded | A podcast episode was saved to the podcast folder | With its size and path |

Other settings on each notification:

| Setting | Default | What it does |
|---|---|---|
| Include health warnings | Off | Also send health Warnings. Errors are always sent when On health issue is on |
| Tags | none | Only notify for series and movies carrying a matching tag. Empty means all media. Events that are not about a title (health, updates, requests) always pass |
| Respect quiet hours | On | Hold non-urgent alerts during quiet hours (see below) |
| Enable | On | Off keeps the notification but sends nothing |

The request and issue events include links to the item only when the application URL is set under Settings > Requests. Health notifications work the same way: their **More Info** link is an absolute address built from the Application URL and opens the matching entry in System > Health docs. With no Application URL set, the link is left out.

Which events to pick: a good starting set for a phone connection is On health issue, On health restored, On manual interaction required, Kill switch paused downloads and On application update. Add On grab and On download only if you want a message per download; they can be chatty.

### Daily admin digest

Settings > Requests has a **Daily digest**: once a day at the **Digest time** (server local time, default 09:00 when enabled; off by default) Arclight sends a summary of pending requests and open issues. Nothing is sent if there is nothing pending. **Send digest now** sends one immediately. The digest goes through every notification that includes the **Requests digest** event (upgraded connections with On request created or On issue created have it).

## Routing: who gets what

Routing is the combination of these things on each notification:

1. **Events and services**: the events you tick, and the services they go to.
2. **Tags**: limit title events to series and movies that carry one of the chosen [tags](tags.md).
3. **Filters**: narrow things further.
   - **Media kinds**: only series, movies, music or audiobooks.
   - **Qualities**: only events whose release or file is one of the listed qualities, for example `WEBDL-1080p`.
   - **Users**: only request and issue events from the listed people (the requester or reporter).

An empty list means "no restriction". Events that are not about a title or a person (health, kill switch, updates) always pass the media-kind and quality filters, and events without a user always pass the user filter, so a filter cannot accidentally hide a health problem.

A few common set-ups:

- Everything to one Discord channel, and health problems and the kill switch to your phone through ntfy: two notifications with different events and services.
- Only 4K grabs to a "4K" channel: a notification with the grab and import events and the quality filter set to the 2160p qualities.
- A family channel that only hears about movies: tick only the movie events, or set the media kind filter to movies.

## Quiet hours

Quiet hours hold non-urgent alerts during a time window and send them as one batch once it ends, so a stalled download at 3 a.m. does not wake your phone.

**Global quiet hours** are in Settings > Notifications under **Quiet hours and daily summary**:

- **Start** and **End** (default 22:00 and 07:00, server local time). An end earlier than the start means the window runs past midnight.
- **Days**: the days on which a quiet period starts. A window that runs past midnight belongs to the day it starts on.
- The page shows how many alerts are being held and whether quiet hours are in effect right now.

Each notification decides whether it follows them with **Respect quiet hours** (on by default). A notification can also have **its own quiet hours** that replace the global ones for that notification only; leave it on "follow global" to use the shared window. This is handy for a phone notification that should be quiet overnight next to a Discord channel that never sleeps.

What is held and what is not:

- Held alerts are stored and sent when the window ends: a single alert as itself, several as one "held alerts" message. Alerts held for more than seven days are dropped.
- **Urgent alerts** go through anyway. Examples are a disk-space error and the 30-minute kill-switch reminder.
- **Test messages** always go through.

## Daily summary

Once a day, at the **Summary time** (default 08:00, switched on by default) Arclight builds a summary of the previous 24 hours: what was grabbed, imported, failed, stalled, recovered or replaced, kill-switch lockdowns and their total time, free space per root folder and download folder with the change since the last summary, up to ten problems, open health issues and what is still downloading. It goes through every notification with the **Daily summary** event ticked. The latest summaries are kept for 30 days.

## Message templates

By default each service gets Arclight's own wording and images. The **Templates** tab changes that per event, for every notification at once:

- Pick an event on the left (grouped like the event picker, so "Movie imported" and "Album imported" have their own templates). **Default** applies to every event without its own template.
- **Message** is for chat and push services (Discord, Telegram, ntfy...): a title, a body and an **image**.
- **Email** is for the Email and Resend services: subject, headline, body, the image beside the text, a wide **banner** image, whether to show the details table (quality, size...), the button label, and for Resend a Resend template ID or alias that replaces the service's own template list.
- Blank fields keep Arclight's text. **Reset to default** removes the template.
- The preview renders the template against a real item from your library (pick another one from the list) or a sample when the library has none. The email preview shows the whole email.

Webhook, MQTT, Custom Script, Home Assistant and the media servers send raw data, so they do not use these templates (a webhook body template is a setting of the webhook service).

**Images.** The image picker offers Automatic, Poster, Backdrop, Logo, Banner, Album cover, Artist image, Book cover, Author image, Podcast art and No image. Automatic uses the most natural image: the album cover for music, the book cover for audiobooks, the podcast art for podcasts and the poster for everything else. A slot the item has no image for shows no image.

**Overrides per notification.** A notification can override a template for its own messages only, on its **Templates** tab. This is rarely needed. Arclight picks the first template that has something filled in, in this order: the notification's template for the exact event (for example "Movie imported"), the notification's template for the event in general ("Imported"), the library's exact template, the library's general template, the notification's **Default**, the library's **Default**, then Arclight's own text.

Test messages keep their normal text unless there is a template specifically for the **Test** event, so "Send test" still proves delivery even if a template is broken.

The syntax is small and never runs code:

| Write | Result |
|---|---|
| `{{mediaTitle}}` | The value of a variable. Unknown variables produce nothing |
| `{{event.media.year}}` | Dots reach into the raw event |
| `{{#episode}}…{{/episode}}` | The inside appears only when the variable has a value |
| `{{^episode}}…{{/episode}}` | The inside appears only when it has no value |
| `{{json event.release}}` | The value as JSON (mainly for webhook bodies) |

Sections must be closed; an unbalanced template is rejected with a message pointing at the problem. A preview shows the rendered result for a sample event before you save.

Variables:

| Variable | Holds |
|---|---|
| `instanceName`, `applicationUrl` | Name and public URL of this Arclight |
| `eventType`, `timestamp` | Event type (for example `grab`) and when it happened (ISO-8601) |
| `subject`, `title`, `body` | The default subject, headline and message text |
| `severity` | info, success, upgrade, warning or error |
| `link`, `posterUrl`, `fanartUrl` | Link to the item, its poster and backdrop |
| `imageUrl` | The automatic image (album cover, book cover, podcast art or poster) |
| `backdropUrl`, `logoUrl`, `bannerUrl` | Backdrop, logo and banner images |
| `albumCoverUrl`, `artistImageUrl` | Music: the album cover and the artist's picture |
| `bookCoverUrl`, `authorImageUrl` | Audiobooks: the book cover and the author's picture |
| `podcastImageUrl` | Podcast artwork |
| `mediaTitle`, `mediaYear`, `mediaType`, `overview` | Series, movie, artist or author, year, kind (series, movie, music, audiobook) and plot |
| `episode`, `episodeTitle`, `album`, `book` | Episode label such as S01E02-E03, episode titles, album, book |
| `quality`, `size` | For example WEBDL-1080p and 1.4 GB |
| `releaseTitle`, `releaseGroup`, `indexer`, `downloadClient` | Details of the release |
| `requestedBy`, `reason` | Who requested it; the decline reason |
| `issueType`, `issueMessage` | Issue category and the report or newest comment |
| `healthMessage`, `newVersion`, `message` | Health text, new version, and free-form text some events carry |
| `fieldsText` | Every detail line as `Name: value` |
| `event` | The whole raw event. Reach in with dots, for example `event.media.tmdbId` |

Examples:

```
Title:  {{mediaTitle}} ({{mediaYear}}){{#episode}} {{episode}}{{/episode}}
Body:   {{subject}} in {{quality}}, {{size}}{{^releaseGroup}} (unknown group){{/releaseGroup}}
```

A webhook body template that fits a service wanting its own JSON shape:

```
{
  "text": "{{title}}",
  "severity": "{{severity}}",
  "link": "{{link}}",
  "release": {{json event.release}},
  "tmdbId": {{json event.media.tmdbId}}
}
```

In a webhook body (and any other JSON content type) every plain `{{variable}}` is escaped for use inside a JSON string, so quotes and line breaks in a title cannot break the document. `{{json …}}` writes the value as JSON on its own, including quotes for text, and writes `null` when the value does not exist, so do not wrap it in quotes. After rendering, a JSON body is checked; if it is not valid JSON the delivery fails with an "invalid settings" error and is not retried. The MQTT topic uses the same template language.

## Reliability: retries, rate limits and the delivery log

Arclight does not give up on the first hiccup.

**Retries.** Every service has **Attempts** (default 3, from 1 to 6), counting the first try. A failed attempt is retried when the problem may pass: the service could not be reached, it timed out, it answered "too many requests" (429) or it had a server error (5xx). The wait doubles each time: 2 s, 4 s, 8 s and so on, but 5 s, 10 s, 20 s after a 429, and never more than 60 s. Problems that retrying cannot fix, such as a wrong token, other 4xx answers or invalid settings, fail straight away. Set Attempts to 1 to turn retries off.

**Rate limit.** **Rate limit per minute** (0 means unlimited, up to 600) caps how many messages a service sends in a minute. Alerts over the cap are not lost: they are held and sent together as one "held alerts" message as soon as the minute has room. This protects chat channels and paid services (SMS) from a burst, for example when a whole season is imported.

**Delivery log.** Each service keeps its last 100 delivery attempts, and each notification shows the deliveries it made across its services. An entry shows the event, its headline, when it happened, how many attempts it took, and its state:

| State | Meaning |
|---|---|
| Sent | Delivered |
| Failed | All attempts failed. The error is shown, with secrets removed |
| Held | Waiting for quiet hours to end |
| Rate limited | Waiting for room under the rate limit |
| Skipped | Reserved for alerts that were deliberately not sent. Alerts that a filter or tag excludes are simply not sent, and do not appear in the log |

Test messages are logged too and marked as tests.

**Last error.** A connection remembers its last error, when it last failed, when it last succeeded and how many failures in a row it has had. When connections keep failing, System > Health reports "Notifications keep failing". See [Troubleshooting](../TROUBLESHOOTING.md#notifications-keep-failing).

**Send test.** Press **Test** in a connection's form to send a test message using the values on screen. The result is the service's answer (or a short code such as `network`, `unauthorized` or `invalidSettings`). The same test is available for all connections at once.

## Personal destinations

Besides the connections you set up for the whole server, every user can add their **own** destinations, so a person can get their request updates on their own Telegram, ntfy topic or Discord without an admin setting anything up. This works for request-portal users too.

**Adding one.** Open your profile page (admins and app users) or **Account** in the request portal, go to the notifications section and add a destination. Pick a service, fill in its fields (the same as the sections above), choose the events you want, and press **Test**. You can add up to 20 destinations.

**Services.** Discord, Slack, Teams, Telegram, Matrix, Mattermost, Rocket.Chat, Google Chat, Signal, ntfy, Gotify, Pushover, Pushbullet, Prowl, Bark, Join, SimplePush, Home Assistant, Twilio, Apprise, LunaSea and Webhook. Email (SMTP relay), MQTT, Custom Script and the media servers are server-owner tools and are not offered here.

**Events.** Everything is about the user's own activity:

| Event | Sent when |
|---|---|
| Request approved | Your request was approved |
| Request declined | Your request was declined |
| Request available | Something you requested can be watched |
| Issue updated | An issue you reported changed |
| Watchlist available | An import of a title on your watchlist |
| Request pending | Someone made a request (only for people who can manage requests) |
| Issue created | Someone reported an issue (only for people who can manage issues) |

All but the last two are on by default. Each destination also has an on/off switch, its own message templates and optional quiet hours of its own.

**Limits.** Personal destinations send at most 20 messages a minute (extra alerts are held and batched, as above), use 3 attempts, and have their own delivery log.

**Privacy and safety for the server.**

- Non-admin users cannot point a destination at the Arclight machine or your home network: localhost, private and link-local addresses and local-only names (a single word, or ending in `.local`, `.lan`, `.internal` and similar) are refused. Otherwise a user could make your server call into your LAN. The check is made again on every send, on the address the name resolves to and on every redirect, so a public name that points at a local address, or a public address that redirects to one, is refused too. Admins are not restricted. If an admin loses the admin role, their destinations follow the same rules from the next send.
- Non-admins see only the category of an error ("could not reach the server", "rejected the credentials") and not the raw text the remote server returned.
- Secrets are masked after saving, like server connections.

**Admin switch.** An admin can turn the whole feature off under Settings > Notifications, **Quiet hours and daily summary**, with the personal destinations switch. While it is off, nobody can add or test a destination and none are sent to; saved ones are kept.

For the earlier per-user agent settings in Settings > Users, see [Discover and requests](discover-and-requests.md#users-and-permissions).

## Browser (web push) notifications

Separate from connections: each user can receive notifications in their own browser, with no third-party service.

1. Open your profile page and turn on **Show notifications in this browser**.
2. Allow notifications when the browser asks.
3. Choose what you want to hear about:
   - Requests: your requests are approved, declined or fail (new requests too if you manage them).
   - Availability: something you requested is ready to watch.
   - Issues: updates on issues you reported (new issues too if you manage them).
4. Press **Send test** to confirm. It reports how many browsers received it.

The same three choices apply to phones paired through the [Arclight mobile app](mobile-app.md): one setting per user, for every browser and phone.

Notes: browser push needs HTTPS (or `localhost`). Arclight only accepts subscriptions on the browsers' own push services (Google, Mozilla, Apple and Microsoft); an admin may also use another public HTTPS push service. Push services on your local network are refused, and a push service that answers with a redirect counts as a failed send. Open Arclight over HTTPS first, for example through a reverse proxy. If notifications are blocked for the site, allow them in the browser's site settings. On iPhone and iPad, add Arclight to the home screen first. Each browser you enable is its own subscription, and a subscription the browser has revoked is removed automatically.

## Weekly newsletter

Arclight can email a weekly "recently added" newsletter: the movies and episodes whose files arrived in the last seven days, with posters, grouped per series. Set it up in **Settings > Stats & collections > Newsletter**:

1. Add an **Email** or **Resend** connection first. It sends the newsletter. Through Resend, a long list of users goes out in batches of 50 Bcc addresses (with the sender address in To).
2. Turn on **Newsletter**, choose the email connection and when it goes out (weekday and hour, server time).
3. Choose the recipients: **the connection's recipients** (its To, Cc and Bcc) or **all users with an email address** (sent as Bcc, so nobody sees the others). A user is left out when their account has the `newsletterOptOut` setting.
4. Check the preview (subject, recipient count and the rendered email) and press **Send now** to try it.

The `WatchStatsNewsletter` task checks every hour and sends once a week. Every send is listed with its recipient count and any error.

## Secrets and privacy

Tokens, passwords, webhook URLs and keys are stored on the server and shown masked (`********`) once saved. Leaving the mask in place when you edit keeps the stored value. Secrets are also removed from error text, logs and the delivery log, even if the remote service repeats them back in an error. Exports and API reads show the mask as well. Messages go straight from Arclight to the service you configured; with cloud services such as Discord, Slack or Twilio the message text, titles and poster links pass through them.

## Troubleshooting

| Symptom | What to check |
|---|---|
| Test fails with `network` | Arclight cannot reach the service. In Docker, check DNS and that the container is allowed out. If Arclight runs behind the VPN, see [VPN](vpn.md) |
| Test fails with `unauthorized` | Wrong token, key or password |
| Test fails with `invalidSettings` | A field is wrong, or a webhook body template does not produce valid JSON. The message names the problem |
| Test works but nothing arrives for real events | No enabled notification has the event ticked (check the media kind too: "Movie imported" does not cover albums) and the service picked, a tag or filter excludes the item, quiet hours are holding it, or health warnings are off while the issue is only a warning. Open the connection's delivery log: it says sent, failed, held or rate limited (an event that a filter or tag excluded never appears there) |
| Alerts arrive late, in a batch | Quiet hours or the rate limit held them; they go out as one "held alerts" message |
| Health notification has no More Info link | Set the Application URL under Settings > Requests |
| Email sends nothing | Check port and Security together: 587 with STARTTLS, 465 with TLS, 25 with None |
| A user cannot save a personal destination | Non-admins cannot use local or private addresses. Use a public address, or ask an admin to add the connection |

More: [Notifications are not arriving](../TROUBLESHOOTING.md#notifications-not-arriving).

## Searching your connections

A search box sits above the connection cards once there is at least one. Every word you type has to match somewhere (in any order), case does not matter, and dots, dashes and underscores count as spaces. The count next to the box shows how many match ("2 of 9"), **Select all** then selects only the matching items, and Escape or **Clear search** shows everything again. The search is kept in the address (`?q=`). It matches the name, the connection type and the events that are switched on (for example `on grab`).

## Bulk actions

Every card has a checkbox. Tick one or more and a bar appears at the bottom of the screen with "N selected", **Select all N** and the actions for the selection: **Enable**, **Disable**, **Test** (sends a test message from each), **Add tag**, **Remove tag** and **Delete**. Deleting asks first and says how many items it removes. Each item is handled on its own, so one that fails (for example a test that does not connect, or a profile still in use) does not stop the rest; a message lists what worked and why the others did not, and the failed items stay selected. On a phone the actions sit in one **Actions** menu.

## Related

- [Mobile app](mobile-app.md) (pairing by QR code, notifications on your phone)
- [Tags and tag rules](tags.md) (tags limit which items this applies to; rules can add them automatically)
- [Media servers](media-servers.md)
- [Activity](activity.md)
- [Discover and requests](discover-and-requests.md)
- [Podcasts](podcasts.md)
- [System](system.md) (health checks)
- [Troubleshooting](../TROUBLESHOOTING.md)

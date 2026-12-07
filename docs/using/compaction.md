# Compaction

Compaction looks for smaller copies of movies and episodes you already have. It searches your indexers for releases of the same item that match your file almost exactly (same quality, codec, HDR, audio, edition and languages) but take less space. When it finds one that saves enough, it grabs it, and the import replaces your file the same way an upgrade does.

Open **Library > Compaction** (administrators). It has three tabs: **Candidates**, **History** and **Settings**. Compaction covers movies and series. Music, audiobooks and books are not compacted.

Compaction is off until you turn it on. Searching a single item by hand works while it is off.

## How a file becomes a candidate ("too large")

A file is a candidate when it is larger than one of these cutoffs. Files below both are left alone.

| Setting | Default | Meaning |
| --- | --- | --- |
| Larger than MB per hour | 0 (off) | Size divided by runtime. For example 8000 picks every file above 8 GB per hour. |
| Larger than % of preferred size | 150 | Compared with the **preferred** size of the file's quality in **Settings > Quality** for its runtime. 150 picks files more than one and a half times the preferred size. |

With both set to 0, every file is a candidate.

The built-in quality definitions have no preferred size, so on a fresh install the percent check picks nothing. Either set preferred sizes in **Settings > Quality** or set **Larger than MB per hour**.

The runtime comes from the file's media analysis. When the file has not been analysed yet, the movie's or episode's runtime is used. Without any runtime, only the percent-of-preferred check can apply.

Files you kept with **Grab anyway** are never candidates. Compaction leaves your choice alone.

## How much it must save (minimum saving)

A smaller release is only grabbed when it meets both minimums:

| Setting | Default | Meaning |
| --- | --- | --- |
| At least % smaller | 20 | A 20 GB file needs a release of 16 GB or less. |
| At least MB smaller | 500 | Also at least this many MB smaller. Stops small files from churning for a few MB. |

## How small it may get ("too small")

So that compaction never grabs a starved encode, a release is refused when it is:

| Setting | Default | Meaning |
| --- | --- | --- |
| Never below % of the file | 40 | A 20 GB file is never replaced by anything under 8 GB. |
| Never below MB per hour | 0 (off) | A floor per hour of runtime, for example 4000 for 1080p. |

## How close the match must be

These always apply:

- **Same quality**: the same resolution and source (for example Bluray-1080p stays Bluray-1080p). A WEB-DL never replaces a Bluray, and a 720p never replaces a 1080p.
- **No lower revision**: a PROPER or REPACK file is never replaced by the original release.
- **No lower custom format score**: the release must score at least as much as your file under the item's quality profile. The profile's other rules (allowed qualities, minimum score, release profiles, size limits, blocklist, indexer flags) apply as for any search.
- **Same item**: for episodes, the release must cover exactly the episodes of the file. Season packs are never used.

These can be switched off in **How close the match must be**:

| Switch | What it compares |
| --- | --- |
| Same video codec family | x264/AVC, x265/HEVC, AV1, VC-1, MPEG-2. A release that names no codec is refused when your file's codec is known. |
| Same HDR format | SDR, HDR10, HDR10+, Dolby Vision, HLG. A release with no HDR tag counts as SDR. |
| Same audio | Lossless (TrueHD, DTS-HD MA, DTS:X, FLAC, PCM) stays lossless, Atmos stays Atmos, and the channel count may not go down. A release that names no audio is refused only when your file has lossless audio or Atmos. |
| Same edition | Director's Cut, Extended, IMAX and other editions (movies). |
| Every audio language of the file | The release must carry every audio language your file has. |

Your file is read from its media analysis first (ffprobe), then from its release name. Releases are read from their names.

## Per quality profile

Under **Settings > Per quality profile** you can:

- Turn compaction off for a profile. Its files are never candidates.
- Give a profile **Own size rules**: its own cutoffs, minimum saving and floor. For example a stricter floor for a 4K profile. Other profiles use the global rules.

## Running compaction

- **Scheduled**: the **CompactionSearch** job runs nightly at 04:15 while compaction is on. Each run searches the largest candidates (by MB per hour) that were not searched within **Search a file again after** days (30 by default), up to **Files per scheduled run** (10 by default). It also shows under **System > Tasks**, where **Run now** starts it.
- **Whole library, now**: **Run for the library** in the page header. It works the same way as a scheduled run, also while the schedule is off.
- **One file**: **Search** on its row in **Candidates**. The "too large" cutoff does not apply to a file you pick yourself, but every other rule does.
- **One movie or series**: **Find smaller copy** on its page. Every candidate file of the item is searched.

Files are searched one at a time and only one compaction search runs at once, so your indexers are never flooded. Indexer rate limits and the VPN guard apply as for any search.

The **Candidates** tab shows the result of the last search of each file: **Grabbed**, **No match** (with the most common reason, for example "Codec HEVC differs from the file's AVC"), **No releases**, **Skipped** or **Error**. Every release judged is also in the item's **Decisions** tab.

## What happens after a grab

The download is a normal download in the queue. When it finishes, the import checks that the file really is smaller than the one in the library. If it is, the new file replaces the old one like an upgrade: the old file goes to the recycle bin (if you use one), and history, notifications and media server refreshes work as usual. If it is not smaller, the import refuses it with "Compaction download is not smaller than the library file" and your file stays.

The **History** tab lists every compaction grab with the old and new release, sizes, the space saved and its status (**Downloading**, **Replaced** or **Failed**). The summary at the top shows the total space saved and the space still on its way.

## API

| Method and path | What it does |
| --- | --- |
| `GET /api/v1/settings/compaction`, `PUT` | Compaction settings |
| `GET /api/v1/compaction/summary` | Candidates, space saved and space on its way |
| `GET /api/v1/compaction/candidates` | Candidates (`page`, `pageSize`, `mediaType`, `search`) |
| `GET /api/v1/compaction/history` | Compaction grabs (`page`, `pageSize`) |
| `POST /api/v1/compaction/search` | `{ "mediaFileId" }`, `{ "movieId" }` or `{ "seriesId" }`: starts a CompactionSearch job |
| `POST /api/v1/compaction/run` | Starts a library run |

## See also

- [Quality profiles](quality-profiles.md) - qualities, custom formats and preferred sizes
- [Library](library.md) - files, upgrades and the recycle bin
- [Search and commands](search-and-commands.md) - how searches and indexer limits work

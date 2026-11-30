import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { AlbumInfo, ArtistInfo, AuthorInfo, BookInfo, MediaImage, MediaInfo } from '@arclight/notifications';
import type { Db } from '../../db/index.js';
import { albumReleases, albums, artists, authors, books, bookSeries, bookSeriesEntries, tags as tagsTable } from '../../db/schema.js';

// Notification context of music and audiobook items, read straight from the database. The
// pipeline wiring (wiring.ts, wiring-audiobooks.ts) builds its import / grab notifications from
// these, and the template preview uses them for real library samples.

/** Only public http(s) images reach a notification: the cached local copy, else the remote URL. */
const httpUrl = (img: { url: string; remoteUrl?: string | null | undefined }): string | undefined =>
  /^https?:\/\//.test(img.url) ? img.url : (img.remoteUrl ?? undefined);

const MUSIC_COVER_TYPES: Record<string, MediaImage['coverType'] | undefined> = {
  poster: 'poster',
  cover: 'poster',
  fanart: 'fanart',
  banner: 'banner',
  clearlogo: 'clearlogo',
  logo: 'clearlogo',
};

/**
 * Notification context of a music item: the artist as `MediaInfo` (music headlines read
 * "Artist - Album [FLAC]"), plus artist and album details. The album carries its cover
 * (`coverUrl`), the artist its own image, so templates can show either. Null when the artist
 * is gone.
 */
export function musicContextFromDb(
  db: Db,
  artistId: number,
  albumId?: number,
): { media: MediaInfo; artist: ArtistInfo; album?: AlbumInfo } | null {
  const artist = db.select().from(artists).where(eq(artists.id, artistId)).get();
  if (!artist) return null;
  const album = albumId !== undefined ? db.select().from(albums).where(eq(albums.id, albumId)).get() : undefined;
  const release =
    album?.selectedReleaseId != null ? db.select().from(albumReleases).where(eq(albumReleases.id, album.selectedReleaseId)).get() : undefined;
  const tagLabels = artist.tags.length ? db.select().from(tagsTable).where(inArray(tagsTable.id, artist.tags)).all().map((t) => t.label) : [];
  const images = artist.images.flatMap((img): MediaImage[] => {
    const coverType = MUSIC_COVER_TYPES[img.coverType];
    const url = httpUrl(img);
    return coverType && url ? [{ coverType, url }] : [];
  });
  const artistImage = images.find((i) => i.coverType === 'poster')?.url;
  const media: MediaInfo = {
    id: artist.id,
    mediaType: 'music',
    title: artist.name,
    year: album?.year ?? 0,
    tmdbId: 0,
    path: artist.path,
    ...(artist.overview ? { overview: artist.overview } : {}),
    genres: artist.genres,
    tags: tagLabels,
    images,
  };
  const artistInfo: ArtistInfo = {
    id: artist.id,
    name: artist.name,
    mbArtistId: artist.mbArtistId,
    ...(artist.disambiguation ? { disambiguation: artist.disambiguation } : {}),
    path: artist.path,
    ...(artistImage ? { imageUrl: artistImage } : {}),
  };
  if (!album) return { media, artist: artistInfo };
  const cover = album.images.find((i) => i.coverType === 'cover') ?? album.images.find((i) => i.coverType === 'poster');
  const coverUrl = cover ? httpUrl(cover) : undefined;
  const albumInfo: AlbumInfo = {
    id: album.id,
    title: album.title,
    albumType: album.primaryType,
    ...(album.releaseDate ? { releaseDate: album.releaseDate } : {}),
    mbReleaseGroupId: album.mbReleaseGroupId,
    ...(release ? { mbReleaseId: release.mbReleaseId } : {}),
    ...(coverUrl ? { coverUrl } : {}),
  };
  return { media, artist: artistInfo, album: albumInfo };
}

const AUTHOR_IMAGE_TYPES: Record<string, MediaImage['coverType'] | undefined> = {
  headshot: 'poster',
  cover: 'poster',
  fanart: 'fanart',
  banner: 'banner',
};

/**
 * Notification context of an audiobook item: the author as `MediaInfo` (audiobook headlines read
 * "Author – Title (narrated by X)"), plus author and book details (narrators, primary series and
 * position, runtime, cover). Null when the author is gone.
 */
export function audiobookContextFromDb(
  db: Db,
  authorId: number,
  bookId?: number,
): { media: MediaInfo; author: AuthorInfo; book?: BookInfo } | null {
  const author = db.select().from(authors).where(eq(authors.id, authorId)).get();
  if (!author) return null;
  const book = bookId !== undefined ? db.select().from(books).where(eq(books.id, bookId)).get() : undefined;
  const tagLabels = author.tags.length ? db.select().from(tagsTable).where(inArray(tagsTable.id, author.tags)).all().map((t) => t.label) : [];
  // The book cover first (what a reader recognises), then the author's own images.
  const images: MediaImage[] = [];
  const bookCover = book?.images.find((i) => i.coverType === 'cover');
  const coverUrl = bookCover ? httpUrl(bookCover) : undefined;
  if (coverUrl) images.push({ coverType: 'poster', url: coverUrl });
  for (const img of author.images) {
    const coverType = AUTHOR_IMAGE_TYPES[img.coverType];
    const url = httpUrl(img);
    if (coverType && url && !images.some((i) => i.coverType === coverType)) images.push({ coverType, url });
  }
  const headshot = author.images.find((i) => i.coverType === 'headshot');
  const authorImage = headshot ? httpUrl(headshot) : undefined;
  const media: MediaInfo = {
    id: author.id,
    mediaType: 'audiobook',
    title: author.name,
    year: book?.year ?? 0,
    tmdbId: 0,
    path: author.path,
    ...(author.overview ? { overview: author.overview } : {}),
    genres: author.genres,
    tags: tagLabels,
    images,
  };
  const authorInfo: AuthorInfo = {
    id: author.id,
    name: author.name,
    ...(author.asin ? { asin: author.asin } : {}),
    path: author.path,
    ...(authorImage ? { imageUrl: authorImage } : {}),
  };
  if (!book) return { media, author: authorInfo };
  const series = db
    .select({ name: bookSeries.name, position: bookSeriesEntries.position })
    .from(bookSeriesEntries)
    .innerJoin(bookSeries, eq(bookSeriesEntries.seriesId, bookSeries.id))
    .where(eq(bookSeriesEntries.bookId, book.id))
    .orderBy(desc(bookSeriesEntries.isPrimary), asc(bookSeriesEntries.positionSort))
    .get();
  const bookInfo: BookInfo = {
    id: book.id,
    title: book.title,
    ...(book.subtitle ? { subtitle: book.subtitle } : {}),
    narrators: book.narrators,
    ...(series ? { seriesTitle: series.name } : {}),
    ...(series?.position ? { seriesPosition: series.position } : {}),
    ...(book.asin ? { asin: book.asin } : {}),
    ...(book.isbn13 ? { isbn: book.isbn13 } : {}),
    ...(book.releaseDate ? { releaseDate: book.releaseDate } : {}),
    ...(book.runtimeMinutes ? { runtimeMs: book.runtimeMinutes * 60_000 } : {}),
    ...(book.path ? { path: book.path } : {}),
    ...(coverUrl ? { coverUrl } : {}),
  };
  return { media, author: authorInfo, book: bookInfo };
}

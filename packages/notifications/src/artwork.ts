/**
 * Artwork of an event ("simple connections"): every image an event can show, by slot, and the
 * `auto` pick. Templates name a slot (poster, albumCover, ...) instead of a URL.
 */

import { mediaKindFor, NOTIFICATION_MEDIA_EVENT_TYPES, type NotificationImageSlot } from '@arclight/shared';
import type { MediaImage, MediaInfo, NotificationEvent } from './types.js';

export interface EventArtwork {
  poster?: string;
  backdrop?: string;
  logo?: string;
  banner?: string;
  albumCover?: string;
  artistImage?: string;
  bookCover?: string;
  authorImage?: string;
  podcastArt?: string;
}

const httpOnly = (url: string | undefined): string | undefined => (url && /^https?:\/\//i.test(url) ? url : undefined);

function mediaImage(media: MediaInfo | undefined, coverType: MediaImage['coverType']): string | undefined {
  return httpOnly(media?.images.find((i) => i.coverType === coverType)?.url);
}

/** Every image of `event`, by slot. Music and audiobook posters are the album / book cover when there is one. */
export function eventArtwork(event: NotificationEvent): EventArtwork {
  const media = 'media' in event ? event.media : undefined;
  const out: EventArtwork = {};
  const set = (slot: keyof EventArtwork, url: string | undefined): void => {
    if (url) out[slot] = url;
  };
  const poster = mediaImage(media, 'poster');
  set('backdrop', mediaImage(media, 'fanart'));
  set('logo', mediaImage(media, 'clearlogo'));
  set('banner', mediaImage(media, 'banner'));
  if (media?.mediaType === 'music') {
    const album = 'album' in event ? event.album : undefined;
    const artist = 'artist' in event ? event.artist : undefined;
    set('albumCover', httpOnly(album?.coverUrl));
    set('artistImage', httpOnly(artist?.imageUrl) ?? poster);
    set('poster', out.albumCover ?? out.artistImage);
  } else if (media?.mediaType === 'audiobook') {
    const book = 'book' in event ? event.book : undefined;
    const author = 'author' in event ? event.author : undefined;
    // Without its own cover URL a book event's poster is the book cover (see audiobookNotificationContext).
    set('bookCover', httpOnly(book?.coverUrl) ?? (book ? poster : undefined));
    set('authorImage', httpOnly(author?.imageUrl) ?? (book ? undefined : poster));
    set('poster', out.bookCover ?? out.authorImage ?? poster);
  } else {
    set('poster', poster);
  }
  if ('podcast' in event) {
    set('podcastArt', httpOnly(event.podcast.imageUrl));
    set('poster', out.podcastArt);
  }
  return out;
}

/** The natural image of an event: album cover (else artist), book cover, poster, podcast art. */
export function autoImage(art: EventArtwork): string | undefined {
  return art.albumCover ?? art.bookCover ?? art.podcastArt ?? art.poster ?? art.artistImage ?? art.authorImage;
}

/** The URL `slot` resolves to for `event` (undefined: no image). */
export function pickImage(event: NotificationEvent, slot: NotificationImageSlot | undefined, art: EventArtwork = eventArtwork(event)): string | undefined {
  switch (slot ?? 'auto') {
    case 'auto':
      return autoImage(art);
    case 'none':
      return undefined;
    case 'poster':
      return art.poster;
    case 'backdrop':
      return art.backdrop;
    case 'logo':
      return art.logo;
    case 'banner':
      return art.banner;
    case 'albumCover':
      return art.albumCover;
    case 'artistImage':
      return art.artistImage;
    case 'bookCover':
      return art.bookCover;
    case 'authorImage':
      return art.authorImage;
    case 'podcastArt':
      return art.podcastArt;
  }
}

const MEDIA_EVENT_TYPES: ReadonlySet<string> = new Set(NOTIFICATION_MEDIA_EVENT_TYPES);

/**
 * The catalog key of an event: `import.movie`, `mediaAdded.series`, `grab.album`... for media
 * events, the bare event type for everything else.
 */
export function eventKeyOf(event: NotificationEvent): string {
  if (!MEDIA_EVENT_TYPES.has(event.type) || !('media' in event) || !event.media) return event.type;
  return `${event.type}.${mediaKindFor(event.type, event.media.mediaType)}`;
}

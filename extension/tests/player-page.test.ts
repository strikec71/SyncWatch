import { describe, expect, it } from 'vitest';
import { isPlayerPage } from '../src/shared/player-page';

describe('watch page eligibility', () => {
  it.each([
    'https://www.youtube.com/', 'https://www.youtube.com/results?search_query=film',
    'https://www.youtube.com/feed/subscriptions', 'https://www.youtube.com/@channel/videos',
    'https://www.youtube.com/playlist?list=PL123', 'https://www.youtube.com/watch',
    'https://www.google.com/search?q=film', 'https://www.google.kz/search?q=film&tbm=vid',
    'https://www.google.co.uk/', 'https://google.com/webhp',
  ])('rejects a catalog/search URL: %s', url => expect(isPlayerPage(url)).toBe(false));
  it.each([
    'https://www.youtube.com/watch?v=abc123', 'https://m.youtube.com/watch?v=abc123',
    'https://www.youtube.com/shorts/abc123', 'https://www.youtube.com/live/abc123',
    'https://www.youtube-nocookie.com/embed/abc123', 'https://www.youtube.com/embed/abc123',
    'https://video.example/watch', 'https://drive.google.com/file/d/123/preview',
    'https://notyoutube.com/watch',
  ])('allows a watch page or generic player site: %s', url => expect(isPlayerPage(url)).toBe(true));
});

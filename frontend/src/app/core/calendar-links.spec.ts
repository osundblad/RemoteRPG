import { beforeEach, describe, expect, it } from 'vitest';
import { calendarLinks, downloadedVersion, noteDownload } from './calendar-links';

describe('calendar links', () => {
  beforeEach(() => localStorage.clear());

  it('makes the webcal and Google links of a feed', () => {
    const links = calendarLinks('/api/calendar.ics?key=abc_D-1', 'https://rpg.example.com');

    expect(links.https).toBe('https://rpg.example.com/api/calendar.ics?key=abc_D-1');
    expect(links.webcal).toBe('webcal://rpg.example.com/api/calendar.ics?key=abc_D-1');
    expect(links.google).toBe(
      'https://calendar.google.com/calendar/r?cid=' +
        encodeURIComponent('webcal://rpg.example.com/api/calendar.ics?key=abc_D-1'),
    );
  });

  it('remembers which version of a session this browser downloaded', () => {
    expect(downloadedVersion('s1')).toBeNull();

    noteDownload('s1', 2);

    expect(downloadedVersion('s1')).toBe(2);
    expect(downloadedVersion('s2')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { formatLatLng, hasLocation, navigationUrl, parseLatLng } from '../geo';

describe('geo', () => {
  it('parses coordinates and map links', () => {
    expect(parseLatLng('30.3892, 47.7018')).toEqual({ lat: 30.3892, lng: 47.7018 });
    expect(parseLatLng('٣٠٫٣٨٩٢، ٤٧٫٧٠١٨'.replace(/٫/g, '.'))).toEqual({ lat: 30.3892, lng: 47.7018 });
    expect(parseLatLng('https://www.google.com/maps/@30.391234,47.705678,17z')).toEqual({ lat: 30.391234, lng: 47.705678 });
    expect(parseLatLng('https://maps.google.com/?q=30.39,47.70')).toEqual({ lat: 30.39, lng: 47.7 });
    expect(parseLatLng('https://www.google.com/maps/place/X/data=!3d30.4!4d47.71')).toEqual({ lat: 30.4, lng: 47.71 });
    expect(parseLatLng('hello')).toBeNull();
    expect(parseLatLng('0,0')).toBeNull();
    expect(parseLatLng('95, 47')).toBeNull();
  });
  it('helpers', () => {
    expect(hasLocation({ lat: 30.1, lng: 47.2 })).toBe(true);
    expect(hasLocation({})).toBe(false);
    expect(navigationUrl({ lat: 30.1, lng: 47.2 })).toBe('https://www.google.com/maps/dir/?api=1&destination=30.1,47.2');
    expect(formatLatLng({ lat: 30.123456, lng: 47.1 })).toBe('30.12346, 47.10000');
  });
});

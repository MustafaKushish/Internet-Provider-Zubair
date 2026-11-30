import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hotp, newRecoveryCodes, normalizeRecovery, otpauthUri, verifyTotp } from '../totp';

// RFC 6238 Anhang B: Geheimnis "12345678901234567890" (SHA-1)
const SECRET = new TextEncoder().encode('12345678901234567890');

describe('TOTP (RFC 6238)', () => {
  it('matches the RFC test vectors (8 digits)', async () => {
    expect(await hotp(SECRET, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(await hotp(SECRET, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(await hotp(SECRET, Math.floor(1234567890 / 30), 8)).toBe('89005924');
  });
  it('base32 round trip and verification with ±1 step drift', async () => {
    const b32 = base32Encode(SECRET);
    expect(b32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect([...base32Decode(b32)]).toEqual([...SECRET]);
    const t = 1_700_000_000_000;
    const code = await hotp(SECRET, Math.floor(t / 30_000));
    expect(await verifyTotp(b32, code, t)).toBe(Math.floor(t / 30_000));
    expect(await verifyTotp(b32, code, t + 30_000)).not.toBeNull();
    expect(await verifyTotp(b32, code, t + 90_000)).toBeNull();
    expect(await verifyTotp(b32, '12345', t)).toBeNull();
  });
  it('otpauth URI and recovery codes', () => {
    expect(otpauthUri('ABC', 'admin', 'أولاد كشيش')).toContain('otpauth://totp/');
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    expect(codes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(normalizeRecovery(' ABCDE-fghij ')).toBe('abcdefghij');
  });
});

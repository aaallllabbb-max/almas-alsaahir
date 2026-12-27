import { timingSafeEqual } from 'node:crypto';

export function matchesInviteCode(expected: string, supplied: string): boolean {
  if (!expected || !supplied) return false;
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const suppliedBuffer = Buffer.from(supplied, 'utf8');
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

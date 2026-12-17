import { describe, it, expect } from 'vitest';
import { studyDescription, studyTitle } from '../src/lib/listing-study';
const parse = (text: string) => studyDescription(text, 'manual', '2026-10-03T00:00:00.000Z');
describe('independent condition parser review', () => {
  it('does not equate MINT with optical absence', () => {
    const a = parse('Top MINT, optical condition excellent');
    expect(a.optics.fungus.value).toBe('unknown');
  });
  it('isolates mixed negation and presence', () => {
    const a = parse('No fungus, dust is present.');
    expect(a.optics.fungus.value).toBe('no');
    expect(a.optics.dust.value).toBe('yes');
  });
  it('does not equate no photographic impact with absence', () => {
    expect(parse('Dust: no impact on photos.').optics.dust.value).toBe('unknown');
  });
  it('keeps questions unknown', () => {
    expect(parse('No fungus?').optics.fungus.value).toBe('unknown');
  });
  it('does not ignore later contradictory findings beyond display cap', () => {
    expect(
      parse('No fungus. No fungus. No fungus. No fungus. No fungus. Has fungus.').optics.fungus
        .value
    ).toBe('unknown');
  });
  it('detects claims without importing them as quality', () => {
    expect(studyTitle('[Near Mint] Canon EF 50mm F1.8 STM Lens From Japan')).toMatchObject({
      brand: 'Canon',
      focalLength: '50mm',
      fNumber: 'F1.8',
      sellerClaims: ['Near Mint'],
    });
  });
});

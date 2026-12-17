import { describe, it, expect } from 'vitest';
import { studyTitle, studyDescription, listingTotal } from '../src/lib/listing-study';
import { ebayImageUrlSchema } from '../src/lib/seller-watch-schema';
import { referenceSellerCandidates } from '../src/lib/reference-sellers';
describe('camera listing study', () => {
  it('extracts camera title structure without treating claims as optical facts', () => {
    const title = '[Near Mint] Canon EF 50mm F1.8 STM Lens From Japan';
    expect(studyTitle(title)).toMatchObject({
      brand: 'Canon',
      model: 'EF 50mm F1.8 STM',
      focalLength: '50mm',
      fNumber: 'F1.8',
      sellerClaims: ['Near Mint'],
      flags: ['From Japan'],
      length: title.length,
    });
    for (const claim of [
      'MINT+++++',
      'TOP MINT',
      'Near Mint',
      'Excellent+++++',
      'Exc+++++',
      'Exc+5',
    ])
      expect(studyTitle(`[${claim}] Nikon F body`).sellerClaims).toEqual([claim]);
    expect(studyTitle('Tested As-Is For Parts Sony Body Only Lens Only').flags).toEqual(
      expect.arrayContaining(['Tested', 'As-Is', 'For Parts', 'Body Only', 'Lens Only'])
    );
    expect(studyDescription('Near Mint', 'manual').optics.fungus.value).toBe('unknown');
  });
  it('detects only explicit lens findings, preserves conflicts and unknowns', () => {
    const study = studyDescription(
      'Exterior: clean. Optics: No fungus. Haze: slight. Dust: Yes. Scratch: unknown. Separation: none. Aperture works. AF tested. MF operation. Accessories: front cap, rear cap, lens hood. Shipping: DHL worldwide tracking.',
      'manual'
    );
    expect(study.optics).toMatchObject({
      fungus: { value: 'no' },
      haze: { value: 'slight' },
      dust: { value: 'yes' },
      scratch: { value: 'unknown' },
      separation: { value: 'no' },
    });
    expect(study.sections).toEqual(
      expect.arrayContaining([
        'Exterior',
        'Optics',
        'Aperture',
        'AF',
        'MF',
        'Operation',
        'Accessories',
        'Shipping',
      ])
    );
    expect(study.accessories).toEqual(['Front cap', 'Rear cap', 'Lens hood']);
    expect(study.shippingPatterns).toEqual(
      expect.arrayContaining(['追跡の記述', '国際配送の記述', '配送業者の記述'])
    );
    expect(
      studyDescription('There is no fungus or haze. There is a scratch.', 'manual').optics
    ).toMatchObject({ fungus: { value: 'no' }, haze: { value: 'no' }, scratch: { value: 'yes' } });
    expect(studyDescription('No fungus. There is fungus.', 'manual').optics.fungus.value).toBe(
      'unknown'
    );
    expect(
      studyDescription(
        'Fungus may be present. Haze not checked. No dust? Dust does not affect images.',
        'manual'
      ).optics
    ).toMatchObject({
      fungus: { value: 'unknown' },
      haze: { value: 'unknown' },
      dust: { value: 'unknown' },
    });
    expect(studyDescription('No fungus but slight haze.', 'manual').optics).toMatchObject({
      fungus: { value: 'no' },
      haze: { value: 'slight' },
    });
  });
  it('treats HTML as text; persists no executable markup', () => {
    const study = studyDescription(
      '<script>No fungus</script><style>.fungus{}</style><h2>Optics</h2><p>Fungus: yes</p><img src=x onerror=alert(1)>',
      'manual'
    );
    expect(study.optics.fungus.value).toBe('yes');
    expect(JSON.stringify(study)).not.toMatch(/<script|onerror|alert/);
  });
  it('does not turn missing shipping or mixed currencies into a total', () => {
    expect(listingTotal('89', 'USD', '10', 'USD')).toBe('99.00');
    expect(listingTotal('89', 'USD', '0', 'USD')).toBe('89.00');
    expect(listingTotal('89', 'USD', null, null)).toBeNull();
    expect(listingTotal('89', 'USD', '10', 'GBP')).toBeNull();
  });
  it('leaves every suggested account unregistered pending ID confirmation and restricts images', () => {
    expect(referenceSellerCandidates).toHaveLength(6);
    for (const c of referenceSellerCandidates) {
      expect(c.sellerUsername).toBeNull();
      expect(c.verification).toBe('要確認');
    }
    expect(
      ebayImageUrlSchema.safeParse('https://i.ebayimg.com/images/g/test/s-l500.jpg').success
    ).toBe(true);
    for (const url of [
      'https://evil.test/img',
      'https://i.ebayimg.com.evil.test/img',
      'javascript:alert(1)',
      'https://user:pass@i.ebayimg.com/img',
    ])
      expect(ebayImageUrlSchema.safeParse(url).success).toBe(false);
  });
});

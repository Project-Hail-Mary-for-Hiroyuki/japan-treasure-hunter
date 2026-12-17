import { z } from 'zod';
import Decimal from 'decimal.js';

export const opticalKeys = ['fungus', 'haze', 'dust', 'scratch', 'separation'] as const;
export const opticalFindingSchema = z
  .object({
    value: z.enum(['yes', 'no', 'slight', 'unknown']),
    evidence: z.array(z.string().max(180)).max(5),
  })
  .strict();
export const descriptionStudySchema = z
  .object({
    source: z.enum(['api', 'manual']),
    capturedAt: z.iso.datetime(),
    sections: z.array(z.string().max(40)).max(20),
    optics: z
      .object({
        fungus: opticalFindingSchema,
        haze: opticalFindingSchema,
        dust: opticalFindingSchema,
        scratch: opticalFindingSchema,
        separation: opticalFindingSchema,
      })
      .strict(),
    accessories: z.array(z.string().max(40)).max(20),
    shippingPatterns: z.array(z.string().max(40)).max(20),
  })
  .strict();
export const titleStudySchema = z
  .object({
    brand: z.string().max(100).nullable(),
    model: z.string().max(200).nullable(),
    focalLength: z.string().max(40).nullable(),
    fNumber: z.string().max(40).nullable(),
    sellerClaims: z.array(z.string().max(60)).max(10),
    flags: z.array(z.string().max(40)).max(15),
    length: z.number().int().nonnegative(),
    structure: z.array(z.string().max(40)).max(20),
  })
  .strict();
export const listingReferenceSchema = z
  .object({
    savedAt: z.iso.datetime(),
    titleStructure: z.array(z.string().max(40)).max(20),
    descriptionStructure: z.array(z.string().max(40)).max(20),
    conditionPatterns: z.array(z.string().max(40)).max(20),
    accessoryPatterns: z.array(z.string().max(40)).max(20),
    shippingPatterns: z.array(z.string().max(40)).max(20),
  })
  .strict();
export type DescriptionStudy = z.infer<typeof descriptionStudySchema>;
export type TitleStudy = z.infer<typeof titleStudySchema>;
const claimRegex =
  /\b(?:top\s+mint|near\s+mint|mint|excellent|exc)(?:\s*\+{1,10}|\s*\+\d{1,2})?(?!\w)/gi;
export function studyTitle(title: string): TitleStudy {
  const claims = [...new Set(title.match(claimRegex) ?? [])].slice(0, 10);
  const brand =
    title.match(
      /\b(Canon|Nikon|Sony|Olympus|OM System|Fujifilm|Fuji|Pentax|Ricoh|Sigma|Tamron|Tokina|Leica|Minolta|Mamiya|Hasselblad|Contax|Voigtlander|Zeiss)\b/i
    )?.[1] ?? null;
  const focalLength =
    title.match(/\b\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?\s*mm\b/i)?.[0] ?? null;
  const fNumber =
    title.match(/\bf\s*\/?\s*\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?\b/i)?.[0] ?? null;
  const flagRules: [string, RegExp][] = [
    ['From Japan', /\bfrom\s+japan\b/i],
    ['Body Only', /\bbody\s*only\b/i],
    ['Lens Only', /\blens\s*only\b/i],
    ['Tested', /\btested\b/i],
    ['As-Is', /\bas[ -]?is\b/i],
    ['For Parts', /\bfor\s+parts\b/i],
    ['AF', /\baf\b/i],
    ['MF', /\bmf\b/i],
  ];
  const flags = flagRules.filter(([, r]) => r.test(title)).map(([x]) => x);
  let model: string | null = null;
  if (brand) {
    const rest = title
      .slice(title.toLowerCase().indexOf(brand.toLowerCase()) + brand.length)
      .replace(claimRegex, '')
      .replace(/\[[^\]]*\]/g, '')
      .split(
        /\b(?:lens|camera|from|body only|lens only|tested|as[ -]?is|for parts|with|w\/)\b|[#]/i
      )[0]
      .trim();
    model = rest ? rest.slice(0, 200) : null;
  }
  const tokens: { label: string; index: number }[] = [];
  if (claims.length) tokens.push({ label: 'Seller Claim', index: title.search(claimRegex) });
  if (brand)
    tokens.push(
      { label: 'ブランド', index: title.toLowerCase().indexOf(brand.toLowerCase()) },
      {
        label: '型番・仕様',
        index: title.toLowerCase().indexOf(brand.toLowerCase()) + brand.length,
      }
    );
  for (const [label, r] of flagRules)
    if (r.test(title)) tokens.push({ label, index: title.search(r) });
  if (focalLength) tokens.push({ label: '焦点距離', index: title.indexOf(focalLength) });
  if (fNumber) tokens.push({ label: 'F値', index: title.indexOf(fNumber) });
  return {
    brand,
    model,
    focalLength,
    fNumber,
    sellerClaims: claims,
    flags,
    length: [...title].length,
    structure: tokens.sort((a, b) => a.index - b.index).map((x) => x.label),
  };
}
export function descriptionText(raw: string) {
  return raw
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[^]*?-->/g, ' ')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|section)>|<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&(?:quot|#34);/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ');
}
const sectionRules: [string, RegExp][] = [
  ['Exterior', /\b(?:exterior|appearance|cosmetic)\b/i],
  ['Optics', /\b(?:optics|optical)\b/i],
  ['Fungus', /\b(?:fungus|fungi|mold)\b/i],
  ['Haze', /\b(?:haze|fog)\b/i],
  ['Dust', /\bdust\b/i],
  ['Scratch', /\bscratch(?:es)?\b/i],
  ['Separation', /\b(?:separation|balsam)\b/i],
  ['Aperture', /\b(?:aperture|blades)\b/i],
  ['AF', /\b(?:af|autofocus)\b/i],
  ['MF', /\b(?:mf|manual focus)\b/i],
  ['Operation', /\b(?:operation|functional|functionality|tested)\b/i],
  ['Accessories', /\b(?:accessories|included items|bundled items)\b/i],
  ['Shipping', /\b(?:shipping|delivery)\b/i],
  ['Returns', /\b(?:returns|return policy)\b/i],
];
export function studyDescription(
  raw: string,
  source: 'api' | 'manual',
  capturedAt = new Date().toISOString()
): DescriptionStudy {
  const text = descriptionText(raw),
    clauses = text
      .split(/\n|(?<=[.!?])\s+|;|\bbut\b|\bhowever\b/i)
      .map((x) => x.trim())
      .filter(Boolean);
  const synonyms = {
    fungus: 'fungus|fungi|mold',
    haze: 'haze|fog',
    dust: 'dust',
    scratch: 'scratches|scratch',
    separation: '(?:balsam\\s+)?separation',
  };
  const optics = Object.fromEntries(
    opticalKeys.map((key) => {
      const term = `(?:${synonyms[key]})`,
        re = new RegExp(`\\b${term}\\b`, 'i');
      const matching = clauses.filter((x) => re.test(x));
      const evidence = matching.slice(0, 5).map((x) => x.slice(0, 180));
      const states = matching
        .map((x) => {
          // Questions, conditional disclaimers and unspecified mentions are not absence evidence.
          if (
            x.includes('?') ||
            /\b(?:unknown|unclear|not checked|not tested|cannot|can't|may|might|if|unless|not sure)\b/i.test(
              x
            )
          )
            return 'unknown';
          const occurrences = [...x.matchAll(new RegExp(`\\b${term}\\b`, 'gi'))];
          return occurrences.map((m) => {
            const at = m.index!,
              left = x.slice(Math.max(0, at - 50), at),
              right = x.slice(at + m[0].length, at + m[0].length + 45);
            // Direct negation belongs to this term. Predicates are checked before shared negative lists.
            if (/\b(?:no|without|free of)\s*(?:(?:signs?|traces?)\s+of\s+)?$/i.test(left))
              return 'no';
            if (/^\s*(?:[:=-]\s*)?(?:is\s+|are\s+)?(?:yes|present|visible)\b/i.test(right))
              return 'yes';
            if (
              /^\s*(?:[:=-]\s*)?(?:is\s+|are\s+)?(?:none|no|absent|not present)\s*(?:$|[.,;!])/i.test(
                right.trimEnd()
              )
            )
              return 'no';
            if (/^\s*(?:[:=-]\s*)?(?:is\s+|are\s+)?(?:slight|small|minor)\b/i.test(right))
              return 'slight';
            if (
              /\b(?:no|without|free of)\s*(?:(?:signs?|traces?)\s+of\s+)?(?:(?:fungus|fungi|mold|haze|fog|dust|scratches?|(?:balsam\s+)?separation)\s*[,/]?\s*(?:and|or)?\s*)*$/i.test(
                left
              )
            )
              return 'no';
            if (
              /\b(?:slight|small|minor|little)\s*(?:amount of\s*)?$/i.test(left) ||
              /^\s*(?:[:=-]\s*)?(?:slight|small|minor)\b/i.test(right)
            )
              return 'slight';
            if (
              /\b(?:has|have|contains|there is|there are|with)\s*(?:(?:some|a|an)\s*)?$/i.test(
                left
              ) ||
              /^\s*(?:[:=-]\s*)?(?:yes|present|visible|is present|are present)\b/i.test(right)
            )
              return 'yes';
            return 'unknown';
          });
        })
        .flat();
      const distinct = new Set(states);
      const value = states.length && distinct.size === 1 ? states[0] : 'unknown';
      return [key, { value, evidence }];
    })
  ) as DescriptionStudy['optics'];
  const sections = sectionRules
    .map(([label, re]) => ({ label, index: text.search(re) }))
    .filter((x) => x.index >= 0)
    .sort((a, b) => a.index - b.index)
    .map((x) => x.label);
  const accessories: [string, RegExp][] = [
    ['Front cap', /\bfront\s+(?:lens\s+)?cap\b/i],
    ['Rear cap', /\brear\s+(?:lens\s+)?cap\b/i],
    ['Lens hood', /\b(?:lens\s+)?hood\b/i],
    ['Case', /\bcase\b/i],
    ['Box', /\bbox\b/i],
    ['Strap', /\bstrap\b/i],
    ['Battery', /\bbattery\b/i],
    ['Charger', /\bcharger\b/i],
    ['Manual', /\binstruction\s+manual\b/i],
  ];
  const shipping: [string, RegExp][] = [
    ['追跡の記述', /\btrack(?:ed|ing)\b/i],
    ['国際配送の記述', /\b(?:international|worldwide)\b/i],
    ['関税の記述', /\b(?:customs|duties|import tax)\b/i],
    ['発送日数の記述', /\b(?:handling time|business days)\b/i],
    ['配送業者の記述', /\b(?:DHL|FedEx|EMS|SpeedPAK|USPS)\b/i],
  ];
  return descriptionStudySchema.parse({
    source,
    capturedAt,
    sections,
    optics,
    accessories: accessories.filter(([, r]) => r.test(text)).map(([label]) => label),
    shippingPatterns: shipping.filter(([, r]) => r.test(text)).map(([label]) => label),
  });
}
export function listingTotal(
  price: string | null,
  currency: string | null,
  shipping: string | null,
  shippingCurrency: string | null
) {
  return price !== null && shipping !== null && currency && currency === shippingCurrency
    ? new Decimal(price).plus(shipping).toFixed(2)
    : null;
}

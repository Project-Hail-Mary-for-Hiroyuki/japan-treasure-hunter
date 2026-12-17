// Loaded only by the isolated Playwright web server. No production code has a fixture mode.
const path = require('node:path');
const { PassThrough } = require('node:stream');
const childProcess = require('node:child_process');
if (!process.env.JTH_DATA_DIR || !path.basename(process.env.JTH_DATA_DIR).startsWith('jth-e2e-'))
  throw new Error('E2E fixture requires a dedicated temporary DB');
const originalExec = childProcess.execFile;
childProcess.execFile = function (file, args, options, callback) {
  if (path.basename(file) !== 'ebay-keychain') return originalExec.apply(this, arguments);
  const stdin = new PassThrough();
  queueMicrotask(() => {
    if (args[0] === 'read')
      callback(null, JSON.stringify({ clientId: 'E2E-ID', clientSecret: 'E2E-SECRET' }));
    else if (args[0] === 'status') callback(null, JSON.stringify({ configured: true }));
    else callback(new Error('Keychain writes are disabled in E2E'));
  });
  return { stdin };
};
// Preserve Node's stdout/stderr result contract for existing OCR promisify(execFile).
const custom = require('node:util').promisify.custom;
childProcess.execFile[custom] = originalExec[custom];
require('node:module').syncBuiltinESMExports();
const originalFetch = globalThis.fetch;
const sellerRounds = new Map();
function sellerItem(id, username, price) {
  return {
    itemId: `v1|${id}|0`,
    title: `SYNTHETIC Canon EF-M 22mm F2 STM ${id}`,
    itemWebUrl: `https://www.ebay.com/itm/${id}`,
    price: { value: String(price), currency: 'USD' },
    condition: 'Used',
    seller: { username, feedbackPercentage: '99.5', feedbackScore: 200 },
    itemLocation: { country: 'JP' },
    buyingOptions: ['FIXED_PRICE'],
  };
}
globalThis.fetch = async (input, init) => {
  const url = new URL(
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  );
  if (!url.hostname.endsWith('ebay.com')) return originalFetch(input, init);
  if (url.href === 'https://api.ebay.com/identity/v1/oauth2/token')
    return Response.json({ access_token: 'E2E-TOKEN', expires_in: 7200 });
  if (
    url.origin === 'https://api.ebay.com' &&
    url.pathname === '/buy/browse/v1/item_summary/search' &&
    url.searchParams.has('filter')
  ) {
    const username = url.searchParams.get('filter').match(/^sellers:\{([A-Za-z0-9_.-]+)\}$/)?.[1];
    if (username === 'synthetic_reference')
      return Response.json({
        total: 1,
        itemSummaries: [
          {
            ...sellerItem('999000000031', username, 89),
            title: '[Near Mint] Canon EF 50mm F1.8 STM Lens From Japan',
            image: { imageUrl: 'https://i.ebayimg.com/images/g/synthetic/s-l500.jpg' },
            shippingOptions: [{ shippingCost: { value: '10', currency: 'USD' } }],
          },
        ],
      });
    if (!['synthetic_seller_a', 'synthetic_seller_b'].includes(username))
      return Response.json({ error: 'unknown fixture seller' }, { status: 400 });
    const round = sellerRounds.get(username) || 0;
    sellerRounds.set(username, round + 1);
    const items =
      username === 'synthetic_seller_a'
        ? round === 0
          ? [sellerItem('999000000011', username, 129), sellerItem('999000000012', username, 139)]
          : [
              sellerItem('999000000011', username, 99),
              sellerItem('999000000012', username, 139),
              sellerItem('999000000013', username, 119),
            ]
        : round === 0
          ? [sellerItem('999000000021', username, 118)]
          : [];
    return Response.json({ total: items.length, itemSummaries: items });
  }
  if (
    url.origin === 'https://api.ebay.com' &&
    url.pathname === '/buy/browse/v1/item/get_item_by_legacy_id'
  ) {
    const id = url.searchParams.get('legacy_item_id');
    if (id === '999000000031')
      return Response.json({
        itemId: `v1|${id}|0`,
        legacyItemId: id,
        seller: { username: 'synthetic_reference' },
        description:
          'Exterior: clean. Optics: No fungus. Haze: slight. Dust: yes. Scratch: unknown. Separation: none. Accessories: front cap and rear cap. Shipping: DHL worldwide tracking.',
        shippingOptions: [{ shippingCost: { value: '10', currency: 'USD' } }],
        returnTerms: { returnsAccepted: true },
        image: { imageUrl: 'https://i.ebayimg.com/images/g/synthetic/s-l500.jpg' },
        additionalImages: [{ imageUrl: 'https://i.ebayimg.com/images/g/synthetic2/s-l500.jpg' }],
      });
    if (!/^99900000000[12]$/.test(id || ''))
      return Response.json({ error: 'synthetic not found' }, { status: 404 });
    return Response.json({
      itemId: `v1|${id}|0`,
      legacyItemId: id,
      title: `SYNTHETIC Canon EF-M 22mm F2 STM ${id}`,
      price: { value: id.endsWith('1') ? '129' : '139', currency: 'USD' },
      condition: 'Used',
      seller: { username: 'synthetic_japan', feedbackPercentage: '99.5', feedbackScore: 200 },
      itemLocation: { country: 'JP' },
      buyingOptions: ['FIXED_PRICE'],
      estimatedAvailabilities: [{ estimatedAvailabilityStatus: 'IN_STOCK' }],
    });
  }
  throw new Error('Unexpected eBay request blocked by E2E fixture');
};

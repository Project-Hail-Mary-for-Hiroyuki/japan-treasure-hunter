// Public store display names/URLs checked on 2026-10-03. Store slugs are NOT Seller IDs.
// These are editable registration suggestions; never insert a guessed account into the DB.
export const referenceSellerCandidates = [
  {
    name: 'UsedPhotoPro / Roberts Camera',
    officialName: 'UsedPhotoPro',
    storeUrl: 'https://www.ebay.com/str/robertscamera',
  },
  {
    name: 'The Camera Outlet',
    officialName: 'The Camera Outlet',
    storeUrl: 'https://www.ebay.com/str/kehcameraoutlet',
  },
  {
    name: 'LCC-CAMERA JAPAN',
    officialName: 'LCC-CAMERA JAPAN',
    storeUrl: 'https://www.ebay.com/str/lcccamera',
  },
  {
    name: 'JAPAN Professional Camera Store',
    officialName: 'JAPAN Professional Camera Store',
    storeUrl: 'https://www.ebay.com/str/kwcamerastorejp',
  },
  {
    name: 'ADO CAMERA',
    officialName: 'ADO CAMERA [JAPAN WEB SHOP]',
    storeUrl: 'https://www.ebay.com/str/adojapan130',
  },
  {
    name: 'kaho_camera',
    officialName: 'kaho_camera',
    storeUrl: 'https://www.ebay.com/str/kahocamera',
  },
].map((x) => ({
  ...x,
  sellerUsername: null,
  verification: '要確認',
  checkedAt: '2026-10-03',
  tags: ['Reference Seller', 'Camera', 'Lens', 'Listing Study', 'Pricing Study'],
}));
export const referenceTags = [
  'Reference Seller',
  'Japan Exporter',
  'Camera',
  'Lens',
  'High Feedback',
  'Listing Study',
  'Pricing Study',
  'Condition Description',
  'Used Camera',
  'Junk / As-Is',
];

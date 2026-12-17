import type { CameraModel } from './camera';
import type { DemandInput } from './demand';

export type DemandTheme = {
  id: string;
  category: DemandInput['category'];
  query: string;
  brand: string;
  model: string;
  condition: DemandInput['condition'];
  basis: string;
};

const fixed: DemandTheme[] = [
  {
    id: 'watch-seiko-vintage-quartz',
    category: '腕時計',
    query: 'SEIKO vintage quartz watch',
    brand: 'SEIKO',
    model: '',
    condition: '中古',
    basis: '広い入口：ヴィンテージ・クオーツ',
  },
  {
    id: 'watch-seiko-dolce',
    category: '腕時計',
    query: 'SEIKO DOLCE watch',
    brand: 'SEIKO',
    model: 'DOLCE',
    condition: '中古',
    basis: 'シリーズ単位の入口',
  },
  {
    id: 'watch-citizen-vintage-quartz',
    category: '腕時計',
    query: 'CITIZEN vintage quartz watch',
    brand: 'CITIZEN',
    model: '',
    condition: '中古',
    basis: '広い入口：ヴィンテージ・クオーツ',
  },
  {
    id: 'pen-pilot-mechanical',
    category: '筆記具',
    query: 'PILOT vintage mechanical pencil',
    brand: 'PILOT',
    model: '',
    condition: '中古',
    basis: '広い入口：旧型シャープペン',
  },
  {
    id: 'pen-sailor-1911',
    category: '筆記具',
    query: 'SAILOR 1911 fountain pen',
    brand: 'SAILOR',
    model: '1911',
    condition: '中古',
    basis: 'シリーズ単位の入口',
  },
  {
    id: 'pen-uni-mechanical',
    category: '筆記具',
    query: 'Mitsubishi Uni vintage mechanical pencil',
    brand: 'Mitsubishi Uni',
    model: '',
    condition: '中古',
    basis: '広い入口：旧型シャープペン',
  },
  {
    id: 'camera-canon-mirrorless',
    category: 'カメラ・レンズ',
    query: 'Canon mirrorless camera Japan',
    brand: 'Canon',
    model: '',
    condition: '中古',
    basis: '広い入口：ミラーレス',
  },
  {
    id: 'camera-nikon-vintage-lens',
    category: 'カメラ・レンズ',
    query: 'Nikon vintage lens Japan',
    brand: 'Nikon',
    model: '',
    condition: '中古',
    basis: '広い入口：オールドレンズ',
  },
  {
    id: 'camera-olympus-film',
    category: 'カメラ・レンズ',
    query: 'Olympus film camera Japan',
    brand: 'Olympus',
    model: '',
    condition: '中古',
    basis: '広い入口：フィルムカメラ',
  },
];

export function demandThemeSuggestions(cameras: CameraModel[]): DemandTheme[] {
  const fromCatalog = cameras
    .slice()
    .sort(
      (a, b) =>
        (b.year ?? 0) - (a.year ?? 0) ||
        a.brand.localeCompare(b.brand) ||
        a.model.localeCompare(b.model)
    )
    .slice(0, 20)
    .map((c) => ({
      id: 'catalog-' + c.id,
      category: 'カメラ・レンズ' as const,
      query: `${c.brand} ${c.model}`,
      brand: c.brand,
      model: c.model,
      condition: '中古' as const,
      basis: `機種データベース：${c.type}${c.year ? ` / ${c.year}年発売` : ''}`,
    }));
  const seen = new Set<string>();
  return [...fromCatalog, ...fixed].filter((x) => {
    const k = [x.category, x.query].join('|').normalize('NFKC').toUpperCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

import Papa from 'papaparse';
import { emptyProduct, productInput, type Dataset } from '../lib/model';
import { AppError, createProduct } from './repository';
import { sqlite } from './db';
export function previewCsv(csv: string) {
  if (csv.length > 1_000_000) throw new AppError('CSVは1MB以下にしてください');
  const parsed = Papa.parse<Record<string, string>>(csv.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
  });
  if (parsed.errors.length) throw new AppError('CSVの列数や引用符を確認してください');
  if (!parsed.meta.fields?.includes('name'))
    throw new AppError('name列が必要です。CSVテンプレートを使用してください');
  if (parsed.data.length > 200) throw new AppError('一度に登録できるのは200件です');
  const allowed = [
    'name',
    'category',
    'brand',
    'model',
    'variant',
    'price',
    'domesticShipping',
    'purchaseFee',
    'url',
    'notes',
  ];
  if (parsed.meta.fields.some((k) => !allowed.includes(k)))
    throw new AppError('対応しない列があります。テンプレートの列名を使用してください');
  return parsed.data.map((row, i) => {
    const result = productInput.safeParse({
      ...emptyProduct,
      ...Object.fromEntries(Object.entries(row).filter(([, v]) => v !== '')),
    });
    if (!result.success)
      throw new AppError(`${i + 2}行目: ${result.error.issues.map((x) => x.message).join(' / ')}`);
    return result.data;
  });
}
export function importCsv(csv: string) {
  const rows = previewCsv(csv);
  return sqlite().transaction(() => rows.map((x) => createProduct(x)))();
}
export function exportCsv(data: Pick<Dataset, 'products'>) {
  return (
    '\uFEFF' +
    Papa.unparse(
      data.products.map((p) => ({
        name: p.name,
        category: p.category,
        brand: p.brand,
        model: p.model,
        variant: p.variant,
        price: p.price,
        domesticShipping: p.domesticShipping,
        purchaseFee: p.purchaseFee,
        url: p.url,
        notes: p.notes,
      })),
      { escapeFormulae: true }
    )
  );
}

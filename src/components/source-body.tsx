import { z } from 'zod';
import { soldBatchSchema } from '@/lib/sold-import';
const extraction = z.object({
  type: z.literal('screenshot-import'),
  engine: z.string(),
  rawText: z.string(),
  candidates: z.array(z.object({ field: z.string(), value: z.string(), evidence: z.string() })),
  reviewedValues: z.record(z.string(), z.unknown()),
});
const labels: Record<string, string> = {
  name: '商品名',
  brand: 'メーカー',
  model: '型番',
  price: '国内価格',
  domesticShipping: '国内送料',
  condition: '商品状態',
  category: 'カテゴリー',
};
export function SourceBody({ raw }: { raw: string }) {
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return <pre>{raw}</pre>;
  }
  const batch = soldBatchSchema.safeParse(input);
  if (batch.success)
    return (
      <>
        <p>Sold検索から取り込んだ未確認の原資料です。確認後もこの原文は変更しません。</p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>抽出した商品名</th>
                <th>価格候補</th>
                <th>販売日候補</th>
              </tr>
            </thead>
            <tbody>
              {batch.data.rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.title}</td>
                  <td>
                    {r.currency ?? '通貨不明'} {r.price ?? '不明'}
                  </td>
                  <td>{r.soldDate ?? '不明'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>取り込み時の文章</h3>
        <pre>{batch.data.text}</pre>
        {batch.data.ocr && (
          <>
            <h3>画像から読み取った元の文章</h3>
            <pre>{batch.data.ocr.rawText}</pre>
            <small>{batch.data.ocr.engine}</small>
          </>
        )}
      </>
    );
  const result = extraction.safeParse(input);
  if (!result.success) return <pre>{raw}</pre>;
  const data = result.data;
  return (
    <>
      <p className="small muted">
        Mac内の文字認識による候補です。候補の保存後も商品同定は推定として扱います。
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>項目</th>
              <th>抽出候補（推定）</th>
              <th>人間が確認・修正した登録値</th>
            </tr>
          </thead>
          <tbody>
            {data.candidates.map((c, i) => (
              <tr key={i}>
                <td>{labels[c.field] ?? c.field}</td>
                <td>
                  {c.value}
                  <small>画像の文字：{c.evidence}</small>
                </td>
                <td>
                  {typeof data.reviewedValues[c.field] === 'string'
                    ? (data.reviewedValues[c.field] as string)
                    : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>読み取った全文</h3>
      <pre>{data.rawText}</pre>
      <small>{data.engine}</small>
    </>
  );
}

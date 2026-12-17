import { z } from 'zod';
export const ocrSchema = z.object({
  engine: z.string().max(200),
  lines: z
    .array(
      z.object({
        text: z.string().max(3000),
        confidence: z.number().min(0).max(1),
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
      })
    )
    .max(2000),
});
export type Ocr = z.infer<typeof ocrSchema>;
export type ExtractedField =
  'name' | 'brand' | 'model' | 'price' | 'domesticShipping' | 'condition' | 'category';
export type Suggestion = {
  field: ExtractedField;
  value: string;
  evidence: string;
  line: number;
  confidence: number;
  status: '推定';
};
export type ScreenshotDraft = {
  id: string;
  createdAt: string;
  expiresAt: string;
  engine: string;
  rawText: string;
  lines: Ocr['lines'];
  candidates: Suggestion[];
  warnings: string[];
};
const makers: [RegExp, string, string][] = [
  [/\bSONY\b|ソニー/i, 'Sony', 'カメラ・レンズ'],
  [/\bSIGMA\b|シグマ/i, 'Sigma', 'カメラ・レンズ'],
  [/\bSEIKO\b|セイコー/i, 'SEIKO', '腕時計'],
  [/\bCITIZEN\b|シチズン/i, 'CITIZEN', '腕時計'],
  [/\bPILOT\b|パイロット/i, 'PILOT', '筆記具'],
  [/\bSAILOR\b|セーラー/i, 'SAILOR', '筆記具'],
  [/\bPLATINUM\b|プラチナ万年筆/i, 'PLATINUM', '筆記具'],
  [/MITSUBISHI|三菱|\bUNI\b/i, 'Mitsubishi Uni', '筆記具'],
  [/\bCANON\b|キヤノン|キャノン/i, 'Canon', 'カメラ・レンズ'],
  [/\bNIKON\b|ニコン/i, 'Nikon', 'カメラ・レンズ'],
  [/\bOLYMPUS\b|オリンパス/i, 'Olympus', 'カメラ・レンズ'],
  [/\bPENTAX\b|ペンタックス/i, 'Pentax', 'カメラ・レンズ'],
  [/\bMINOLTA\b|ミノルタ/i, 'Minolta', 'カメラ・レンズ'],
];

/** 文字認識値の整理だけを行う。認識信頼値は「同一商品の確率」ではない。 */
export function extractScreenshot(ocr: Ocr) {
  const candidates: Suggestion[] = [],
    warnings: string[] = [];
  const lines = ocr.lines.map((l) => l.text.normalize('NFKC').replace(/[‐‑‒–—−]/g, '-'));
  const add = (field: ExtractedField, value: string, index: number) => {
    if (!candidates.some((x) => x.field === field && x.value === value))
      candidates.push({
        field,
        value,
        evidence: ocr.lines[index].text,
        line: index,
        confidence: ocr.lines[index].confidence,
        status: '推定',
      });
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/おすすめ|関連商品|こちらも|似ている商品/.test(line)) {
      warnings.push(
        'おすすめ・関連商品の表示があります。別商品の価格や型番が混ざっていないか確認してください。'
      );
      break;
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const [pattern, brand, category] of makers)
      if (pattern.test(line)) {
        add('brand', brand, i);
        add('category', category, i);
        if (
          line.length > brand.length + 3 &&
          !/ブランド|検索|カテゴリー|カテゴリ|フォロー/.test(line)
        )
          add('name', line.slice(0, 200), i);
      }
    // SEIKO case/movement codes and several explicit pen identifiers only.
    // Never repair O/0, I/1, B/8 or infer omitted suffixes.
    for (const match of line.matchAll(
      /\b(?:\d[A-Z\d]{3}\s*-\s*\d[A-Z\d]{3}|H\s*-\s*\d{4}|M\d\s*-\s*\d{4})\b/gi
    ))
      add('model', match[0].replace(/\s/g, '').toUpperCase(), i);
    if (/\bEOS\s+M(?:\d+|\s+Mark\s+\w+)?\b/i.test(line)) {
      const match = line.match(/\bEOS\s+M(?:\d+|\s+Mark\s+\w+)?\b/i)!;
      add('model', match[0].replace(/\s+/g, ' '), i);
    }
    // Keep explicit mount/family designations and optical suffixes. A family alone is not a model.
    const lens =
      /\b(?:EF-S|EF-M|EF|RF|FE|E|Z|F)\s+\d{1,3}(?:-\d{1,3})?\s*mm\s+F\/?\d(?:\.\d)?(?:-\d(?:\.\d)?)?(?:\s+(?:IS|STM|USM|OSS|VR|II|III|G|GM|S|L))*(?![\w.-])/gi;
    for (const match of line.matchAll(lens))
      add('model', match[0].toUpperCase().replace(/\s+/g, ' '), i);
    for (const match of line.matchAll(
      /\b\d{1,3}(?:-\d{1,3})?\s*mm\s+F\/?\d(?:\.\d)?\s+(?:DG DN|DC DN)(?:\s+(?:ART|CONTEMPORARY|SPORTS))?\b/gi
    ))
      add('model', match[0].toUpperCase().replace(/\s+/g, ' '), i);
    for (const match of line.matchAll(/\bMYU\s+(?:701|STRIPE|90)\b/gi))
      add('model', match[0].toUpperCase().replace(/\s+/g, ' '), i);
    if (/\bSEIKO\b|セイコー/i.test(line))
      for (const match of line.matchAll(
        /\b(?:SARB|SBDC|SBDX|SBBN|SBGX|SBGA|SRP|SRPD|SKX|SNK)\d{3,4}\b/gi
      ))
        add('model', match[0].toUpperCase(), i);
    if (/1911|7223系/.test(line))
      warnings.push(
        'シリーズ名だけでは同一商品の判定はできません。サイズ・仕様・刻印を追加確認してください。'
      );
    const context = (lines[i - 1] ?? '') + ' ' + line;
    const excluded =
      /月々|分割|ポイント|クーポン|割引|還元|参考価格|定価|希望価格|値引|値下げ前/.test(context);
    const amounts = [
      ...line.matchAll(/[¥￥]\s*(\d{1,3}(?:,\d{3})+|\d+)(?![\d,])|(\d{1,3}(?:,\d{3})+|\d+)\s*円/g),
    ];
    if (!excluded)
      for (const match of amounts) {
        const price = (match[1] ?? match[2]).replace(/,/g, '');
        if (price.length > 9) continue;
        if (/送料|配送料/.test(context) && !/送料込み|送料込|送料無料/.test(context))
          add('domesticShipping', price, i);
        else add('price', price, i);
      }
    if (
      /送料込み|送料込|送料無料|送料出品者負担|配送料.*出品者負担/.test(line) &&
      !/着払い|購入者負担/.test(line)
    )
      add('domesticShipping', '0', i);
    if (/着払い|購入者負担/.test(line))
      warnings.push('購入者負担の送料を確認してください。画像に金額がなければ別途入力が必要です。');
    if (/ジャンク|故障|部品取り|動作しない|不動品/.test(line))
      add('condition', '故障・部品取り', i);
    else if (/新品[、・\s]*未使用|新品未使用/.test(line)) add('condition', '新品', i);
    // 出品者の「動作確認済み」は動作保証としない。
    else if (/傷|汚れ|中古|動作確認|未使用に近い|状態/.test(line))
      add('condition', '中古・未確認', i);
  }
  for (const field of ['name', 'model', 'price'] as const) {
    const count = candidates.filter((x) => x.field === field).length;
    if (!count)
      warnings.push(
        {
          name: '商品名を特定できません。画像のタイトルを確認して入力してください。',
          model: '型番が見つかりません。裏蓋・刻印・商品説明を追加確認してください。',
          price: '商品価格を特定できません。分割払い額や送料と区別して入力してください。',
        }[field]
      );
    else if (count > 1)
      warnings.push(
        `${{ name: '商品名', model: '型番', price: '商品価格' }[field]}の候補が複数あります。採用する値を選んでください。`
      );
  }
  if (!candidates.some((x) => x.field === 'domesticShipping'))
    warnings.push('国内送料は不明です。0円と決めず、配送条件を確認してください。');
  if (ocr.lines.some((x) => x.confidence < 0.6))
    warnings.push(
      '読み取りに自信のない文字があります。特に0/O・1/I・8/Bを画像と照合してください。'
    );
  warnings.push(
    '文字認識から真贋・動作・同一型番は確認できません。登録後も商品同定は推定のままです。'
  );
  return {
    candidates: candidates.slice(0, 100),
    warnings: [...new Set(warnings)],
    rawText: ocr.lines
      .map((x) => x.text)
      .join('\n')
      .slice(0, 50000),
  };
}

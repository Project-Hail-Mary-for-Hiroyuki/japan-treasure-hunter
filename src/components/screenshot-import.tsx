'use client';
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, ScanText, Check, AlertTriangle, X, LoaderCircle } from 'lucide-react';
import type { ProductInput } from '@/lib/model';
import type { ScreenshotDraft, ExtractedField } from '@/lib/screenshot';
import { Panel, Badge } from './ui';
const fields: [ExtractedField, string][] = [
  ['name', '商品名'],
  ['brand', 'メーカー'],
  ['model', '型番'],
  ['category', 'カテゴリー'],
  ['price', '国内商品価格'],
  ['domesticShipping', '国内送料'],
  ['condition', '商品状態'],
];
const imageData = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('画像ファイルを読み込めませんでした'));
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(file);
  });
async function api(path: string, body: unknown) {
  const response = await fetch('/api/screenshot' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-JTH-Request': '1' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '文字認識に失敗しました');
  return data;
}
export function ScreenshotImport({
  onApply,
  onClear,
  onBusy,
  hasApplied,
  disabled,
  onPreview,
}: {
  onPreview: (url: string) => void;
  onApply: (patch: Partial<ProductInput>, id: string) => void;
  onClear: () => void;
  onBusy: (busy: boolean) => void;
  hasApplied: boolean;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<ScreenshotDraft | null>(null),
    [preview, setPreview] = useState(''),
    [error, setError] = useState(''),
    [reading, setReading] = useState(false),
    [picks, setPicks] = useState<Record<string, string>>({}),
    [expanded, setExpanded] = useState(true);
  const lock = useRef(false),
    mounted = useRef(true),
    urlRef = useRef('');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      URL.revokeObjectURL(urlRef.current);
    };
  }, []);
  useEffect(() => {
    onBusy(reading || (!!draft && !hasApplied));
  }, [reading, draft, hasApplied, onBusy]);
  async function recognize(file?: File) {
    if (!file || lock.current || disabled || hasApplied || draft) return;
    setError('');
    if (file.size > 10_000_000) {
      setError('画像は10MB以下にしてください');
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('PNG・JPEG・WebPの画像を選択してください');
      return;
    }
    lock.current = true;
    setReading(true);
    URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(file);
    setPreview(urlRef.current);
    onPreview(urlRef.current);
    try {
      const result = (await api('', { base64: await imageData(file) })) as ScreenshotDraft;
      if (!mounted.current) {
        void api('/' + result.id + '/discard', {}).catch(() => {});
        return;
      }
      setDraft(result);
      const initial: Record<string, string> = {};
      for (const [field] of fields) {
        const candidates = result.candidates.filter((c) => c.field === field);
        initial[field] = candidates.length === 1 ? candidates[0].value : '';
      }
      setPicks(initial);
      setExpanded(true);
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : '読み取りに失敗しました');
    } finally {
      lock.current = false;
      if (mounted.current) setReading(false);
    }
  }
  async function clear() {
    if (draft)
      try {
        await api('/' + draft.id + '/discard', {});
      } catch {
        setError('読み取り結果を破棄できませんでした。再度お試しください');
        return;
      }
    setDraft(null);
    setPreview('');
    onPreview('');
    setPicks({});
    setError('');
    onClear();
  }
  return (
    <Panel
      className="screenshot-import"
      title="スクリーンショットから入力"
      action={<Badge tone="green">Mac内で文字認識</Badge>}
    >
      <p className="panel-description">
        商品名・価格・説明が写った画面を選びます。読み取った候補を確認して、下の入力欄に反映できます。
      </p>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!draft && (
        <div
          className={'screenshot-drop ' + (reading ? 'reading' : '')}
          tabIndex={0}
          role="group"
          aria-label="画像のドロップ・貼り付け領域"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void recognize(e.dataTransfer.files[0]);
          }}
          onPaste={(e) => {
            const file = [...e.clipboardData.items]
              .find((x) => x.type.startsWith('image/'))
              ?.getAsFile();
            if (file) {
              e.preventDefault();
              void recognize(file);
            }
          }}
        >
          {reading ? (
            <>
              <LoaderCircle className="spin" size={27} />
              <strong>画面の文字を読み取っています…</strong>
              <span>通常は数秒。外部サービスへ画像を送信しません。</span>
            </>
          ) : (
            <>
              <ImagePlus size={28} />
              <strong>ここに画像をドロップ</strong>
              <span>この枠をクリックして ⌘V で貼り付けもできます</span>
              <label className="button secondary">
                画像を選んで読み取る
                <input
                  type="file"
                  aria-label="登録用スクリーンショット"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  disabled={disabled || reading}
                  onChange={(e) => {
                    void recognize(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              <small>PNG・JPEG・WebP / 10MB以下。1商品ずつ、タイトルと価格が読める大きさで。</small>
            </>
          )}
        </div>
      )}
      {draft && (
        <>
          <div className="screenshot-result-head">
            <span>
              <ScanText size={17} />
              {hasApplied ? '候補を入力欄に反映しました' : '読み取り結果を確認してください'}
            </span>
            <div>
              <button className="text-button" type="button" onClick={() => setExpanded(!expanded)}>
                {expanded ? '折りたたむ' : '結果を開く'}
              </button>
              <button
                className="text-button"
                type="button"
                disabled={disabled}
                onClick={() => void clear()}
              >
                <X size={14} />
                破棄
              </button>
            </div>
          </div>
          {expanded && (
            <>
              <div className="screenshot-review">
                <a className="screenshot-preview" href={preview} target="_blank" rel="noreferrer">
                  <img src={preview} alt="登録前に照合するスクリーンショット" />
                  <small>クリックして拡大</small>
                </a>
                <div className="extracted-fields">
                  {fields.map(([key, label]) => {
                    const choices = draft.candidates.filter((c) => c.field === key);
                    const chosen = choices.find((x) => x.value === picks[key]);
                    return (
                      <div className="extracted-field" key={key}>
                        <label htmlFor={'extracted-' + key}>
                          {label}
                          <Badge>{choices.length ? '推定' : '不明'}</Badge>
                        </label>
                        <select
                          id={'extracted-' + key}
                          aria-label={'読み取り候補：' + label}
                          value={picks[key] ?? ''}
                          disabled={hasApplied}
                          onChange={(e) => setPicks({ ...picks, [key]: e.target.value })}
                        >
                          <option value="">
                            {choices.length
                              ? '反映しない・下の欄で手入力'
                              : '読み取れませんでした・手入力'}
                          </option>
                          {choices.map((c) => (
                            <option value={c.value} key={c.value}>
                              {c.value}
                              {key === 'price' || key === 'domesticShipping' ? '円' : ''}
                            </option>
                          ))}
                        </select>
                        {chosen && (
                          <small className="extraction-evidence">
                            画像内の文字：{chosen.evidence}
                          </small>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="extraction-warnings">
                {draft.warnings.map((w) => (
                  <p key={w}>
                    <AlertTriangle size={14} />
                    {w}
                  </p>
                ))}
              </div>
              <details className="source-detail">
                <summary>読み取った全文を見る</summary>
                <pre>{draft.rawText}</pre>
              </details>
              {!hasApplied && (
                <div className="screenshot-apply">
                  <p>
                    選んだ候補で下の入力欄を更新します。未読の価格・送料は空欄にします。修正後に画像との照合チェックを入れて登録してください。
                  </p>
                  <button
                    type="button"
                    className="button primary"
                    disabled={disabled}
                    onClick={() => {
                      const patch: Partial<ProductInput> = {
                        name: picks.name || '',
                        brand: picks.brand || '',
                        model: picks.model || '',
                        price: picks.price || null,
                        domesticShipping: picks.domesticShipping || null,
                        condition: (picks.condition || '中古・未確認') as ProductInput['condition'],
                        identity: picks.model ? '推定' : '不明',
                        identityEvidence: '',
                        notes: draft.rawText.slice(0, 10000),
                      };
                      if (picks.category)
                        patch.category = picks.category as ProductInput['category'];
                      onApply(patch, draft.id);
                      setExpanded(false);
                    }}
                  >
                    <Check size={16} />
                    候補を入力欄に反映する
                  </button>
                </div>
              )}
            </>
          )}
          <small className="screenshot-privacy">
            登録すると画像・読み取り原文・抽出候補・修正後の値を一緒に保存します。未登録の読み取り結果は24時間後の次の読み取り時に削除します。
          </small>
        </>
      )}
    </Panel>
  );
}

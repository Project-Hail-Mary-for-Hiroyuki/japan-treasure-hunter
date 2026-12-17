'use client';
import { CameraPicker, CameraStateFields } from './camera-fields';
import { operationCondition } from '@/lib/camera';
import { useState } from 'react';
import { ArrowLeft, ArrowRight, FileText } from 'lucide-react';
import { emptyProduct, conditions, identities, type ProductInput } from '@/lib/model';
import { Field, SectionHead, Panel, Steps } from './ui';
import { ScreenshotImport } from './screenshot-import';
const templates = [
  ['SEIKO DOLCE 8J41-6140', 'SEIKO', '8J41-6140', '腕時計'],
  ['SEIKO 7015-6010', 'SEIKO', '7015-6010', '腕時計'],
  ['SAILOR 1911', 'SAILOR', '', '筆記具'],
  ['PILOT H-2085', 'PILOT', 'H-2085', '筆記具'],
  ['Mitsubishi Uni M4-1052', 'Mitsubishi Uni', 'M4-1052', '筆記具'],
  ['Canon EOS M（初代）', 'Canon', 'EOS M', 'カメラ・レンズ'],
];
export function ProductForm({
  initial,
  category,
  onSave,
  onCancel,
  busy,
  createMode = false,
  images = [],
}: {
  images?: { url: string; description: string }[];
  createMode?: boolean;
  initial?: ProductInput;
  category?: ProductInput['category'];
  onSave: (v: ProductInput, importId?: string) => Promise<boolean>;
  onCancel: () => void;
  busy: boolean;
}) {
  const [v, set] = useState<ProductInput>(
    initial ?? { ...emptyProduct, category: category ?? '腕時計' }
  );
  const [importId, setImportId] = useState<string>(),
    [reviewed, setReviewed] = useState(false),
    [recognizing, setRecognizing] = useState(false);
  const [preview, setPreview] = useState('');
  const [beforeImport, setBeforeImport] = useState<ProductInput | null>(null);
  function field<K extends keyof ProductInput>(key: K, value: ProductInput[K]) {
    set((old) => ({
      ...old,
      [key]: value,
      ...(['brand', 'model', 'category'].includes(key)
        ? { catalogId: undefined, identity: '推定' as const, identityEvidence: '' }
        : {}),
      ...(key === 'category' && value !== 'カメラ・レンズ' ? { cameraState: undefined } : {}),
    }));
    setReviewed(false);
  }
  return (
    <>
      <button className="back" onClick={onCancel}>
        <ArrowLeft size={16} />
        戻る
      </button>
      <SectionHead
        eyebrow="NEW DISCOVERY"
        title={initial && !createMode ? '商品情報を編集' : '気になる商品を、ひとつ。'}
        description="写真の刻印や型番を確かめながら、調査の入口をつくりましょう。"
      />
      {!initial && (
        <>
          <Steps />
          <ScreenshotImport
            onPreview={setPreview}
            disabled={busy}
            hasApplied={!!importId}
            onBusy={setRecognizing}
            onApply={(patch, id) => {
              setBeforeImport(v);
              set((old) => ({ ...old, ...patch, catalogId: undefined, cameraState: undefined }));
              setImportId(id);
              setReviewed(false);
            }}
            onClear={() => {
              if (beforeImport) set(beforeImport);
              setBeforeImport(null);
              setImportId(undefined);
              setReviewed(false);
            }}
          />
        </>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!recognizing && (!importId || reviewed)) await onSave(v, importId);
        }}
      >
        <div className="form-layout">
          <div className="stack">
            <Panel title="01　商品の基本情報">
              {!initial && !importId && (
                <div className="template-row">
                  <span className="muted">入力例からはじめる</span>
                  <select
                    aria-label="入力例"
                    defaultValue=""
                    onChange={(e) => {
                      const t = templates[Number(e.target.value)];
                      if (t)
                        set({
                          ...emptyProduct,
                          name: t[0],
                          brand: t[1],
                          model: t[2],
                          category: t[3] as ProductInput['category'],
                        });
                    }}
                  >
                    <option value="" disabled>
                      商品名の入力例を選択
                    </option>
                    {templates.map((t, i) => (
                      <option value={i} key={t[0]}>
                        {t[0]}
                      </option>
                    ))}
                  </select>
                  <small>名前だけを入力します。実売情報や真贋を保証するものではありません。</small>
                </div>
              )}
              <div className="form-grid">
                <Field label="商品名" wide>
                  <input
                    required
                    value={v.name}
                    onChange={(e) => field('name', e.target.value)}
                    placeholder="例：SEIKO DOLCE 8J41-6140"
                    maxLength={200}
                  />
                </Field>
                <Field label="カテゴリー">
                  <select
                    value={v.category}
                    onChange={(e) => field('category', e.target.value as ProductInput['category'])}
                  >
                    {['腕時計', '筆記具', 'カメラ・レンズ'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </Field>
                {v.category === 'カメラ・レンズ' && (
                  <div className="wide">
                    <CameraPicker
                      catalogId={v.catalogId}
                      brand={v.brand}
                      model={v.model}
                      onDetach={() => field('catalogId', undefined)}
                      onSelect={(m) => {
                        set((old) => ({
                          ...old,
                          name: `${m.brand} ${m.model}`,
                          brand: m.brand,
                          model: m.model,
                          catalogId: m.id,
                          identity: '推定',
                          identityEvidence: '',
                        }));
                        setReviewed(false);
                      }}
                    />
                  </div>
                )}
                <Field label="メーカー">
                  <input
                    value={v.brand}
                    onChange={(e) => field('brand', e.target.value)}
                    placeholder="SEIKO"
                  />
                </Field>
                <Field label="型番" hint="シリーズ名だけでなく、刻印された識別番号を記録。">
                  <input
                    value={v.model}
                    onChange={(e) => field('model', e.target.value)}
                    placeholder="8J41-6140"
                  />
                </Field>
                <Field
                  label="仕様・バリエーション"
                  hint="文字盤、色、サイズ、ペン先、マウントなど。"
                >
                  <input
                    value={v.variant}
                    onChange={(e) => field('variant', e.target.value)}
                    placeholder="例：白文字盤・純正ブレス"
                  />
                </Field>
                <Field label="商品状態">
                  <select
                    disabled={!!v.cameraState}
                    value={v.condition}
                    onChange={(e) =>
                      field('condition', e.target.value as ProductInput['condition'])
                    }
                  >
                    {conditions.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </Field>
                <Field label="販売まで待てる期間">
                  <select
                    value={v.horizon}
                    onChange={(e) => field('horizon', e.target.value as ProductInput['horizon'])}
                  >
                    <option>短期・90日以内</option>
                    <option>長期・1年以内</option>
                  </select>
                </Field>
              </div>
              {v.category === 'カメラ・レンズ' && (
                <CameraStateFields
                  value={v.cameraState}
                  onChange={(cameraState) => {
                    set((old) => ({
                      ...old,
                      cameraState,
                      condition: operationCondition(cameraState.operation),
                    }));
                    setReviewed(false);
                  }}
                />
              )}
            </Panel>
            <Panel title="02　国内の仕入れ情報">
              <div className="form-grid">
                <Field
                  label="国内商品ページのURL"
                  wide
                  hint="URLを記録します。ページを自動取得する機能は後の段階で追加します。"
                >
                  <input
                    type="url"
                    value={v.url}
                    onChange={(e) => field('url', e.target.value)}
                    placeholder="https://…"
                  />
                </Field>
                <Field label="国内商品価格（円）" hint="未調査なら空欄のまま保存できます。">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={v.price ?? ''}
                    onChange={(e) => field('price', e.target.value || null)}
                  />
                </Field>
                <Field label="国内送料（円）" hint="不明は空欄、送料無料を確認した場合だけ0円。">
                  <input
                    type="number"
                    min="0"
                    value={v.domesticShipping ?? ''}
                    onChange={(e) => field('domesticShipping', e.target.value || null)}
                  />
                </Field>
                <Field label="購入時の追加費用（円）">
                  <input
                    required
                    type="number"
                    min="0"
                    value={v.purchaseFee}
                    onChange={(e) => field('purchaseFee', e.target.value)}
                  />
                </Field>
                <Field label="商品ページの文章・調査メモ" wide>
                  <textarea
                    rows={4}
                    value={v.notes}
                    onChange={(e) => field('notes', e.target.value)}
                    placeholder="付属品、傷、製造番号、動作状況、交換部品など。元の説明文も残せます。"
                  />
                </Field>
              </div>
            </Panel>
            <Panel title="03　同定とリスクの確認">
              <div className="form-grid">
                <Field
                  label="商品同定の状態"
                  hint={
                    importId
                      ? 'スクリーンショットからの登録は推定です。同定の確定は登録後の詳細画面で行います。'
                      : undefined
                  }
                >
                  <select
                    disabled={!!importId}
                    value={v.identity}
                    onChange={(e) => field('identity', e.target.value as ProductInput['identity'])}
                  >
                    {identities.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </Field>
                <Field label="リスク減点（0〜25）">
                  <input
                    type="number"
                    min="0"
                    max="25"
                    value={v.risk}
                    onChange={(e) => field('risk', Number(e.target.value))}
                  />
                </Field>
                <Field
                  label="同定の確認根拠"
                  wide
                  hint={
                    importId
                      ? '登録後、商品詳細の編集画面で型番を確認してください。文字認識の根拠は別途自動保存します。'
                      : '確認済みにする場合は必須。刻印と仕様が確認できた場所を具体的に記入。'
                  }
                >
                  <textarea
                    disabled={!!importId}
                    value={v.identityEvidence}
                    onChange={(e) => field('identityEvidence', e.target.value)}
                    placeholder="例：商品写真3枚目の裏蓋刻印で型番を確認。文字盤・ケース・付属品も照合。"
                  />
                </Field>
                <Field label="リスクの理由" wide>
                  <textarea
                    value={v.riskNotes}
                    onChange={(e) => field('riskNotes', e.target.value)}
                    placeholder="故障、真贋、社外パーツ、返品、輸送の懸念点。"
                  />
                </Field>
                <label className="checkbox wide">
                  <input
                    type="checkbox"
                    checked={v.blocked}
                    onChange={(e) => field('blocked', e.target.checked)}
                  />
                  真贋・輸出規制など、解消するまで判断を止める問題がある
                </label>
                <Field label="希少性の根拠">
                  <textarea
                    value={v.rarityEvidence}
                    onChange={(e) => field('rarityEvidence', e.target.value)}
                    placeholder="廃番・日本限定など、確認できた事実"
                  />
                </Field>
                <Field label="希少性を確認したURL">
                  <input
                    type="url"
                    value={v.rarityUrl}
                    onChange={(e) => field('rarityUrl', e.target.value)}
                    placeholder="https://…"
                  />
                </Field>
              </div>
            </Panel>
          </div>
          <aside className={'form-aside ' + (preview || images.length ? 'image-review-aside' : '')}>
            {preview || images.length ? (
              <>
                <h3>画像を見ながら修正</h3>
                <p>画像をクリックすると別タブで拡大できます。</p>
                {(preview
                  ? [{ url: preview, description: '照合用スクリーンショット' }]
                  : images
                ).map((img) => (
                  <a key={img.url} href={img.url} target="_blank" rel="noreferrer">
                    <img className="review-reference-image" src={img.url} alt={img.description} />
                  </a>
                ))}
              </>
            ) : (
              <>
                <span className="eyebrow">RESEARCH NOTE</span>
                <FileText size={32} strokeWidth={1} />
                <h3>
                  最初は「不明」で
                  <br />
                  大丈夫です。
                </h3>
                <p>
                  型番が似ていても、文字盤や付属品が違えば価格も変わります。分からない項目を無理に埋めず、根拠を少しずつ集めていきましょう。
                </p>
                <hr />
                <small>
                  画像は商品を保存したあと、詳細画面で追加できます。すべてMac内に保存されます。
                </small>
              </>
            )}
          </aside>
        </div>
        {importId && (
          <div className="screenshot-confirm">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(e) => setReviewed(e.target.checked)}
              />
              商品名・価格・送料・状態を画像と照合し、必要な修正をした
            </label>
            <small>
              この確認は文字の転記内容についてです。商品の型番・真贋・動作を保証するものではありません。
            </small>
          </div>
        )}
        <div className="form-footer">
          <button type="button" className="button secondary" onClick={onCancel}>
            キャンセル
          </button>
          <button
            className="button primary"
            disabled={busy || recognizing || (!!importId && !reviewed)}
          >
            {busy
              ? '保存中…'
              : initial && !createMode
                ? '変更を保存'
                : '商品を登録して調査をはじめる'}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </>
  );
}

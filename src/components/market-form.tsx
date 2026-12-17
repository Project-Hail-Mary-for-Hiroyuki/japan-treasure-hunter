'use client';
import { CameraPicker, CameraStateFields } from './camera-fields';
import { operationCondition } from '@/lib/camera';
import { useState } from 'react';
import type { Product, ComparableInput, SearchInput } from '@/lib/model';
import { conditions } from '@/lib/model';
import { localDateString } from '@/lib/safe';
import { Field, Panel } from './ui';
export function MarketForm({
  product,
  onSave,
  onCancel,
  busy,
  initial,
}: {
  product: Product;
  onSave: (v: ComparableInput) => Promise<boolean>;
  onCancel: () => void;
  busy: boolean;
  initial?: ComparableInput;
}) {
  const [v, set] = useState<ComparableInput>(
    initial ?? {
      title: product.name,
      brand: product.brand,
      model: '',
      variant: '',
      condition: '中古・未確認',
      kind: 'sold',
      match: '未確認',
      price: '',
      shipping: null,
      currency: 'USD',
      priceConfirmed: false,
      format: '固定価格',
      bestOffer: false,
      bundle: false,
      soldDate: '',
      sellerCountry: '',
      buyerCountry: '',
      url: '',
      sourceName: 'eBay Product Research',
      query: product.model || product.name,
      capturedAt: new Date().toISOString(),
      evidence: '',
    }
  );
  function field<K extends keyof ComparableInput>(key: K, value: ComparableInput[K]) {
    set((old) => ({
      ...old,
      [key]: value,
      ...(['brand', 'model'].includes(key) ? { catalogId: undefined } : {}),
      ...(key !== 'match' ? { match: '未確認' as const } : {}),
    }));
  }
  return (
    <Panel title={initial ? '比較事例を確認・修正' : '海外の事例を追加'}>
      <p className="panel-description">
        比較先を見て入力してください。型番・仕様は候補から自動確定しません。
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onSave(v)) onCancel();
        }}
      >
        <div className="form-grid">
          <Field label="事例の種類">
            <select
              value={v.kind}
              onChange={(e) => field('kind', e.target.value as ComparableInput['kind'])}
            >
              <option value="sold">売却済み（Sold）</option>
              <option value="active">出品中（Active）</option>
              <option value="completed_unsold">終了・未成約（Completed）</option>
            </select>
          </Field>
          <Field label="出品タイトル">
            <input required value={v.title} onChange={(e) => field('title', e.target.value)} />
          </Field>
          {product.category === 'カメラ・レンズ' && (
            <div className="wide">
              <CameraPicker
                catalogId={v.catalogId}
                brand={v.brand}
                model={v.model}
                onDetach={() => field('catalogId', undefined)}
                onSelect={(m) =>
                  set({ ...v, brand: m.brand, model: m.model, catalogId: m.id, match: '未確認' })
                }
              />
              <CameraStateFields
                value={v.cameraState}
                onChange={(cameraState) =>
                  set({
                    ...v,
                    cameraState,
                    condition: operationCondition(cameraState.operation),
                    match: '未確認',
                    bundle: cameraState.kit === 'レンズ付き' || cameraState.kit === 'その他',
                  })
                }
              />
            </div>
          )}
          <Field label="比較先のメーカー">
            <input required value={v.brand} onChange={(e) => field('brand', e.target.value)} />
          </Field>
          <Field label="比較先の型番">
            <input
              value={v.model}
              onChange={(e) => field('model', e.target.value)}
              placeholder="比較先で確認した型番"
            />
          </Field>
          <Field label="比較先の仕様・バリエーション">
            <input
              value={v.variant}
              onChange={(e) => field('variant', e.target.value)}
              placeholder="候補と同じ仕様か確認"
            />
          </Field>
          <Field label="比較先の商品状態">
            <select
              disabled={!!v.cameraState}
              value={v.condition}
              onChange={(e) => field('condition', e.target.value as ComparableInput['condition'])}
            >
              {conditions.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>

          <Field label="販売通貨">
            <select
              value={v.currency}
              onChange={(e) => field('currency', e.target.value as ComparableInput['currency'])}
            >
              {['USD', 'JPY', 'EUR', 'GBP'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <Field label="商品価格（選択した通貨）">
            <input
              required
              type="number"
              min="0"
              step="0.01"
              value={v.price}
              onChange={(e) => field('price', e.target.value)}
            />
          </Field>
          <Field label="購入者送料（不明なら空欄）">
            <input
              type="number"
              min="0"
              step="0.01"
              value={v.shipping ?? ''}
              onChange={(e) => field('shipping', e.target.value === '' ? null : e.target.value)}
            />
          </Field>
          <Field label="販売日">
            <input
              type="date"
              required={v.kind === 'sold'}
              value={v.soldDate}
              max={localDateString()}
              onChange={(e) => field('soldDate', e.target.value)}
            />
          </Field>
          <Field label="販売方式">
            <select
              value={v.format}
              onChange={(e) => field('format', e.target.value as ComparableInput['format'])}
            >
              <option>固定価格</option>
              <option>オークション</option>
            </select>
          </Field>
          <Field label="出品者の国">
            <input
              value={v.sellerCountry}
              onChange={(e) => field('sellerCountry', e.target.value)}
              placeholder="不明なら空欄"
            />
          </Field>
          <Field label="購入者の国">
            <input
              value={v.buyerCountry}
              onChange={(e) => field('buyerCountry', e.target.value)}
              placeholder="不明なら空欄。販売サイトの国とは別です。"
            />
          </Field>
          <div className="wide checkboxes">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={v.priceConfirmed}
                onChange={(e) => field('priceConfirmed', e.target.checked)}
              />
              実際に成約した商品価格を確認した
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={v.bestOffer}
                onChange={(e) => field('bestOffer', e.target.checked)}
              />
              Best Offerで成立（表示価格との違いに注意）
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={v.bundle}
                onChange={(e) => field('bundle', e.target.checked)}
              />
              セット・まとめ売り（相場統計から除外）
            </label>
          </div>
          <Field label="出典URL" wide>
            <input
              type="url"
              required
              value={v.url}
              onChange={(e) => field('url', e.target.value)}
            />
          </Field>
          <Field label="確認したサービス">
            <input
              required
              value={v.sourceName}
              onChange={(e) => field('sourceName', e.target.value)}
            />
          </Field>
          <Field label="取得日時">
            <input
              required
              type="datetime-local"
              value={v.capturedAt.slice(0, 16)}
              onChange={(e) =>
                field(
                  'capturedAt',
                  e.target.value ? new Date(e.target.value + 'Z').toISOString() : ''
                )
              }
            />
            <small>UTCで入力・保存</small>
          </Field>
          <Field label="検索条件" wide>
            <input
              required
              value={v.query}
              onChange={(e) => field('query', e.target.value)}
              placeholder="検索語、期間、カテゴリー、状態、販売国"
            />
          </Field>
          <Field label="原文・確認根拠" wide>
            <textarea
              required
              rows={3}
              value={v.evidence}
              onChange={(e) => field('evidence', e.target.value)}
              placeholder="型番を読めた場所、成約価格を確認した表示、付属品など。"
            />
          </Field>
          <Field label="同一商品の確認">
            <select
              value={v.match}
              onChange={(e) => field('match', e.target.value as ComparableInput['match'])}
            >
              {['未確認', '同一・人間確認済み', '類似・参考', '不一致'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-footer">
          <button className="button secondary" type="button" onClick={onCancel}>
            キャンセル
          </button>
          <button className="button primary" disabled={busy}>
            事例を保存
          </button>
        </div>
      </form>
    </Panel>
  );
}
export function SearchForm({
  product,
  onSave,
  busy,
}: {
  product: Product;
  onSave: (v: SearchInput) => Promise<boolean>;
  busy: boolean;
}) {
  const [v, set] = useState<SearchInput>({
    query: product.model || product.name,
    url: '',
    observedAt: new Date().toISOString(),
    days: 90,
    soldCount: 0,
    activeCount: 0,
    complete: false,
    notes: '',
  });
  const [saved, setSaved] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSave(v)) setSaved(true);
      }}
    >
      <div className="form-grid">
        <Field label="検索条件">
          <input required value={v.query} onChange={(e) => set({ ...v, query: e.target.value })} />
        </Field>
        <Field label="検索結果のURL">
          <input
            required
            type="url"
            value={v.url}
            onChange={(e) => set({ ...v, url: e.target.value })}
          />
        </Field>
        <Field label="調査期間（日）">
          <input
            required
            type="number"
            min="1"
            max="1095"
            value={v.days}
            onChange={(e) => set({ ...v, days: Number(e.target.value) })}
          />
        </Field>
        <Field label="期間内の売却件数">
          <input
            required
            type="number"
            min="0"
            value={v.soldCount}
            onChange={(e) => set({ ...v, soldCount: Number(e.target.value) })}
          />
        </Field>
        <Field label="現在の競合出品件数">
          <input
            required
            type="number"
            min="0"
            value={v.activeCount}
            onChange={(e) => set({ ...v, activeCount: Number(e.target.value) })}
          />
        </Field>
        <Field label="観測メモ">
          <input value={v.notes} onChange={(e) => set({ ...v, notes: e.target.value })} />
        </Field>
        <label className="checkbox wide">
          <input
            type="checkbox"
            checked={v.complete}
            onChange={(e) => set({ ...v, complete: e.target.checked })}
          />
          同一型番・仕様・状態・国・方式の範囲を揃え、検索結果を確認した
        </label>
      </div>
      <p className="small muted">
        保存時点を取得日時にします。売却件数÷現在出品数は販売確率ではありません。部分的な検索結果は需要の採点に使いません。
      </p>
      <button className="button secondary" disabled={busy}>
        観測件数を記録
      </button>
      {saved && <span className="inline-success">記録しました</span>}
    </form>
  );
}

'use client';
import type { Scenario, Settings } from '@/lib/model';
import { Field } from './ui';
export function ShippingQuote({
  value: v,
  settings: s,
  onChange,
}: {
  value: Scenario;
  settings: Settings;
  onChange: (v: Scenario) => void;
}) {
  const q = v.shippingQuote;
  function update(patch: Partial<NonNullable<Scenario['shippingQuote']>>) {
    if (q) onChange({ ...v, shippingQuote: { ...q, ...patch, confirmed: false } });
  }
  return (
    <details className="source-detail" open={!!q}>
      <summary>この商品の送料・梱包重量を設定</summary>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={!!q}
          onChange={(e) =>
            onChange({
              ...v,
              shippingQuote: e.target.checked
                ? {
                    destination: '',
                    weightGrams: 0,
                    service: '',
                    costYen: s.internationalShipping,
                    packagingYen: s.packaging,
                    source: '',
                    confirmed: false,
                  }
                : undefined,
            })
          }
        />
        共通設定とは別の送料で試算する
      </label>
      {q && (
        <>
          <p className="small muted">
            料金表の自動取得はしません。発送先・梱包後重量・サイズ・保険などを配送会社で確認し、見積額と確認元を入力してください。
          </p>
          <div className="form-grid">
            <Field label="発送先の国・地域">
              <input
                value={q.destination}
                onChange={(e) => update({ destination: e.target.value })}
              />
            </Field>
            <Field label="梱包後の重量（g）">
              <input
                type="number"
                min="1"
                max="100000"
                value={q.weightGrams || ''}
                onChange={(e) => update({ weightGrams: Number(e.target.value) })}
              />
            </Field>
            <Field label="配送会社・サービス">
              <input value={q.service} onChange={(e) => update({ service: e.target.value })} />
            </Field>
            <Field label="この商品の国際送料（円）">
              <input
                type="number"
                min="0"
                step="0.01"
                value={q.costYen}
                onChange={(e) => update({ costYen: e.target.value })}
              />
            </Field>
            <Field label="この商品の梱包費（円）">
              <input
                type="number"
                min="0"
                step="0.01"
                value={q.packagingYen}
                onChange={(e) => update({ packagingYen: e.target.value })}
              />
            </Field>
            <Field label="配送見積もりの確認元・日付">
              <input
                value={q.source}
                onChange={(e) => update({ source: e.target.value })}
                placeholder="公式見積もりURL、日付、サイズ・保険など"
              />
            </Field>
          </div>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={q.confirmed}
              onChange={(e) =>
                onChange({ ...v, shippingQuote: { ...q, confirmed: e.target.checked } })
              }
            />
            発送条件と送料見積もりを確認した
          </label>
          <p className="small muted">
            「この試算を保存」でこの商品だけに記録します。共通設定は変更しません。
          </p>
        </>
      )}
    </details>
  );
}

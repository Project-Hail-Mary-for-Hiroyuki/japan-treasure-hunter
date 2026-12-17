'use client';
import { useMemo, useState } from 'react';
import type { Dataset } from '@/lib/model';
import { demandInput, type DemandInput } from '@/lib/demand';
import { demandThemeSuggestions, type DemandTheme } from '@/lib/demand-themes';
import { soldSearch } from '@/lib/discovery';
import { External, Field, Panel } from './ui';

const today = () => new Date().toISOString().slice(0, 10);
const start30 = () => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
type Row = {
  theme: DemandTheme;
  enabled: boolean;
  soldCount: string;
  activeCount: string;
  medianUsd: string;
  soldUrl: string;
  activeUrl: string;
};

export function DemandBatch({
  data,
  busy,
  onSave,
}: {
  data: Dataset;
  busy: boolean;
  onSave: (values: DemandInput[]) => Promise<void>;
}) {
  const themes = useMemo(
    () => demandThemeSuggestions(data.cameraCatalog ?? []),
    [data.cameraCatalog]
  );
  const [category, setCategory] = useState<'すべて' | DemandInput['category']>('すべて'),
    [selected, setSelected] = useState<string[]>([]),
    [rows, setRows] = useState<Row[] | null>(null),
    [scope, setScope] = useState(''),
    [startDate, setStart] = useState(start30()),
    [endDate, setEnd] = useState(today()),
    [observedDate, setObserved] = useState(today()),
    [evidence, setEvidence] = useState(''),
    [comparableScope, setComparable] = useState(false),
    [error, setError] = useState('');
  const visible = themes.filter((t) => category === 'すべて' || t.category === category),
    chosen = themes.filter((t) => selected.includes(t.id));
  const toggle = (id: string) =>
    setSelected((v) =>
      v.includes(id) ? v.filter((x) => x !== id) : v.length >= 12 ? v : [...v, id]
    );
  const start = () => {
    if (!chosen.length) {
      setError('観測するテーマを1件以上選んでください');
      return;
    }
    setError('');
    setRows(
      chosen.map((theme) => ({
        theme,
        enabled: true,
        soldCount: '',
        activeCount: '',
        medianUsd: '',
        soldUrl: '',
        activeUrl: '',
      }))
    );
  };
  const patch = (i: number, p: Partial<Row>) =>
    setRows((v) => v?.map((r, j) => (j === i ? { ...r, ...p } : r)) ?? v);
  async function save() {
    if (!rows) return;
    const values: DemandInput[] = [];
    const issues: string[] = [];
    for (const r of rows.filter((r) => r.enabled)) {
      const value = {
        category: r.theme.category,
        query: r.theme.query,
        brand: r.theme.brand,
        model: r.theme.model,
        condition: r.theme.condition,
        scope,
        startDate,
        endDate,
        observedDate,
        soldCount: r.soldCount === '' ? null : Number(r.soldCount),
        soldUnit: '成約出品数' as const,
        activeCount: r.activeCount === '' ? null : Number(r.activeCount),
        medianUsd: r.medianUsd,
        soldUrl: r.soldUrl,
        activeUrl: r.activeUrl,
        evidence,
        comparableScope,
      };
      const parsed = demandInput.safeParse(value);
      if (!parsed.success)
        issues.push(`${r.theme.query}：${parsed.error.issues.map((x) => x.message).join(' / ')}`);
      else values.push(parsed.data);
    }
    if (!values.length) issues.push('保存するテーマを1件以上選んでください');
    if (issues.length) {
      setError(issues.join(' / '));
      return;
    }
    setError('');
    await onSave(values);
    setRows(null);
    setSelected([]);
    setScope('');
    setEvidence('');
    setComparable(false);
  }
  if (rows)
    return (
      <Panel title={`まとめて観測（${rows.filter((r) => r.enabled).length}件）`}>
        <p>
          期間・検索範囲・確認メモを共通化し、各テーマの販売件数と現在出品数を一度に記録します。空欄は「不明」のまま保存されます。
        </p>
        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}
        <div className="form-grid">
          <Field
            label="共通の調査範囲"
            wide
            hint="市場、購入者の国、出品国、単品／セット、状態など。"
          >
            <textarea
              required
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder="例：eBay US／米国向け／中古／単品／セット除外"
            />
          </Field>
          <Field label="販売期間の開始日（UTC）">
            <input
              type="date"
              value={startDate}
              max={endDate}
              onChange={(e) => setStart(e.target.value)}
            />
          </Field>
          <Field label="販売期間の終了日（UTC）">
            <input
              type="date"
              value={endDate}
              max={observedDate}
              onChange={(e) => setEnd(e.target.value)}
            />
          </Field>
          <Field label="確認日（UTC）">
            <input
              type="date"
              value={observedDate}
              max={today()}
              onChange={(e) => setObserved(e.target.value)}
            />
          </Field>
          <Field
            label="共通の確認メモ"
            wide
            hint="Product Research等で確認した条件や表示項目を記録します。"
          >
            <textarea
              required
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              placeholder="例：Product ResearchでSold listingsとActive listingsを同じ条件で確認"
            />
          </Field>
        </div>
        <label className="checkbox batch-scope">
          <input
            type="checkbox"
            checked={comparableScope}
            onChange={(e) => setComparable(e.target.checked)}
          />
          全行で販売と出品の検索範囲・状態・地域・構成を揃え、件数の意味を確認した
        </label>
        <div className="batch-table">
          <div className="batch-head">
            <span>保存</span>
            <span>テーマ</span>
            <span>販売件数</span>
            <span>現在出品</span>
            <span>中央値 USD</span>
            <span>出典</span>
          </div>
          {rows.map((r, i) => (
            <div className="batch-row" key={r.theme.id}>
              <label>
                <input
                  aria-label={`${r.theme.query}を保存`}
                  type="checkbox"
                  checked={r.enabled}
                  onChange={(e) => patch(i, { enabled: e.target.checked })}
                />
              </label>
              <div>
                <strong>{r.theme.query}</strong>
                <small>{r.theme.basis}</small>
              </div>
              <input
                aria-label={`${r.theme.query} 販売件数`}
                type="number"
                min="0"
                step="1"
                value={r.soldCount}
                onChange={(e) => patch(i, { soldCount: e.target.value })}
              />
              <input
                aria-label={`${r.theme.query} 現在出品`}
                type="number"
                min="0"
                step="1"
                value={r.activeCount}
                onChange={(e) => patch(i, { activeCount: e.target.value })}
              />
              <input
                aria-label={`${r.theme.query} 中央値`}
                type="number"
                min="0"
                step="0.01"
                value={r.medianUsd}
                onChange={(e) => patch(i, { medianUsd: e.target.value })}
              />
              <div className="batch-links">
                <External href={soldSearch('', r.theme.query)}>Sold検索</External>
                <input
                  aria-label={`${r.theme.query} 販売出典URL`}
                  type="url"
                  placeholder="販売出典URL"
                  value={r.soldUrl}
                  onChange={(e) => patch(i, { soldUrl: e.target.value })}
                />
                <input
                  aria-label={`${r.theme.query} 出品出典URL`}
                  type="url"
                  placeholder="出品出典URL"
                  value={r.activeUrl}
                  onChange={(e) => patch(i, { activeUrl: e.target.value })}
                />
              </div>
            </div>
          ))}
        </div>
        <div className="form-footer">
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            onClick={() => {
              setRows(null);
              setError('');
            }}
          >
            候補選択へ戻る
          </button>
          <button
            className="button primary"
            type="button"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? '保存中…' : '確認したテーマをまとめて保存'}
          </button>
        </div>
      </Panel>
    );
  return (
    <Panel title="需要テーマをまとめて調べる">
      <p>
        ここに並ぶのは「売れ筋」ではなく、調査を始めるための検索テーマです。機種データベースとカテゴリー別の入口から選び、同じ条件で比較します。
      </p>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      <div className="batch-toolbar">
        <Field label="カテゴリー">
          <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
            {['すべて', '腕時計', '筆記具', 'カメラ・レンズ'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <span>{selected.length} / 12件を選択</span>
        <button
          className="button primary"
          type="button"
          disabled={!selected.length}
          onClick={start}
        >
          選択したテーマをまとめて観測
        </button>
      </div>
      <div className="theme-grid">
        {visible.map((t) => (
          <label className={`theme-card ${selected.includes(t.id) ? 'selected' : ''}`} key={t.id}>
            <input
              type="checkbox"
              checked={selected.includes(t.id)}
              onChange={() => toggle(t.id)}
            />
            <span>
              <strong>{t.query}</strong>
              <small>
                {t.category} ／ {t.basis}
              </small>
            </span>
          </label>
        ))}
      </div>
    </Panel>
  );
}

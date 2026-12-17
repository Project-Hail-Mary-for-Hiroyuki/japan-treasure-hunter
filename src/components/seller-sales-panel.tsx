'use client';
import { useState } from 'react';
import type { Dataset } from '@/lib/model';
import type { WatchedSeller, SellerListingEvent } from '@/lib/seller-watch-schema';
import { sellerSaleDraft, sellerSalesStats, type SellerSaleInput } from '@/lib/seller-sales';
import { domesticSearchLinks } from '@/lib/discovery';
import { Panel, Field, External, Empty, Badge } from './ui';
import type { ApiRequest } from './ebay-panel';

const today = () => new Date().toISOString().slice(0, 10);
const newInput = (seller: WatchedSeller): SellerSaleInput => ({
  sellerUsername: seller.sellerUsername,
  ebayItemId: '',
  title: '',
  soldDate: null,
  actualPrice: null,
  currency: null,
  quantity: null,
  brand: '',
  model: '',
  variant: '',
  condition: '',
  sourceUrl: 'https://www.ebay.com/sh/research',
  query: seller.sellerUsername,
  raw: '',
  retrievedAt: new Date().toISOString(),
  sourceRecordId: '',
  sellerConfirmed: false,
  saleConfirmed: false,
  priceConfirmed: false,
  identityConfirmed: false,
  excluded: false,
  exclusionReason: '',
});
const price = (v: number | null, currency: string) =>
  v === null ? '不明' : `${currency} ${v.toLocaleString('ja-JP', { maximumFractionDigits: 4 })}`;

export function SellerSalesPanel({
  data,
  seller,
  request,
  refresh,
  go,
}: {
  data: Dataset;
  seller: WatchedSeller;
  request: ApiRequest;
  refresh: () => Promise<void>;
  go: (view: string, id?: string) => void;
}) {
  const [start, setStart] = useState(
      new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10)
    ),
    [end, setEnd] = useState(today());
  const [draft, setDraft] = useState<SellerSaleInput>(() => newInput(seller)),
    [open, setOpen] = useState(false),
    [text, setText] = useState(''),
    [drafts, setDrafts] = useState<ReturnType<typeof sellerSaleDraft>>([]);
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(0);
  const validRange = start && end && start <= end && end <= today();
  const stats = validRange
    ? sellerSalesStats(data.sellerListingEvents, seller.id, start, end)
    : null;
  const rows = data.sellerListingEvents
    .filter(
      (e) =>
        e.sellerId === seller.id &&
        e.saleEvidence &&
        (!validRange ||
          !e.saleEvidence.soldDate ||
          (e.saleEvidence.soldDate >= start && e.saleEvidence.soldDate <= end))
    )
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  function field<K extends keyof SellerSaleInput>(k: K, value: SellerSaleInput[K]) {
    const patch: Partial<SellerSaleInput> = {};
    if (['sourceUrl', 'raw', 'ebayItemId', 'sourceRecordId'].includes(k)) {
      patch.sellerConfirmed = false;
      patch.saleConfirmed = false;
      patch.priceConfirmed = false;
      patch.identityConfirmed = false;
    }
    if (k === 'sellerUsername') patch.sellerConfirmed = false;
    if (k === 'soldDate') patch.saleConfirmed = false;
    setDraft({ ...draft, ...patch, [k]: value });
  }
  function edit(e: SellerListingEvent) {
    const sale = e.saleEvidence!;
    const { evidenceKey: _key, ...value } = sale;
    setDraft({ ...value, eventId: e.id, ebayItemId: e.ebayItemId, title: e.title });
    setOpen(true);
    setError('');
  }
  async function save() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await request(`/seller-watch/${seller.id}/sales`, draft);
      await refresh();
      setMessage('販売資料を保存しました。確認できた項目だけを集計しています。');
      setDraft(newInput(seller));
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '販売資料を保存できませんでした');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section data-testid="seller-sales" className="stack">
      <Panel
        title={`${seller.storeName || seller.sellerUsername} の販売実績`}
        action={
          <button
            className="button primary"
            onClick={() => {
              setDraft(newInput(seller));
              setOpen(true);
              setError('');
            }}
          >
            販売資料を追加
          </button>
        }
      >
        <p>
          出品価格・掲載消失は販売実績に含めません。確認できた資料内の分析であり、セラー全体の販売件数や利益は不明です。
        </p>
        <div className="form-grid">
          <Field label="販売実績の期間開始">
            <input
              type="date"
              value={start}
              max={end || today()}
              onChange={(e) => {
                setStart(e.target.value);
                setPage(0);
              }}
            />
          </Field>
          <Field label="販売実績の期間終了">
            <input
              type="date"
              value={end}
              min={start}
              max={today()}
              onChange={(e) => {
                setEnd(e.target.value);
                setPage(0);
              }}
            />
          </Field>
        </div>
        {!validRange && <p role="alert">開始日から今日までの有効な期間を選んでください。</p>}
        {stats && (
          <>
            <div className="seller-summary">
              <div>
                <span>確認済み成約資料</span>
                <strong>{stats.count}件</strong>
              </div>
              <div>
                <span>観測した30日換算ペース</span>
                <strong>{stats.count ? stats.per30Days.toFixed(1) + '件' : '不明'}</strong>
              </div>
              <div>
                <span>数量を確認できた部分</span>
                <strong>{stats.knownQuantity}点</strong>
                <small>数量不明 {stats.unknownQuantityRecords}件</small>
              </div>
              <div>
                <span>未確認資料（全期間）</span>
                <strong>{stats.pending.length}件</strong>
              </div>
            </div>
            <p className="small muted">
              {stats.days}
              日間の資料内でのペースです。収集漏れを含むため、実際の販売ペース・成約率・売れるまでの日数として扱いません。資料0件は需要0件を意味しません。
            </p>
            {stats.currencies.length > 0 ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>通貨</th>
                      <th>価格確認件数</th>
                      <th>商品単価の中央値</th>
                      <th>平均</th>
                      <th>価格帯</th>
                      <th>数量確認済み分の売上</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.currencies.map((c) => (
                      <tr key={c.currency}>
                        <td>{c.currency}</td>
                        <td>{c.pricedRecords}件</td>
                        <td>{price(c.median, c.currency)}</td>
                        <td>{price(c.average, c.currency)}</td>
                        <td>
                          {price(c.min, c.currency)}～{price(c.max, c.currency)}
                        </td>
                        <td>
                          {price(c.knownQuantityRevenue, c.currency)}
                          <small>数量不明 {c.unknownQuantityRecords}件は売上から除外</small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>
                実際の成約価格を確認した資料がまだありません。価格不明の成約資料も別に保持できます。
              </p>
            )}
            <p className="small muted">
              全体の価格帯には異なる型番・状態が含まれます。仕入れ判断は下の同条件の型番別価格と、海外相場で確認してください。中央値・平均は資料ごとの商品1点の単価で、数量による重み付けはしません。送料・購入者税は含めません。異なる通貨は換算・合算しません。
            </p>
          </>
        )}
      </Panel>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}
      {open && (
        <Panel
          className="seller-sales-form"
          title={draft.eventId ? '販売資料を修正' : '販売資料の確認・保存'}
        >
          {!draft.eventId && (
            <details className="source-detail" open>
              <summary>Sold資料の貼り付けから入力を補助</summary>
              <Field label="セラー販売資料の原文">
                <textarea
                  rows={5}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={100000}
                />
              </Field>
              <button
                className="button secondary"
                onClick={() => {
                  setError('');
                  try {
                    setDrafts(sellerSaleDraft(text));
                  } catch (e) {
                    setError(e instanceof Error ? e.message : '解析できませんでした');
                  }
                }}
              >
                資料を読み取る
              </button>
              <p className="small muted">
                複数の販売例も読み取れます。抽出結果は推定で、確認欄は自動でチェックしません。
              </p>
              {drafts.map((d, i) => (
                <div key={i} className="inline-actions">
                  <span>
                    {d.row.title || 'タイトル不明'} ／ {d.row.currency ?? '通貨不明'}{' '}
                    {d.row.price ?? '価格不明'}
                  </span>
                  <button
                    className="text-button"
                    onClick={() => {
                      setDraft({
                        ...newInput(seller),
                        ebayItemId: d.ebayItemId,
                        title: d.row.title,
                        brand: d.row.brand,
                        model: d.row.model,
                        condition: d.row.condition ?? '',
                        actualPrice: d.row.offer ? null : d.row.price,
                        currency: d.row.currency,
                        soldDate: d.row.soldDate,
                        raw: d.row.raw,
                        sourceUrl: d.row.url || 'https://www.ebay.com/sh/research',
                      });
                    }}
                  >
                    この資料を確認する
                  </button>
                </div>
              ))}
            </details>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="form-grid">
              <Field label="資料に表示されたセラーID">
                <input
                  required
                  value={draft.sellerUsername}
                  onChange={(e) => field('sellerUsername', e.target.value)}
                />
              </Field>
              <Field label="販売資料のItem ID">
                <input
                  required
                  pattern="[0-9]{9,15}"
                  value={draft.ebayItemId}
                  onChange={(e) => field('ebayItemId', e.target.value)}
                />
              </Field>
              <Field label="販売資料の商品タイトル" wide>
                <input
                  required
                  value={draft.title}
                  maxLength={300}
                  onChange={(e) => field('title', e.target.value)}
                />
              </Field>
              <Field label="販売資料の販売日（不明なら空欄）">
                <input
                  type="date"
                  value={draft.soldDate ?? ''}
                  max={today()}
                  onChange={(e) => field('soldDate', e.target.value || null)}
                />
              </Field>
              <Field label="商品1点の実際の成約価格（不明なら空欄）">
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  value={draft.actualPrice ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      actualPrice: e.target.value || null,
                      priceConfirmed: false,
                    })
                  }
                />
              </Field>
              <Field label="成約通貨">
                <select
                  value={draft.currency ?? ''}
                  onChange={(e) =>
                    setDraft({ ...draft, currency: e.target.value || null, priceConfirmed: false })
                  }
                >
                  <option value="">不明</option>
                  {['USD', 'GBP', 'EUR', 'JPY', 'CAD', 'AUD'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Field>
              <Field label="この資料で確認できた販売数量">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={draft.quantity ?? ''}
                  onChange={(e) =>
                    field('quantity', e.target.value ? Number(e.target.value) : null)
                  }
                />
              </Field>
              <Field label="販売資料のメーカー">
                <input
                  value={draft.brand}
                  onChange={(e) =>
                    setDraft({ ...draft, brand: e.target.value, identityConfirmed: false })
                  }
                />
              </Field>
              <Field label="販売資料の型番">
                <input
                  value={draft.model}
                  onChange={(e) =>
                    setDraft({ ...draft, model: e.target.value, identityConfirmed: false })
                  }
                />
              </Field>
              <Field label="販売資料の仕様・セット内容">
                <input
                  value={draft.variant}
                  onChange={(e) =>
                    setDraft({ ...draft, variant: e.target.value, identityConfirmed: false })
                  }
                />
              </Field>
              <Field label="販売資料の商品状態">
                <input
                  value={draft.condition}
                  onChange={(e) =>
                    setDraft({ ...draft, condition: e.target.value, identityConfirmed: false })
                  }
                />
              </Field>
              <Field label="販売資料の出典URL" wide>
                <input
                  required
                  type="url"
                  value={draft.sourceUrl}
                  onChange={(e) => field('sourceUrl', e.target.value)}
                />
              </Field>
              <Field label="販売資料の検索条件" wide>
                <input
                  required
                  value={draft.query}
                  onChange={(e) => field('query', e.target.value)}
                />
              </Field>
              <Field label="販売資料の取得日時">
                <input
                  required
                  type="datetime-local"
                  value={new Date(
                    Date.parse(draft.retrievedAt) -
                      new Date(draft.retrievedAt).getTimezoneOffset() * 60000
                  )
                    .toISOString()
                    .slice(0, 16)}
                  onChange={(e) => {
                    if (e.target.value)
                      field('retrievedAt', new Date(e.target.value).toISOString());
                  }}
                />
              </Field>
              <Field label="元資料の行・取引ID（同日複数取引／販売日不明の場合）">
                <input
                  value={draft.sourceRecordId}
                  onChange={(e) => field('sourceRecordId', e.target.value)}
                />
              </Field>
              <Field label="販売資料の原文・確認根拠" wide>
                <textarea
                  required
                  rows={4}
                  value={draft.raw}
                  onChange={(e) => field('raw', e.target.value)}
                  maxLength={20000}
                />
              </Field>
            </div>
            <div className="stack">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={draft.sellerConfirmed}
                  onChange={(e) => field('sellerConfirmed', e.target.checked)}
                />
                登録セラー本人の販売資料と確認した
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={draft.saleConfirmed}
                  onChange={(e) => field('saleConfirmed', e.target.checked)}
                />
                成約と販売日を確認した
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={draft.priceConfirmed}
                  onChange={(e) => field('priceConfirmed', e.target.checked)}
                />
                希望価格ではなく実際の成約価格を確認した
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={draft.identityConfirmed}
                  onChange={(e) => field('identityConfirmed', e.target.checked)}
                />
                メーカー・型番・仕様・状態を確認した
              </label>
              {draft.eventId && (
                <>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={draft.excluded}
                      onChange={(e) => field('excluded', e.target.checked)}
                    />
                    この資料を集計から除外する
                  </label>
                  {draft.excluded && (
                    <Field label="販売資料を除外する理由">
                      <input
                        required
                        value={draft.exclusionReason}
                        onChange={(e) => field('exclusionReason', e.target.value)}
                      />
                    </Field>
                  )}
                </>
              )}
            </div>
            <p className="small muted">
              Best Offerの実価格が分からない場合は、価格を未確認のまま保存します。取得日時やItem
              IDだけで成約を確定しません。
            </p>
            <div className="inline-actions">
              <button className="button primary" disabled={busy}>
                {busy ? '保存中…' : '販売資料を保存'}
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                入力を閉じる
              </button>
            </div>
          </form>
        </Panel>
      )}
      <Panel title="資料内で販売の多い型番">
        {stats?.products.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>型番・条件</th>
                  <th>成約資料</th>
                  <th>資料内の構成比</th>
                  <th>同条件の成約単価</th>
                  <th>国内で探す</th>
                </tr>
              </thead>
              <tbody>
                {stats.products.map((p) => (
                  <tr key={[p.brand, p.model, p.variant, p.condition].join('|')}>
                    <td>
                      <strong>
                        {p.brand} {p.model}
                      </strong>
                      <small>
                        {p.variant || '仕様記載なし'} ／ {p.condition}
                      </small>
                    </td>
                    <td>{p.count}件</td>
                    <td>{Math.round(p.share * 100)}%</td>
                    <td>
                      {p.currencies.length
                        ? p.currencies.map((c) => (
                            <div key={c.currency}>
                              {price(c.median, c.currency)}
                              <small>
                                {c.pricedRecords}件 ／ {price(c.min, c.currency)}～
                                {price(c.max, c.currency)}
                              </small>
                            </div>
                          ))
                        : '成約価格未確認'}
                    </td>
                    <td>
                      {domesticSearchLinks([p.brand, p.model, p.variant].filter(Boolean).join(' '))
                        .slice(0, 1)
                        .map((l) => (
                          <External key={l.label} href={l.url}>
                            {l.label}で探す
                          </External>
                        ))}
                      <button className="text-button" onClick={() => go('markets')}>
                        同型のSold相場を確認
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="型番別の販売資料はまだありません"
            description="成約・セラーに加え、型番と状態を確認した資料から集計します。"
          />
        )}
      </Panel>
      <Panel title={`販売証拠 ${rows.length}件`}>
        {rows.slice(page * 20, (page + 1) * 20).map((e) => {
          const v = e.saleEvidence!;
          return (
            <article className="watchlist-card" key={e.id}>
              <Badge>
                {v.excluded
                  ? '除外'
                  : v.sellerConfirmed && v.saleConfirmed && v.soldDate
                    ? '成約確認済み'
                    : '要確認'}
              </Badge>
              <h3>{e.title}</h3>
              <p>
                {v.soldDate ?? '販売日不明'} ／{' '}
                {v.priceConfirmed && v.actualPrice !== null && v.currency
                  ? price(Number(v.actualPrice), v.currency)
                  : '成約価格未確認'}{' '}
                ／ 数量 {v.quantity ?? '不明'}
              </p>
              <p className="small">
                検索条件：{v.query} ／ 取得：{new Date(v.retrievedAt).toLocaleString('ja-JP')} ／ 版{' '}
                {v.revision}
              </p>
              {v.excluded && <p>除外理由：{v.exclusionReason}</p>}
              <External href={v.sourceUrl}>販売資料の出典</External>
              <button className="button secondary" disabled={busy} onClick={() => edit(e)}>
                確認・修正
              </button>
              <details>
                <summary>原文と修正前の資料</summary>
                <pre>{v.raw}</pre>
                {e.saleRevisions?.map((old) => (
                  <div key={old.revision}>
                    <strong>版 {old.revision}</strong>
                    <p>
                      {old.soldDate ?? '販売日不明'} ／ {old.actualPrice ?? '価格不明'}{' '}
                      {old.currency}
                    </p>
                    <External href={old.sourceUrl}>修正前の出典</External>
                    <pre>{old.raw}</pre>
                  </div>
                ))}
              </details>
            </article>
          );
        })}
        {!rows.length && (
          <Empty
            title="販売資料がまだありません"
            description="掲載が消えただけの商品は、ここに自動登録しません。Sold資料を確認して追加してください。"
          />
        )}
        {rows.length > 20 && (
          <div className="inline-actions">
            <button
              className="button secondary"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              前へ
            </button>
            <span>
              {page + 1} / {Math.ceil(rows.length / 20)}
            </span>
            <button
              className="button secondary"
              disabled={(page + 1) * 20 >= rows.length}
              onClick={() => setPage(page + 1)}
            >
              次へ
            </button>
          </div>
        )}
      </Panel>
    </section>
  );
}

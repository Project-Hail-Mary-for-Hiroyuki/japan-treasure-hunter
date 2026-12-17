'use client';
import { useEffect, useRef, useState } from 'react';
import type { Dataset, Product } from '@/lib/model';
import {
  watchlistIdentity,
  watchlistSellers,
  sellerSignals,
  type WatchlistItem,
} from '@/lib/watchlist';
import { Badge, External, Field, Panel, SectionHead, date } from './ui';
import type { ApiRequest } from './ebay-panel';
const labels = {
  new: '新着 / NEW',
  reviewing: '調査中 / REVIEWING',
  saved: '保存 / SAVED',
  ignored: '無視 / IGNORED',
};
export function WatchlistInbox({
  data,
  request,
  refresh,
  go,
  focusId = '',
}: {
  data: Dataset;
  request: ApiRequest;
  refresh: () => Promise<void>;
  go: (v: string, id?: string) => void;
  focusId?: string;
}) {
  const [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [detail, setDetail] = useState(''),
    [seller, setSeller] = useState(''),
    [filter, setFilter] = useState('all');
  const reviewRef = useRef<HTMLDivElement>(null);
  const items = data.watchlist ?? [],
    selected = items.find((x) => x.id === detail),
    sellers = watchlistSellers(items),
    signals = sellerSignals(items),
    group = sellers.find((x) => x.username === seller);
  useEffect(() => {
    if (focusId) setDetail(focusId);
  }, [focusId]);
  useEffect(() => {
    if (detail) reviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [detail]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存できませんでした');
    } finally {
      setBusy(false);
    }
  }
  function startResearch(x: WatchlistItem) {
    void run(async () => {
      if (x.linkedProductId) {
        go('product', x.linkedProductId);
        return;
      }
      await request(`/watchlist/${x.id}/review`, {});
      await refresh();
      setDetail(x.id);
    });
  }
  return (
    <>
      <SectionHead
        eyebrow="WATCHLIST INBOX"
        title="eBay ウォッチリスト"
        description="気になる商品をここで整理できます。ウォッチは発見の記録です。売れている証拠や仕入れの推奨ではありません。"
      />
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
      <Panel title="気になった商品を取り込む">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = (await request('/watchlist/import', { text })) as {
                items: WatchlistItem[];
                updated: number;
                duplicates: number;
                errors: { index?: number; message: string }[];
              };
              await refresh();
              setMessage(
                `${r.items.length}件取り込み（再取得 ${r.updated}件・重複 ${r.duplicates}件）${r.errors.length ? ` ／ ${r.errors.length}件取り込めませんでした：${r.errors.map((x) => (x.index ? `${x.index}番目：` : '') + x.message).join(' / ')}` : ''}`
              );
            });
          }}
        >
          <Field label="eBayの商品URLを貼る">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              maxLength={20000}
              required
              placeholder="https://www.ebay.com/itm/123456789012"
            />
          </Field>
          <p className="small muted">1回20件まで。商品名付き・複数行も使えます。</p>
          <button className="button primary" disabled={busy}>
            {busy ? '処理中…' : 'URLから取り込む'}
          </button>{' '}
          <a href="#connections">接続設定</a>
        </form>
        <details className="source-detail">
          <summary>eBayアカウントから同期する</summary>
          <p>eBayアカウント同期には追加設定が必要です。現在は商品URLから取り込めます。</p>
          <p>
            本人の同意、ユーザー認証用のリダイレクト設定と資格情報の保護が必要です。この版ではアカウント同期を提供していません。
          </p>
        </details>
      </Panel>
      <Panel
        title={`受信箱 ${items.length}件 ／ 新着 ${items.filter((x) => x.status === 'new').length}件`}
      >
        <Field label="表示する状態">
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">すべて</option>
            {Object.entries(labels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {!items.length && <p>eBayで見つけた商品のURLを貼り付けてください。</p>}
        <div className="watchlist-grid">
          {items
            .filter((x) => filter === 'all' || x.status === filter)
            .map((x) => (
              <article className="watchlist-card" key={x.id} data-testid="watchlist-card">
                <Badge>{labels[x.status]}</Badge>
                {x.linkedProductId && <Badge tone="green">JTH登録済み</Badge>}
                <h3>{x.title}</h3>
                <p>
                  <strong>
                    {x.currency ?? '通貨不明'} {x.price ?? '価格不明'}
                  </strong>{' '}
                  ／ {x.condition ?? '状態不明'}
                </p>
                <p className="small">
                  {x.buyingOptions.includes('AUCTION') ? 'オークション・現在入札額' : '出品価格'} ／{' '}
                  {x.availability === 'ended'
                    ? '終了・在庫なし'
                    : x.availability === 'active'
                      ? '出品中'
                      : '掲載状態は未確認'}
                </p>
                <p>
                  セラー：{x.sellerUsername ?? '不明'} ／ セラー国：{x.sellerCountry ?? '不明'}
                </p>
                <small>
                  Item ID：{x.ebayItemId} ／ 取り込み {date(x.importedAt)}
                </small>
                <External href={x.url}>eBayの商品ページ</External>
                <div className="inline-actions">
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={() => startResearch(x)}
                  >
                    {x.linkedProductId ? '商品調査を開く' : 'JTHで調査を開始'}
                  </button>
                  <button
                    className="text-button"
                    disabled={!x.sellerUsername}
                    onClick={() => setSeller(x.sellerUsername!)}
                  >
                    セラーを見る
                  </button>
                  <button
                    className="text-button"
                    disabled={busy || x.status === 'ignored'}
                    onClick={() =>
                      void run(async () => {
                        await request(`/watchlist/${x.id}/ignore`, {});
                        await refresh();
                      })
                    }
                  >
                    無視
                  </button>
                </div>
              </article>
            ))}
        </div>
      </Panel>
      {selected && !selected.linkedProductId && (
        <div ref={reviewRef} data-testid="watchlist-review">
          <WatchlistReview
            key={selected.id}
            item={selected}
            busy={busy}
            onClose={() => setDetail('')}
            onSave={(value) =>
              run(async () => {
                const r = (await request(`/watchlist/${selected.id}/promote`, value)) as {
                  product: Product;
                };
                await refresh();
                go('product', r.product.id);
              })
            }
            onNotes={(notes) =>
              run(async () => {
                await request(`/watchlist/${selected.id}/edit`, { notes });
                await refresh();
                setMessage('メモを保存しました');
              })
            }
          />
        </div>
      )}
      <Panel title="ウォッチしたセラー">
        <p className="small muted">
          取り込んだ商品だけの観測です。セラーの全出品や需要を表すものではありません。
        </p>
        {sellers.length ? (
          sellers.map((s) => (
            <button
              className="button secondary"
              key={s.username}
              onClick={() => setSeller(s.username)}
            >
              {s.username}：{s.count}件
            </button>
          ))
        ) : (
          <p>セラー情報はまだありません。</p>
        )}
        {group && (
          <div className="watchlist-card">
            <h3>{group.username}</h3>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await request('/seller-watch', { seller: group.username });
                  await refresh();
                  go('seller-watch');
                })
              }
            >
              このセラーを監視
            </button>
            <p>
              観測事実：ウォッチした商品 {group.count}件 ／ 商品所在地が日本 {group.shipsFromJapan}
              件（配送可否は別途確認）
            </p>
            <p>セラー国：{group.countries.join('・') || '不明'}</p>
            <p>
              出品価格帯：
              {group.priceRanges.map((r) => `${r.currency} ${r.min}–${r.max}`).join(' / ') ||
                '不明'}
            </p>
            <p>
              推定（商品タイトルから）：{group.inferredCategories.join('・') || 'カテゴリ不明'} ／{' '}
              {group.inferredBrands.join('・') || 'ブランド不明'}
            </p>
            {group.items.map((x) => (
              <p key={x.id}>
                {x.title} ／ 評価{' '}
                {x.sellerFeedbackPercent === null ? '不明' : x.sellerFeedbackPercent + '%'}・件数{' '}
                {x.sellerFeedbackScore ?? '不明'}
              </p>
            ))}
          </div>
        )}
        <details>
          <summary>同じ型番を扱うセラー（Seller Signal）</summary>
          <p>
            タイトルから推定した型番別のセラー数です。需要はSold等の市場データで別途確認してください。
          </p>
          {signals.map((s) => (
            <p key={s.canonicalKey}>
              {s.name}：{s.count}人 ／ {s.sellers.join('・')} ／ {s.basis}
            </p>
          ))}
        </details>
      </Panel>
    </>
  );
}
function WatchlistReview({
  item,
  busy,
  onClose,
  onSave,
  onNotes,
}: {
  item: WatchlistItem;
  busy: boolean;
  onClose: () => void;
  onSave: (value: unknown) => Promise<void>;
  onNotes: (notes: string) => Promise<void>;
}) {
  const { draft, match, category: inferredCategory } = watchlistIdentity(item.title),
    [price, setPrice] = useState(''),
    [shipping, setShipping] = useState(''),
    [category, setCategory] = useState(draft.category),
    [notes, setNotes] = useState(item.notes);
  return (
    <Panel title="JTHで調査を開始">
      <h3>{item.title}</h3>
      <dl className="info-list">
        <div>
          <dt>推定メーカー</dt>
          <dd>{draft.brand || '未確認'}</dd>
        </div>
        <div>
          <dt>推定型番</dt>
          <dd>{draft.model || '未確認'}</dd>
        </div>
        <div>
          <dt>推定カテゴリー</dt>
          <dd>{inferredCategory ?? '要確認'}</dd>
        </div>
        <div>
          <dt>eBay価格</dt>
          <dd>
            {item.currency ?? '通貨不明'} {item.price ?? '価格不明'}
          </dd>
        </div>
        <div>
          <dt>Condition</dt>
          <dd>{item.condition ?? '未確認'}</dd>
        </div>
        <div>
          <dt>セラー</dt>
          <dd>{item.sellerUsername ?? '不明'}</dd>
        </div>
        <div>
          <dt>Item ID</dt>
          <dd>{item.ebayItemId}</dd>
        </div>
      </dl>
      <Badge>Match confidence: {match.confidence}</Badge>
      <p className="small muted">
        推定値は確定情報ではありません。型番・状態・付属品は商品調査で確認してください。
      </p>
      <Field label="ウォッチメモ">
        <textarea maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <button className="button secondary" disabled={busy} onClick={() => void onNotes(notes)}>
        メモを保存
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onSave({ category, price: price || null, domesticShipping: shipping || null });
        }}
      >
        <Field label="登録カテゴリー">
          <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
            {['腕時計', '筆記具', 'カメラ・レンズ'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        {!inferredCategory && (
          <p className="notice">カテゴリーは要確認です。選択してから調査を開始してください。</p>
        )}
        <details className="source-detail">
          <summary>国内仕入れ情報を追加（任意）</summary>
          <div className="form-grid">
            <Field label="国内仕入れ候補の価格（円）">
              <input
                inputMode="decimal"
                pattern="[0-9]+([.][0-9]{1,4})?"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="未調査なら空欄"
              />
            </Field>
            <Field label="国内送料（円）">
              <input
                inputMode="decimal"
                pattern="[0-9]+([.][0-9]{1,4})?"
                value={shipping}
                onChange={(e) => setShipping(e.target.value)}
                placeholder="未調査なら空欄"
              />
            </Field>
          </div>
          <p className="small muted">
            空欄は0円ではなく「不明」として保存します。eBayの出品価格は国内仕入れ価格へ転用しません。
          </p>
        </details>
        <div className="inline-actions">
          <button className="button primary" disabled={busy}>
            この商品を調査する
          </button>
          <button type="button" className="text-button" onClick={onClose}>
            閉じる
          </button>
        </div>
      </form>
    </Panel>
  );
}

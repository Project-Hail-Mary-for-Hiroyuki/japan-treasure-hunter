'use client';
import { useState } from 'react';
import Decimal from 'decimal.js';
import type { Dataset } from '@/lib/model';
import {
  ageLabel,
  sellerSignals,
  listingIsMissing,
  parseSellerInput,
  sellerTypes,
  sellerTypeLabels,
  type SellerType,
  type WatchedSeller,
  type SellerListing,
} from '@/lib/seller-watch';
import { referenceSellerCandidates, referenceTags } from '@/lib/reference-sellers';
import { studyTitle, listingTotal } from '@/lib/listing-study';
import { Badge, External, Field, Panel, SectionHead, date } from './ui';
import { SellerSalesPanel } from './seller-sales-panel';
import { ListingStudyPanel } from './listing-study-panel';
import type { ApiRequest } from './ebay-panel';
const eventLabels = {
  NEW: '新規',
  UNCHANGED: '変更なし',
  PRICE_DOWN: '値下げ',
  PRICE_UP: '値上げ',
  MISSING: '現在確認できない',
  RETURNED: '再び確認',
  DETAIL_CHANGED: '内容変更',
  SALE_EVIDENCE: '販売証拠（要確認を含む）',
};
const filters = [
  ['NEW', '新規 NEW'],
  ['UNCHANGED', '変更なし UNCHANGED'],
  ['PRICE_DOWN', '値下げ PRICE_DOWN'],
  ['PRICE_UP', '値上げ PRICE_UP'],
  ['MISSING', '現在確認できない MISSING'],
  ['RETURNED', '再び確認 RETURNED'],
  ['DETAIL_CHANGED', '内容変更'],
  ['all', 'すべて'],
] as const;
const splitTags = (value: string) => [
  ...new Set(
    value
      .split(/[,、]/)
      .map((x) => x.trim())
      .filter(Boolean)
  ),
];
export function SellerWatch({
  data,
  request,
  refresh,
  go,
}: {
  data: Dataset;
  request: ApiRequest;
  refresh: () => Promise<void>;
  go: (v: string, id?: string) => void;
}) {
  const sellers = data.watchedSellers ?? [],
    listings = data.sellerListings ?? [],
    events = data.sellerListingEvents ?? [];
  const [type, setType] = useState<SellerType | 'all'>('all'),
    [input, setInput] = useState(''),
    [confirmed, setConfirmed] = useState(''),
    [newType, setNewType] = useState<SellerType>('sourcing'),
    [newName, setNewName] = useState(''),
    [newTags, setNewTags] = useState('');
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(''),
    [selected, setSelected] = useState(''),
    [filter, setFilter] = useState<string>('NEW'),
    [tagFilter, setTagFilter] = useState(''),
    [page, setPage] = useState(0),
    [savedOnly, setSavedOnly] = useState(false),
    [compareKey, setCompareKey] = useState('');
  const [salesMode, setSalesMode] = useState(false);
  const [editing, setEditing] = useState(''),
    [notes, setNotes] = useState(''),
    [tags, setTags] = useState(''),
    [editName, setEditName] = useState(''),
    [country, setCountry] = useState(''),
    [editType, setEditType] = useState<SellerType>('sourcing'),
    [editUsername, setEditUsername] = useState(''),
    [editUrl, setEditUrl] = useState(''),
    [deleting, setDeleting] = useState('');
  const needsConfirmation = (() => {
    try {
      return parseSellerInput(input).needsConfirmation;
    } catch {
      return false;
    }
  })();
  const shownSellers = sellers.filter(
      (x) => (type === 'all' || x.sellerType === type) && (!tagFilter || x.tags.includes(tagFilter))
    ),
    shownIds = new Set(shownSellers.map((x) => x.id));
  const scopeListings = listings.filter((x) => shownIds.has(x.sellerId)),
    selectedSeller = shownSellers.find((x) => x.id === selected);
  const visibleListings = scopeListings
    .filter(
      (x) =>
        (!selected || x.sellerId === selected) &&
        (filter === 'all' || x.lastEvent === filter) &&
        (filter === 'all' || x.status !== 'IGNORED') &&
        (!savedOnly || x.savedReference)
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const signals = sellerSignals(scopeListings),
    referenceIds = new Set(sellers.filter((s) => s.sellerType === 'reference').map((s) => s.id)),
    comparisonListings = listings.filter(
      (x) =>
        referenceIds.has(x.sellerId) &&
        !listingIsMissing(x) &&
        x.status !== 'IGNORED' &&
        x.canonicalCandidateKey
    );
  const comparisonKeys = [
    ...new Set(comparisonListings.map((x) => x.canonicalCandidateKey!)),
  ].sort();
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '処理できませんでした');
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
      setProgress('');
    }
  }
  async function refreshOne(s: WatchedSeller) {
    const result = (await request(`/seller-watch/${s.id}/refresh`, {})) as {
      complete: boolean;
      count: number;
      total: number;
    };
    await refresh();
    setMessage(
      `${s.sellerUsername}：${result.count}件確認${result.complete ? '' : '。全件ではありません。消えた商品の判定は保留しました'}`
    );
  }
  async function refreshAll() {
    const active = shownSellers.filter((x) => x.status === 'active');
    let done = 0;
    for (const s of active) {
      setProgress(`${done} / ${active.length} セラー確認済み`);
      try {
        await request(`/seller-watch/${s.id}/refresh`, {});
        done++;
        await refresh();
      } catch (e) {
        throw new Error(
          `${done} / ${active.length} セラー確認済み。${s.sellerUsername}: ${e instanceof Error ? e.message : '取得失敗'}。ここで更新を停止しました`
        );
      }
    }
    setMessage(`${done}人の更新が完了しました`);
  }
  async function saveListing(x: SellerListing) {
    const item = (await request(`/seller-watch/listings/${x.id}/save`, {})) as { id: string };
    await refresh();
    go('ebay-watchlist', item.id);
  }
  function changeScope(value: SellerType | 'all') {
    setType(value);
    setSelected('');
    setPage(0);
    setTagFilter('');
    setNewType(value === 'all' ? 'sourcing' : value);
  }
  return (
    <>
      <SectionHead
        eyebrow="SELLER WATCH"
        title="セラー分析"
        description="現在の出品と、確認した販売実績を分けて見ます。掲載の消失や希望価格を成約と見なすことはありません。"
        action={
          <button
            className="button primary"
            disabled={busy || !shownSellers.some((x) => x.status === 'active')}
            onClick={() => void run(refreshAll)}
          >
            {busy ? '更新中…' : 'すべて更新'}
          </button>
        }
      />
      <div className="inline-actions seller-tabs" role="group" aria-label="セラー区分">
        <button
          className={`button ${type === 'all' ? 'primary' : 'secondary'}`}
          aria-pressed={type === 'all'}
          onClick={() => changeScope('all')}
        >
          すべて
        </button>
        {sellerTypes.map((value) => (
          <button
            key={value}
            className={`button ${type === value ? 'primary' : 'secondary'}`}
            aria-pressed={type === value}
            onClick={() => changeScope(value)}
          >
            {sellerTypeLabels[value]}
          </button>
        ))}
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="notice">
          {message}
        </div>
      )}
      {progress && <p role="status">{progress}</p>}
      <div className="seller-summary">
        <div>
          <span>{type === 'reference' ? '参考セラー' : '登録セラー'}</span>
          <strong>{shownSellers.length}人</strong>
        </div>
        <div>
          <span>新しい商品</span>
          <strong>{scopeListings.filter((x) => x.lastEvent === 'NEW').length}件</strong>
        </div>
        <div>
          <span>値下げ</span>
          <strong>{scopeListings.filter((x) => x.lastEvent === 'PRICE_DOWN').length}件</strong>
        </div>
        <div>
          <span>現在確認できない MISSING</span>
          <strong>{scopeListings.filter((x) => x.lastEvent === 'MISSING').length}件</strong>
        </div>
      </div>
      {type === 'reference' && (
        <Panel title="初期参考セラー候補">
          <p className="small muted">
            公開ストアの表示名・URLを2026年10月3日に確認。Seller
            IDは要確認です。候補を選び、eBayの商品やセラーページで確認したIDを入力して登録してください。
          </p>
          <div className="seller-grid">
            {referenceSellerCandidates.map((c) => (
              <article className="watchlist-card" key={c.name}>
                <h3>{c.name}</h3>
                <Badge>要確認</Badge>
                <p className="small">ストア表示名：{c.officialName}</p>
                <External href={c.storeUrl}>公開ストアを確認</External>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => {
                    setInput(c.storeUrl);
                    setConfirmed('');
                    setNewName(c.officialName);
                    setNewType('reference');
                    setNewTags(c.tags.join(', '));
                  }}
                >
                  登録欄へ反映
                </button>
              </article>
            ))}
          </div>
        </Panel>
      )}
      <Panel title="セラーを登録">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const result = (await request('/seller-watch', {
                seller: input,
                sellerType: newType,
                storeName: newName || null,
                tags: splitTags(newTags),
                ...(needsConfirmation ? { confirmedUsername: confirmed } : {}),
              })) as { seller: WatchedSeller; created: boolean };
              await refresh();
              setType(result.seller.sellerType);
              setTagFilter('');
              setSelected(result.seller.id);
              setSalesMode(false);
              setFilter('all');
              setPage(0);
              setMessage(result.created ? 'セラーを登録しました' : '登録済みのセラーを開きました');
              setInput('');
              setConfirmed('');
              setNewName('');
              setNewTags('');
            });
          }}
        >
          <Field label="セラーIDまたはeBayセラーページURL">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={2048}
              placeholder="例：Seller ID または https://www.ebay.com/usr/..."
              required
            />
          </Field>
          {needsConfirmation && (
            <Field label="ストアページに表示されるセラーIDを確認して入力">
              <input
                value={confirmed}
                onChange={(e) => setConfirmed(e.target.value)}
                required
                placeholder="ストア名ではなくeBayセラーID"
              />
            </Field>
          )}
          <div className="form-grid">
            <Field label="登録するセラー区分">
              <select value={newType} onChange={(e) => setNewType(e.target.value as SellerType)}>
                {sellerTypes.map((x) => (
                  <option key={x} value={x}>
                    {sellerTypeLabels[x]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="セラー表示名">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={200} />
            </Field>
            <Field label="登録タグ（カンマ区切り）">
              <input value={newTags} onChange={(e) => setNewTags(e.target.value)} />
            </Field>
          </div>
          <p className="small muted">
            最大50人。登録後に「最新情報を取得」で確認します。商品0件だけではSeller
            IDの存在を判断できません。
          </p>
          <button className="button secondary" disabled={busy}>
            登録
          </button>
        </form>
      </Panel>
      <Panel title={`セラー一覧 ${shownSellers.length}人`}>
        <Field label="タグで絞る">
          <select
            value={tagFilter}
            onChange={(e) => {
              setTagFilter(e.target.value);
              setSelected('');
              setPage(0);
            }}
          >
            <option value="">すべて</option>
            {[...new Set(sellers.flatMap((x) => x.tags))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        {!shownSellers.length && <p>この区分のセラーは未登録です。</p>}
        <div className="seller-grid">
          {shownSellers.map((s) => {
            const rows = listings.filter((x) => x.sellerId === s.id);
            return (
              <article className="watchlist-card" key={s.id} data-testid="seller-card">
                <h3>{s.storeName || s.sellerUsername}</h3>
                <Badge>{sellerTypeLabels[s.sellerType]}</Badge>{' '}
                <Badge>
                  {s.identityVerification === 'api_confirmed'
                    ? 'APIで出品者確認'
                    : s.identityVerification === 'user_confirmed'
                      ? 'IDを手動確認'
                      : 'ID要確認'}
                </Badge>
                <p className="small">
                  eBay ID: {s.sellerUsername}　{s.status === 'paused' ? '一時停止中' : ''}
                </p>
                <p>
                  国：{s.sellerCountry ?? '不明'} ／ 取得商品数：{s.lastResultCount}件
                </p>
                <p>
                  現在確認できる商品 {rows.filter((x) => !listingIsMissing(x)).length}件 ／ 新規{' '}
                  {rows.filter((x) => x.lastEvent === 'NEW').length}件 ／ 値下げ{' '}
                  {rows.filter((x) => x.lastEvent === 'PRICE_DOWN').length}件 ／ 掲載不明{' '}
                  {rows.filter((x) => listingIsMissing(x)).length}件
                </p>
                <p className="small">
                  最終取得：{s.lastCheckedAt ? date(s.lastCheckedAt) : '未確認'}（
                  {ageLabel(s.lastCheckedAt)}）
                </p>
                {s.partial && (
                  <p className="notice">全件ではありません。消えた商品の判定は保留中です。</p>
                )}
                {s.lastError && <p className="notice error">{s.lastError}</p>}
                {s.tags.length > 0 && <p>タグ：{s.tags.join('・')}</p>}
                {s.storeUrl && <External href={s.storeUrl}>eBayストア</External>}
                <div className="inline-actions">
                  <button
                    className="button secondary"
                    onClick={() => {
                      setSelected(s.id);
                      setSalesMode(false);
                      setFilter('all');
                      setPage(0);
                      setSavedOnly(false);
                    }}
                  >
                    商品を見る
                  </button>
                  <button
                    className="button primary"
                    onClick={() => {
                      setSelected(s.id);
                      setSalesMode(true);
                    }}
                  >
                    販売実績を分析
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || s.status === 'paused'}
                    onClick={() => void run(() => refreshOne(s))}
                  >
                    最新情報を取得
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await request(`/seller-watch/${s.id}/edit`, {
                          status: s.status === 'active' ? 'paused' : 'active',
                        });
                        await refresh();
                      })
                    }
                  >
                    {s.status === 'active' ? '監視を一時停止' : '監視を再開'}
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => {
                      setEditing(s.id);
                      setNotes(s.notes);
                      setTags(s.tags.join(', '));
                      setEditName(s.storeName ?? '');
                      setCountry(s.sellerCountry ?? '');
                      setEditType(s.sellerType);
                      setEditUsername(s.sellerUsername);
                      setEditUrl(s.storeUrl ?? '');
                    }}
                  >
                    編集・メモ・タグ
                  </button>
                  <button className="text-button" disabled={busy} onClick={() => setDeleting(s.id)}>
                    削除
                  </button>
                </div>
                {deleting === s.id && (
                  <div className="notice">
                    <p>
                      このセラーと取得履歴を削除します。既存の商品調査・ウォッチリストは残ります。
                    </p>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await request(`/seller-watch/${s.id}/delete`, {});
                          await refresh();
                          setDeleting('');
                          if (selected === s.id) setSelected('');
                          setMessage('セラーを削除しました');
                        })
                      }
                    >
                      セラーと履歴を削除
                    </button>
                    <button className="text-button" onClick={() => setDeleting('')}>
                      キャンセル
                    </button>
                  </div>
                )}
                {editing === s.id && (
                  <div className="seller-edit">
                    <Field label="表示名">
                      <input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        maxLength={200}
                      />
                    </Field>
                    <Field label="Seller ID">
                      <input
                        value={editUsername}
                        onChange={(e) => setEditUsername(e.target.value)}
                        disabled={rows.length > 0}
                        maxLength={64}
                      />
                    </Field>
                    <Field label="ストアURL">
                      <input
                        value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                        maxLength={2048}
                      />
                    </Field>
                    <Field label="国（確認した情報）">
                      <input
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        maxLength={80}
                      />
                    </Field>
                    <Field label="セラー区分">
                      <select
                        value={editType}
                        onChange={(e) => setEditType(e.target.value as SellerType)}
                      >
                        {sellerTypes.map((x) => (
                          <option key={x} value={x}>
                            {sellerTypeLabels[x]}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="メモ">
                      <textarea
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        maxLength={5000}
                      />
                    </Field>
                    <Field label="タグ（カンマ区切り）">
                      <input value={tags} onChange={(e) => setTags(e.target.value)} />
                    </Field>
                    <p className="small muted">
                      例：{referenceTags.join(', ')}。取得履歴があるSeller IDは変更できません。
                    </p>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await request(`/seller-watch/${s.id}/edit`, {
                            storeName: editName || null,
                            sellerUsername: editUsername,
                            storeUrl: editUrl || null,
                            sellerCountry: country || null,
                            sellerType: editType,
                            notes,
                            tags: splitTags(tags),
                          });
                          await refresh();
                          setEditing('');
                        })
                      }
                    >
                      保存
                    </button>
                    <button className="text-button" onClick={() => setEditing('')}>
                      閉じる
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </Panel>
      <div className="tabs" aria-label="セラーの分析対象">
        <button className={!salesMode ? 'active' : ''} onClick={() => setSalesMode(false)}>
          現在の出品
        </button>
        <button className={salesMode ? 'active' : ''} onClick={() => setSalesMode(true)}>
          販売実績
        </button>
      </div>
      {salesMode &&
        (selectedSeller ? (
          <SellerSalesPanel
            key={selectedSeller.id}
            data={data}
            seller={selectedSeller}
            request={request}
            refresh={refresh}
            go={go}
          />
        ) : (
          <Panel title="販売実績を見るセラーを選ぶ">
            <p>
              セラー一覧の「販売実績を分析」を押してください。成約資料がないセラーも、未確認のまま表示します。
            </p>
          </Panel>
        ))}
      {!salesMode && (
        <>
          <Panel
            title={
              selectedSeller
                ? `${selectedSeller.storeName || selectedSeller.sellerUsername} の商品`
                : 'セラーの商品'
            }
          >
            <Field label="表示する変化">
              <select
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                {filters.map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <label>
              <input
                type="checkbox"
                checked={savedOnly}
                onChange={(e) => {
                  setSavedOnly(e.target.checked);
                  setPage(0);
                }}
              />{' '}
              参考保存した出品のみ
            </label>
            {selectedSeller && (
              <button
                className="text-button"
                onClick={() => {
                  setSelected('');
                  setFilter('NEW');
                  setPage(0);
                }}
              >
                全セラーに戻る
              </button>
            )}
            <p className="small muted">
              MISSINGはこの検索範囲で見つからない状態です。出品終了や成約を確定しません。送料はEBAY_USのAPI応答で、発送先によって変わります。
            </p>
            <div className="seller-feed">
              {visibleListings.slice(page * 50, (page + 1) * 50).map((x) => {
                const owner = sellers.find((s) => s.id === x.sellerId),
                  linked = data.watchlist.find((w) => w.ebayItemId === x.ebayItemId),
                  title = x.titleStudy ?? studyTitle(x.title),
                  total = listingTotal(x.price, x.currency, x.shipping, x.shippingCurrency),
                  change =
                    x.previousPrice !== null &&
                    x.price !== null &&
                    x.currency === x.previousCurrency
                      ? new Decimal(x.price).minus(x.previousPrice).toFixed(2)
                      : null;
                return (
                  <article key={x.id} data-testid="seller-listing" className="watchlist-card">
                    {x.imageUrl ? (
                      <img
                        className="seller-listing-image"
                        src={x.imageUrl}
                        alt={x.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="seller-image-placeholder">画像未取得</div>
                    )}
                    <Badge>
                      {x.lastEvent} · {eventLabels[x.lastEvent]}
                    </Badge>{' '}
                    {listingIsMissing(x) && <Badge>売れたとは限りません</Badge>}
                    <h3>{x.title}</h3>
                    <p>
                      <strong>
                        {x.currency ?? '通貨不明'} {x.price ?? '価格不明'}
                      </strong>{' '}
                      ／ {x.condition ?? '状態不明'}
                    </p>
                    <p>
                      送料 {x.shippingCurrency ?? ''} {x.shipping ?? '不明'} ／ 合計{' '}
                      {total !== null ? `${x.currency} ${total}` : '不明'}
                    </p>
                    <p>
                      ブランド（タイトル推定）：{title.brand ?? '不明'} ／ 型番候補：
                      {title.model ?? '不明'}
                    </p>
                    <p>
                      カテゴリ：{x.category ?? '不明'} ／ 商品所在地：
                      {x.itemLocationCountry ?? '不明'}
                    </p>
                    <p className="small">
                      Item ID：{x.ebayItemId} ／ 前回価格：{x.previousCurrency ?? ''}{' '}
                      {x.previousPrice ?? '不明'} ／ 価格変化：
                      {change !== null ? `${x.currency} ${change}` : '不明'}
                    </p>
                    <p className="small">
                      写真枚数：{x.photoCount ?? '不明'} ／ 返品：
                      {x.returnsAccepted === null
                        ? '不明'
                        : x.returnsAccepted
                          ? '受付あり'
                          : '受付なし'}
                    </p>
                    <p>
                      セラー：
                      <button
                        className="text-button"
                        onClick={() => {
                          setSelected(x.sellerId);
                          setFilter('all');
                          setPage(0);
                        }}
                      >
                        {owner?.storeName || owner?.sellerUsername || '不明'}
                      </button>
                    </p>
                    <p className="small">
                      初回観測 {date(x.firstSeenAt)} ／ 最終取得 {date(x.lastSeenAt)}
                    </p>
                    <External href={x.url}>eBayで開く</External>
                    <div className="inline-actions">
                      <button
                        className="button primary"
                        disabled={busy}
                        onClick={() =>
                          void run(() =>
                            x.linkedProductId
                              ? (go('product', x.linkedProductId), Promise.resolve())
                              : linked
                                ? (go('ebay-watchlist', linked.id), Promise.resolve())
                                : saveListing(x)
                          )
                        }
                      >
                        {x.linkedProductId ? '商品調査を開く' : 'JTHで調査を開始'}
                      </button>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await request(
                              `/seller-watch/listings/${x.id}/${x.status === 'IGNORED' ? 'restore' : 'ignore'}`,
                              {}
                            );
                            await refresh();
                          })
                        }
                      >
                        {x.status === 'IGNORED' ? '無視を解除' : '無視'}
                      </button>
                    </div>
                    <details className="source-detail">
                      <summary>出品の説明を参考にする</summary>
                      <ListingStudyPanel
                        listing={x}
                        busy={busy}
                        run={run}
                        request={request}
                        refresh={refresh}
                      />
                    </details>
                  </article>
                );
              })}
            </div>
            {!visibleListings.length && (
              <p>この条件の商品はまだありません。セラーを更新するか、表示条件を変えてください。</p>
            )}
            {visibleListings.length > 50 && (
              <div className="inline-actions">
                <button
                  className="button secondary"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  前へ
                </button>
                <span>
                  {page + 1} / {Math.ceil(visibleListings.length / 50)}
                </span>
                <button
                  className="button secondary"
                  disabled={(page + 1) * 50 >= visibleListings.length}
                  onClick={() => setPage(page + 1)}
                >
                  次へ
                </button>
              </div>
            )}
          </Panel>
          {type === 'reference' && (
            <details className="source-detail">
              <summary>参考セラーの出品を比較する（実売ではありません）</summary>
              <Panel title="参考セラー横断比較">
                <p className="small muted">
                  タイトルから推定した同じ型番候補を表示します。仕様・状態・付属品・配送先の違いを確認してください。実売相場ではありません。
                </p>
                <Field label="比較する型番候補">
                  <select value={compareKey} onChange={(e) => setCompareKey(e.target.value)}>
                    <option value="">型番候補を選択</option>
                    {comparisonKeys.map((key) => (
                      <option key={key}>{key}</option>
                    ))}
                  </select>
                </Field>
                <div className="seller-comparison-scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          'セラー',
                          '商品価格',
                          '送料',
                          '合計',
                          'Condition',
                          '付属品表記項目',
                          'タイトル文字数',
                          '写真枚数',
                          '返品',
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {comparisonListings
                        .filter((x) => x.canonicalCandidateKey === compareKey)
                        .map((x) => (
                          <tr key={x.id}>
                            <td>
                              <External href={x.url}>
                                {sellers.find((s) => s.id === x.sellerId)?.storeName ||
                                  sellers.find((s) => s.id === x.sellerId)?.sellerUsername ||
                                  '不明'}
                              </External>
                            </td>
                            <td>
                              {x.currency} {x.price ?? '不明'}
                            </td>
                            <td>
                              {x.shippingCurrency} {x.shipping ?? '不明'}
                            </td>
                            <td>
                              {listingTotal(x.price, x.currency, x.shipping, x.shippingCurrency) ??
                                '不明'}{' '}
                              {x.currency}
                            </td>
                            <td>{x.condition ?? '不明'}</td>
                            <td>{x.descriptionStudy?.accessories.join('・') || '不明'}</td>
                            <td>{(x.titleStudy ?? studyTitle(x.title)).length}</td>
                            <td>{x.photoCount ?? '不明'}</td>
                            <td>
                              {x.returnsAccepted === null
                                ? '不明'
                                : x.returnsAccepted
                                  ? '可'
                                  : '不可'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {!comparisonKeys.length && <p>参考セラーの商品取得後に比較できます。</p>}
              </Panel>
            </details>
          )}
          <details className="seller-details">
            <summary>詳しく見る：観測内容と商品候補</summary>
            {selectedSeller && (
              <Panel title="観測できた事実">
                <p>
                  観測開始 {date(selectedSeller.firstSeenAt)} ／ 最終取得{' '}
                  {selectedSeller.lastCheckedAt ? date(selectedSeller.lastCheckedAt) : '未確認'}
                </p>
                <p>
                  現在確認できる商品{' '}
                  {
                    scopeListings.filter((x) => x.sellerId === selected && !listingIsMissing(x))
                      .length
                  }
                  件 ／ 観測した商品 {scopeListings.filter((x) => x.sellerId === selected).length}件
                </p>
                <p>
                  価格帯：
                  {[
                    ...new Set(
                      scopeListings
                        .filter((x) => x.sellerId === selected)
                        .map((x) => x.currency)
                        .filter(Boolean)
                    ),
                  ]
                    .map((currency) => {
                      const nums = scopeListings
                        .filter(
                          (x) =>
                            x.sellerId === selected &&
                            x.currency === currency &&
                            x.price !== null &&
                            !listingIsMissing(x)
                        )
                        .map((x) => Number(x.price));
                      return nums.length
                        ? `${currency} ${Math.min(...nums)}–${Math.max(...nums)}`
                        : '';
                    })
                    .filter(Boolean)
                    .join(' / ') || '不明'}
                </p>
                <p>
                  推定ブランド：
                  {[
                    ...new Set(
                      scopeListings
                        .filter((x) => x.sellerId === selected)
                        .map((x) => studyTitle(x.title).brand)
                        .filter(Boolean)
                    ),
                  ].join('・') || '不明'}
                </p>
                <p>
                  カテゴリ：
                  {[
                    ...new Set(
                      scopeListings
                        .filter((x) => x.sellerId === selected)
                        .map((x) => x.category)
                        .filter(Boolean)
                    ),
                  ]
                    .slice(0, 8)
                    .join('・') || '不明'}
                </p>
                <p>
                  新規 {events.filter((x) => x.sellerId === selected && x.kind === 'NEW').length}件
                  ／ 価格変更{' '}
                  {
                    events.filter(
                      (x) => x.sellerId === selected && ['PRICE_DOWN', 'PRICE_UP'].includes(x.kind)
                    ).length
                  }
                  件
                </p>
                <p>
                  セラー評価 {selectedSeller.feedbackPercentage ?? '不明'}% ／ 評価件数{' '}
                  {selectedSeller.feedbackScore ?? '不明'}
                </p>
                <p>メモ：{selectedSeller.notes || 'なし'}</p>
              </Panel>
            )}
            <Panel title="同じ型番候補の観測">
              <p className="small muted">
                タイトルから推定した候補です。同一商品・需要・競合数の確定ではありません。
              </p>
              {signals.repeat
                .filter((x) => !selected || x.sellerId === selected)
                .map((x) => (
                  <p key={x.sellerId + x.canonicalCandidateKey}>
                    同じセラーで {x.count}出品を観測：{x.canonicalCandidateKey}（{x.basis}）
                  </p>
                ))}
              {signals.cross.map((x) => (
                <p key={x.canonicalCandidateKey}>
                  複数の監視セラー {x.count}人で観測：{x.canonicalCandidateKey}（{x.basis}）
                </p>
              ))}
              {!signals.repeat.length && !signals.cross.length && <p>該当する観測はありません。</p>}
            </Panel>
            <Panel title="変化の履歴">
              {events
                .filter(
                  (x) =>
                    x.kind !== 'SALE_EVIDENCE' &&
                    shownIds.has(x.sellerId) &&
                    (!selected || x.sellerId === selected)
                )
                .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
                .slice(0, 100)
                .map((x) => (
                  <p key={x.id}>
                    {date(x.capturedAt)}　{x.kind} {eventLabels[x.kind]}　{x.title} ／{' '}
                    {x.previousCurrency} {x.previousPrice ?? '不明'} → {x.currency}{' '}
                    {x.price ?? '不明'} ／ 送料 {x.shippingCurrency} {x.shipping ?? '不明'}
                  </p>
                ))}
            </Panel>
          </details>
        </>
      )}
    </>
  );
}

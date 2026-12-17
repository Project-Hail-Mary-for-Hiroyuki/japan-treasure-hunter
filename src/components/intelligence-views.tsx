'use client';
import { useState } from 'react';
import { scenarioSchema, type Dataset, type Product, type Scenario } from '@/lib/model';
import { decisionIntelligence } from '@/lib/intelligence';
import { domesticSearchLinks } from '@/lib/discovery';
import { Badge, Empty, External, Field, Panel, SectionHead, usd, yen, date } from './ui';
import type { ApiRequest } from './ebay-panel';

export function TreasureList({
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
  const [busy, setBusy] = useState(''),
    [message, setMessage] = useState('');
  async function recheck(id: string) {
    setBusy(id);
    setMessage('');
    try {
      await request(`/treasures/${id}/recheck`, {});
      await refresh();
      setMessage('再チェックしました。現在保存されている市場資料で更新しています。');
    } finally {
      setBusy('');
    }
  }
  return (
    <>
      <SectionHead
        eyebrow="TREASURE REPEAT LIST"
        title="再仕入れしたい型番を、もう一度探す。"
        description="過去の調査を使い回すための型番リストです。再チェックは自動購入ではなく、保存済みの市場資料を再集計します。"
      />
      {message && <div className="notice">{message}</div>}
      <Panel title={`${data.treasures.length}件のTreasure`}>
        {data.treasures.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>商品</th>
                  <th>過去eBay中央値</th>
                  <th>過去国内価格</th>
                  <th>目標利益を残す仕入上限</th>
                  <th>想定利益</th>
                  <th>Sold</th>
                  <th>最終確認</th>
                  <th>再検索</th>
                </tr>
              </thead>
              <tbody>
                {[...data.treasures]
                  .sort((a, b) => b.lastCheckedAt.localeCompare(a.lastCheckedAt))
                  .map((x) => {
                    const q = [x.brand, x.model, x.variant].filter(Boolean).join(' '),
                      links = domesticSearchLinks(q);
                    return (
                      <tr key={x.id}>
                        <td>
                          <button
                            className="text-button"
                            data-help="保存済みTreasureの商品詳細を開き、過去の調査内容を確認します。"
                            onClick={() => go('product', x.productId)}
                          >
                            <strong>{x.name}</strong>
                          </button>
                          <small>
                            {x.brand} {x.model} {x.variant}
                          </small>
                        </td>
                        <td>{usd(x.historicalEbayMedian)}</td>
                        <td>{yen(x.historicalDomesticPrice)}</td>
                        <td>
                          {x.buyLimitBasis === 'target_profit'
                            ? yen(x.maxBuyPrice)
                            : '再集計が必要'}
                          {x.buyLimitBasis !== 'target_profit' && <small>旧記録は損益分岐額</small>}
                        </td>
                        <td>{yen(x.expectedProfit)}</td>
                        <td>{x.soldCount}件</td>
                        <td>{date(x.lastCheckedAt)}</td>
                        <td>
                          <div className="inline-actions">
                            <button
                              className="button secondary"
                              data-help="保存済みの市場資料をもう一度集計し、現在の参考値を更新します。"
                              disabled={busy === x.id}
                              onClick={() => void recheck(x.id)}
                            >
                              {busy === x.id ? '確認中…' : '相場を再集計'}
                            </button>
                            <button
                              className="button primary"
                              data-help="新しく見つけた検索結果を、このTreasureの調査へ取り込みます。"
                              onClick={() => go('research', x.id)}
                            >
                              検索結果を取り込む
                            </button>
                          </div>
                          <details>
                            <summary>国内4市場で探す</summary>
                            <div className="source-links">
                              {links.map((l) => (
                                <External key={l.label} href={l.url}>
                                  {l.label}
                                </External>
                              ))}
                            </div>
                            <small className="muted">検索語：{q}</small>
                          </details>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Treasureはまだありません"
            description="商品詳細で型番と市場資料を確認したあと、「Treasure Listに保存」を使ってください。"
          />
        )}
      </Panel>
    </>
  );
}

export function SourceIntelligence({
  data,
  request,
  refresh,
  go,
  initialProductId,
}: {
  data: Dataset;
  request: ApiRequest;
  refresh: () => Promise<void>;
  go: (v: string, id?: string) => void;
  initialProductId?: string;
}) {
  const [busy, setBusy] = useState(false),
    [productId, setProductId] = useState(initialProductId ?? data.products[0]?.id ?? ''),
    [marketplace, setMarketplace] = useState('Mercari'),
    [name, setName] = useState(''),
    [url, setUrl] = useState(''),
    [purchases, setPurchases] = useState(0),
    [sales, setSales] = useState(0),
    [actualProfit, setActualProfit] = useState(0),
    [problems, setProblems] = useState(0),
    [notes, setNotes] = useState(''),
    [message, setMessage] = useState('');
  async function save() {
    if (!productId || !name || !url) return;
    setBusy(true);
    try {
      await request('/procurement-sources', {
        productId,
        marketplace,
        sellerOrShopName: name,
        sellerOrShopUrl: url,
        successfulPurchaseCount: purchases,
        successfulSaleCount: sales,
        actualProfitTotal: actualProfit,
        problemCount: problems,
        notes,
      });
      await refresh();
      setMessage('仕入れ先情報を保存しました。同じURLは既存の仕入れ先へ統合します。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SectionHead
        eyebrow="SOURCE INTELLIGENCE"
        title="商品だけでなく、仕入れ先の履歴も見る。"
        description="購入・販売・問題回数は手動記録です。実販売結果から自動集計しているわけではありません。仕入れ判定を上書きしません。"
      />
      {message && <div className="notice">{message}</div>}
      <div className="detail-columns">
        <Panel title="仕入れ先を登録・更新">
          <div className="form-grid">
            <Field label="関連する商品">
              <select value={productId} onChange={(e) => setProductId(e.target.value)}>
                <option value="">商品を選択</option>
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="仕入れ元">
              <input value={marketplace} onChange={(e) => setMarketplace(e.target.value)} />
            </Field>
            <Field label="出品者・店舗名" wide>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="出品者・店舗URL" wide>
              <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} />
            </Field>
            <Field label="購入成功回数">
              <input
                type="number"
                min="0"
                value={purchases}
                onChange={(e) => setPurchases(Number(e.target.value))}
              />
            </Field>
            <Field label="販売成功回数">
              <input
                type="number"
                min="0"
                value={sales}
                onChange={(e) => setSales(Number(e.target.value))}
              />
            </Field>
            <Field label="実利益合計（円）">
              <input
                type="number"
                value={actualProfit}
                onChange={(e) => setActualProfit(Number(e.target.value))}
              />
            </Field>
            <Field label="問題回数">
              <input
                type="number"
                min="0"
                value={problems}
                onChange={(e) => setProblems(Number(e.target.value))}
              />
            </Field>
            <Field label="メモ" wide>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
          <button
            className="button primary"
            data-help="選択した商品と仕入れ先URLを関連付け、購入・販売実績や問題回数を保存します。"
            disabled={busy || !productId || !name || !url}
            onClick={() => void save()}
          >
            {busy ? '保存中…' : '仕入れ先を保存'}
          </button>
        </Panel>
        <div data-help="仕入れ先スコアが何を根拠に増減するかを説明します。実績が少ない間は信頼度を低く保ちます。">
          <Panel title="Scoreの考え方">
            <p>
              初期値50点から、確認済み商品、実購入、実販売を加点し、問題回数を減点します。候補が少ない間はconfidenceをLowに保ちます。
            </p>
            <p className="small muted">
              型番の正確さや説明品質は、リンクした商品で確認済みになった事実だけを加点に利用します。推測で加点しません。
            </p>
          </Panel>
        </div>
      </div>
      <Panel title={`${data.procurementSources.length}件の仕入れ先`}>
        <div className="source-intel-grid">
          {data.procurementSources.map((s) => (
            <article className="source-intel-card" key={s.id}>
              <div>
                <Badge
                  tone={s.sourceScore >= 75 ? 'green' : s.sourceScore >= 55 ? 'amber' : 'neutral'}
                >
                  Source Score {s.sourceScore}
                </Badge>
                <Badge>confidence {s.sourceConfidence}</Badge>
              </div>
              <h3>{s.sellerOrShopName}</h3>
              <p>{s.marketplace}</p>
              <External href={s.sellerOrShopUrl}>仕入れ先ページ</External>
              <dl className="info-list">
                <div>
                  <dt>候補</dt>
                  <dd>{s.productIds.length}件</dd>
                </div>
                <div>
                  <dt>購入成功</dt>
                  <dd>{s.successfulPurchaseCount}件</dd>
                </div>
                <div>
                  <dt>販売成功</dt>
                  <dd>{s.successfulSaleCount}件</dd>
                </div>
                <div>
                  <dt>問題</dt>
                  <dd>{s.problemCount}件</dd>
                </div>
                <div>
                  <dt>平均実利益</dt>
                  <dd>
                    {s.successfulSaleCount
                      ? yen(Math.round(s.actualProfitTotal / s.successfulSaleCount))
                      : '—'}
                  </dd>
                </div>
              </dl>
              <p className="small muted">{s.notes || 'メモなし'}</p>
              <div className="inline-actions">
                {s.productIds.slice(0, 3).map((id) => (
                  <button
                    key={id}
                    className="text-button"
                    data-help="この仕入れ先と関連付けた商品調査を開きます。"
                    onClick={() => go('product', id)}
                  >
                    {data.products.find((p) => p.id === id)?.model || '関連商品'}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      </Panel>
    </>
  );
}

export function ProductResearchCapture({
  product,
  data,
  request,
  refresh,
}: {
  product: Product;
  data: Dataset;
  request: ApiRequest;
  refresh: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  const [query, setQuery] = useState([product.brand, product.model].filter(Boolean).join(' ')),
    [sourceUrl, setSourceUrl] = useState('https://www.ebay.com/sh/research'),
    [soldCount, setSoldCount] = useState(''),
    [active, setActive] = useState(''),
    [sellThrough, setSellThrough] = useState(''),
    [average, setAverage] = useState(''),
    [median, setMedian] = useState(''),
    [p25, setP25] = useState(''),
    [p75, setP75] = useState(''),
    [min, setMin] = useState(''),
    [max, setMax] = useState(''),
    [shipping, setShipping] = useState(''),
    [lastSold, setLastSold] = useState(''),
    [evidence, setEvidence] = useState('');
  const snapshots = data.marketSnapshots
    .filter((x) => x.productId === product.id)
    .sort((a, b) => b.retrievedAt.localeCompare(a.retrievedAt));
  const n = (v: string) => (v.trim() === '' ? null : Number(v));
  async function save() {
    setError('');
    setMessage('');
    if (soldCount.trim() === '') {
      setError('Sold件数を入力してください。確認した0件は0と入力します。');
      return;
    }
    setBusy(true);
    try {
      await request(`/products/${product.id}/product-research-snapshot`, {
        query,
        sourceUrl,
        soldCount: Number(soldCount),
        activeListingCount: n(active),
        sellThroughPercent: n(sellThrough),
        medianSoldPrice: n(median),
        averageSoldPrice: n(average),
        p25SoldPrice: n(p25),
        p75SoldPrice: n(p75),
        minSoldPrice: n(min),
        maxSoldPrice: n(max),
        averageShipping: n(shipping),
        lastSoldDate: lastSold || null,
        evidence,
      });
      await refresh();
      setMessage('Product Researchの集計を市場スナップショットとして保存しました。');
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存できませんでした');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel
      title="eBay Product Researchの集計を記録"
      action={
        <div className="inline-actions">
          <External href="https://www.ebay.com/sh/research">Product Researchを開く</External>
          <button
            className="button secondary"
            data-help="eBay Product Researchで確認したSold件数や価格帯を手動で記録する入力欄を開閉します。"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? '入力を閉じる' : '集計を記録'}
          </button>
        </div>
      }
    >
      <p className="small muted">
        eBay公式画面で確認した集計値を手動で証跡化します。画面にない値は空欄のままにし、平均を中央値・P25として置き換えません。この記録だけでBUYにはしません。
      </p>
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
        <div className="stack">
          <div className="form-grid">
            <Field label="Product Research検索語" wide>
              <input value={query} onChange={(e) => setQuery(e.target.value)} />
            </Field>
            <Field label="Product Research URL" wide>
              <input type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} />
            </Field>
            <Field label="Sold件数">
              <input
                aria-label="Product Research Sold件数"
                type="number"
                min="0"
                value={soldCount}
                onChange={(e) => setSoldCount(e.target.value)}
              />
            </Field>
            <Field label="Active件数（表示される場合）">
              <input
                type="number"
                min="0"
                value={active}
                onChange={(e) => setActive(e.target.value)}
              />
            </Field>
            <Field label="Sell-through %">
              <input
                type="number"
                min="0"
                step="0.01"
                value={sellThrough}
                onChange={(e) => setSellThrough(e.target.value)}
              />
            </Field>
            <Field label="平均Sold価格 USD">
              <input
                type="number"
                min="0"
                step="0.01"
                value={average}
                onChange={(e) => setAverage(e.target.value)}
              />
            </Field>
            <Field label="中央値 USD（表示される場合）">
              <input
                type="number"
                min="0"
                step="0.01"
                value={median}
                onChange={(e) => setMedian(e.target.value)}
              />
            </Field>
            <Field label="P25 USD（表示される場合）">
              <input
                type="number"
                min="0"
                step="0.01"
                value={p25}
                onChange={(e) => setP25(e.target.value)}
              />
            </Field>
            <Field label="P75 USD（表示される場合）">
              <input
                type="number"
                min="0"
                step="0.01"
                value={p75}
                onChange={(e) => setP75(e.target.value)}
              />
            </Field>
            <Field label="最低Sold価格 USD">
              <input
                type="number"
                min="0"
                step="0.01"
                value={min}
                onChange={(e) => setMin(e.target.value)}
              />
            </Field>
            <Field label="最高Sold価格 USD">
              <input
                type="number"
                min="0"
                step="0.01"
                value={max}
                onChange={(e) => setMax(e.target.value)}
              />
            </Field>
            <Field label="平均送料 USD">
              <input
                type="number"
                min="0"
                step="0.01"
                value={shipping}
                onChange={(e) => setShipping(e.target.value)}
              />
            </Field>
            <Field label="最新Sold日">
              <input type="date" value={lastSold} onChange={(e) => setLastSold(e.target.value)} />
            </Field>
            <Field label="画面で確認した内容" wide>
              <textarea
                required
                rows={4}
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                placeholder="期間、状態、出品国・購入者地域、単品/セット、除外語、表示された指標など"
              />
            </Field>
          </div>
          <button
            className="button primary"
            data-help="入力したProduct Researchの集計値と確認メモを、出典付きの調査記録として保存します。"
            disabled={busy || !query.trim() || !sourceUrl || !evidence.trim()}
            onClick={() => void save()}
          >
            {busy ? '保存中…' : '確認した集計を保存'}
          </button>
        </div>
      )}
      {snapshots.length > 0 && (
        <div className="observation-list">
          {snapshots.slice(0, 5).map((s) => (
            <div key={s.id}>
              <strong>
                {s.provider === 'Manual Import' ? 'Product Research手動記録' : '既存資料の再集計'}{' '}
                ／ Sold {s.metrics.soldCount}件
              </strong>
              <small>
                {date(s.retrievedAt)} ／ {s.query} ／ {s.metrics.dataSource}
              </small>
              <p>
                中央値 {usd(s.metrics.medianSoldPrice)} ／ 平均 {usd(s.metrics.averageSoldPrice)} ／
                P25 {usd(s.metrics.p25SoldPrice)} ／ Active {s.metrics.activeListingCount ?? '不明'}{' '}
                ／ Sell-through{' '}
                {s.metrics.sellThroughRate === null
                  ? '不明'
                  : Math.round(s.metrics.sellThroughRate * 1000) / 10 + '%'}
              </p>
              {s.sourceUrl && <External href={s.sourceUrl}>保存した出典</External>}
              {s.evidence && (
                <details>
                  <summary>確認メモ</summary>
                  <p className="prewrap">{s.evidence}</p>
                </details>
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

export function ProductIntelligenceSummary({
  product,
  data,
  scenario: currentScenario,
}: {
  product: Product;
  data: Dataset;
  scenario?: Scenario;
}) {
  const latest = data.analyses
    .filter((x) => x.productId === product.id)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const saved = scenarioSchema.safeParse(latest?.input.scenario);
  const scenario =
    currentScenario ??
    (saved.success
      ? saved.data
      : { saleUsd: '0', buyerShippingUsd: '0', buyerTaxUsd: '0', priceEvidence: '' });
  const info = decisionIntelligence(
    product,
    data.comparables,
    data.searches,
    data.settings,
    scenario,
    new Date(),
    data.marketSnapshots
  );
  return (
    <Panel className="intelligence-summary">
      <div className="intel-top">
        <Badge
          tone={
            info.recommendation === 'BUY'
              ? 'green'
              : info.recommendation === 'SKIP'
                ? 'amber'
                : 'neutral'
          }
        >
          {info.recommendation}
        </Badge>
        <span>
          Match confidence{' '}
          <strong>
            {info.match.confidence} / {info.match.score}
          </strong>
        </span>
      </div>
      <div className="intel-metrics">
        <div>
          <span>確認済み実売中央値</span>
          <strong>{usd(info.profits.expectedSale)}</strong>
        </div>
        <div>
          <span>中央値での想定利益</span>
          <strong>{yen(info.profits.expectedProfit)}</strong>
        </div>
        <div>
          <span>保守的価格での利益</span>
          <strong>{yen(info.profits.downsideProfit)}</strong>
          <small>{info.profits.downsideConfidence} confidence</small>
        </div>
        <div>
          <span>需要指標（参考）</span>
          <strong>
            {info.market.sellThroughRate === null
              ? '—'
              : Math.round(info.market.sellThroughRate * 100) + '%'}
          </strong>
        </div>
      </div>
      {info.blocking.length > 0 && (
        <ul className="purchase-reasons">
          {info.blocking.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {info.redFlags.length > 0 && (
        <div className="red-flags">
          {info.redFlags.map((f) => (
            <Badge key={f} tone="amber">
              {f}
            </Badge>
          ))}
        </div>
      )}
      <p className="small muted">
        BUY / WATCH / SKIP
        は現在の入力と確認済みSoldに基づく共通判定です。集計資料だけでBUYにはしません。購入操作は行わず、最終判断は人間が行います。
      </p>
    </Panel>
  );
}

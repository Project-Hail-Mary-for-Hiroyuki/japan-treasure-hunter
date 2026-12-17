'use client';
import { domesticSearchLinks } from '@/lib/discovery';
import { cameraStateLines } from '@/lib/camera';
import { useState } from 'react';
import {
  ArrowLeft,
  Plus,
  Pencil,
  ShieldCheck,
  AlertTriangle,
  Save,
  ImagePlus,
  ChevronDown,
} from 'lucide-react';
import {
  statuses,
  scenarioSchema,
  type Product,
  type Dataset,
  type Scenario,
  type Comparable,
  comparableInput,
} from '@/lib/model';
import { assessment, nextResearchStep } from '@/lib/domain';
import { Field, Panel, Badge, External, ProductIcon, yen, usd, date, Empty } from './ui';
import { MarketForm, SearchForm } from './market-form';
import { SourceBody } from './source-body';
import { SoldImport } from './sold-import';
import { ShippingQuote } from './shipping-quote';
import { EbayPanel, type ApiRequest } from './ebay-panel';
import { ebayListingSchema } from '@/lib/ebay';
import {
  ProductIntelligenceSummary,
  ProductResearchCapture,
  SourceIntelligence,
} from './intelligence-views';
function imageDescription(s: { query: string; raw: string }) {
  if (s.query.startsWith('screenshot-import:')) return '登録元のスクリーンショット';
  try {
    if (JSON.parse(s.raw).type === 'sold-import-batch')
      return 'Sold資料の元画像（文字認識結果は下の出典記録を参照）';
  } catch {}
  return s.raw;
}
type Mutate = (path: string, input: unknown, message?: string) => Promise<boolean>;
export function ProductDetail({
  product: p,
  data,
  onBack,
  onEdit,
  mutate,
  busy,
  request,
  refresh,
}: {
  product: Product;
  data: Dataset;
  onBack: () => void;
  onEdit: () => void;
  mutate: Mutate;
  busy: boolean;
  request: ApiRequest;
  refresh: () => Promise<void>;
}) {
  const latest = data.analyses
    .filter((x) => x.productId === p.id)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const previous = scenarioSchema.safeParse(latest?.input.scenario);
  const [v, setV] = useState<Scenario>(
    previous.success
      ? previous.data
      : { saleUsd: '0', buyerShippingUsd: '0', buyerTaxUsd: '0', priceEvidence: '' }
  );
  const [editingComparable, setEditingComparable] = useState<Comparable | null>(null);
  const [tab, setTab] = useState('overview'),
    [adding, setAdding] = useState(false),
    [targetStatus, setTarget] = useState(p.status),
    [reason, setReason] = useState(''),
    [imageDesc, setImageDesc] = useState(''),
    [imageError, setImageError] = useState('');
  const safeScenario = {
    ...v,
    saleUsd: v.saleUsd || '0',
    buyerShippingUsd: v.buyerShippingUsd || '0',
    buyerTaxUsd: v.buyerTaxUsd || '0',
    shippingQuote: v.shippingQuote
      ? {
          ...v.shippingQuote,
          costYen: v.shippingQuote.costYen || '0',
          packagingYen: v.shippingQuote.packagingYen || '0',
        }
      : undefined,
  };
  const a = assessment(p, data.comparables, data.searches, data.settings, safeScenario),
    m = a.stats,
    c = a.calc;
  const step = nextResearchStep(p, data.comparables),
    nextAction = {
      ...step,
      action:
        step.key === 'identity' || step.key === 'domestic'
          ? onEdit
          : step.key === 'sold'
            ? () => setTab('market')
            : () => setTab('overview'),
    };
  const sources = data.sources.filter((x) => x.productId === p.id),
    history = data.history
      .filter((x) => x.productId === p.id)
      .sort((a, b) => b.at.localeCompare(a.at));
  const ebaySources = sources.flatMap((s) => {
    try {
      const r = ebayListingSchema.safeParse(JSON.parse(s.raw));
      return r.success ? [{ source: s, listing: r.data }] : [];
    } catch {
      return [];
    }
  });
  const images = sources.filter((x) => x.fileHash),
    saved = data.analyses
      .filter((x) => x.productId === p.id)
      .sort((a, b) => b.at.localeCompare(a.at));
  async function upload(file: File | undefined) {
    if (!file) return;
    setImageError('');
    if (file.size > 10_000_000) {
      setImageError('画像は10MB以下にしてください');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setImageError('画像を読み込めませんでした');
    reader.onload = async () => {
      await mutate(
        `/products/${p.id}/images`,
        {
          base64: (reader.result as string).split(',')[1],
          description: imageDesc || file.name,
          url: p.url,
        },
        '画像を保存しました'
      );
    };
    reader.readAsDataURL(file);
  }
  return (
    <>
      {imageError && (
        <div className="notice error" role="alert">
          {imageError}
        </div>
      )}
      <button className="back" data-help="商品詳細を閉じて候補一覧へ戻ります。" onClick={onBack}>
        <ArrowLeft size={16} />
        候補一覧に戻る
      </button>
      <div className="detail-header">
        <ProductIcon category={p.category} large />
        <div className="detail-title">
          <div className="overline">
            {p.category} <span>/</span> {p.brand || 'メーカー未確認'}
          </div>
          <h1>{p.name}</h1>
          <div className="detail-meta">
            <Badge tone={p.identity === '確認済み' ? 'green' : 'amber'}>
              {p.identity === '確認済み' && <ShieldCheck size={12} />}同定：{p.identity}
            </Badge>
            <Badge>{p.status}</Badge>
            <span className="small muted">
              登録 {new Date(p.createdAt).toLocaleDateString('ja-JP')}
            </span>
          </div>
        </div>
        <div className="inline-actions">
          <button
            className="button secondary"
            data-help="利益や実売を確認できた型番をTreasure Listへ保存し、あとで再検索しやすくします。"
            disabled={busy}
            onClick={() =>
              mutate(`/products/${p.id}/treasure`, {}, '再仕入れしたい型番に保存しました')
            }
          >
            再仕入れしたい型番に保存
          </button>
          <button
            className="button secondary"
            data-help="型番・状態・国内価格・送料・メモなど、この商品の基本情報を修正します。"
            onClick={onEdit}
          >
            <Pencil size={14} />
            商品を編集
          </button>
        </div>
      </div>
      <ProductIntelligenceSummary product={p} data={data} scenario={safeScenario} />
      {data.watchlist?.some((x) => x.linkedProductId === p.id) && (
        <Panel title="次にやること">
          <p>不足している情報から、次の確認を1つずつ進めます。</p>
          <button
            className="button primary"
            data-help="現在不足している情報から、次に優先して行う調査へ進みます。"
            onClick={nextAction.action}
          >
            {nextAction.label}
          </button>
          <small>{nextAction.hint}</small>
          <div className="inline-actions">
            {step.key !== 'identity' && (
              <button
                className="text-button"
                data-help="メーカー・型番・仕様が正しいかを確認し、必要なら修正します。"
                onClick={onEdit}
              >
                型番・仕様を確認
              </button>
            )}
            <button
              className="text-button"
              data-help="海外の比較事例タブへ移動し、eBay Soldなどの実売根拠を確認します。"
              onClick={() => setTab('market')}
            >
              eBay Soldを調べる
            </button>
            <button
              className="text-button"
              data-help="国内価格・送料・仕入れ元など、仕入れ候補の情報を記録します。"
              onClick={onEdit}
            >
              国内仕入れ候補を記録
            </button>
          </div>
        </Panel>
      )}
      {data.watchlist?.some((x) => x.linkedProductId === p.id) && (
        <Panel title="国内仕入れ候補を探す">
          <p>
            同じ型番・仕様の候補を探し、価格・送料・状態・国内URLを「商品を編集」で記録してください。
          </p>
          <div className="source-links">
            {domesticSearchLinks(
              [p.brand, p.model, p.variant].filter(Boolean).join(' ') || p.name
            ).map((x) => (
              <External key={x.label} href={x.url}>
                {x.label}
              </External>
            ))}
          </div>
          <a href="#ebay-watchlist">eBay ウォッチリストへ戻る</a>
        </Panel>
      )}
      <div className="tabs">
        {[
          [
            'overview',
            '調査と利益',
            '販売価格・送料・手数料を入れて、想定利益や仕入れ上限を確認します。',
          ],
          [
            'market',
            '海外の比較事例',
            'eBay Soldなど、同じ型番・仕様・状態の実売事例を確認します。',
          ],
          [
            'evidence',
            '出典と写真',
            '調査に使ったURL・原文・写真・スクリーンショットを確認します。',
          ],
          [
            'history',
            '判断の履歴',
            '状態変更や保存した利益試算など、これまでの判断履歴を確認します。',
          ],
        ].map(([key, label, help]) => (
          <button
            key={key}
            className={tab === key ? 'active' : ''}
            data-help={help}
            onClick={() => setTab(key)}
          >
            {label}
            {key === 'market' && <span>{m.rows.length}</span>}
          </button>
        ))}
      </div>
      {tab === 'overview' && (
        <>
          <div className="metrics detail-metrics">
            <div className="metric">
              <span>国内の購入費用</span>
              <strong>{c ? yen(c.acquisition) : '未確認'}</strong>
              <small>商品＋国内送料＋購入時費用</small>
            </div>
            <div className="metric">
              <span>同型の実売中央値</span>
              <strong>{usd(m.median)}</strong>
              <small>直近90日・USD・確認済み {m.count}件</small>
            </div>
            <div className="metric">
              <span>安全余裕後の想定利益</span>
              <strong className={c && c.net > 0 ? 'green-text' : ''}>
                {c && Number(v.saleUsd) > 0 ? yen(c.net) : '—'}
              </strong>
              <small>
                {!c
                  ? '国内仕入れ価格・送料を確認してください'
                  : Number(v.saleUsd) > 0
                    ? '入力した価格で売れた場合'
                    : '販売価格を入力してください'}
              </small>
            </div>
            <div className="metric">
              <span>目標利益を残す仕入上限</span>
              <strong>{c && Number(v.saleUsd) > 0 ? yen(c.buyLimit) : '—'}</strong>
              <small>商品本体の価格・目標 {yen(Number(data.settings.targetProfit))}</small>
            </div>
          </div>
          <div className="detail-columns">
            <div className="stack">
              <EbayPanel
                product={p}
                scenario={v}
                request={request}
                onApplied={async (value) => {
                  setV(value);
                  await refresh();
                }}
              />
              <Panel
                title="販売価格と利益のシミュレーション"
                action={<span className="eyebrow">USD → JPY</span>}
              >
                {v.priceSourceKind === 'active' && (
                  <div className="notice amber">
                    出品価格による仮試算です。実際に売れた価格を確認するまで仕入れ候補にはできません。
                  </div>
                )}
                {!data.settings.ratesConfirmed && (
                  <div className="notice amber">
                    <AlertTriangle size={16} />
                    <span>
                      手数料・為替・送料は試算用の仮定です。「利益計算設定」で確認してください。
                    </span>
                  </div>
                )}
                <div className="form-grid">
                  <Field label="想定販売価格（USD）">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={v.saleUsd}
                      onChange={(e) => setV({ ...v, saleUsd: e.target.value })}
                    />
                  </Field>
                  <Field label="購入者から受け取る送料（USD）">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={v.buyerShippingUsd}
                      onChange={(e) => setV({ ...v, buyerShippingUsd: e.target.value })}
                    />
                  </Field>
                  <Field
                    label="eBayが徴収する購入者税（USD）"
                    hint="売上には含めません。設定により手数料の計算対象に加えます。"
                  >
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={v.buyerTaxUsd}
                      onChange={(e) => setV({ ...v, buyerTaxUsd: e.target.value })}
                    />
                  </Field>
                  <Field label="価格の種類">
                    <select
                      data-help="想定販売価格が、手入力・現在出品・確認済み実売のどれを根拠にしているかを選びます。"
                      value={v.priceSourceKind ?? 'manual'}
                      onChange={(e) =>
                        setV({
                          ...v,
                          priceSourceKind: e.target.value as Scenario['priceSourceKind'],
                          priceSourceId: undefined,
                          priceEvidence: '',
                        })
                      }
                    >
                      <option value="manual">手動の仮定・根拠を入力</option>
                      <option value="active">出品価格による仮試算</option>
                      <option value="sold">確認済み実売に基づく価格</option>
                    </select>
                  </Field>
                  <Field label="販売価格の根拠">
                    <input
                      value={v.priceEvidence}
                      onChange={(e) => setV({ ...v, priceEvidence: e.target.value })}
                      placeholder="例：確認済み実売の中央値を採用"
                    />
                  </Field>
                </div>
                {m.median !== null && (
                  <div className="inline-actions">
                    <button
                      className="text-button"
                      data-help="確認済み実売の中央値を想定販売価格へ入れ、価格根拠も自動入力します。"
                      onClick={() =>
                        setV({
                          ...v,
                          saleUsd: String(m.median),
                          priceSourceKind: 'sold',
                          priceSourceId: undefined,
                          priceEvidence: `直近90日・確認済み${m.count}件の商品価格中央値。送料は別途確認。`,
                        })
                      }
                    >
                      中央値 {usd(m.median)} を入力
                    </button>
                    <button
                      className="text-button"
                      data-help="確認済み実売の下位25%点を使い、より慎重な販売価格で利益を試算します。"
                      onClick={() =>
                        setV({
                          ...v,
                          saleUsd: String(m.q1),
                          priceSourceKind: 'sold',
                          priceSourceId: undefined,
                          priceEvidence: `直近90日・確認済み${m.count}件の下位25%点。送料は別途確認。`,
                        })
                      }
                    >
                      控えめな価格 {usd(m.q1)} を入力
                    </button>
                  </div>
                )}
                <ShippingQuote value={v} settings={data.settings} onChange={setV} />
                {c ? (
                  <>
                    <div className="ledger">
                      {[
                        ['換算売上（購入者送料を含む）', c.gross],
                        ['国内購入費用', -c.acquisition],
                        ['eBay販売手数料', -c.ebay],
                        ['海外取引の追加手数料', -c.international],
                        ['決済・換算の追加費用', -c.payment],
                        ['広告費', -c.ads],
                        ['固定手数料', -c.fixed],
                        ['手数料にかかる税', -c.feeTax],
                        ['国際送料', -c.shipping],
                        ['梱包費', -c.packaging],
                        ['売り手負担の関税など', -c.duty],
                        ['その他の費用', -c.other],
                      ].map(([label, value]) => (
                        <div key={String(label)}>
                          <span>{label}</span>
                          <span>{yen(Number(value))}</span>
                        </div>
                      ))}
                      <div className="ledger-subtotal">
                        <span>安全余裕を引く前の利益</span>
                        <strong>{yen(c.beforeReserve)}</strong>
                      </div>
                      <div>
                        <span>返品・値下げの安全余裕（{data.settings.reservePercent}%）</span>
                        <span>{yen(-c.reserve)}</span>
                      </div>
                      <div className="ledger-total">
                        <span>安全余裕後の想定利益</span>
                        <strong>{yen(c.net)}</strong>
                      </div>
                    </div>
                    <div className="mini-metrics">
                      <div>
                        <span>売上に対する利益率</span>
                        <b>{c.margin === null ? '—' : c.margin + '%'}</b>
                      </div>
                      <div>
                        <span>購入費用に対する利益率</span>
                        <b>{c.roi === null ? '—' : c.roi + '%'}</b>
                      </div>
                      <div>
                        <span>損益分岐の販売価格</span>
                        <b>{usd(c.breakEven)}</b>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="notice amber">
                    <AlertTriangle size={16} />
                    <span>
                      国内仕入れ価格または国内送料が未確認です。「商品を編集」で確認すると利益計算を開始できます。
                    </span>
                  </div>
                )}
                <p className="small muted">
                  1 USD = {data.settings.fx}
                  円。各項目を円単位に四捨五入して表示するため、表示額の合計と結果に1円程度の差が出る場合があります。損益分岐は入力した送料・購入者税を固定した試算です。
                </p>
                <button
                  className="button primary"
                  data-help="現在の販売価格・送料・手数料・為替などの入力と計算結果を履歴として保存します。"
                  disabled={busy || !c || !v.priceEvidence || Number(v.saleUsd) <= 0}
                  onClick={() =>
                    mutate(`/products/${p.id}/analysis`, v, '計算根拠を履歴に保存しました')
                  }
                >
                  <Save size={15} />
                  この試算を保存
                </button>
              </Panel>
              <Panel title="国内の商品メモ">
                <dl className="info-list">
                  <div>
                    <dt>型番</dt>
                    <dd>{p.model || '未確認'}</dd>
                  </div>
                  <div>
                    <dt>仕様</dt>
                    <dd>{p.variant || '未記録'}</dd>
                  </div>
                  <div>
                    <dt>状態</dt>
                    <dd>{p.condition}</dd>
                  </div>
                  <div>
                    <dt>同定の根拠</dt>
                    <dd>{p.identityEvidence || '未記録'}</dd>
                  </div>
                  <div>
                    <dt>購入先</dt>
                    <dd>
                      <External href={p.url}>国内の商品ページ</External>
                    </dd>
                  </div>
                </dl>
                {p.cameraState && (
                  <div className="camera-condition-summary">
                    {cameraStateLines(p.cameraState).map((x, i) => (
                      <p key={i}>{x}</p>
                    ))}
                  </div>
                )}
                <p className="prewrap muted">{p.notes || '調査メモはまだありません。'}</p>
              </Panel>
            </div>
            <aside className="stack">
              <details className="source-detail">
                <summary>参考スコアの内訳（仕入れ判定には使用しません）</summary>
                <Panel className="score-panel">
                  <div className="score-top">
                    <span className="eyebrow">REFERENCE SCORE</span>
                    <Badge>信頼度 {a.confidence}</Badge>
                  </div>
                  <div className="score-number">
                    {a.score ?? '—'}
                    <span>/ 100</span>
                  </div>
                  <p>過去の採点方式による参考値です。BUY / WATCH / SKIPを上書きしません。</p>
                  <div className="score-bars">
                    {a.components.map((x) => (
                      <div key={x.name}>
                        <div>
                          <span>{x.name}</span>
                          <b>
                            {x.value}
                            <small> / {x.max}</small>
                          </b>
                        </div>
                        <div className="bar">
                          <span style={{ width: (x.value / x.max) * 100 + '%' }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="risk-line">
                    リスク減点 <strong>−{p.risk}</strong>
                  </div>
                </Panel>
              </details>
              <div data-help="仕入れ判断の前に不足している確認事項や、注意すべき理由をまとめて表示します。">
                <Panel title="判断前に確認すること">
                  <div className="reason-list">
                    {a.blocking.map((x) => (
                      <div key={x}>
                        <AlertTriangle size={15} />
                        <span>{x}</span>
                      </div>
                    ))}
                    {a.reasons.map((x) => (
                      <p key={x}>{x}</p>
                    ))}
                  </div>
                  {p.riskNotes && <p className="risk-note">{p.riskNotes}</p>}
                </Panel>
              </div>
              <div data-help="調査の進み具合を『調査中』『監視中』『仕入れ候補』などへ変更し、理由と一緒に履歴へ残します。">
                <Panel title="調査の状態を変更">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (
                        await mutate(
                          `/products/${p.id}/status`,
                          { status: targetStatus, revision: p.revision, reason, scenario: v },
                          '状態を更新しました'
                        )
                      )
                        setReason('');
                    }}
                  >
                    <Field label="次の状態">
                      <select
                        data-help="この商品の現在の調査段階を選びます。購入や出品を自動実行するものではありません。"
                        value={targetStatus}
                        onChange={(e) => setTarget(e.target.value as Product['status'])}
                      >
                        {statuses.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="判断理由">
                      <textarea
                        required
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="なぜこの状態に変更するか"
                      />
                    </Field>
                    <button
                      className="button secondary full"
                      data-help="選んだ状態と判断理由を、この商品の履歴として保存します。"
                      disabled={busy}
                    >
                      状態と理由を記録
                    </button>
                  </form>
                  <small>
                    購入・出品の操作は外部サイトで行ってください。このボタンは記録のみです。
                  </small>
                </Panel>
              </div>
            </aside>
          </div>
        </>
      )}
      {tab === 'market' && (
        <div className="stack">
          <ProductResearchCapture product={p} data={data} request={request} refresh={refresh} />
          <SoldImport product={p} sources={data.sources} request={request} refresh={refresh} />
          {editingComparable && (
            <MarketForm
              key={editingComparable.id}
              product={p}
              initial={comparableInput.parse(
                Object.fromEntries(
                  Object.entries(editingComparable).filter(
                    ([k]) => !['id', 'productId', 'sourceId', 'createdAt'].includes(k)
                  )
                )
              )}
              busy={busy}
              onCancel={() => setEditingComparable(null)}
              onSave={(value) =>
                mutate(
                  `/products/${p.id}/comparable-edit/${editingComparable.id}`,
                  { revision: p.revision, value },
                  '比較事例の確認を保存しました'
                )
              }
            />
          )}
          {ebaySources.length > 0 && (
            <Panel title="APIで保存した出品価格（実売の統計には含めません）">
              <div className="observation-list">
                {ebaySources.map(({ source, listing: x }) => (
                  <div key={source.id}>
                    <strong>{x.title}</strong>
                    <p>
                      {x.currency} {x.price} <Badge>出品価格・同一商品未確認</Badge>
                    </p>
                    <small>
                      {date(x.capturedAt)} ／ {x.query} ／ {x.condition}
                    </small>
                    <External href={x.url}>取得元の商品ページ</External>
                  </div>
                ))}
              </div>
            </Panel>
          )}
          {adding ? (
            <MarketForm
              product={p}
              onSave={(v) => mutate(`/products/${p.id}/comparables`, v, '事例を追加しました')}
              onCancel={() => setAdding(false)}
              busy={busy}
            />
          ) : (
            <Panel
              title="海外の比較事例"
              action={
                <div className="inline-actions">
                  <button
                    className="button secondary"
                    data-help="現在集まっている海外相場データを、その時点の記録として保存します。"
                    disabled={busy}
                    onClick={() =>
                      mutate(
                        `/products/${p.id}/market-snapshot`,
                        {},
                        '現在の市場データをスナップショット保存しました'
                      )
                    }
                  >
                    市場スナップショット
                  </button>
                  <button
                    className="button primary"
                    data-help="eBay Soldなどの比較事例を1件ずつ追加し、同一商品かどうかを確認します。"
                    onClick={() => setAdding(true)}
                  >
                    <Plus size={15} />
                    事例を追加
                  </button>
                </div>
              }
            >
              <div className="stats-strip">
                <div>
                  <span>Sold</span>
                  <strong>{m.count}</strong>
                </div>
                <div>
                  <span>中央値</span>
                  <strong>{usd(m.median)}</strong>
                </div>
                <div>
                  <span>P25</span>
                  <strong>{usd(m.q1)}</strong>
                </div>
                <div>
                  <span>P75</span>
                  <strong>{usd(m.q3)}</strong>
                </div>
                <div>
                  <span>平均</span>
                  <strong>{usd(m.mean)}</strong>
                </div>
                <div>
                  <span>価格帯</span>
                  <strong>
                    {usd(m.min)} – {usd(m.max)}
                  </strong>
                </div>
                <div>
                  <span>最新販売日</span>
                  <strong>{m.latest ?? '—'}</strong>
                </div>
              </div>
              <p className="small muted">
                直近90日・同一型番／仕様／状態・単品・成約価格確認済み・USDのみ。送料込中央値{' '}
                {usd(m.totalMedian)}（送料判明 {m.knownShippingCount}
                件）。状態差、付属品差、セット品、ジャンク、Best
                Offerは比較不能または価格未確定になり得ます。外れ値は自動除外しません。
              </p>
              {m.rows.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>商品・出典</th>
                        <th>種類 / 方式</th>
                        <th>商品価格</th>
                        <th>購入者送料</th>
                        <th>販売日</th>
                        <th>統計への採否</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {m.rows.map(({ item: x, reason }) => (
                        <tr key={x.id}>
                          <td>
                            <strong>{x.title}</strong>
                            <small>
                              {x.model || '型番未確認'} / {x.variant || '仕様未記録'}
                            </small>
                            <External href={x.url}>{x.sourceName}</External>
                          </td>
                          <td>
                            <Badge tone={x.kind === 'sold' ? 'green' : 'neutral'}>
                              {x.kind === 'sold'
                                ? '売却済み'
                                : x.kind === 'active'
                                  ? '出品中'
                                  : '終了・未成約'}
                            </Badge>
                            <small>
                              {x.format}
                              {x.bestOffer ? '・Best Offer' : ''}
                              {x.bundle ? '・セット' : ''}
                            </small>
                          </td>
                          <td className="numeric">
                            {x.currency} {x.price}
                          </td>
                          <td>{x.shipping === null ? '不明' : x.currency + ' ' + x.shipping}</td>
                          <td>{x.soldDate || '—'}</td>
                          <td>
                            <Badge tone={reason ? 'neutral' : 'green'}>{reason || '採用'}</Badge>
                            {m.outliers.includes(x.id) && (
                              <small className="amber-text">価格が離れています</small>
                            )}
                          </td>
                          <td>
                            <button
                              className="text-button"
                              data-help="この比較事例の型番・状態・価格・一致度を確認し、必要なら修正します。"
                              disabled={busy}
                              onClick={() => setEditingComparable(x)}
                            >
                              確認・修正
                            </button>
                            {x.match === '同一・人間確認済み' && (
                              <button
                                className="text-button"
                                data-help="この事例を統計の主要根拠から外し、参考情報として残します。"
                                disabled={busy}
                                onClick={() =>
                                  mutate(
                                    `/products/${p.id}/exclude/${x.id}`,
                                    {},
                                    '参考事例に変更しました'
                                  )
                                }
                              >
                                参考に変更
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title="実売の証拠を集めましょう"
                  description="販売された日付と実際の成約価格を確認して、ひとつずつ登録してください。"
                />
              )}
              <div className="source-links">
                <External
                  href={`https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(p.brand + ' ' + p.model)}&LH_Sold=1&LH_Complete=1`}
                >
                  eBayのSold検索を開く
                </External>
                <External href="https://www.ebay.com/sh/research">Product Researchを開く</External>
              </div>
            </Panel>
          )}
          <Panel title="市場全体の件数を記録">
            <SearchForm
              key={p.id}
              product={p}
              onSave={(v) =>
                mutate(
                  `/products/${p.id}/searches`,
                  { ...v, observedAt: new Date().toISOString() },
                  '観測件数を保存しました'
                )
              }
              busy={busy}
            />
            {data.searches.filter((x) => x.productId === p.id).length > 0 && (
              <div className="observation-list">
                {data.searches
                  .filter((x) => x.productId === p.id)
                  .sort((a, b) => b.observedAt.localeCompare(a.observedAt))
                  .map((x) => (
                    <div key={x.id}>
                      <strong>
                        {x.days}日で売却 {x.soldCount}件 ／ 現在出品 {x.activeCount}件
                      </strong>
                      <Badge tone={x.complete ? 'green' : 'amber'}>
                        {x.complete ? '検索範囲確認済み' : '部分データ'}
                      </Badge>
                      <small>
                        {date(x.observedAt)} · {x.query}
                      </small>
                      <External href={x.url}>出典</External>
                    </div>
                  ))}
              </div>
            )}
          </Panel>
        </div>
      )}
      {tab === 'evidence' && (
        <div className="stack">
          <Panel title="写真・スクリーンショット">
            <p className="muted">
              画像はMac内に保存します。スクリーンショットの文字認識は「新規商品調査」で利用できます。
            </p>
            <div className="upload-controls">
              <Field label="画像の説明">
                <input
                  value={imageDesc}
                  onChange={(e) => setImageDesc(e.target.value)}
                  placeholder="例：裏蓋の刻印。2026年9月19日確認"
                />
              </Field>
              <label
                className={`button secondary ${busy ? 'disabled' : ''}`}
                data-help="型番・刻印・傷・付属品など、後で確認したい写真やスクリーンショットをMac内へ保存します。"
              >
                <ImagePlus size={16} />
                画像を選択
                <input
                  aria-label="商品画像"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    void upload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  hidden
                />
              </label>
            </div>
            <small>
              JPEG / PNG /
              WebP、10MB以下。位置情報などのメタデータを除き、長辺2400px以内のPNGに保存します。
            </small>
            <div className="image-grid">
              {images.map((x) => (
                <figure key={x.id}>
                  <a href={`/api/images/${x.fileHash}`} target="_blank" rel="noreferrer">
                    <img src={`/api/images/${x.fileHash}`} alt={imageDescription(x)} />
                  </a>
                  <figcaption>
                    {imageDescription(x)}
                    <small>{date(x.capturedAt)}</small>
                  </figcaption>
                </figure>
              ))}
            </div>
          </Panel>
          <Panel title="原文と出典の記録">
            {sources.length ? (
              sources.map((x) => (
                <details key={x.id} className="source-detail">
                  <summary>
                    <span>
                      <Badge>{x.type}</Badge> {date(x.capturedAt)}
                    </span>
                    <ChevronDown size={14} />
                  </summary>
                  <dl className="info-list">
                    <div>
                      <dt>検索条件</dt>
                      <dd>{x.query}</dd>
                    </div>
                    <div>
                      <dt>出典</dt>
                      <dd>
                        <External href={x.url}>元ページを開く</External>
                      </dd>
                    </div>
                  </dl>
                  <SourceBody raw={x.raw} />
                </details>
              ))
            ) : (
              <Empty
                title="出典はまだありません"
                description="商品情報や事例を登録すると元情報を保存します。"
              />
            )}
          </Panel>
        </div>
      )}
      {tab === 'evidence' && (
        <details className="source-detail">
          <summary>国内の仕入れ先情報を記録する（任意）</summary>
          <SourceIntelligence
            data={data}
            request={request}
            refresh={refresh}
            go={(key, id) => {
              window.location.hash = key + (id ? '/' + id : '');
            }}
            initialProductId={p.id}
          />
        </details>
      )}
      {tab === 'history' && (
        <div className="detail-columns">
          <Panel title="状態と操作の履歴">
            <div className="timeline">
              {history.map((x) => (
                <div key={x.id}>
                  <span className="timeline-dot" />
                  <small>{date(x.at)}</small>
                  <h3>
                    {x.action} {x.to && <Badge>{x.to}</Badge>}
                  </h3>
                  <p>{x.reason}</p>
                  {x.from && (
                    <small>
                      {x.from} → {x.to}
                    </small>
                  )}
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="保存した利益試算">
            {saved.length ? (
              saved.map((x) => (
                <details className="source-detail" key={x.id}>
                  <summary>
                    {date(x.at)} <ChevronDown size={14} />
                  </summary>
                  <p className="small">
                    当時の価格・出典・設定を保存した記録です。現在の値とは異なる場合があります。
                  </p>
                  <pre>{JSON.stringify({ input: x.input, output: x.output }, null, 2)}</pre>
                </details>
              ))
            ) : (
              <Empty
                title="保存済みの試算はありません"
                description="「この試算を保存」で根拠と一緒に残せます。"
              />
            )}
          </Panel>
        </div>
      )}
    </>
  );
}

'use client';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { ebayListingSchema, canUseEbayPrice, type EbayResults, type EbayListing } from '@/lib/ebay';
import { scenarioSchema, type Product, type Scenario } from '@/lib/model';
import { Panel, Field, Badge, External, SectionHead, date } from './ui';
export type ApiRequest = (path: string, body?: unknown) => Promise<unknown>;
export function EbayConnections({ request }: { request: ApiRequest }) {
  const [configured, setConfigured] = useState<boolean | null>(null),
    [clientId, setId] = useState(''),
    [clientSecret, setSecret] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  useEffect(() => {
    let mounted = true;
    request('/ebay/status')
      .then((x) => {
        if (mounted) setConfigured(z.object({ configured: z.boolean() }).parse(x).configured);
      })
      .catch((e) => {
        if (mounted) setError(e.message);
      });
    return () => {
      mounted = false;
    };
  }, [request]);
  async function run(save: boolean) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (save) {
        await request('/ebay/credentials', { clientId, clientSecret });
        setId('');
        setSecret('');
        setConfigured(true);
        setMessage('キーをMacキーチェーンへ保存しました。接続確認を押してください。');
      } else {
        await request('/ebay/check', {});
        setMessage('eBayの認証に成功しました。商品詳細で検索できます。');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '処理に失敗しました');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SectionHead
        eyebrow="DATA CONNECTIONS"
        title="eBayの出品価格と実売調査を分けて扱う。"
        description="販売中価格は公式Browse API、実売集計はProduct Researchで確認して商品詳細へ記録します。"
      />
      <div className="settings-columns">
        <Panel
          title="eBay公式API（本番）"
          action={
            <Badge tone={configured ? 'green' : 'amber'}>
              {configured === null ? '確認中' : configured ? 'キー設定済み' : '未設定'}
            </Badge>
          }
        >
          <p>
            取得するのは販売中の出品価格です。実際に売れた金額・販売件数は、このAPIでは取得しません。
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
          <button
            className="button primary"
            disabled={busy || !configured}
            onClick={() => run(false)}
          >
            {busy ? '処理中…' : 'eBayとの接続を確認'}
          </button>
          <details className="source-detail" open={configured === false}>
            <summary>キーの登録・更新</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(true);
              }}
            >
              <Field label="Client ID（App ID）">
                <input
                  type="password"
                  autoComplete="off"
                  value={clientId}
                  onChange={(e) => setId(e.target.value)}
                  required
                  maxLength={256}
                />
              </Field>
              <Field label="Client Secret（Cert ID）">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={clientSecret}
                  onChange={(e) => setSecret(e.target.value)}
                  required
                  maxLength={256}
                />
              </Field>
              <button className="button secondary" disabled={busy}>
                Macキーチェーンに保存
              </button>
            </form>
          </details>
        </Panel>
        <Panel title="実売データの扱い">
          <p>
            JTHのBrowse API接続は販売中の出品を検索する用途です。Sold実績は商品詳細の「eBay Product
            Researchの集計を記録」で、公式画面を確認した数値と出典を保存できます。
          </p>
          <p>
            Product Researchの集計だけで個々の比較事例を確認済みにはしません。型番・仕様・状態・Best
            Offerなどを確認したSold事例は従来どおり別に保持します。
          </p>
          <External href="https://www.ebay.com/help/selling/selling-tools/terapeak?id=4853">
            eBay Product Research公式説明
          </External>
          <External href="https://developer.ebay.com/api-docs/buy/api-browse.html">
            eBay Browse API公式説明
          </External>
        </Panel>
        <Panel title="データの扱い">
          <p>
            検索ボタンを押したときだけ、検索語をeBayへ送信します。画像の文字認識は引き続きMac内で行います。
          </p>
          <p>
            キーはMacキーチェーン、認証トークンは実行中のメモリに保存します。商品データのバックアップにキーは入りません。別のMacで復旧する場合はキーを再登録してください。
          </p>
          <p>Ollama・OpenAI・Geminiは未接続です。購入や出品を自動実行する機能はありません。</p>
        </Panel>
      </div>
    </>
  );
}

export function EbayPanel({
  product,
  scenario,
  request,
  onApplied,
}: {
  product: Product;
  scenario: Scenario;
  request: ApiRequest;
  onApplied: (scenario: Scenario) => Promise<void>;
}) {
  const [query, setQuery] = useState(
      [product.brand, product.model || product.name].filter(Boolean).join(' ')
    ),
    [result, setResult] = useState<EbayResults | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [selected, setSelected] = useState<EbayListing | null>(null),
    [checked, setChecked] = useState(false);
  async function search() {
    setBusy(true);
    setError('');
    setMessage('');
    setSelected(null);
    setChecked(false);
    setResult(null);
    try {
      const response = await request('/ebay/search', { query });
      setResult(
        z
          .object({
            items: z.array(ebayListingSchema),
            skipped: z.number(),
            capturedAt: z.string(),
            query: z.string(),
          })
          .parse(response)
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '検索できませんでした');
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!selected || !checked) return;
    setBusy(true);
    setError('');
    try {
      const value = await request('/ebay/apply', {
        productId: product.id,
        selectionId: selected.selectionId,
        revision: product.revision,
        buyerShippingUsd: scenario.buyerShippingUsd || '0',
        buyerTaxUsd: scenario.buyerTaxUsd || '0',
        shippingQuote: scenario.shippingQuote,
      });
      const parsed = z.object({ scenario: scenarioSchema }).parse(value);
      await onApplied(parsed.scenario);
      setResult(null);
      setMessage('出品価格と出典を仮試算として保存しました。下の利益計算に反映しています。');
      setSelected(null);
      setChecked(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '取り込めませんでした');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title="eBayから価格を取り込む" action={<Badge>出品価格・実売ではありません</Badge>}>
      <p className="small muted">
        米国サイトの固定価格出品を最大10件取得。検索結果には類似型番・セット品も含まれます。
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <Field label="eBay検索語">
          <input
            required
            minLength={2}
            maxLength={150}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="例：Canon EOS M body"
          />
        </Field>
        <button className="button secondary" disabled={busy}>
          {busy ? '処理中…' : 'eBayで検索する'}
        </button>{' '}
        <a href="#connections" className="text-button">
          接続設定
        </a>
      </form>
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
      {result && (
        <>
          <p className="small muted">
            取得 {date(result.capturedAt)} ／ 検索語「{result.query}」／ {result.items.length}
            件。全競合数ではありません。
            {result.skipped > 0 &&
              `価格・URLなどを確認できない${result.skipped}件は表示していません。`}
          </p>
          {result.items.length === 0 && (
            <p>
              該当する出品がありません。検索語を変えて試してください。需要がないことを意味しません。
            </p>
          )}
          <div className="observation-list" style={{ maxHeight: 420, overflowY: 'auto' }}>
            {result.items.map((x) => (
              <div key={x.selectionId}>
                <strong>{x.title}</strong>
                <p>
                  <b>
                    {x.currency} {x.price}
                  </b>{' '}
                  <Badge>出品中</Badge>{' '}
                  {x.buyingOptions.includes('BEST_OFFER') && <Badge>値下げ交渉可</Badge>}
                </p>
                <small>
                  出品者表記：{x.condition} ／ 出品者所在地：{x.sellerCountry} ／ 送料は別途確認
                </small>
                <External href={x.url}>eBayの商品ページ</External>
                <button
                  className="button secondary"
                  disabled={busy || !canUseEbayPrice(x)}
                  onClick={() => {
                    setSelected(x);
                    setChecked(false);
                    setMessage('');
                  }}
                >
                  この出品を選ぶ
                </button>
                {!canUseEbayPrice(x) && <small>USDの固定価格のみ仮試算へ反映できます。</small>}
              </div>
            ))}
          </div>
        </>
      )}
      {selected && (
        <div className="notice amber">
          <div>
            <strong>{selected.title}</strong>
            <p>
              {selected.currency} {selected.price}{' '}
              を想定販売価格として保存します。現在の入力価格を置き換えます。送料・税・手数料の設定は現在の入力を使います。
            </p>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              出品価格による仮試算であり、同一商品・実売価格は未確認であることを理解しました
            </label>
            <button className="button primary" disabled={busy || !checked} onClick={apply}>
              この価格で仮試算を保存
            </button>{' '}
            <button className="text-button" disabled={busy} onClick={() => setSelected(null)}>
              キャンセル
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}

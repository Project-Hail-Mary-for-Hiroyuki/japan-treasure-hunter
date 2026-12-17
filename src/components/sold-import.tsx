'use client';
import { CameraPicker, CameraStateFields } from './camera-fields';
import { operationCondition, type CameraState } from '@/lib/camera';
import { useState } from 'react';
import { conditions, type Product, type Source, type ComparableInput } from '@/lib/model';
import {
  parseSoldText,
  savedSoldBatches,
  mismatchWarnings,
  ebayItemUrl,
  type SoldRow,
} from '@/lib/sold-import';
import type { ScreenshotDraft } from '@/lib/screenshot';
import type { ApiRequest } from './ebay-panel';
import { Panel, Field, Badge, External, date } from './ui';

function pastedCards(html: string) {
  if (!html || html.length > 500000) return '';
  const template = document.createElement('template');
  template.innerHTML = html;
  const cards = new Map<string, string>();
  for (const a of template.content.querySelectorAll('a[href]')) {
    const url = ebayItemUrl(a.getAttribute('href') ?? '');
    if (!url) continue;
    const card = a.closest('li,article');
    if (!card) continue;
    const urls = new Set(
      [...card.querySelectorAll('a[href]')]
        .map((x) => ebayItemUrl(x.getAttribute('href') ?? ''))
        .filter(Boolean)
    );
    if (urls.size !== 1) continue;
    const text = (card as HTMLElement).innerText || card.textContent || '';
    // Preserve block boundaries even when copied markup has no text newlines.
    const lines = [...card.querySelectorAll('h3,p,span')]
      .filter((e) => !e.querySelector('h3,p,span'))
      .map((e) => e.textContent?.trim())
      .filter(Boolean);
    const content = lines.length ? lines.join('\n') : text;
    if (/Sold|売却済み/i.test(content) && /\$|£|€|USD|GBP|EUR/.test(content))
      cards.set(url, content + '\n' + url);
  }
  return [...cards.values()].join('\n\n');
}
export function SoldImport({
  product: p,
  sources,
  request,
  refresh,
}: {
  product: Product;
  sources: Source[];
  request: ApiRequest;
  refresh: () => Promise<void>;
}) {
  const [text, setText] = useState(''),
    [query, setQuery] = useState(p.brand + ' ' + p.model + ' / Sold'),
    [url, setUrl] = useState(
      `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(p.brand + ' ' + p.model)}&LH_Sold=1&LH_Complete=1`
    ),
    [rows, setRows] = useState<SoldRow[] | null>(null),
    [draft, setDraft] = useState<ScreenshotDraft | null>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [opened, setOpened] = useState('');
  const batches = savedSoldBatches(sources, p.id),
    pending = batches.reduce((n, b) => n + b.pending.length, 0);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : '処理できませんでした');
    } finally {
      setBusy(false);
    }
  }
  async function image(file: File | undefined) {
    if (!file) return;
    await run(async () => {
      if (file.size > 10000000) throw new Error('画像は10MB以下にしてください');
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1]);
        r.onerror = () => reject(new Error('画像を読み取れません'));
        r.readAsDataURL(file);
      });
      const result = (await request('/screenshot', { base64 })) as ScreenshotDraft;
      if (draft) await request('/screenshot/' + draft.id + '/discard', {}).catch(() => {});
      setDraft(result);
      setText(result.rawText);
      setRows(null);
      setMessage('文字を読み取りました。商品の区切り・日付・金額を元画像と見比べてください。');
    });
  }
  return (
    <Panel
      title="Sold資料をまとめて取り込む"
      action={<Badge tone={pending ? 'amber' : 'neutral'}>未確認 {pending}件</Badge>}
    >
      <p>
        Sold検索結果を貼り付けるか、1列に並んだ検索結果の画像を選びます。最大20件。取り込みだけでは実売統計に採用しません。
      </p>
      <div className="source-links">
        <External href={url}>Sold検索を開く</External>
        <a href="#research">国内候補をまとめて比較</a>
      </div>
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
      <details className="source-detail">
        <summary>文章・スクリーンショットを取り込む</summary>
        <Field
          label="Sold検索結果を貼り付け"
          hint="1商品ごとに空行で区切ってください。商品名・Sold日付（年を含む）・通貨付き価格・商品URLを含めると修正が少なくなります。"
        >
          <textarea
            rows={6}
            maxLength={20000}
            value={text}
            disabled={busy}
            onChange={(e) => {
              setText(e.target.value);
              setRows(null);
            }}
            onPaste={(e) => {
              const cards = pastedCards(e.clipboardData.getData('text/html'));
              if (cards) {
                e.preventDefault();
                setText(cards);
                setRows(null);
              }
            }}
          />
        </Field>
        <Field label="Sold検索結果の画像">
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy}
            onChange={(e) => {
              void image(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </Field>
        {draft && (
          <p className="small muted">
            元画像は取り込み時に保存します。画像の読み取り時刻：{date(draft.createdAt)}
            。複数列の画像は1列ずつ切り取ってください。
          </p>
        )}
        <div className="form-grid">
          <Field label="Sold検索の条件">
            <input value={query} maxLength={1000} onChange={(e) => setQuery(e.target.value)} />
          </Field>
          <Field label="Sold検索結果のURL">
            <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
        </div>
        <button
          className="button secondary"
          disabled={busy || !text.trim()}
          onClick={() => {
            try {
              setRows(parseSoldText(text));
              setError('');
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          取り込み内容を確認
        </button>
        {rows && (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>読み取った商品</th>
                    <th>価格・販売日</th>
                    <th>確認が必要な点</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      <td>
                        {r.title}
                        <small>{r.model || '型番不明'}</small>
                      </td>
                      <td>
                        {r.currency ?? '通貨不明'} {r.price ?? '価格不明'}
                        <small>{r.soldDate ?? '販売日不明'}</small>
                      </td>
                      <td>{[...mismatchWarnings(r, p), ...r.warnings].join(' / ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="button primary"
              disabled={busy || !query.trim() || !url}
              onClick={() =>
                run(async () => {
                  const saved = (await request(`/products/${p.id}/sold-batches`, {
                    text,
                    query,
                    url,
                    ...(draft ? { screenshotId: draft.id } : {}),
                  })) as { count: number; duplicate: boolean };
                  await refresh();
                  if (draft)
                    await request('/screenshot/' + draft.id + '/discard', {}).catch(() => {});
                  setText('');
                  setRows(null);
                  setDraft(null);
                  setMessage(
                    saved.duplicate
                      ? '同じ資料は保存済みです。'
                      : `${saved.count}件を未確認の資料として保存しました。`
                  );
                })
              }
            >
              {rows.length}件を未確認で保存
            </button>
          </>
        )}
      </details>
      {pending === 0 && (
        <p className="small muted">
          未確認の取り込み資料はありません。確認済み事例は下の一覧に表示します。
        </p>
      )}
      {batches
        .filter((b) => b.pending.length)
        .map((b) => (
          <div key={b.source.id}>
            <p className="small muted">
              取り込み {date(b.source.capturedAt)} ／ {b.source.query}
            </p>
            {b.source.fileHash && (
              <External href={`/api/images/${b.source.fileHash}`}>取り込んだ元画像を見る</External>
            )}
            {b.pending.map(({ row: r, index }) => {
              const key = b.source.id + ':' + index;
              return (
                <div className="source-detail" key={key}>
                  <strong>{r.title}</strong>
                  <p>
                    {r.currency ?? '通貨未確認'} {r.price ?? '価格不明'} ／{' '}
                    {r.soldDate ?? '販売日未確認'} <Badge>統計に未採用</Badge>
                  </p>
                  <p className="small amber-text">
                    {[...mismatchWarnings(r, p), ...r.warnings].join(' / ')}
                  </p>
                  {opened === key ? (
                    <SoldReview
                      product={p}
                      row={r}
                      source={b.source}
                      busy={busy}
                      onSave={async (value) => {
                        await run(async () => {
                          await request(`/products/${p.id}/sold-review/${b.source.id}`, {
                            ...value,
                            index,
                            revision: p.revision,
                          });
                          await refresh();
                          setOpened('');
                          setMessage(
                            '確認内容を保存しました。統計の採否は下の比較事例で確認できます。'
                          );
                        });
                      }}
                    />
                  ) : (
                    <div className="inline-actions">
                      <button
                        className="button secondary"
                        disabled={busy}
                        onClick={() => setOpened(key)}
                      >
                        この行を確認
                      </button>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await request(`/products/${p.id}/sold-review/${b.source.id}`, {
                              action: 'dismiss',
                              index,
                              revision: p.revision,
                            });
                            await refresh();
                          })
                        }
                      >
                        対象外にする
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
    </Panel>
  );
}
function SoldReview({
  product: p,
  row: r,
  source,
  busy,
  onSave,
}: {
  product: Product;
  row: SoldRow;
  source: Source;
  busy: boolean;
  onSave: (v: Record<string, unknown>) => Promise<void>;
}) {
  const [v, setV] = useState({
      title: r.title,
      brand: r.brand,
      model: r.model,
      variant: '',
      condition: r.condition ?? '中古・未確認',
      price: r.price ?? '',
      currency: r.currency ?? '',
      shipping: r.shipping ?? '',
      soldDate: r.soldDate ?? '',
      format: r.format ?? '',
      bundle: r.bundle === null ? '' : r.bundle ? 'yes' : 'no',
      url: r.url,
      evidence: '',
    }),
    [sold, setSold] = useState(false),
    [same, setSame] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [offer, setOffer] = useState(false);
  const [catalogId, setCatalogId] = useState<string>(),
    [cameraState, setCameraState] = useState<CameraState>(),
    [corrected, setCorrected] = useState(false);
  const originalMismatch = mismatchWarnings(r, p);
  const mismatch = mismatchWarnings({ ...v, bundle: v.bundle === 'yes' }, p);
  const field = (key: keyof typeof v, value: string) => {
    setV({ ...v, [key]: value });
    if (key === 'brand' || key === 'model') setCatalogId(undefined);
    setCorrected(false);
    setSame(false);
    setConfirmed(false);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const value: ComparableInput = {
          catalogId,
          cameraState,
          title: v.title,
          brand: v.brand,
          model: v.model,
          variant: v.variant,
          condition: v.condition as ComparableInput['condition'],
          kind: 'sold',
          match: '未確認',
          price: v.price,
          currency: v.currency as ComparableInput['currency'],
          shipping: v.shipping || null,
          soldDate: v.soldDate,
          format: v.format as ComparableInput['format'],
          bundle: v.bundle === 'yes',
          url: v.url,
          evidence: v.evidence,
          sourceName: 'eBay Sold・ユーザー提供資料',
          query: source.query,
          capturedAt: source.capturedAt,
          priceConfirmed: false,
          bestOffer: offer,
          sellerCountry: '',
          buyerCountry: '',
        };
        void onSave({
          action: 'save',
          transcriptionCorrected: corrected,
          soldObserved: sold,
          same,
          priceConfirmed: confirmed,
          value,
        });
      }}
    >
      <details>
        <summary>元の文章を表示</summary>
        <pre>{r.raw}</pre>
      </details>
      <External href={r.url}>元の商品ページ</External>
      {source.fileHash && (
        <a href={'/api/images/' + source.fileHash} target="_blank" rel="noreferrer">
          <img
            className="sold-reference-image"
            src={'/api/images/' + source.fileHash}
            alt="比較事例の元画像"
          />
        </a>
      )}
      <div className="form-grid">
        <Field label="比較先の商品名" wide>
          <input required value={v.title} onChange={(e) => field('title', e.target.value)} />
        </Field>
        {p.category === 'カメラ・レンズ' && (
          <div className="wide">
            <CameraPicker
              catalogId={catalogId}
              brand={v.brand}
              model={v.model}
              onDetach={() => setCatalogId(undefined)}
              onSelect={(m) => {
                setV({ ...v, brand: m.brand, model: m.model });
                setCatalogId(m.id);
                setSame(false);
                setConfirmed(false);
                setCorrected(false);
              }}
            />
            <CameraStateFields
              value={cameraState}
              onChange={(s) => {
                setCameraState(s);
                setV({
                  ...v,
                  condition: operationCondition(s.operation),
                  bundle:
                    s.kit === '未確認'
                      ? ''
                      : s.kit === 'レンズ付き' || s.kit === 'その他'
                        ? 'yes'
                        : 'no',
                });
                setSame(false);
                setConfirmed(false);
                setCorrected(false);
              }}
            />
          </div>
        )}
        <Field label="比較先の型番">
          <input value={v.model} onChange={(e) => field('model', e.target.value)} />
        </Field>
        <Field label="比較先のメーカー">
          <input value={v.brand} onChange={(e) => field('brand', e.target.value)} />
        </Field>
        <Field label="比較先の仕様">
          <input
            value={v.variant}
            onChange={(e) => field('variant', e.target.value)}
            placeholder={`候補：${p.variant || '未記録'}`}
          />
        </Field>
        <Field label="比較先の状態">
          <select
            disabled={!!cameraState}
            value={v.condition}
            onChange={(e) => field('condition', e.target.value)}
          >
            {conditions.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="成約商品価格">
          <input
            required
            type="number"
            min="0"
            step="0.0001"
            value={v.price}
            onChange={(e) => field('price', e.target.value)}
          />
        </Field>
        <Field label="確認した通貨">
          <select required value={v.currency} onChange={(e) => field('currency', e.target.value)}>
            <option value="">未確認</option>
            {['USD', 'GBP', 'EUR', 'JPY'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="販売日（年を含む）">
          <input
            required
            type="date"
            max={source.capturedAt.slice(0, 10)}
            value={v.soldDate}
            onChange={(e) => field('soldDate', e.target.value)}
          />
        </Field>
        <Field label="購入者送料（不明なら空欄）">
          <input
            type="number"
            min="0"
            step="0.0001"
            value={v.shipping}
            onChange={(e) => field('shipping', e.target.value)}
          />
        </Field>
        <Field label="販売方式">
          <select required value={v.format} onChange={(e) => field('format', e.target.value)}>
            <option value="">未確認</option>
            <option>固定価格</option>
            <option>オークション</option>
          </select>
        </Field>
        <Field label="単品・セット">
          <select required value={v.bundle} onChange={(e) => field('bundle', e.target.value)}>
            <option value="">未確認</option>
            <option value="no">単品</option>
            <option value="yes">セット</option>
          </select>
        </Field>
        <Field label="販売例の商品URL" wide>
          <input required type="url" value={v.url} onChange={(e) => field('url', e.target.value)} />
        </Field>
        <Field label="確認した根拠" wide>
          <textarea
            required
            value={v.evidence}
            onChange={(e) => setV({ ...v, evidence: e.target.value })}
            placeholder="型番・状態・仕様・単品構成、Sold表示と成約額をどこで確認したか。Best Offerは成立金額を別途確認。"
          />
        </Field>
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          required
          checked={sold}
          onChange={(e) => setSold(e.target.checked)}
        />
        Sold表示と販売日を元資料で確認した
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        表示価格ではなく実際の成約商品価格を確認した
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={offer}
          onChange={(e) => {
            setOffer(e.target.checked);
            setConfirmed(false);
          }}
        />
        Best Offerで成立したことを確認した（交渉可能の表示だけではチェックしない）
      </label>
      {originalMismatch.length > 0 && (
        <label className="checkbox">
          <input
            type="checkbox"
            checked={corrected}
            onChange={(e) => {
              setCorrected(e.target.checked);
              setSame(false);
            }}
          />
          元資料を見直し、読み取りの型番・商品名・セット内容の誤りを修正した（元の候補も保存します）
        </label>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          disabled={
            mismatch.length > 0 || (originalMismatch.length > 0 && !corrected) || v.bundle !== 'no'
          }
          checked={same}
          onChange={(e) => setSame(e.target.checked)}
        />
        候補と型番・仕様・状態が同じ単品であることを確認した
      </label>
      {mismatch.length > 0 && (
        <p className="small amber-text">
          相違があるため同一商品としては採用できません。未確認の参考事例として保存できます。
        </p>
      )}
      <button className="button primary" disabled={busy || !sold}>
        この行の確認内容を保存
      </button>
    </form>
  );
}

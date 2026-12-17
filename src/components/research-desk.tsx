'use client';
import { useMemo, useState, useEffect, useRef } from 'react';
import { ArrowRight, ClipboardList, Search } from 'lucide-react';
import {
  conditions,
  researchInput,
  type Dataset,
  type ResearchCandidate,
  type ResearchInput,
  type Product,
} from '@/lib/model';
import {
  listingUrl,
  parseCopiedResults,
  referenceOptions,
  researchEstimate,
  researchToProduct,
} from '@/lib/research';
import { Badge, Empty, External, Field, Panel, SectionHead, yen, usd } from './ui';
import { ProductForm } from './product-form';

type Request = (path: string, input?: unknown) => Promise<unknown>;
/** Reads only the clipboard supplied by the user's paste gesture. Does not visit links. */
function clipboardCards(html: string) {
  if (!html || html.length > 1000000) return '';
  const template = document.createElement('template');
  template.innerHTML = html;
  const doc = template.content,
    cards = new Map<string, Set<string>>();
  for (const a of doc.querySelectorAll('a[href]')) {
    const url = listingUrl(a.getAttribute('href') ?? '');
    if (
      !url ||
      !/^https:\/\/(?:jp\.mercari\.com\/item\/|auctions\.yahoo\.co\.jp\/jp\/auction\/|www\.hardoff\.co\.jp\/|netmall\.hardoff\.co\.jp\/product\/)/.test(
        url
      )
    )
      continue;
    const title = (a.textContent ?? '').trim() || a.querySelector('img')?.getAttribute('alt') || '';
    if (!title) continue;
    const parts = cards.get(url) ?? new Set<string>();
    parts.add(title);
    cards.set(url, parts);
  }
  // No HTML is rendered or saved. Preserve plain text if links don't contain card prices.
  const complete = [...cards].filter(([, parts]) => /[¥￥円]/.test([...parts].join(' ')));
  if (!complete.length || complete.length !== cards.size) return '';
  return complete.map(([url, parts]) => [...parts, url].join('\n')).join('\n\n');
}
export function ResearchDesk({
  data,
  request,
  refresh,
  go,
  focusId,
  openDetail = false,
}: {
  openDetail?: boolean;
  focusId?: string;
  data: Dataset;
  request: Request;
  refresh: () => Promise<void>;
  go: (v: string, id?: string) => void;
}) {
  const demand = data.demandObservations?.find((d) => d.id === focusId);
  const treasure = data.treasures?.find((t) => t.id === focusId);
  const [importOpen, setImportOpen] = useState(!!demand || !!treasure || !data.research.length);
  const [text, setText] = useState(''),
    [query, setQuery] = useState(
      demand
        ? [demand.brand, demand.model].filter(Boolean).join(' ') || demand.query
        : treasure
          ? [treasure.brand, treasure.model, treasure.variant].filter(Boolean).join(' ')
          : ''
    ),
    [source, setSource] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof parseCopiedResults> | null>(null),
    [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('未選別'),
    [search, setSearch] = useState(''),
    [sort, setSort] = useState('新しい順'),
    [page, setPage] = useState(0);
  const [editing, setEditing] = useState<ResearchCandidate | null>(
      !openDetail ? (data.research.find((r) => r.id === focusId) ?? null) : null
    ),
    [promotion, setPromotion] = useState<ResearchCandidate | null>(
      openDetail
        ? (data.research.find((r) => r.id === focusId && r.category && !r.productId) ?? null)
        : null
    ),
    [reuse, setReuse] = useState(false);
  const [batchTrial, setBatchTrial] = useState(false),
    [assumeShipping, setAssumeShipping] = useState(false),
    [shippingAssumption, setShippingAssumption] = useState('0');
  const estimates = useMemo(() => {
    const cache = { options: new Map(), stats: new Map() },
      now = new Date();
    return new Map(
      data.research.map((r) => [
        r.id,
        researchEstimate(
          {
            ...r,
            useReference: batchTrial || r.useReference,
            domesticShipping:
              r.domesticShipping ??
              (assumeShipping && /^\d{1,9}$/.test(shippingAssumption) ? shippingAssumption : null),
          },
          data,
          now,
          cache
        ),
      ])
    );
  }, [data, batchTrial, assumeShipping, shippingAssumption]);
  const rows = useMemo(
    () =>
      data.research
        .filter(
          (r) =>
            (filter === 'すべて' || filter === '詳細登録済み'
              ? filter === 'すべて' || !!r.productId
              : !r.productId && r.stage === filter) &&
            [r.name, r.brand, r.model].join(' ').toLowerCase().includes(search.toLowerCase())
        )
        .sort((a, b) =>
          sort === '仮利益が高い順'
            ? (estimates.get(b.id)?.calc?.net ?? -Infinity) -
              (estimates.get(a.id)?.calc?.net ?? -Infinity)
            : sort === '価格が低い順'
              ? (a.price === null ? Infinity : Number(a.price)) -
                (b.price === null ? Infinity : Number(b.price))
              : b.capturedAt.localeCompare(a.capturedAt)
        ),
    [data.research, filter, search, sort, estimates]
  );
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / 50) - 1));
  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存できませんでした');
    } finally {
      setBusy(false);
    }
  }
  async function saveRow(row: ResearchCandidate, value: ResearchInput) {
    await request(`/research/${row.id}/edit`, { revision: row.revision, value });
    await refresh();
  }
  const notice = (
    <>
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
    </>
  );
  if (promotion) {
    const ref = researchEstimate(promotion, data).reference;
    return (
      <>
        {notice}
        <Panel title="この商品を詳しく調べる">
          <p className="research-intro">
            候補一覧の原文と取得日時も保存します。同定は「推定」のままです。
          </p>
          {ref && (
            <div className="research-intro">
              <p>
                参照先：{ref.name} ／ {ref.variant || '仕様記載なし'} ／ {ref.condition}
              </p>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={reuse}
                  onChange={(e) => setReuse(e.target.checked)}
                />
                商品情報を照合し、参照先と型番・仕様・状態が同じ単品であることを確認した。採用済み実売事例を引き継ぐ
              </label>
              <small>
                下の仕様・状態も一致させてください。確認しない場合は元の調査へのリンクだけを残します。
              </small>
            </div>
          )}
        </Panel>
        <ProductForm
          key={promotion.id}
          createMode
          initial={researchToProduct(promotion)}
          busy={busy}
          onCancel={() => {
            setPromotion(null);
            setError('');
          }}
          onSave={async (product) => {
            let ok = false;
            await act(async () => {
              const p = (await request(`/research/${promotion.id}/promote`, {
                product,
                revision: promotion.revision,
                reuseConfirmed: reuse,
                referenceProductId: ref?.id ?? null,
                referenceRevision: ref?.revision ?? null,
              })) as Product;
              await refresh();
              go('product', p.id);
              ok = true;
            });
            return ok;
          }}
        />
      </>
    );
  }
  return (
    <>
      <SectionHead
        eyebrow="QUICK RESEARCH"
        title="まとめて見て、気になるものだけ。"
        description="検索結果を貼り付けて候補を保存。同じ型番の調査を参照し、有望な商品だけ詳細を確認します。"
        action={
          <div className="inline-actions">
            <button className="button secondary" onClick={() => go('discover')}>
              お宝を探すへ
            </button>
            <button className="button primary" onClick={() => setImportOpen((v) => !v)}>
              {importOpen ? '入力欄を閉じる' : '検索結果を追加'}
            </button>
            <button className="button secondary" onClick={() => go('new')}>
              1件ずつ登録
            </button>
          </div>
        }
      />
      {notice}
      {importOpen && (
        <Panel title="検索結果をまとめて取り込む" action={<Badge>外部送信・自動巡回なし</Badge>}>
          <div className="research-intro">
            <Field
              label="検索結果を貼り付け"
              hint="商品名と円価格が含まれる検索結果をコピーして貼り付けます。表なら「商品名・価格・URL」の順。1回100件まで。"
            >
              <textarea
                disabled={busy}
                rows={5}
                maxLength={100000}
                value={text}
                placeholder={'商品名\n¥価格\n商品URL\n\n次の商品名…'}
                onChange={(e) => {
                  setText(e.target.value);
                  setPreview(null);
                }}
                onPaste={(e) => {
                  const cards = clipboardCards(e.clipboardData.getData('text/html'));
                  if (cards) {
                    e.preventDefault();
                    setText(cards);
                    setPreview(null);
                  }
                }}
              />
            </Field>
            <div className="form-grid">
              <Field label="検索語・絞り込み条件">
                <input
                  value={query}
                  maxLength={1000}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="例：EOS M／販売中／安い順"
                />
              </Field>
              <Field label="検索結果ページのURL">
                <input
                  type="url"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  placeholder="https://…"
                />
              </Field>
            </div>
            <button
              className="button primary"
              disabled={!text.trim() || busy}
              onClick={() => {
                setError('');
                try {
                  const result = parseCopiedResults(text);
                  setPreview(result);
                  setSelected(new Set(result.rows.map((_, i) => i)));
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              <ClipboardList size={16} />
              一覧に読み取る
            </button>
            <p className="muted">
              商品URLがコピーに含まれない場合は空欄で保存します。送料不明もそのまま残せます。
            </p>
          </div>
          {preview && (
            <div className="research-preview">
              <p>
                {preview.rows.length}件を読み取りました。{preview.warnings.join(' ')}
              </p>
              {preview.rows.length > 0 && (
                <>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      aria-label="読み取り候補をすべて選択"
                      checked={selected.size === preview.rows.length}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked ? new Set(preview.rows.map((_, i) => i)) : new Set()
                        )
                      }
                    />
                    すべて選択
                  </label>
                  <div className="table-scroll">
                    <table className="product-table">
                      <thead>
                        <tr>
                          <th>保存</th>
                          <th>商品名・型番候補</th>
                          <th>国内価格</th>
                          <th>送料</th>
                          <th>確認事項</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.rows.map((r, i) => (
                          <tr key={i}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`候補${i + 1}を保存`}
                                checked={selected.has(i)}
                                onChange={(e) =>
                                  setSelected((old) => {
                                    const next = new Set(old);
                                    if (e.target.checked) next.add(i);
                                    else next.delete(i);
                                    return next;
                                  })
                                }
                              />
                            </td>
                            <td>
                              {r.name}
                              <small>{r.model || '型番未特定'}</small>
                            </td>
                            <td>{r.price === null ? '不明' : yen(Number(r.price))}</td>
                            <td>
                              {r.domesticShipping === null
                                ? '不明'
                                : yen(Number(r.domesticShipping))}
                            </td>
                            <td>
                              <small>{r.warnings.join('／') || '抽出値は未確認'}</small>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    className="button primary"
                    disabled={!selected.size || busy}
                    onClick={() =>
                      void act(async () => {
                        const result = (await request('/research', {
                          text,
                          query,
                          searchUrl: source,
                          selected: [...selected],
                        })) as { created: number; skipped: number };
                        await refresh();
                        setMessage(
                          `${result.created}件を保存しました。登録済み・重複${result.skipped}件をスキップしました。`
                        );
                        setPreview(null);
                        setText('');
                        setImportOpen(false);
                        setFilter('未選別');
                        setPage(0);
                      })
                    }
                  >
                    {busy ? '保存中…' : `${selected.size}件を候補として保存`}
                  </button>
                </>
              )}
            </div>
          )}
        </Panel>
      )}
      <div className="filterbar research-filters">
        <div className="search-input">
          <Search size={16} />
          <input
            aria-label="まとめて調査の検索"
            value={search}
            placeholder="商品名・型番"
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
        </div>
        <select
          aria-label="選別状態"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(0);
          }}
        >
          {['未選別', '詳しく調べる', '見送り', '詳細登録済み', 'すべて'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label="まとめて調査の並べ替え"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option>新しい順</option>
          <option>価格が低い順</option>
          <option>仮利益が高い順</option>
        </select>
      </div>
      <div className="research-shortcut research-trial">
        <div>
          <strong>一覧だけの仮計算</strong>
          <p>
            型番が一致する参照商品の仕様・状態・単品構成を仮定します。元の不明値は変更しません。
          </p>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={batchTrial}
              onChange={(e) => setBatchTrial(e.target.checked)}
            />
            同じ型番の調査がある候補をまとめて仮計算
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={assumeShipping}
              onChange={(e) => setAssumeShipping(e.target.checked)}
            />
            国内送料が不明な候補には、仮の送料を使う
          </label>
          <Field label="一覧だけで仮定する国内送料（円）">
            <input
              type="number"
              min="0"
              step="1"
              max="999999999"
              disabled={!assumeShipping}
              value={shippingAssumption}
              onChange={(e) => setShippingAssumption(e.target.value)}
            />
          </Field>
        </div>
      </div>
      <Panel title={`${rows.length}件の候補`} action={<Badge>候補の保存に詳細入力は不要</Badge>}>
        {!rows.length ? (
          <Empty
            title="候補をまとめて比較できます"
            description="検索結果を貼り付けて保存してください。既存の1件ずつ登録した商品は「候補一覧」に残っています。"
          />
        ) : (
          <>
            <div className="table-scroll">
              <table className="product-table research-table">
                <thead>
                  <tr>
                    <th>商品・型番候補</th>
                    <th>国内価格／送料</th>
                    <th>過去の調査・条件付きの仮利益</th>
                    <th>選別</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(currentPage * 50, currentPage * 50 + 50).map((r) => {
                    const estimate = estimates.get(r.id)!,
                      ref = estimate.reference;
                    return (
                      <tr key={r.id}>
                        <td>
                          <strong>{r.name}</strong>
                          <small>
                            {r.brand} {r.model || '型番未特定'} · <Badge tone="amber">未確認</Badge>
                          </small>
                          <External href={r.url}>元の商品を開く</External>
                          <details>
                            <summary>原文・取得条件</summary>
                            <p>
                              {r.query || '検索条件未記録'} ／{' '}
                              {new Date(r.capturedAt).toLocaleString('ja-JP')}
                            </p>
                            <External href={r.searchUrl}>検索結果</External>
                            <pre>{r.raw}</pre>
                          </details>
                        </td>
                        <td className="numeric">
                          {r.price === null ? '価格不明' : yen(Number(r.price))}
                          <small>
                            送料{' '}
                            {r.domesticShipping === null ? '不明' : yen(Number(r.domesticShipping))}
                          </small>
                          <button
                            className="text-button"
                            disabled={busy || !!r.productId}
                            onClick={() => setEditing(r)}
                          >
                            価格・型番を補足
                          </button>
                        </td>
                        <td>
                          {ref ? (
                            <>
                              <button className="text-button" onClick={() => go('product', ref.id)}>
                                参照：{ref.name}
                              </button>
                              <small>
                                {ref.variant || '仕様記載なし'} ／ {ref.condition} ／ 単品
                              </small>
                              <small>
                                実売中央値 {usd(estimate.stats?.median ?? null)} ·{' '}
                                {estimate.stats?.count}件／90日 · 最新{' '}
                                {estimate.stats?.latest ?? 'なし'}
                              </small>
                              <label className="checkbox">
                                <input
                                  type="checkbox"
                                  disabled={busy || !!r.productId || batchTrial}
                                  checked={r.useReference || batchTrial}
                                  onChange={(e) =>
                                    void act(() =>
                                      saveRow(r, {
                                        ...researchInput.strip().parse(r),
                                        useReference: e.target.checked,
                                        referenceProductId: ref.id,
                                      })
                                    )
                                  }
                                />
                                この参照条件で仮計算
                              </label>
                              {estimate.calc ? (
                                <>
                                  <strong
                                    className={
                                      estimate.calc.net > 0 ? 'research-profit' : 'research-loss'
                                    }
                                  >
                                    保守的な仮利益 {yen(estimate.calc.net)}
                                  </strong>
                                  <small>
                                    目標利益を残す仕入上限 {yen(estimate.calc.buyLimit)}
                                  </small>
                                  <small>
                                    販売価格は実売の下位25%点。一致は未確認。販売保証・仕入れ承認ではありません。
                                    {r.domesticShipping === null && assumeShipping
                                      ? ` 国内送料は${shippingAssumption}円の仮定。`
                                      : null}
                                  </small>
                                  <small>
                                    国際送料 {yen(Number(estimate.settings.internationalShipping))}
                                    ／梱包 {yen(Number(estimate.settings.packaging))}（
                                    {estimate.shippingSource
                                      ? '参照試算 ' +
                                        new Date(estimate.shippingSource).toLocaleDateString(
                                          'ja-JP'
                                        )
                                      : '共通設定'}
                                    ）
                                  </small>
                                  <small>
                                    {estimate.shippingQuote
                                      ? `発送先 ${estimate.shippingQuote.destination} ／ 梱包後 ${estimate.shippingQuote.weightGrams}g ／ ${estimate.shippingQuote.service} と同じ発送条件を仮定。`
                                      : null}
                                  </small>
                                  <small>
                                    購入追加費用・購入者送料・購入者税＝0の仮定。為替{' '}
                                    {data.settings.fx}円。
                                    {!data.settings.ratesConfirmed
                                      ? '手数料・送料の設定は未確認。'
                                      : ''}
                                  </small>
                                </>
                              ) : (
                                <small>{estimate.reasons.join('／')}</small>
                              )}
                            </>
                          ) : (
                            <small>{estimate.reasons.join('／')}</small>
                          )}
                          <button
                            className="text-button"
                            disabled={busy || !!r.productId}
                            onClick={() => setEditing(r)}
                          >
                            参照先・条件を選ぶ
                          </button>
                          <br />
                          <External
                            href={
                              'https://www.ebay.com/sch/i.html?_nkw=' +
                              encodeURIComponent(r.model ? [r.brand, r.model].join(' ') : r.name) +
                              '&LH_Sold=1&LH_Complete=1'
                            }
                          >
                            eBayの実売検索を開く
                          </External>
                        </td>
                        <td>
                          {r.productId ? (
                            <button
                              className="button secondary"
                              onClick={() => go('product', r.productId!)}
                            >
                              登録した商品へ
                            </button>
                          ) : (
                            <div className="stack">
                              <select
                                aria-label={`${r.name}の選別`}
                                disabled={busy}
                                value={r.stage}
                                onChange={(e) =>
                                  void act(() =>
                                    saveRow(r, {
                                      ...researchInput.strip().parse(r),
                                      stage: e.target.value as ResearchInput['stage'],
                                    })
                                  )
                                }
                              >
                                {['未選別', '詳しく調べる', '見送り'].map((x) => (
                                  <option key={x}>{x}</option>
                                ))}
                              </select>
                              <button
                                className="button secondary"
                                disabled={busy || !r.category}
                                onClick={() => {
                                  setPromotion(r);
                                  setReuse(false);
                                  setError('');
                                  window.scrollTo(0, 0);
                                }}
                              >
                                詳細を確認
                                <ArrowRight size={14} />
                              </button>
                              {!r.category && <small>カテゴリーを補足してください</small>}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="research-pagination">
              <button
                className="button secondary"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                前へ
              </button>
              <span>
                {currentPage + 1} / {Math.max(1, Math.ceil(rows.length / 50))}
              </span>
              <button
                className="button secondary"
                disabled={(currentPage + 1) * 50 >= rows.length}
                onClick={() => setPage(currentPage + 1)}
              >
                次へ
              </button>
            </div>
          </>
        )}
      </Panel>
      {editing && (
        <ResearchEditor
          key={editing.id}
          row={editing}
          data={data}
          busy={busy}
          error={error}
          onCancel={() => {
            setEditing(null);
            setError('');
          }}
          onSave={(value) =>
            void act(async () => {
              await saveRow(editing, value);
              setEditing(null);
              setMessage('候補を更新しました');
            })
          }
        />
      )}
    </>
  );
}
function ResearchEditor({
  row,
  data,
  busy,
  error,
  onCancel,
  onSave,
}: {
  row: ResearchCandidate;
  data: Dataset;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSave: (v: ResearchInput) => void;
}) {
  const [value, setValue] = useState(() => researchInput.strip().parse(row));
  const set = <K extends keyof ResearchInput>(k: K, v: ResearchInput[K]) =>
    setValue((old) => ({
      ...old,
      [k]: v,
      ...(['brand', 'model', 'variant', 'condition', 'bundle'].includes(k)
        ? { useReference: false, referenceProductId: null }
        : {}),
    }));
  const options = referenceOptions(value, data);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => previous?.focus();
  }, []);
  return (
    <div className="research-overlay">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="候補を補足"
        className="research-dialog"
        ref={dialog}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
          if (e.key === 'Tab') {
            const inputs = dialog.current?.querySelectorAll<HTMLElement>(
              'input:not(:disabled),select:not(:disabled),textarea:not(:disabled),button:not(:disabled)'
            );
            if (inputs?.length) {
              const first = inputs[0],
                last = inputs[inputs.length - 1];
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
              }
            }
          }
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave(value);
          }}
        >
          <h2>候補を補足</h2>
          <p>不明な金額は空欄のままで保存できます。</p>
          {error && (
            <div role="alert" className="notice error">
              {error}
            </div>
          )}
          <div className="form-grid">
            <Field label="候補の商品名" wide>
              <input
                required
                maxLength={200}
                value={value.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </Field>
            <Field label="候補のメーカー">
              <input
                maxLength={100}
                value={value.brand}
                onChange={(e) => set('brand', e.target.value)}
              />
            </Field>
            <Field label="候補の型番">
              <input
                maxLength={100}
                value={value.model}
                onChange={(e) => set('model', e.target.value)}
              />
            </Field>
            <Field label="候補のカテゴリー">
              <select
                value={value.category ?? ''}
                onChange={(e) =>
                  set('category', (e.target.value as ResearchInput['category']) || null)
                }
              >
                <option value="">不明</option>
                {['腕時計', '筆記具', 'カメラ・レンズ'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="候補の仕様">
              <input
                value={value.variant}
                maxLength={300}
                onChange={(e) => set('variant', e.target.value)}
              />
            </Field>
            <Field label="候補の国内価格（円）">
              <input
                type="number"
                min="0"
                step="0.0001"
                value={value.price ?? ''}
                onChange={(e) => set('price', e.target.value || null)}
              />
            </Field>
            <Field label="候補の国内送料（円）">
              <input
                type="number"
                min="0"
                step="0.0001"
                value={value.domesticShipping ?? ''}
                onChange={(e) => set('domesticShipping', e.target.value || null)}
              />
            </Field>
            <Field label="候補の状態">
              <select
                value={value.condition ?? ''}
                onChange={(e) =>
                  set('condition', (e.target.value as ResearchInput['condition']) || null)
                }
              >
                <option value="">不明</option>
                {conditions.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="単品・セット">
              <select
                value={value.bundle === null ? 'unknown' : String(value.bundle)}
                onChange={(e) =>
                  set('bundle', e.target.value === 'unknown' ? null : e.target.value === 'true')
                }
              >
                <option value="unknown">不明</option>
                <option value="false">単品</option>
                <option value="true">セット</option>
              </select>
            </Field>
            <Field label="候補の商品URL" wide>
              <input type="url" value={value.url} onChange={(e) => set('url', e.target.value)} />
            </Field>
            <Field label="参照する過去の調査" wide>
              <select
                value={value.referenceProductId ?? ''}
                onChange={(e) =>
                  setValue((v) => ({
                    ...v,
                    referenceProductId: e.target.value || null,
                    useReference: false,
                  }))
                }
              >
                <option value="">同じ型番が1件なら自動提案</option>
                {options.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ／ {p.variant || '仕様記載なし'} ／ {p.condition}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="form-footer">
            <button type="button" className="button secondary" onClick={onCancel}>
              閉じる
            </button>
            <button className="button primary" disabled={busy}>
              候補の補足を保存
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

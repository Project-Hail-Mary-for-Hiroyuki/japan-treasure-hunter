'use client';
import { useMemo, useState } from 'react';
import { discover, marketLibrary, domesticSearch, soldSearch } from '@/lib/discovery';
import { DiscoveryGuide } from './discovery-guide';
import { discoveryAction } from '@/lib/discovery-workflow';
import { researchInput, type Dataset } from '@/lib/model';
import { Badge, Empty, External, Field, Panel, SectionHead, yen, usd } from './ui';
import type { ApiRequest } from './ebay-panel';
export function DiscoveryDesk({
  data,
  go,
  request,
  refresh,
}: {
  data: Dataset;
  go: (v: string, id?: string) => void;
  request: ApiRequest;
  refresh: () => Promise<void>;
}) {
  const [category, setCategory] = useState('すべて'),
    [filter, setFilter] = useState('すべて'),
    [shipping, setShipping] = useState(''),
    [choices, setChoices] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [page, setPage] = useState(0);
  const found = useMemo(
    () => discover(data, new Date(), { shipping, choices }),
    [data, shipping, choices]
  );
  const library = useMemo(() => marketLibrary(data), [data]);
  const scoped = found.filter((r) => category === 'すべて' || r.row.category === category);
  const rows = scoped.filter((r) => filter === 'すべて' || r.status === filter);
  const offset = Math.min(page, Math.max(0, Math.ceil(rows.length / 25) - 1));
  const need = found.filter(
    (r) =>
      r.status === '実売相場の調査待ち' ||
      r.status === '型番の確認が必要' ||
      r.status === '比較条件を選ぶ'
  );
  const categories = [
    ['腕時計', 'SEIKO 腕時計', 'SEIKO watch'],
    ['筆記具', '廃番 シャープペン', 'Japan discontinued mechanical pencil'],
    ['カメラ・レンズ', 'ミラーレス カメラ', 'Canon Nikon Olympus mirrorless camera'],
  ];
  async function mark(id: string, stage: '詳しく調べる' | '見送り') {
    const row = data.research.find((r) => r.id === id)!;
    setBusy(true);
    setError('');
    try {
      await request(`/research/${id}/edit`, {
        revision: row.revision,
        value: { ...researchInput.strip().parse(row), stage },
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SectionHead
        eyebrow="DISCOVER OPPORTUNITIES"
        title="国内と海外の価格差から、お宝を探す。"
        description="仕入れる商品を先に決める必要はありません。国内の検索結果をまとめて照合し、確認する価値のある候補を絞ります。"
        action={
          <button className="button primary" onClick={() => go('research')}>
            国内の検索結果を取り込む
          </button>
        }
      />
      <div className="discovery-steps">
        <span>① 分野の検索結果を取り込む</span>
        <span>→</span>
        <span>② 機種ごとの実売相場と照合</span>
        <span>→</span>
        <span>③ 有望な個体だけ確認</span>
      </div>
      <div className="metrics">
        <div className="metric">
          <span>照合する国内候補</span>
          <strong>
            {found.length}
            <small>件</small>
          </strong>
          <small>見送り・詳細登録済みを除外</small>
        </div>
        <div className="metric">
          <span>価格差候補（仮）</span>
          <strong>
            {found.filter((r) => r.status === '価格差候補（仮）').length}
            <small>件</small>
          </strong>
          <small>目標利益に届く条件付き試算</small>
        </div>
        <div className="metric">
          <span>利用できる相場条件</span>
          <strong>
            {library.filter((e) => e.identified && e.stats.count >= 3).length}
            <small>件</small>
          </strong>
          <small>確認した実売が3件以上</small>
        </div>
        <div className="metric">
          <span>相場・型番の調査待ち</span>
          <strong>
            {need.length}
            <small>件</small>
          </strong>
          <small>需要がないとは判定しません</small>
        </div>
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      <div className="filterbar">
        <Field label="発見するカテゴリー">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setFilter('すべて');
              setPage(0);
            }}
          >
            {['すべて', '腕時計', '筆記具', 'カメラ・レンズ'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="発見候補の絞り込み">
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            {[
              'すべて',
              ...new Set([
                ...scoped.map((r) => r.status),
                ...(filter === 'すべて' ? [] : [filter]),
              ]),
            ].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <span className="small muted">価格差候補を優先し、同じ区分内は仮利益が高い順</span>
      </div>
      <DiscoveryGuide
        results={scoped}
        go={go}
        onFilter={(s) => {
          setFilter(s);
          setPage(0);
        }}
      />
      <details className="discovery-assumptions" open={!found.length}>
        <summary>新しい候補を探す・カテゴリー別の検索入口</summary>
        <Panel title="商品名が決まっていないときの入口">
          <div className="discovery-cards">
            {categories.map(([c, q, en]) => (
              <div className="discovery-card" key={c}>
                <strong>{c}</strong>
                <External href={domesticSearch(q)}>国内で広く探す</External>
                <External href={soldSearch('', en)}>eBayで販売例を探す</External>
                <small>検索の入口です。人気・利益を保証する推薦ではありません。</small>
              </div>
            ))}
          </div>
          <p className="small muted">
            検索先は自分で開き、結果をコピーして取り込みます。サイトの自動巡回や大量取得は行いません。
          </p>
          <div className="inline-actions">
            <button className="button secondary" onClick={() => go('research')}>
              検索結果を貼り付ける
            </button>
            <button className="button secondary" onClick={() => go('markets')}>
              海外相場を蓄積する
            </button>
          </div>
        </Panel>
      </details>
      <details className="discovery-assumptions" open>
        <summary>この一覧の仮定と、利益の読み方</summary>
        <p>
          販売価格は同条件の実売の<strong>下位25%点</strong>
          。参照先と仕様・保存状態・付属品が同等の単品と仮定します。実際の一致は元写真で確認してください。
        </p>
        <p>
          国際送料 {yen(Number(data.settings.internationalShipping))}・梱包{' '}
          {yen(Number(data.settings.packaging))}
          ・手数料・安全余裕は共通設定。購入追加費用・購入者送料・購入者税は0の仮定です。商品別の配送見積もりはこの一覧には転用しません。
        </p>
        <p>
          為替 {data.settings.fx}円／確認日 {data.settings.fxDate}。目標利益{' '}
          {yen(Number(data.settings.targetProfit))}。費用設定：
          <strong>{data.settings.ratesConfirmed ? '確認済み' : '未確認'}</strong>
          。実売90日、国内取得7日、為替7日を超えるデータは仮計算に使いません。
        </p>
        <Field
          label="国内送料が不明な候補の仮送料（円）"
          hint="空欄なら計算を止めます。入力しても保存済みの不明値は変更しません。"
        >
          <input
            type="number"
            min="0"
            max="999999999"
            value={shipping}
            onChange={(e) => setShipping(e.target.value)}
          />
        </Field>
        <button className="text-button" onClick={() => go('settings')}>
          共通の費用設定を確認する
        </button>
      </details>
      <Panel
        title={`${rows.length}件から、詳しく見る候補を選ぶ`}
        action={
          filter !== 'すべて' ? (
            <button
              className="text-button"
              onClick={() => {
                setFilter('すべて');
                setPage(0);
              }}
            >
              状態の絞り込みを解除
            </button>
          ) : undefined
        }
      >
        {!rows.length ? (
          <Empty
            title="表示できる候補がありません"
            description="国内の検索結果を取り込むか、絞り込みを解除してください。相場がなくても調査待ちの候補として残せます。"
          />
        ) : (
          <>
            <div className="table-scroll">
              <table className="discovery-table">
                <thead>
                  <tr>
                    <th>国内で見つけた商品</th>
                    <th>海外相場と比較条件</th>
                    <th>仮利益・仕入上限</th>
                    <th>次の確認</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(offset * 25, offset * 25 + 25).map((r) => {
                    const next = discoveryAction(r);
                    return (
                      <tr key={r.row.id}>
                        <td>
                          <strong>{r.row.name}</strong>
                          <small>
                            {r.row.price === null ? '価格不明' : yen(Number(r.row.price))} ／
                            国内送料{' '}
                            {r.row.domesticShipping === null
                              ? '不明'
                              : yen(Number(r.row.domesticShipping))}
                          </small>
                          <small>
                            取得 {r.row.capturedAt.slice(0, 10)} ／ {r.row.stage}
                          </small>
                          <External href={r.row.url}>国内の元商品</External>
                          <details>
                            <summary>取得元・原文</summary>
                            <p>
                              {r.row.query} ／ {r.row.capturedAt}
                            </p>
                            <External href={r.row.searchUrl}>検索結果の出典</External>
                            <pre>{r.row.raw}</pre>
                          </details>
                        </td>
                        <td>
                          {r.entry ? (
                            <>
                              <strong>
                                {r.entry.product.brand} {r.entry.product.model}
                              </strong>
                              <small>
                                {r.entry.product.variant || '仕様未記録'} ／{' '}
                                {r.entry.product.condition}
                              </small>
                              <small>
                                実売中央値 {usd(r.entry.stats.median)} ／ 下位25%{' '}
                                {usd(r.entry.stats.q1)}
                              </small>
                              <small>
                                {r.entry.stats.count}件 ／ 最新 {r.entry.stats.latest ?? '不明'}
                              </small>
                              <button
                                className="text-button"
                                onClick={() =>
                                  go(
                                    r.entry!.kind === 'market' ? 'markets' : 'product',
                                    r.entry!.id
                                  )
                                }
                              >
                                相場の根拠を見る
                              </button>
                            </>
                          ) : (
                            <small>相場・比較条件を確認してください</small>
                          )}
                          {r.references.length > 1 && (
                            <Field label={`${r.row.name}の比較条件`}>
                              <select
                                data-comparison-id={r.row.id}
                                value={choices[r.row.id] ?? ''}
                                onChange={(e) =>
                                  setChoices({ ...choices, [r.row.id]: e.target.value })
                                }
                              >
                                <option value="">比較条件を選ぶ</option>
                                {r.references.map((e) => (
                                  <option key={e.id} value={e.id}>
                                    {e.product.model} ／ {e.product.variant || '仕様なし'} ／{' '}
                                    {e.product.condition}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                        </td>
                        <td>
                          <Badge tone={r.status === '価格差候補（仮）' ? 'green' : 'amber'}>
                            {r.status}
                          </Badge>
                          {r.calc ? (
                            <>
                              <strong className="discovery-profit">{yen(r.calc.net)}</strong>
                              <small>仕入上限（本体） {yen(r.calc.buyLimit)}</small>
                              <small>同じ条件で売れた場合の仮定。仕入れ承認ではありません。</small>
                            </>
                          ) : (
                            <strong className="discovery-profit">—</strong>
                          )}
                          <details>
                            <summary>判定理由・未確認の条件</summary>
                            {r.reasons.map((s, i) => (
                              <p key={i}>{s}</p>
                            ))}
                          </details>
                        </td>
                        <td>
                          <div className="stack">
                            <button
                              className="button primary"
                              onClick={() => {
                                if (next.view === 'select') {
                                  document
                                    .querySelector<HTMLSelectElement>(
                                      `select[data-comparison-id="${r.row.id}"]`
                                    )
                                    ?.focus();
                                } else go(next.view, next.id);
                              }}
                            >
                              {next.label}
                            </button>
                            <small>{next.hint}</small>
                            <button
                              className="button secondary"
                              disabled={busy}
                              onClick={() => void mark(r.row.id, '詳しく調べる')}
                            >
                              詳しく調べる候補に残す
                            </button>
                            <button
                              className="text-button"
                              onClick={() => go('research', r.row.id)}
                            >
                              型番・価格を補足する
                            </button>
                            <button className="text-button" onClick={() => go('markets', r.row.id)}>
                              この機種の相場を調べる
                            </button>
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() => void mark(r.row.id, '見送り')}
                            >
                              見送る
                            </button>
                          </div>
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
                disabled={offset === 0}
                onClick={() => setPage(offset - 1)}
              >
                前へ
              </button>
              <span>
                {offset + 1} / {Math.max(1, Math.ceil(rows.length / 25))}
              </span>
              <button
                className="button secondary"
                disabled={(offset + 1) * 25 >= rows.length}
                onClick={() => setPage(offset + 1)}
              >
                次へ
              </button>
            </div>
          </>
        )}
      </Panel>
      {data.marketProfiles.some((p) => p.rarityEvidence) && (
        <Panel title="希少性を調べるメモ">
          <p>
            販売例が少ないだけでは需要不足と希少性を区別できません。出典と実売資料を併せて確認してください。
          </p>
          <div className="discovery-cards">
            {data.marketProfiles
              .filter((p) => p.rarityEvidence)
              .map((p) => (
                <div className="discovery-card" key={p.id}>
                  <strong>
                    {p.brand} {p.model}
                  </strong>
                  <Badge>希少性の調査メモ・未確定</Badge>
                  <p>{p.rarityEvidence}</p>
                  <External href={p.rarityUrl}>出典</External>
                  <button className="text-button" onClick={() => go('markets', p.id)}>
                    実売資料を確認
                  </button>
                </div>
              ))}
          </div>
        </Panel>
      )}
    </>
  );
}

'use client';
import '@/app/demand.css';
import { useState } from 'react';
import type { Dataset } from '@/lib/model';
import { demandInput, demandRows, type DemandInput } from '@/lib/demand';
import { domesticSearch, soldSearch } from '@/lib/discovery';
import { demandOpportunities } from '@/lib/opportunity';
import { Badge, Empty, External, Field, Panel, SectionHead, usd, yen } from './ui';
import type { ApiRequest } from './ebay-panel';
import { DemandBatch } from './demand-batch';
import { WebResearchAssistant } from './web-research-assistant';

const today = () => new Date().toISOString().slice(0, 10);
function blank(): DemandInput {
  return {
    category: 'カメラ・レンズ',
    query: '',
    brand: '',
    model: '',
    condition: '中古',
    scope: '',
    startDate: new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10),
    endDate: today(),
    observedDate: today(),
    soldCount: null,
    soldUnit: '成約出品数',
    activeCount: null,
    medianUsd: '',
    soldUrl: '',
    activeUrl: '',
    evidence: '',
    comparableScope: false,
  };
}
const num = (n: number | null) =>
  n === null ? '不明' : n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
const pct = (n: number, max: number) =>
  max <= 0 ? 0 : Math.max(4, Math.min(100, (n / max) * 100));
export function DemandDesk({
  data,
  request,
  refresh,
  go,
}: {
  data: Dataset;
  request: ApiRequest;
  refresh: () => Promise<void>;
  go: (view: string, id?: string) => void;
}) {
  const [draft, setDraft] = useState<DemandInput | null>(null),
    [category, setCategory] = useState('すべて'),
    [onlyPriority, setOnlyPriority] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(0);
  const all = demandRows(data.demandObservations ?? []),
    scoped = all.filter((r) => category === 'すべて' || r.observation.category === category);
  const rows = scoped.filter((r) => !onlyPriority || r.assessment.priority === 0),
    offset = Math.min(page, Math.max(0, Math.ceil(rows.length / 25) - 1));
  const radar = scoped
    .filter(
      (r) =>
        r.observation.comparableScope &&
        r.assessment.monthly !== null &&
        r.observation.activeCount !== null
    )
    .slice()
    .sort(
      (a, b) =>
        a.assessment.priority - b.assessment.priority ||
        (b.assessment.monthly ?? 0) - (a.assessment.monthly ?? 0)
    );
  const opportunities = demandOpportunities(data).filter(
    (r) =>
      category === 'すべて' ||
      data.demandObservations.find((x) => x.id === r.observationId)?.category === category
  );
  const maxMonthly = Math.max(0, ...radar.map((r) => r.assessment.monthly ?? 0)),
    maxActive = Math.max(0, ...radar.map((r) => r.observation.activeCount ?? 0));
  function start(value: DemandInput = blank()) {
    setDraft(value);
    setError('');
    setMessage('');
    window.scrollTo(0, 0);
  }
  async function save(value: DemandInput) {
    setBusy(true);
    setError('');
    try {
      await request('/demand-observations', value);
      await refresh();
      setDraft(null);
      setMessage('需要の観測を保存しました。過去の記録も残っています。');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveMany(values: DemandInput[]) {
    setBusy(true);
    setError('');
    try {
      await request('/demand-observations/batch', { items: values });
      await refresh();
      setMessage(`${values.length}件の需要観測をまとめて保存しました。`);
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SectionHead
        eyebrow="RESEARCH DEMAND FIRST"
        title="海外で売れている分野から探す。"
        description="国内の商品が決まっていなくても、海外の販売状況から調査する分野・機種を絞れます。"
        action={
          !draft ? (
            <button className="button primary" onClick={() => start()}>
              需要の観測を追加
            </button>
          ) : undefined
        }
      />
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
      <div className="discovery-steps">
        <span>① 海外の検索テーマを選ぶ</span>
        <span>→</span>
        <span>② 実際の販売集計を比較</span>
        <span>→</span>
        <span>③ 国内で安く仕入れられるか調べる</span>
      </div>
      <p className="notice">
        この版は、eBayで確認した集計を入力すると比較・分類する需要調査デスクです。実売を自動収集する機能はありません。登録済み商品の数や高額出品を、海外の需要として扱いません。
      </p>
      {!draft && <WebResearchAssistant request={request} onApply={start} />}
      {draft ? (
        <DemandForm
          key={JSON.stringify([draft.query, draft.observedDate, draft.evidence])}
          initial={draft}
          busy={busy}
          onSave={save}
          onCancel={() => {
            setDraft(null);
            setError('');
          }}
        />
      ) : (
        <>
          <div className="metrics">
            <div className="metric">
              <span>比較している検索テーマ</span>
              <strong>
                {scoped.length}
                <small>件</small>
              </strong>
              <small>同じ条件は最新観測を表示</small>
            </div>
            <div className="metric">
              <span>国内調査を優先（暫定）</span>
              <strong>
                {scoped.filter((r) => r.assessment.priority === 0).length}
                <small>件</small>
              </strong>
              <small>需要の観測から調査する入口</small>
            </div>
            <div className="metric">
              <span>売却あり・供給を再確認</span>
              <strong>
                {scoped.filter((r) => r.assessment.priority === 1).length}
                <small>件</small>
              </strong>
              <small>現在出品0件。希少性は未確定</small>
            </div>
            <div className="metric">
              <span>不足・再調査</span>
              <strong>
                {scoped.filter((r) => r.assessment.priority === 4).length}
                <small>件</small>
              </strong>
              <small>不明を0件に置き換えません</small>
            </div>
          </div>
          <DemandBatch data={data} busy={busy} onSave={saveMany} />
          <Panel title="Treasure候補パイプライン">
            <p className="demand-radar-intro">
              需要観測・同型の実売資料・国内候補をつないで、次に確認する場所を示します。ここでの「候補」は仕入れ推奨ではありません。
            </p>
            {!opportunities.length ? (
              <Empty
                title="型番まで絞った需要観測がありません"
                description="メーカーと具体的な型番まで確認した需要観測が入ると、実売相場と国内候補を自動で結び付けます。"
              />
            ) : (
              <div className="demand-list">
                {opportunities.slice(0, 8).map((o) => (
                  <article className="demand-card" key={o.key}>
                    <div className="demand-heading">
                      <div>
                        <h3>
                          {o.brand} {o.model}
                        </h3>
                        <small>{o.query}</small>
                      </div>
                      <Badge tone={o.stage === '価格差候補を確認' ? 'green' : 'amber'}>
                        {o.stage}
                      </Badge>
                    </div>
                    <div className="demand-numbers">
                      <div>
                        <span>30日売却</span>
                        <strong>
                          {num(o.monthly)}
                          <small>件</small>
                        </strong>
                      </div>
                      <div>
                        <span>実売標本</span>
                        <strong>
                          {o.soldSamples}
                          <small>件</small>
                        </strong>
                      </div>
                      <div>
                        <span>国内候補</span>
                        <strong>
                          {o.domesticCount}
                          <small>件</small>
                        </strong>
                      </div>
                      <div>
                        <span>仮価格差候補</span>
                        <strong>
                          {o.provisionalCount}
                          <small>件</small>
                        </strong>
                      </div>
                    </div>
                    <p className="small muted">
                      需要：{o.demandLabel} ／ 実売中央値 {usd(o.median)}
                      {o.bestProfit !== null && Number.isFinite(o.bestProfit)
                        ? ` ／ 最大の仮利益 ${yen(o.bestProfit)}`
                        : ''}
                    </p>
                    <div className="inline-actions">
                      {o.marketEntryId ? (
                        <button
                          className="button secondary"
                          onClick={() =>
                            go(o.marketKind === 'market' ? 'markets' : 'product', o.marketEntryId!)
                          }
                        >
                          実売相場を確認
                        </button>
                      ) : (
                        <button
                          className="button secondary"
                          onClick={() => go('markets', o.observationId)}
                        >
                          実売相場を作る
                        </button>
                      )}
                      <button
                        className="button secondary"
                        onClick={() => go('research', o.observationId)}
                      >
                        国内候補を取り込む
                      </button>
                      {o.provisionalCount > 0 && (
                        <button className="button primary" onClick={() => go('discover')}>
                          価格差候補を見る
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
            <p className="small muted">
              型番は正規化して照合しますが、仕様・状態・付属品の一致は個体調査で確認します。需要だけでTreasure
              Listへ自動保存しません。
            </p>
          </Panel>
          <Panel title="需要レーダー">
            <p className="demand-radar-intro">
              比較条件を確認できた最新観測だけを、30日換算の売却頻度と現在出品数で並べます。棒の長さはこの画面内の相対比較です。需要スコアや販売確率ではありません。
            </p>
            {!radar.length ? (
              <Empty
                title="レーダーに表示できる観測がありません"
                description="販売件数・現在出品数・比較範囲を確認した観測が入ると、ここで横並びに比較できます。"
              />
            ) : (
              <div className="demand-radar">
                {radar.slice(0, 12).map(({ key, observation: v, assessment: a }, i) => (
                  <article className={`radar-row ${a.priority === 0 ? 'priority' : ''}`} key={key}>
                    <div className="radar-rank">
                      <span>{String(i + 1).padStart(2, '0')}</span>
                    </div>
                    <div className="radar-label">
                      <strong>
                        {v.brand || v.model
                          ? [v.brand, v.model].filter(Boolean).join(' ')
                          : v.query}
                      </strong>
                      <small>
                        {v.category} ／ {v.condition}
                      </small>
                      <Badge tone={a.priority === 0 ? 'green' : 'amber'}>{a.label}</Badge>
                    </div>
                    <div className="radar-measure">
                      <div>
                        <span>30日売却 {num(a.monthly)}件</span>
                        <div className="radar-track sold">
                          <i style={{ width: `${pct(a.monthly ?? 0, maxMonthly)}%` }} />
                        </div>
                      </div>
                      <div>
                        <span>現在出品 {num(v.activeCount)}件</span>
                        <div className="radar-track active">
                          <i style={{ width: `${pct(v.activeCount ?? 0, maxActive)}%` }} />
                        </div>
                      </div>
                    </div>
                    <div className="radar-value">
                      <span>競合比</span>
                      <strong>{a.ratio === null ? '—' : num(a.ratio)}</strong>
                      <button className="text-button" onClick={() => go('research', v.id)}>
                        国内候補を探す
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <p className="small muted">
              同じ検索条件は最新観測のみ表示。古い観測、範囲未確認、不明値はレーダーから外し、下の調査一覧には残します。
            </p>
          </Panel>
          {!all.length && (
            <Panel title="まだ商品が決まっていないとき">
              <p>
                まず広い検索語で分野を比較し、売却を観測した分野を機種・状態別に絞り込みます。以下は検索の例で、人気商品の推薦ではありません。
              </p>
              <div className="discovery-cards">
                {(['腕時計', '筆記具', 'カメラ・レンズ'] as const).map((cat, i) => (
                  <div className="discovery-card" key={cat}>
                    <strong>{cat}</strong>
                    <small>
                      {
                        [
                          'SEIKO quartz watch',
                          'Japan mechanical pencil',
                          'Canon mirrorless camera',
                        ][i]
                      }
                    </small>
                    <button
                      className="button secondary"
                      onClick={() =>
                        start({
                          ...blank(),
                          category: cat,
                          query: [
                            'SEIKO quartz watch',
                            'Japan mechanical pencil',
                            'Canon mirrorless camera',
                          ][i],
                        })
                      }
                    >
                      この分野を調べる
                    </button>
                  </div>
                ))}
              </div>
            </Panel>
          )}
          <div className="filterbar">
            <Field label="需要のカテゴリー">
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(0);
                }}
              >
                {['すべて', '腕時計', '筆記具', 'カメラ・レンズ'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={onlyPriority}
                onChange={(e) => {
                  setOnlyPriority(e.target.checked);
                  setPage(0);
                }}
              />
              国内調査を優先するテーマだけ
            </label>
          </div>
          <Panel title={`${rows.length}件の需要調査`}>
            {!rows.length ? (
              <Empty
                title="比較する観測がありません"
                description="eBayで確認した期間・販売件数・現在出品数を登録してください。条件不明でも、不明のまま保存できます。"
              />
            ) : (
              <div className="demand-list">
                {rows
                  .slice(offset * 25, offset * 25 + 25)
                  .map(({ key, observation: v, history, assessment: a }) => (
                    <article className="demand-card" key={key}>
                      <div className="demand-heading">
                        <div>
                          <h3>{v.query}</h3>
                          <small>
                            {v.category} ／ {v.condition} ／ {v.scope}
                          </small>
                        </div>
                        <Badge tone={a.priority === 0 ? 'green' : 'amber'}>{a.label}</Badge>
                      </div>
                      <div className="demand-numbers">
                        <div>
                          <span>{v.soldUnit}</span>
                          <strong>
                            {num(v.soldCount)}
                            <small>件</small>
                          </strong>
                        </div>
                        <div>
                          <span>30日あたりの売却頻度</span>
                          <strong>
                            {num(a.monthly)}
                            <small>件</small>
                          </strong>
                        </div>
                        <div>
                          <span>現在の出品数</span>
                          <strong>
                            {num(v.activeCount)}
                            <small>件</small>
                          </strong>
                        </div>
                        <div>
                          <span>商品価格中央値・USD</span>
                          <strong>{v.medianUsd ? usd(Number(v.medianUsd)) : '不明'}</strong>
                        </div>
                      </div>
                      <p>{a.reason}</p>
                      <small>
                        期間 {v.startDate} 〜 {v.endDate}（{a.days}日）／ 確認日 {v.observedDate}
                        （UTC）
                      </small>
                      <p className="small muted">
                        30日換算の成約出品数 ÷ 現在出品数：
                        {a.ratio === null ? '計算対象外' : num(a.ratio)}
                        。売却確率・販売所要日数ではありません。異なる期間の値や重複期間を合算しません。
                      </p>
                      <div className="inline-actions">
                        <External href={v.soldUrl}>販売集計の出典</External>
                        <External href={v.activeUrl}>出品数の出典</External>
                      </div>
                      <div className="inline-actions demand-actions">
                        <External
                          href={domesticSearch(
                            [v.brand, v.model].filter(Boolean).join(' ') || v.query
                          )}
                        >
                          国内で探す
                        </External>
                        <button className="button secondary" onClick={() => go('research', v.id)}>
                          国内の検索結果を取り込む
                        </button>
                        <button className="button secondary" onClick={() => go('markets', v.id)}>
                          機種の実売価格を調べる
                        </button>
                        <button
                          className="text-button"
                          onClick={() =>
                            start({
                              ...demandInput.strip().parse(v),
                              startDate: blank().startDate,
                              endDate: today(),
                              observedDate: today(),
                              soldCount: null,
                              activeCount: null,
                              medianUsd: '',
                              evidence: '',
                              comparableScope: false,
                            })
                          }
                        >
                          同じ条件で再調査
                        </button>
                      </div>
                      <details>
                        <summary>確認内容と観測履歴（{history.length}件）</summary>
                        <p>
                          最新の確認が未完了でも、古い良好な値で代用しません。訂正するときは再調査として記録してください。
                        </p>
                        {history.map((h) => (
                          <div key={h.id} className="demand-history">
                            <strong>
                              {h.observedDate} ／ {h.startDate}〜{h.endDate}
                            </strong>
                            <p>
                              {h.soldUnit} {num(h.soldCount)} ／ 出品数 {num(h.activeCount)} ／
                              範囲の確認 {h.comparableScope ? '済' : '未確認'}
                            </p>
                            <pre>{h.evidence}</pre>
                            <External href={h.soldUrl}>当時の販売集計出典</External>
                            <External href={h.activeUrl}>当時の出品数出典</External>
                          </div>
                        ))}
                      </details>
                    </article>
                  ))}
              </div>
            )}
            {rows.length > 25 && (
              <div className="research-pagination">
                <button
                  className="button secondary"
                  disabled={offset === 0}
                  onClick={() => setPage(offset - 1)}
                >
                  前へ
                </button>
                <span>
                  {offset + 1} / {Math.ceil(rows.length / 25)}
                </span>
                <button
                  className="button secondary"
                  disabled={(offset + 1) * 25 >= rows.length}
                  onClick={() => setPage(offset + 1)}
                >
                  次へ
                </button>
              </div>
            )}
          </Panel>
        </>
      )}
      <details className="discovery-assumptions">
        <summary>分類の計算根拠と限界</summary>
        <p>
          国内調査を優先する暫定条件は、同じ検索範囲を確認済み、成約出品数3件以上、30日換算5件以上、30日換算件数／現在出品数が0.5以上です。両方の件数が判明し、確認日と販売期間終了日が7日以内の場合に限ります。利益、成約率、値上がり、売れる日数は予測しません。
        </p>
        <p>
          30日換算は「期間内の販売件数 ÷ 期間の日数 ×
          30」。短期・季節的な増加や検索条件の違いで順位が変わります。検索結果の出品カード数を販売個数と混同しないでください。需要0と希少品は、この情報だけでは区別できません。
        </p>
        <External href="https://www.ebay.com/help/selling/selling-tools/terapeak?id=4853">
          eBay公式：Product Research
        </External>
      </details>
    </>
  );
}

function DemandForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: DemandInput;
  busy: boolean;
  onSave: (v: DemandInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [v, set] = useState(initial),
    [error, setError] = useState('');
  const field = <K extends keyof DemandInput>(k: K, x: DemandInput[K]) =>
    set((old) => ({ ...old, [k]: x }));
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const checked = demandInput.safeParse(v);
        if (!checked.success) {
          setError(checked.error.issues.map((i) => i.message).join(' / '));
          return;
        }
        setError('');
        await onSave(checked.data);
      }}
    >
      <Panel title="海外の販売状況を記録">
        <p>
          ① 検索条件を決める → ② eBayの集計を確認 → ③
          数値と出典を保存。空欄は不明、確認した0件は「0」を入力します。
        </p>
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        <div className="form-grid">
          <Field label="調べるカテゴリー">
            <select
              value={v.category}
              onChange={(e) => field('category', e.target.value as DemandInput['category'])}
            >
              {['腕時計', '筆記具', 'カメラ・レンズ'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <Field label="検索対象の状態">
            <select
              value={v.condition}
              onChange={(e) => field('condition', e.target.value as DemandInput['condition'])}
            >
              {['全状態', '新品', '中古', '故障・部品取り'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <Field label="海外の検索語" wide>
            <input
              required
              maxLength={300}
              value={v.query}
              onChange={(e) => field('query', e.target.value)}
              placeholder="例：SEIKO quartz watch"
            />
          </Field>
          <Field
            label="調査範囲・絞り込み"
            wide
            hint="同じ範囲の調査だけを比較します。市場、購入者の国、出品国、単品／セット、除外型番など。"
          >
            <textarea
              required
              maxLength={1000}
              value={v.scope}
              onChange={(e) => field('scope', e.target.value)}
              placeholder="例：eBay US／米国向け／出品国すべて／中古／ボディ単品／レンズセット除外"
            />
          </Field>
          <Field label="メーカー（機種を絞った場合）">
            <input
              maxLength={100}
              value={v.brand}
              onChange={(e) => field('brand', e.target.value)}
            />
          </Field>
          <Field label="型番（不明なら空欄）">
            <input
              maxLength={100}
              value={v.model}
              onChange={(e) => field('model', e.target.value)}
            />
          </Field>
        </div>
        {v.query.trim() && (
          <div className="inline-actions">
            <External href={soldSearch('', v.query)}>eBayのSold検索を開く</External>
            <External href={'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(v.query)}>
              eBayの現在出品を開く
            </External>
            <External href="https://www.ebay.com/sh/research">Product Researchを開く</External>
          </div>
        )}
        <p className="small muted">
          検索リンクは検索語だけを渡します。状態・期間・発送先・除外条件はeBay側で設定し、表示される数値の意味を確認してください。Product
          Researchの利用にはログイン等の条件があります。
        </p>
        <div className="form-grid">
          <Field label="販売期間の開始日（UTC）">
            <input
              required
              type="date"
              value={v.startDate}
              max={v.endDate}
              onChange={(e) => field('startDate', e.target.value)}
            />
          </Field>
          <Field label="販売期間の終了日（UTC）">
            <input
              required
              type="date"
              value={v.endDate}
              max={v.observedDate}
              onChange={(e) => field('endDate', e.target.value)}
            />
          </Field>
          <Field label="件数を確認した日（UTC）">
            <input
              required
              type="date"
              max={today()}
              value={v.observedDate}
              onChange={(e) => field('observedDate', e.target.value)}
            />
          </Field>
          <Field label="販売件数の単位">
            <select
              value={v.soldUnit}
              onChange={(e) => field('soldUnit', e.target.value as DemandInput['soldUnit'])}
            >
              <option>成約出品数</option>
              <option>販売個数</option>
            </select>
          </Field>
          <Field label="期間内の販売件数">
            <input
              type="number"
              min="0"
              max="10000000"
              step="1"
              value={v.soldCount ?? ''}
              onChange={(e) =>
                field('soldCount', e.target.value === '' ? null : Number(e.target.value))
              }
            />
          </Field>
          <Field label="確認日時点の出品数">
            <input
              type="number"
              min="0"
              max="10000000"
              step="1"
              value={v.activeCount ?? ''}
              onChange={(e) =>
                field('activeCount', e.target.value === '' ? null : Number(e.target.value))
              }
            />
          </Field>
          <Field
            label="商品価格の中央値（USD・任意）"
            hint="平均価格を中央値として入力しないでください。送料は含めません。"
          >
            <input
              type="number"
              min="0"
              step="0.0001"
              value={v.medianUsd}
              onChange={(e) => field('medianUsd', e.target.value)}
            />
          </Field>
          <Field label="販売集計の出典URL" wide>
            <input
              type="url"
              value={v.soldUrl}
              onChange={(e) => field('soldUrl', e.target.value)}
            />
          </Field>
          <Field label="出品数の出典URL" wide>
            <input
              type="url"
              value={v.activeUrl}
              onChange={(e) => field('activeUrl', e.target.value)}
            />
          </Field>
          <Field label="元画面の集計・確認メモ" wide>
            <textarea
              required
              maxLength={10000}
              rows={4}
              value={v.evidence}
              onChange={(e) => field('evidence', e.target.value)}
              placeholder="確認した項目名・期間・除外条件をコピーするか、確認内容を記録します。"
            />
          </Field>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={v.comparableScope}
            onChange={(e) => field('comparableScope', e.target.checked)}
          />
          販売と出品で検索範囲・状態・地域・構成が一致し、表示件数と期間の意味を確認した
        </label>
        <p className="small muted">
          未確認でも保存できますが、国内調査の優先判定には使いません。再調査は過去の記録を残して追加します。
        </p>
        <div className="form-footer">
          <button type="button" className="button secondary" disabled={busy} onClick={onCancel}>
            閉じる
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? '保存中…' : '需要の観測を保存'}
          </button>
        </div>
      </Panel>
    </form>
  );
}

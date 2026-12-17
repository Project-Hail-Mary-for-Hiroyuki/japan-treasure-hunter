'use client';
import { useState } from 'react';
import {
  conditions,
  comparableInput,
  marketProfileInput,
  type Dataset,
  type MarketProfile,
  type MarketProfileInput,
  type Comparable,
} from '@/lib/model';
import { marketLibrary, marketProduct, soldSearch, domesticSearch } from '@/lib/discovery';
import { marketStats } from '@/lib/domain';
import { CameraPicker, CameraStateFields } from './camera-fields';
import { operationCondition } from '@/lib/camera';
import { SoldImport } from './sold-import';
import { MarketForm } from './market-form';
import { Badge, Empty, External, Field, Panel, SectionHead, usd } from './ui';
import type { ApiRequest } from './ebay-panel';
export function MarketLibrary({
  data,
  selectedId,
  request,
  refresh,
  go,
}: {
  data: Dataset;
  selectedId: string;
  request: ApiRequest;
  refresh: () => Promise<void>;
  go: (view: string, id?: string) => void;
}) {
  const demand = data.demandObservations?.find((d) => d.id === selectedId);
  const profile = data.marketProfiles.find((p) => p.id === selectedId),
    row = data.research.find((r) => r.id === selectedId),
    camera = data.cameraCatalog.find((c) => 'camera:' + c.id === selectedId);
  const [creating, setCreating] = useState(!!row || !!camera || !!demand),
    [editing, setEditing] = useState(false),
    [adding, setAdding] = useState(false),
    [editCase, setEditCase] = useState<Comparable | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const seed: MarketProfileInput = {
    brand: row?.brand ?? camera?.brand ?? demand?.brand ?? '',
    model: row?.model ?? camera?.model ?? demand?.model ?? '',
    category: row?.category ?? demand?.category ?? 'カメラ・レンズ',
    variant: row?.variant ?? '',
    condition:
      row?.condition ??
      (demand?.condition === '新品'
        ? '新品'
        : demand?.condition === '故障・部品取り'
          ? '故障・部品取り'
          : demand
            ? '中古・未確認'
            : '中古・動作確認済み'),
    notes: demand
      ? `需要調査から：${demand.query} ／ ${demand.scope} ／ 観測ID ${demand.id}。集計値は個別の実売事例として転記していません。`
      : '',
    rarityEvidence: '',
    rarityUrl: '',
  };
  async function act(path: string, value: unknown) {
    setBusy(true);
    setError('');
    try {
      const saved = await request(path, value);
      await refresh();
      return saved;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  if (creating || editing)
    return (
      <>
        <button
          className="back"
          onClick={() => {
            setCreating(false);
            setEditing(false);
          }}
        >
          相場一覧へ戻る
        </button>
        <SectionHead
          title={editing ? '相場の比較条件を編集' : '仕入れ前に、海外相場を調べる'}
          description="国内の購入先や価格は不要です。調べる機種と比較する条件を決め、実売の資料を蓄積します。"
        />
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        <ProfileForm
          initial={
            editing && profile
              ? marketProfileInput.parse(
                  Object.fromEntries(
                    Object.entries(profile).filter(
                      ([k]) =>
                        ![
                          'id',
                          'revision',
                          'createdAt',
                          'updatedAt',
                          'sources',
                          'comparables',
                        ].includes(k)
                    )
                  )
                )
              : seed
          }
          busy={busy}
          onSave={async (value) => {
            const saved = (await act(
              editing && profile ? `/market-profiles/${profile.id}/edit` : '/market-profiles',
              editing && profile ? { revision: profile.revision, value } : value
            )) as MarketProfile | null;
            if (saved) {
              setCreating(false);
              setEditing(false);
              go('markets', saved.id);
            }
          }}
        />
      </>
    );
  if (profile) {
    const product = marketProduct(profile),
      stats = marketStats(product, profile.comparables);
    const scoped: ApiRequest = (path, input) => {
      if (path.startsWith(`/products/${profile.id}/`)) {
        const body = input as Record<string, unknown>;
        return request(
          path.replace(`/products/${profile.id}/`, `/market-profiles/${profile.id}/`),
          { ...body, revision: profile.revision }
        );
      }
      if (path.startsWith('/screenshot')) return request(path, input);
      throw new Error('この操作は相場資料では利用できません');
    };
    return (
      <>
        <button className="back" onClick={() => go('markets')}>
          海外相場の一覧へ
        </button>
        <SectionHead
          eyebrow="MARKET EVIDENCE"
          title={`${profile.brand} ${profile.model} の海外相場`}
          description={`${profile.variant || '仕様未記録'} ／ ${profile.condition} ／ 単品。仕入れ商品・在庫とは別の相場資料です。`}
          action={
            <button className="button secondary" onClick={() => setEditing(true)}>
              比較条件を編集
            </button>
          }
        />
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        <div className="metrics">
          <div className="metric">
            <span>採用できる実売</span>
            <strong>
              {stats.count}
              <small> 件</small>
            </strong>
            <small>直近90日・USD</small>
          </div>
          <div className="metric">
            <span>実売中央値</span>
            <strong>{usd(stats.median)}</strong>
            <small>商品価格・購入者送料は別</small>
          </div>
          <div className="metric">
            <span>発見用の控えめな価格</span>
            <strong>{usd(stats.q1)}</strong>
            <small>下位25%点・3件以上で仮計算</small>
          </div>
          <div className="metric">
            <span>最新販売日</span>
            <strong className="discovery-date">{stats.latest ?? '未確認'}</strong>
            <small>件数は手元の標本。市場全体の需要ではありません</small>
          </div>
        </div>
        <div className="notice">
          型番・仕様・状態・成約価格を人間が確認した事例だけを採用します。資料を保存しただけでは相場や利益の数値は増えません。
        </div>
        <SoldImport
          product={product}
          sources={profile.sources}
          request={scoped}
          refresh={refresh}
        />
        <div className="inline-actions">
          <External href={soldSearch(profile.brand, profile.model)}>eBayで実売資料を探す</External>
          <External href={domesticSearch(profile.brand + ' ' + profile.model)}>
            国内でこの機種を探す
          </External>
          <button
            className="button secondary"
            onClick={() => {
              setAdding(true);
              setEditCase(null);
            }}
          >
            相場に事例を手入力
          </button>
        </div>
        {(adding || editCase) && (
          <MarketForm
            key={editCase?.id ?? 'new'}
            product={product}
            initial={
              editCase
                ? comparableInput.parse(
                    Object.fromEntries(
                      Object.entries(editCase).filter(
                        ([k]) => !['id', 'productId', 'sourceId', 'createdAt'].includes(k)
                      )
                    )
                  )
                : undefined
            }
            busy={busy}
            onCancel={() => {
              setAdding(false);
              setEditCase(null);
            }}
            onSave={async (value) => {
              const result = await act(
                `/market-profiles/${profile.id}/${editCase ? 'comparable-edit/' + editCase.id : 'comparables'}`,
                { revision: profile.revision, value }
              );
              if (result) {
                setAdding(false);
                setEditCase(null);
              }
              return !!result;
            }}
          />
        )}
        <Panel title="事例と採用理由">
          {!stats.rows.length ? (
            <Empty
              title="まだ実売事例がありません"
              description="Sold結果をまとめて取り込むか、確認した事例を手入力してください。"
            />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>事例</th>
                    <th>商品価格・送料</th>
                    <th>統計への採否</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.rows.map(({ item: c, reason }) => (
                    <tr key={c.id}>
                      <td>
                        {c.title}
                        <small>
                          {c.soldDate || '販売日不明'} ／ 取得 {c.capturedAt.slice(0, 10)}
                        </small>
                        <External href={c.url}>元の販売例</External>
                      </td>
                      <td>
                        {c.currency} {c.price}
                        <small>送料 {c.shipping ?? '不明'}</small>
                      </td>
                      <td>
                        {reason ?? '採用'}
                        <small>{c.evidence}</small>
                      </td>
                      <td>
                        <button
                          className="text-button"
                          onClick={() => {
                            setEditCase(c);
                            setAdding(false);
                          }}
                        >
                          事例を確認・修正
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        {profile.rarityEvidence && (
          <Panel title="希少性を調べるメモ">
            <p>{profile.rarityEvidence}</p>
            <External href={profile.rarityUrl}>根拠の出典</External>
            <small>記入だけで希少性を確定したり、価格を上乗せしたりしません。</small>
          </Panel>
        )}
        <details className="source-detail">
          <summary>元資料・変更の記録（{profile.sources.length}件）</summary>
          {profile.sources.map((s) => (
            <div key={s.id}>
              <p>
                {s.capturedAt} ／ {s.query}
              </p>
              <External href={s.url}>出典</External>
              {s.fileHash && <External href={'/api/images/' + s.fileHash}>元画像</External>}
              <details>
                <summary>保存した原文・確認内容</summary>
                <pre>{s.raw}</pre>
              </details>
            </div>
          ))}
        </details>
      </>
    );
  }
  const library = marketLibrary(data);
  return (
    <>
      <SectionHead
        eyebrow="MARKET LIBRARY"
        title="海外での価値を、先に調べる。"
        description="国内商品を決める前に、機種ごとの実売相場を作ります。既存の商品調査も参照できます。"
        action={
          <button className="button primary" onClick={() => setCreating(true)}>
            海外相場を登録
          </button>
        }
      />
      <p className="notice">
        出品価格は実売と分けます。高額出品や少数の販売例だけで「プレミアム商品」とは判定しません。
      </p>
      <Panel title={`${library.length}件の相場・調査`}>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>機種・比較条件</th>
                <th>採用実売・中央値</th>
                <th>根拠を補う</th>
              </tr>
            </thead>
            <tbody>
              {library.map((e) => (
                <tr key={e.kind + e.id}>
                  <td>
                    <strong>
                      {e.product.brand} {e.product.model || '型番未特定'}
                    </strong>
                    <small>
                      {e.product.variant || '仕様未記録'} ／ {e.product.condition}
                    </small>
                    <Badge>{e.kind === 'market' ? '独立した海外相場' : '既存の商品調査'}</Badge>
                  </td>
                  <td>
                    {e.stats.count}件 ／ {usd(e.stats.median)}
                    <small>
                      資料総数 {e.sourceCount}件・最新販売 {e.stats.latest ?? '不明'}
                    </small>
                    <small>
                      {!e.identified
                        ? '比較条件の確認が必要'
                        : e.stats.count < 3
                          ? '実売不足。需要不足か希少品かは未判定'
                          : '発見用の比較に利用可能'}
                    </small>
                  </td>
                  <td>
                    <button
                      className="button secondary"
                      onClick={() => go(e.kind === 'market' ? 'markets' : 'product', e.id)}
                    >
                      相場資料を確認
                    </button>
                    <External href={soldSearch(e.product.brand, e.product.model)}>
                      eBayの実売検索
                    </External>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!library.length && (
          <Empty
            title="国内の仕入れ候補がなくても始められます"
            description="調べたい機種の海外相場を登録し、Sold資料から根拠を蓄積してください。"
          />
        )}
      </Panel>
      <Panel title="機種データベースから相場を調べる">
        <div className="discovery-cards">
          {data.cameraCatalog.map((c) => (
            <div className="discovery-card" key={c.id}>
              <strong>
                {c.brand} {c.model}
              </strong>
              <small>
                {c.type} ／ {c.year ?? '発売年不明'}
              </small>
              <External href={soldSearch(c.brand, c.model)}>eBayで実売を探す</External>
              <button className="button secondary" onClick={() => go('markets', 'camera:' + c.id)}>
                この機種の相場を作る
              </button>
            </div>
          ))}
        </div>
        <p className="small muted">
          機種の存在を確認する一覧です。人気や価格差を示す推薦リストではありません。
        </p>
      </Panel>
    </>
  );
}
function ProfileForm({
  initial,
  busy,
  onSave,
}: {
  initial: MarketProfileInput;
  busy: boolean;
  onSave: (v: MarketProfileInput) => void;
}) {
  const [v, set] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v);
      }}
    >
      <Panel title="海外相場の比較条件">
        <div className="form-grid">
          <Field label="相場のカテゴリー">
            <select
              value={v.category}
              onChange={(e) =>
                set({
                  ...v,
                  category: e.target.value as MarketProfileInput['category'],
                  cameraState: undefined,
                })
              }
            >
              {['腕時計', '筆記具', 'カメラ・レンズ'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <Field label="比較する状態">
            <select
              value={v.condition}
              disabled={!!v.cameraState}
              onChange={(e) =>
                set({ ...v, condition: e.target.value as MarketProfileInput['condition'] })
              }
            >
              {conditions.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          {v.category === 'カメラ・レンズ' && (
            <div className="wide">
              <CameraPicker
                brand={v.brand}
                model={v.model}
                onDetach={() => {}}
                onSelect={(m) => set({ ...v, brand: m.brand, model: m.model })}
              />
            </div>
          )}
          <Field label="相場のメーカー">
            <input
              required
              maxLength={100}
              value={v.brand}
              onChange={(e) => set({ ...v, brand: e.target.value })}
            />
          </Field>
          <Field label="相場の型番">
            <input
              required
              maxLength={100}
              value={v.model}
              onChange={(e) => set({ ...v, model: e.target.value })}
            />
          </Field>
          <Field label="比較する仕様" wide>
            <input
              maxLength={300}
              value={v.variant}
              onChange={(e) => set({ ...v, variant: e.target.value })}
              placeholder="黒・ボディのみ、ペン先Mなど。異なる仕様は相場を分けます"
            />
          </Field>
        </div>
        {v.category === 'カメラ・レンズ' && (
          <details>
            <summary>外観・動作・付属品も分けて比較する</summary>
            <CameraStateFields
              value={v.cameraState}
              onChange={(s) =>
                set({ ...v, cameraState: s, condition: operationCondition(s.operation) })
              }
            />
          </details>
        )}
        <Field label="相場を調べるメモ">
          <textarea
            value={v.notes}
            maxLength={3000}
            onChange={(e) => set({ ...v, notes: e.target.value })}
          />
        </Field>
        <details>
          <summary>希少性の調査メモ（任意）</summary>
          <Field label="希少性を調べる理由">
            <textarea
              maxLength={3000}
              value={v.rarityEvidence}
              onChange={(e) => set({ ...v, rarityEvidence: e.target.value })}
            />
          </Field>
          <Field label="希少性の出典URL">
            <input
              type="url"
              value={v.rarityUrl}
              onChange={(e) => set({ ...v, rarityUrl: e.target.value })}
            />
          </Field>
          <small>根拠のない高値や、将来の値上がりは推測しません。</small>
        </details>
        <button className="button primary" disabled={busy}>
          相場の比較条件を保存
        </button>
      </Panel>
    </form>
  );
}

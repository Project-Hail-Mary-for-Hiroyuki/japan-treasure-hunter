'use client';
import { useEffect, useState } from 'react';
import {
  cameraInput,
  cameraTypes,
  cameraKey,
  emptyCameraState,
  appearanceOptions,
  operationOptions,
  opticsOptions,
  kitOptions,
  basisOptions,
  accessoryOptions,
  type CameraInput,
  type CameraModel,
  type CameraState,
} from '@/lib/camera';
import { Field, External } from './ui';

export function CameraPicker({
  catalogId,
  brand,
  model,
  onSelect,
  onDetach,
}: {
  catalogId?: string;
  brand: string;
  model: string;
  onSelect: (m: CameraModel) => void;
  onDetach: () => void;
}) {
  const [items, setItems] = useState<CameraModel[]>([]),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false);
  const [search, setSearch] = useState(''),
    [maker, setMaker] = useState(''),
    [kind, setKind] = useState(''),
    [decade, setDecade] = useState('');
  const [adding, setAdding] = useState(false),
    [draft, setDraft] = useState<CameraInput>({
      brand: '',
      model: '',
      type: 'ミラーレス',
      year: null,
      aliases: [],
      sourceUrl: '',
      notes: '',
    });
  async function load() {
    setLoading(true);
    setError('');
    try {
      const r = await fetch('/api/camera-catalog', { cache: 'no-store' });
      if (!r.ok) throw new Error('機種一覧を読み込めませんでした');
      setItems(await r.json());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const selected = items.find((x) => x.id === catalogId),
    q = search.normalize('NFKC').toLowerCase().replace(/\s/g, '');
  const filtered = items.filter(
    (x) =>
      (!maker || x.brand === maker) &&
      (!kind || x.type === kind) &&
      (!decade || (x.year === null ? '不明' : String(Math.floor(x.year / 10) * 10)) === decade) &&
      (!q ||
        [x.brand, x.model, ...x.aliases].some((t) =>
          t.normalize('NFKC').toLowerCase().replace(/\s/g, '').includes(q)
        ))
  );
  const possible =
    !catalogId && items.find((x) => cameraKey(x.brand, x.model) === cameraKey(brand, model));
  const reset = () => {
    setSearch('');
    setMaker('');
    setKind('');
    setDecade('');
  };
  async function add() {
    setError('');
    const parsed = cameraInput.safeParse(draft);
    if (!parsed.success) {
      setError(
        'メーカー・機種名・発売年・URLを確認してください。年とURLは不明なら空欄にできます。'
      );
      return;
    }
    setSaving(true);
    try {
      const r = await fetch('/api/camera-catalog', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-JTH-Request': '1' },
          body: JSON.stringify(parsed.data),
        }),
        value = await r.json();
      if (!r.ok) throw new Error(value.error || '機種を保存できませんでした');
      setItems((old) => [...old, value]);
      onSelect(value);
      reset();
      setAdding(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="camera-picker" aria-label="機種データベース">
      <h3>機種を選んで入力</h3>
      <p className="small muted">
        メーカー → 種類 →
        発売年代で絞り込み。分からない段階は飛ばせます。機種の選択だけでは同定を確認済みにしません。
      </p>
      {error && (
        <div role="alert" className="notice error">
          {error}
          <button type="button" className="text-button" onClick={() => void load()}>
            一覧を再読み込み
          </button>
        </div>
      )}
      <div className="form-grid">
        <Field label="機種を検索">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="例：EOS M"
          />
        </Field>
        <Field label="メーカーで絞る">
          <select value={maker} onChange={(e) => setMaker(e.target.value)}>
            <option value="">すべて</option>
            {[...new Set(items.map((x) => x.brand))].sort().map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="カメラの種類">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">すべて</option>
            {cameraTypes.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="発売年代">
          <select value={decade} onChange={(e) => setDecade(e.target.value)}>
            <option value="">すべて・分からない</option>
            {[
              ...new Set(
                items.map((x) => (x.year === null ? '不明' : String(Math.floor(x.year / 10) * 10)))
              ),
            ]
              .sort()
              .map((x) => (
                <option key={x} value={x}>
                  {x === '不明' ? '発売年未登録' : x + '年代'}
                </option>
              ))}
          </select>
        </Field>
        <Field label="登録済みの機種" wide>
          <select
            value=""
            disabled={loading}
            onChange={(e) => {
              const x = items.find((x) => x.id === e.target.value);
              if (x) onSelect(x);
            }}
          >
            <option value="">{loading ? '読み込み中…' : `${filtered.length}機種から選択`}</option>
            {filtered.map((x) => (
              <option key={x.id} value={x.id}>
                {x.brand} {x.model} ／ {x.year ?? '発売年不明'} ／ {x.type}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {!loading && !filtered.length && (
        <p>該当する機種がありません。絞り込みを解除するか、新しく追加できます。</p>
      )}
      {selected && (
        <div className="camera-selection">
          <strong>
            選択中：{selected.brand} {selected.model}
          </strong>
          <small>
            {selected.year ?? '発売年未登録'} ／ {selected.sourceKind} ／ 登録{' '}
            {selected.addedAt.slice(0, 10)}
          </small>
          <External href={selected.sourceUrl}>機種情報の出典</External>
          <button type="button" className="text-button" onClick={onDetach}>
            選択を解除して手入力
          </button>
        </div>
      )}
      {possible && (
        <button type="button" className="button secondary" onClick={() => onSelect(possible)}>
          入力内容に近い {possible.brand} {possible.model} を選ぶ
        </button>
      )}
      <div className="inline-actions">
        <button type="button" className="text-button" onClick={reset}>
          絞り込みを解除
        </button>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setAdding(!adding);
            setDraft({ ...draft, brand: brand || maker, model });
          }}
        >
          一覧にない機種を追加
        </button>
      </div>
      {adding && (
        <div className="camera-add">
          <p className="small muted">
            ユーザー登録として保存します。機種の資料がなければ、発売年・別名は空欄のままで構いません。
          </p>
          <div className="form-grid">
            <Field label="追加するメーカー">
              <input
                maxLength={100}
                value={draft.brand}
                onChange={(e) => setDraft({ ...draft, brand: e.target.value })}
              />
            </Field>
            <Field label="追加する機種名">
              <input
                maxLength={100}
                value={draft.model}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              />
            </Field>
            <Field label="追加する種類">
              <select
                value={draft.type}
                onChange={(e) =>
                  setDraft({ ...draft, type: e.target.value as CameraInput['type'] })
                }
              >
                {cameraTypes.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="発売年（不明なら空欄）">
              <input
                type="number"
                min="1900"
                max="2100"
                value={draft.year ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, year: e.target.value ? Number(e.target.value) : null })
                }
              />
            </Field>
            <Field label="機種情報の出典URL">
              <input
                value={draft.sourceUrl}
                onChange={(e) => setDraft({ ...draft, sourceUrl: e.target.value })}
                placeholder="https://…"
              />
            </Field>
            <Field label="別名・海外名（カンマ区切り）">
              <input
                value={draft.aliases.join(',')}
                onChange={(e) =>
                  setDraft({ ...draft, aliases: e.target.value ? e.target.value.split(',') : [] })
                }
              />
            </Field>
            <Field label="機種の補足" wide>
              <input
                maxLength={2000}
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              />
            </Field>
          </div>
          <button
            type="button"
            className="button secondary"
            disabled={saving}
            onClick={() => void add()}
          >
            {saving ? '保存中…' : '機種を追加して選択'}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={saving}
            onClick={() => setAdding(false)}
          >
            追加をやめる
          </button>
        </div>
      )}
    </section>
  );
}
export function CameraStateFields({
  value,
  onChange,
}: {
  value?: CameraState;
  onChange: (v: CameraState) => void;
}) {
  const v = value ?? emptyCameraState;
  const field = <K extends keyof CameraState>(key: K, x: CameraState[K]) =>
    onChange({ ...v, [key]: x });
  const basis = (
    key: 'appearanceBasis' | 'opticsBasis' | 'kitBasis' | 'accessoriesBasis',
    label: string
  ) => (
    <Field label={label}>
      <select
        value={v[key]}
        onChange={(e) => field(key, e.target.value as CameraState[typeof key])}
      >
        {basisOptions.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </Field>
  );
  return (
    <section className="camera-state">
      <h3>写真を見ながら保存状態を選ぶ</h3>
      <p className="small muted">
        分からない項目は未確認で保存できます。写真だけで動作や内部の状態を確定する必要はありません。選択内容は相場を混ぜないために使います。
      </p>
      <div className="form-grid">
        <Field label="外観">
          <select
            value={v.appearance}
            onChange={(e) => field('appearance', e.target.value as CameraState['appearance'])}
          >
            {appearanceOptions.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        {basis('appearanceBasis', '外観の判断元')}
        <Field label="動作の確認">
          <select
            value={v.operation}
            onChange={(e) => field('operation', e.target.value as CameraState['operation'])}
          >
            {operationOptions.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="セット内容">
          <select
            value={v.kit}
            onChange={(e) => field('kit', e.target.value as CameraState['kit'])}
          >
            {kitOptions.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        {basis('kitBasis', 'セット内容の判断元')}
      </div>
      <details className="source-detail">
        <summary>光学系・付属品・状態メモ</summary>
        <div className="form-grid">
          <Field label="光学系">
            <select
              value={v.optics}
              onChange={(e) => field('optics', e.target.value as CameraState['optics'])}
            >
              {opticsOptions.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          {basis('opticsBasis', '光学系の判断元')}
          <fieldset className="wide accessory-fields">
            <legend>含まれる付属品</legend>
            {accessoryOptions.map((x) => (
              <label className="checkbox" key={x}>
                <input
                  type="checkbox"
                  checked={v.accessories.includes(x)}
                  onChange={(e) =>
                    field(
                      'accessories',
                      e.target.checked
                        ? [...v.accessories, x]
                        : v.accessories.filter((y) => y !== x)
                    )
                  }
                />
                {x}
              </label>
            ))}
          </fieldset>
          {basis('accessoriesBasis', '付属品の判断元')}
          <Field label="状態の補足メモ" wide>
            <textarea
              maxLength={2000}
              rows={2}
              value={v.memo}
              onChange={(e) => field('memo', e.target.value)}
              placeholder="傷の位置・動作確認の範囲・付属レンズの型番など"
            />
          </Field>
        </div>
      </details>
    </section>
  );
}

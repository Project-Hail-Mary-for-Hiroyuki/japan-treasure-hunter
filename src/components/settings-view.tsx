'use client';
import { useState } from 'react';
import {
  Save,
  ShieldCheck,
  ArrowDownToLine,
  Upload,
  HardDrive,
  Lock,
  CheckCircle2,
} from 'lucide-react';
import type { Settings } from '@/lib/model';
import { localDateString } from '@/lib/safe';
import { Panel, SectionHead, Field, Badge } from './ui';
export function SettingsView({
  settings,
  onSave,
  busy,
}: {
  settings: Settings;
  onSave: (v: Settings) => Promise<boolean>;
  busy: boolean;
}) {
  const [v, set] = useState(settings);
  const field = <K extends keyof Settings>(k: K, value: Settings[K]) => set({ ...v, [k]: value });
  const moneyFields: [keyof Settings, string, string][] = [
    ['fixedFeeUsd', '注文ごとの固定手数料（USD）', ''],
    ['internationalShipping', '国際送料（円）', '送り先・梱包後重量・保険を確認'],
    ['packaging', '梱包費（円）', ''],
    ['sellerDuty', '売り手負担の関税・税など（円）', '買い手負担分を重ねて引かない'],
    ['otherCosts', 'その他の費用（円）', '検品・電池交換・修理・保管など'],
    ['targetProfit', '1点あたりの目標利益（円）', '仕入上限額の計算に使用'],
    ['monthlyTarget', '月の目標利益（円）', '売却件数の目安に使用'],
  ];
  const rates: [keyof Settings, string, string][] = [
    ['ebayPercent', 'eBay販売手数料（%）', 'カテゴリー、ストア、出品国ごとに確認'],
    ['internationalPercent', '海外取引の追加手数料（%）', '販売手数料に含む場合は0'],
    ['paymentPercent', '決済・為替換算の追加費用（%）', '入金レートや別の手数料に含む場合は0'],
    ['advertisingPercent', '販売額に対する広告費（%）', 'クリック課金はその他の費用へ'],
    ['reservePercent', '返品・値下げの安全余裕（%）', '売上から差し引く管理上の余裕'],
    ['feeTaxPercent', '手数料にかかる税（%）', '上の各手数料の合計に適用'],
  ];
  return (
    <>
      <SectionHead
        eyebrow="CALCULATION SETTINGS"
        title="利益のものさしを整える。"
        description="あなたの販売条件に合わせて設定します。過去に保存した試算は、その時点の設定を保持します。"
      />
      <div className="notice amber">
        初期値は説明用の仮定です。実際のeBay料率・為替・配送見積もりではありません。
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await onSave(v);
        }}
      >
        <div className="settings-columns">
          <div className="stack">
            <Panel title="為替と入金">
              <div className="form-grid">
                <Field label="1 USD あたりの手取り換算レート（円）">
                  <input
                    required
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    value={v.fx}
                    onChange={(e) => field('fx', e.target.value)}
                  />
                </Field>
                <Field label="為替を確認した日">
                  <input
                    required
                    type="date"
                    max={localDateString()}
                    value={v.fxDate}
                    onChange={(e) => field('fxDate', e.target.value)}
                  />
                </Field>
                <Field label="為替の確認元" wide>
                  <input
                    required
                    value={v.fxSource}
                    onChange={(e) => field('fxSource', e.target.value)}
                  />
                </Field>
              </div>
            </Panel>
            <Panel title="手数料と安全余裕">
              <div className="form-grid">
                {rates.map(([k, label, hint]) => (
                  <Field label={label} hint={hint} key={k}>
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={v[k] as number}
                      onChange={(e) => field(k, Number(e.target.value))}
                    />
                  </Field>
                ))}
                <label className="checkbox wide">
                  <input
                    type="checkbox"
                    checked={v.feesIncludeBuyerTax}
                    onChange={(e) => field('feesIncludeBuyerTax', e.target.checked)}
                  />
                  eBay販売手数料・海外取引手数料・広告費の対象に購入者税を含める
                </label>
              </div>
              <p className="small muted">
                初期版は単一料率の試算です。段階料率・手数料上限・条件付き広告などは未対応。該当する販売では見積もりを別途確認してください。
              </p>
            </Panel>
          </div>
          <div className="stack">
            <Panel title="配送費と利益の目標">
              <div className="form-grid">
                {moneyFields.map(([k, label, hint]) => (
                  <Field label={label} hint={hint} key={k}>
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      value={String(v[k])}
                      onChange={(e) => field(k, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
            </Panel>
            <Panel title="適用条件の確認">
              <Field label="手数料・送料の確認元と条件">
                <textarea
                  rows={4}
                  value={v.feesSource}
                  onChange={(e) => field('feesSource', e.target.value)}
                  placeholder="eBay公式ページのURL、確認日、カテゴリー、ストア契約、発送先、重量、配送サービスなど"
                />
              </Field>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={v.ratesConfirmed}
                  onChange={(e) => field('ratesConfirmed', e.target.checked)}
                />
                自分の販売条件に適用できる費用と送料を確認した
              </label>
              <p className="small muted">
                未確認でも試算できますが、「仕入れ候補」への承認は制限されます。
              </p>
            </Panel>
          </div>
        </div>
        <div className="form-footer">
          <button className="button primary" disabled={busy}>
            <Save size={16} />
            設定を保存
          </button>
        </div>
      </form>
    </>
  );
}
export function BackupView({
  request,
  refresh,
}: {
  request: (path: string, body?: unknown) => Promise<unknown>;
  refresh: () => Promise<void>;
}) {
  const [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [restoreValue, setRestore] = useState<unknown>(null),
    [preview, setPreview] = useState<{
      products: number;
      comparables: number;
      images: number;
      research: number;
      cameraCatalog?: number;
      marketProfiles?: number;
      demandObservations?: number;
      treasures?: number;
      marketSnapshots?: number;
      procurementSources?: number;
      saleOutcomes?: number;
      watchlist?: number;
      watchedSellers?: number;
      sellerListings?: number;
      sellerListingEvents?: number;
    } | null>(null),
    [csv, setCsv] = useState(''),
    [csvRows, setRows] = useState<{ name: string; price: string | null }[]>([]),
    [confirm, setConfirm] = useState(false);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '処理に失敗しました');
    } finally {
      setBusy(false);
    }
  }
  async function read(file: File | undefined, mode: 'backup' | 'csv') {
    if (!file) return;
    await run(async () => {
      if (file.size > (mode === 'backup' ? 75_000_000 : 1_000_000))
        throw new Error('ファイルが大きすぎます');
      const content = await file.text();
      if (mode === 'backup') {
        setPreview(null);
        setConfirm(false);
        const parsed = JSON.parse(content);
        const checked = (await request('/validate-backup', parsed)) as typeof preview;
        setRestore(parsed);
        setPreview(checked);
      } else {
        setRows([]);
        setCsv(content);
        setRows((await request('/csv-preview', { csv: content })) as typeof csvRows);
      }
    });
  }
  return (
    <>
      <SectionHead
        eyebrow="YOUR DATA, YOUR MAC"
        title="大切な調査を、手元に残す。"
        description="バックアップには商品・機種データベース・海外相場・海外需要の観測・まとめて調査の候補・出典・写真・設定・判断履歴を含めます。CSVは候補一覧の移動に使えます。"
      />
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="notice success">
          {message}
        </div>
      )}
      <div className="settings-columns">
        <div className="stack">
          <Panel title="バックアップを保存">
            <div className="backup-art">
              <HardDrive size={44} strokeWidth={1.2} />
              <span>LOCAL ARCHIVE</span>
            </div>
            <p>
              チェックサム付きのJSONファイルにまとめてダウンロードします。外付けドライブなど、Mac以外にもコピーすると安心です。
            </p>
            <a className="button primary" href="/api/backup" download>
              <ArrowDownToLine size={16} />
              バックアップをダウンロード
            </a>
            <p className="small muted">
              簡易バックアップは65MBまで。容量が増えた場合はREADMEの停止時コピー手順を使います。外部送信やクラウド同期は行いません。
            </p>
          </Panel>
          <Panel title="CSVで候補を移動">
            <p>
              CSVは商品情報の一括登録用です。同定・状態・市場事例・画像・履歴は含みません。完全な復旧にはバックアップを使ってください。
            </p>
            <div className="inline-actions">
              <a className="button secondary" href="/api/csv-template" download>
                CSVテンプレート
              </a>
              <a className="button secondary" href="/api/csv-export" download>
                候補一覧を書き出す
              </a>
            </div>
            <label className="upload-zone">
              <Upload size={23} />
              <strong>CSVファイルを選択</strong>
              <span>UTF-8 · 1MB / 200件まで</span>
              <input
                aria-label="CSVファイル"
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(e) => void read(e.target.files?.[0], 'csv')}
              />
            </label>
            {csvRows.length > 0 && (
              <>
                <p>{csvRows.length}件を新しい未調査候補として登録します。</p>
                <div className="preview-list">
                  {csvRows.map((r, i) => (
                    <div key={i}>
                      {r.name}
                      <span>{r.price === null ? '価格未確認' : '¥' + r.price}</span>
                    </div>
                  ))}
                </div>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await request('/csv-import', { csv });
                      await refresh();
                      setRows([]);
                      setCsv('');
                      setMessage('候補を一括登録しました');
                    })
                  }
                >
                  プレビューした候補を登録
                </button>
                <small>
                  同じファイルを再度登録すると候補は重複します。登録前に一覧を確認してください。
                </small>
              </>
            )}
          </Panel>
        </div>
        <Panel title="バックアップから復旧">
          <p>
            ファイルの構造・チェックサム・参照先・画像を検証してから、現在のデータと置き換えます。復旧直前のデータは自動で退避します。
          </p>
          <label className="upload-zone">
            <Upload size={23} />
            <strong>バックアップを選択</strong>
            <span>Japan Treasure Hunter のJSONファイル</span>
            <input
              aria-label="バックアップファイル"
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => void read(e.target.files?.[0], 'backup')}
            />
          </label>
          {preview && (
            <div className="restore-preview">
              <Badge tone="green">検証済み</Badge>
              <h3>復旧する内容</h3>
              <p>
                商品 {preview.products}件<br />
                市場事例 {preview.comparables}件<br />
                画像 {preview.images}点<br />
                まとめて調査の候補 {preview.research ?? 0}件<br />
                機種データベース {preview.cameraCatalog ?? 0}件<br />
                海外相場 {preview.marketProfiles ?? 0}件<br />
                海外需要の観測 {preview.demandObservations ?? 0}件<br />
                再仕入れしたい型番 {preview.treasures ?? 0}件<br />
                市場スナップショット {preview.marketSnapshots ?? 0}件<br />
                仕入れ先評価 {preview.procurementSources ?? 0}件<br />
                販売実績 {preview.saleOutcomes ?? 0}件<br />
                eBay受信箱 {preview.watchlist ?? 0}件<br />
                監視セラー {preview.watchedSellers ?? 0}人（出品 {preview.sellerListings ?? 0}
                件・イベント {preview.sellerListingEvents ?? 0}件）
              </p>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={confirm}
                  onChange={(e) => setConfirm(e.target.checked)}
                />
                現在のデータを、このバックアップの内容に置き換える
              </label>
              <button
                className="button primary"
                disabled={busy || !confirm}
                onClick={() =>
                  void run(async () => {
                    const x = (await request('/restore', restoreValue)) as { safetyBackup: string };
                    await refresh();
                    setPreview(null);
                    setRestore(null);
                    setConfirm(false);
                    setMessage(
                      '復旧しました。直前のデータは data/backups/' +
                        x.safetyBackup +
                        ' に保存されています。'
                    );
                  })
                }
              >
                この内容で復旧
              </button>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}

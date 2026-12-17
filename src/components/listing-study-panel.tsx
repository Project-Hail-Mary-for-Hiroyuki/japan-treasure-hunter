'use client';
import { useState } from 'react';
import type { SellerListing } from '@/lib/seller-watch';
import { studyTitle, opticalKeys } from '@/lib/listing-study';
import { Field, date } from './ui';
export function ListingStudyPanel({
  listing,
  busy,
  run,
  request,
  refresh,
}: {
  listing: SellerListing;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  request: (path: string, input?: unknown) => Promise<unknown>;
  refresh: () => Promise<void>;
}) {
  const [description, setDescription] = useState(''),
    title = listing.titleStudy ?? studyTitle(listing.title),
    study = listing.descriptionStudy;
  const values = {
    yes: 'Yes（あり）',
    no: 'No（なしの記述）',
    slight: 'Slight（少量の記述）',
    unknown: 'Unknown（不明）',
  };
  return (
    <details className="listing-study">
      <summary>販売方法を研究する</summary>
      <p>
        <strong>Seller Claim：</strong>
        {title.sellerClaims.join(' / ') || '記述なし'}
      </p>
      <p className="small muted">
        タイトルの評価語と説明の記述を分離します。JTH Optical
        Analysisは説明文の解析であり、実物の検査ではありません。
      </p>
      <p>
        タイトル {title.length}文字 ／ 焦点距離 {title.focalLength ?? '不明'} ／ F値{' '}
        {title.fNumber ?? '不明'}
      </p>
      <p>表記：{title.flags.join('・') || '検出なし'}</p>
      <p>タイトル構造：{title.structure.join(' → ') || '不明'}</p>
      <button
        className="button secondary"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await request(`/seller-watch/listings/${listing.id}/research`, {});
            await refresh();
          })
        }
      >
        説明・詳細をAPIで取得
      </button>
      <Field label="商品説明を貼り付けて解析">
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={100000}
          placeholder="APIで説明を取得できない場合は、確認した説明を貼り付けてください"
        />
      </Field>
      <button
        className="button secondary"
        disabled={busy || !description.trim()}
        onClick={() =>
          void run(async () => {
            await request(`/seller-watch/listings/${listing.id}/research`, { description });
            setDescription('');
            await refresh();
          })
        }
      >
        説明を解析
      </button>
      <h4>JTH Optical Analysis</h4>
      <dl className="optical-findings">
        {opticalKeys.map((key) => (
          <div key={key}>
            <dt>{key[0].toUpperCase() + key.slice(1)}</dt>
            <dd>
              {values[study?.optics[key].value ?? 'unknown']}
              {!!study?.optics[key].evidence.length && (
                <small>出品者の記述：{study.optics[key].evidence.join(' / ')}</small>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {study && (
        <>
          <p className="small">
            解析元：{study.source === 'api' ? '公式API' : '手動貼り付け'} ／{' '}
            {date(study.capturedAt)}
          </p>
          <p>説明構造：{study.sections.join(' → ') || '不明'}</p>
          <p>付属品の表記項目：{study.accessories.join('・') || '不明'}</p>
          <p>配送の表記項目：{study.shippingPatterns.join('・') || '不明'}</p>
          <p className="small muted">
            表記項目は付属・配送条件の確定ではありません。「without
            cap」もcapという項目として検出します。
          </p>
        </>
      )}
      <div className="inline-actions">
        <button
          className="button primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await request(`/seller-watch/listings/${listing.id}/reference`, {});
              await refresh();
            })
          }
        >
          {listing.savedReference ? '参考構造を更新' : 'この出品を参考にする'}
        </button>
        {listing.savedReference && (
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await request(`/seller-watch/listings/${listing.id}/unreference`, {});
                await refresh();
              })
            }
          >
            参考保存を解除
          </button>
        )}
      </div>
      {listing.savedReference && (
        <div className="notice" data-testid="saved-listing-reference">
          <p>参考保存：{date(listing.savedReference.savedAt)}</p>
          <p>タイトル：{listing.savedReference.titleStructure.join(' → ')}</p>
          <p>説明：{listing.savedReference.descriptionStructure.join(' → ') || '未取得'}</p>
          <p>Condition項目：{listing.savedReference.conditionPatterns.join('・') || '不明'}</p>
          <p>Accessories項目：{listing.savedReference.accessoryPatterns.join('・') || '不明'}</p>
          <p>Shipping項目：{listing.savedReference.shippingPatterns.join('・') || '不明'}</p>
          <p className="small">
            構造・項目のみを保存しています。出品文章を丸ごとコピーする機能ではありません。
          </p>
        </div>
      )}
    </details>
  );
}

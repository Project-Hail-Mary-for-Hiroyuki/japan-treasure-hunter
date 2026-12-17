'use client';
import { useState } from 'react';
import type { DiscoveryResult, DiscoveryStatus } from '@/lib/discovery';
import { discoveryProgress, discoveryResearchQueue } from '@/lib/discovery-workflow';
import { Badge, Panel } from './ui';

export function DiscoveryGuide({
  results,
  go,
  onFilter,
}: {
  results: DiscoveryResult[];
  go: (v: string, id?: string) => void;
  onFilter: (s: DiscoveryStatus) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const progress = discoveryProgress(results),
    queue = discoveryResearchQueue(results);
  return (
    <Panel title="次に進める調査" className="discovery-guide">
      <div className="discovery-progress">
        <div>
          <strong>
            {progress.calculable} / {progress.total} 件を仮計算できます
          </strong>
          <p>
            選択したカテゴリー内の候補。利益の大小を問わず、現在の比較条件で計算できる件数です。
          </p>
        </div>
        <progress aria-label="仮計算できる候補の割合" value={progress.percent} max={100} />
        <span>{progress.percent}%</span>
      </div>
      {!!progress.blockers.length && (
        <div className="discovery-blockers" aria-label="計算を止めている確認事項">
          {progress.blockers.map(([status, count]) => (
            <button key={status} className="button secondary" onClick={() => onFilter(status)}>
              {status} · {count}件
            </button>
          ))}
        </div>
      )}
      <p className="small muted">
        各候補で最初に止まっている理由を表示します。解消すると、送料や為替など次の確認事項が出ることがあります。
      </p>
      <h3>一度の相場調査を、複数候補に役立てる</h3>
      <p>
        同じ機種・比較条件で相場待ちの候補が多い順です。件数は手元の候補数で、人気・需要・利益の点数ではありません。
      </p>
      {queue.length ? (
        <>
          <ol className="research-queue">
            {(expanded ? queue : queue.slice(0, 6)).map((item, i) => (
              <li key={item.key}>
                <span className="queue-rank">{i + 1}</span>
                <div>
                  <strong>
                    {item.brand} {item.model}
                  </strong>
                  <small>
                    {item.variant || '仕様未確認'} ／ {item.condition}
                  </small>
                  <Badge>{item.candidateIds.length}件の候補に関係</Badge>
                  <small>
                    採用実売 {item.soldCount}件
                    {item.missingSales > 0 ? ` ／ 最低あと${item.missingSales}件の確認が必要` : ''}
                    {item.identityNeedsReview ? ' ／ 比較条件の同定も要確認' : ''}
                  </small>
                </div>
                <button
                  className="button secondary"
                  onClick={() => go(item.action.view, item.action.id)}
                >
                  {item.action.label}
                </button>
              </li>
            ))}
          </ol>
          {queue.length > 6 && (
            <button className="text-button" onClick={() => setExpanded(!expanded)}>
              {expanded ? '6件まで表示' : `残り${queue.length - 6}条件も表示`}
            </button>
          )}
        </>
      ) : (
        <p className="notice">
          {progress.total
            ? 'この範囲に、相場待ちとしてまとめられる機種はありません。型番・比較条件などの確認が残っていないか、上の件数から確認できます。'
            : '国内の検索結果を取り込むと、先に調べる機種と確認事項を表示します。'}
        </p>
      )}
      <p className="small muted">
        仕様や状態が不明な候補は、確認済みの候補とは別にまとめます。実売資料を追加しても、個体の同一性や仕入れを自動承認しません。
      </p>
    </Panel>
  );
}

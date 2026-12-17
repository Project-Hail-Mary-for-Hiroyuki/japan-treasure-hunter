'use client';
import { useState } from 'react';
import { Search, ArrowRight } from 'lucide-react';
import type { DemandInput } from '@/lib/demand';
import {
  candidateToDemand,
  webResearchResultSchema,
  type WebResearchResult,
} from '@/lib/research-assistant';
import { Badge, External, Panel } from './ui';
import type { ApiRequest } from './ebay-panel';

export function WebResearchAssistant({
  request,
  onApply,
}: {
  request: ApiRequest;
  onApply: (value: DemandInput) => void;
}) {
  const [prompt, setPrompt] = useState('ここ3ヶ月でよく売れている中古レンズを調べて'),
    [result, setResult] = useState<WebResearchResult | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(webResearchResultSchema.parse(await request('/web-research', { prompt })));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Web調査を実行できませんでした');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title="自然言語Webリサーチ" action={<Badge>ローカルSearXNG</Badge>}>
      <p>
        普通の言葉で調べたい内容を入力すると、Web検索から型番候補を拾い、需要調査の入力欄まで自動で準備します。
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
        className="stack"
      >
        <label className="field">
          <span>調べたいこと</span>
          <textarea
            aria-label="自然言語の調査依頼"
            rows={3}
            maxLength={1000}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="例：ここ3ヶ月でよく売れている中古レンズを調べて"
          />
        </label>
        <button className="button primary" disabled={busy || prompt.trim().length < 5}>
          <Search size={16} />
          {busy ? 'Webを調査中…' : 'Webから候補を探す'}
        </button>
      </form>
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      {result && (
        <div className="stack">
          <div className="research-intro">
            <strong>調査計画</strong>
            <p>
              {result.plan.startDate}〜{result.plan.endDate} ／ {result.plan.category} ／{' '}
              {result.plan.condition} ／ {result.plan.market}
            </p>
            <small>検索結果は候補名の発見用です。販売件数は自動確定しません。</small>
          </div>
          {result.warnings.map((x) => (
            <p className="small muted" key={x}>
              {x}
            </p>
          ))}
          {result.candidates.length ? (
            <div className="discovery-cards">
              {result.candidates.map((c) => (
                <article className="discovery-card" key={c.id}>
                  <div>
                    <strong>{c.name}</strong>
                    <Badge tone="amber">需要未確認</Badge>
                  </div>
                  <p>{c.rationale}</p>
                  <details>
                    <summary>Web根拠 {c.sourceCount}件</summary>
                    {result.evidence
                      .filter((e) => c.evidenceIds.includes(e.id))
                      .slice(0, 5)
                      .map((e) => (
                        <div key={e.id}>
                          <External href={e.url}>{e.title || '検索結果'}</External>
                          {e.snippet && <small>{e.snippet}</small>}
                        </div>
                      ))}
                  </details>
                  <button
                    className="button primary"
                    onClick={() => onApply(candidateToDemand(c, result))}
                  >
                    需要調査の入力欄へ反映
                    <ArrowRight size={14} />
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <p className="notice amber">
              型番候補を抽出できませんでした。メーカー名や「レンズ」「腕時計」などを加えて検索してください。
            </p>
          )}
          <details>
            <summary>実行したWeb検索</summary>
            <ul>
              {result.plan.searchQueries.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </Panel>
  );
}

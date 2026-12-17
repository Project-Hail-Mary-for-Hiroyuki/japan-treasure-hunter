'use client';

import { useEffect, useState, type RefObject } from 'react';

type HoverHelpState = {
  text: string;
  top: number;
  left: number;
  side: 'left' | 'right';
};

function helpTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return null;
  const explicit = target.closest('[data-help]') as HTMLElement | null;
  if (explicit) return explicit;
  const interactive = target.closest('button,select,summary,a') as HTMLElement | null;
  return interactive?.closest('.main-wrap') ? interactive : null;
}

export function inferHelpText(el: HTMLElement): string {
  if (el.dataset.help) return el.dataset.help;
  const label = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
  if (el.tagName === 'SELECT') {
    const field = el.closest('.field');
    const fieldLabel = field?.querySelector('label span')?.textContent?.trim();
    return fieldLabel
      ? `「${fieldLabel}」の値を選びます。`
      : label
        ? `「${label}」の表示条件や値を選びます。`
        : '表示条件や値を選びます。';
  }
  if (el.tagName === 'SUMMARY')
    return label ? `「${label}」の詳しい内容を開閉します。` : '詳しい内容を開閉します。';
  if (el.tagName === 'A') {
    if (label.includes('eBay')) return `「${label}」を開き、eBay側の元情報を確認します。`;
    return label ? `「${label}」を開きます。` : '関連ページを開きます。';
  }
  if (!label) return 'この操作を実行します。';
  if (/削除/.test(label)) return `「${label}」を実行します。削除対象を確認してから進めてください。`;
  if (/無視/.test(label)) return `「${label}」を実行し、この項目を通常の確認対象から外します。`;
  if (/保存/.test(label)) return `現在の入力内容を保存します（${label}）。`;
  if (/更新|再調査|再集計/.test(label))
    return `「${label}」を実行し、最新の情報または集計を確認します。`;
  if (/取り込/.test(label))
    return `「${label}」を実行し、取得・貼り付けた情報をJTHの調査へ取り込みます。`;
  if (/調べる|分析|確認/.test(label))
    return `「${label}」へ進み、この対象の根拠や詳細を確認します。`;
  if (/登録/.test(label)) return `入力した内容をJTHへ登録します（${label}）。`;
  if (/監視/.test(label)) return `「${label}」を実行し、この対象の監視状態を変更します。`;
  if (/見送/.test(label)) return `「${label}」として記録し、現在の調査候補から外します。`;
  if (/前へ|次へ/.test(label)) return `一覧の「${label}」へ移動します。`;
  if (/閉じる|キャンセル/.test(label))
    return `現在の操作を${label === 'キャンセル' ? '取り消し' : '閉じ'}ます。`;
  if (/商品を見る/.test(label)) return 'このセラーで観測した商品一覧を表示します。';
  if (/価格差候補を見る/.test(label))
    return '国内候補と海外相場を照合した価格差候補の一覧を開きます。';
  if (/相場/.test(label)) return `「${label}」を開き、eBay実売などの市場根拠を確認します。`;
  return `「${label}」を実行します。`;
}

export function HoverHelpOverlay({
  containerRef,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const [hoverHelp, setHoverHelp] = useState<HoverHelpState | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const showHelp = (el: HTMLElement) => {
      const text = inferHelpText(el);
      if (!text) return;
      const rect = el.getBoundingClientRect();
      const showLeft = rect.left > window.innerWidth * 0.62;
      const width = 245;
      const gap = 10;
      const top = rect.top + rect.height / 2;
      const left = showLeft
        ? Math.max(8, rect.left - width - gap)
        : Math.min(window.innerWidth - width - 8, rect.right + gap);
      const side = showLeft ? 'left' : 'right';
      setHoverHelp((prev) =>
        prev && prev.text === text && prev.top === top && prev.left === left && prev.side === side
          ? prev
          : { text, top, left, side }
      );
    };

    const onOver = (event: Event) => {
      const el = helpTarget(event.target);
      if (el) showHelp(el);
    };
    const onOut = (event: Event) => {
      const mouseOrFocus = event as MouseEvent | FocusEvent;
      const from = helpTarget(event.target);
      const to = helpTarget(mouseOrFocus.relatedTarget);
      if (from && from !== to) setHoverHelp(null);
    };
    const onScroll = () => setHoverHelp(null);

    container.addEventListener('mouseover', onOver, true);
    container.addEventListener('mouseout', onOut, true);
    container.addEventListener('focusin', onOver, true);
    container.addEventListener('focusout', onOut, true);
    container.addEventListener('scroll', onScroll, true);
    return () => {
      container.removeEventListener('mouseover', onOver, true);
      container.removeEventListener('mouseout', onOut, true);
      container.removeEventListener('focusin', onOver, true);
      container.removeEventListener('focusout', onOut, true);
      container.removeEventListener('scroll', onScroll, true);
    };
  }, [containerRef]);

  if (!hoverHelp) return null;

  return (
    <div
      className={`app-floating-help ${hoverHelp.side === 'left' ? 'help-left' : 'help-right'}`}
      style={{ top: hoverHelp.top, left: hoverHelp.left }}
      role="tooltip"
    >
      {hoverHelp.text}
    </div>
  );
}

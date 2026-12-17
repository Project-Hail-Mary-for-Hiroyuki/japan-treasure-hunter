'use client';
import type { ReactNode, InputHTMLAttributes } from 'react';
import { Children, cloneElement, isValidElement, useId } from 'react';
import {
  ArrowUpRight,
  Camera,
  PenTool,
  Watch,
  Search,
  Check,
  ChevronRight,
  Compass,
} from 'lucide-react';
import { isSafeHttpUrl } from '@/lib/safe';
export const yen = (v: number | null) =>
  v === null
    ? '—'
    : new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' }).format(v);
export const usd = (v: number | null) =>
  v === null
    ? '—'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);
export const date = (v: string) =>
  new Date(v).toLocaleString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
export function Field({
  label,
  hint,
  children,
  wide = false,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const id = useId();
  return (
    <div className={`field ${wide ? 'wide' : ''}`}>
      <label htmlFor={id}>
        <span>{label}</span>
      </label>
      {Children.map(children, (child) =>
        isValidElement(child) &&
        typeof child.type === 'string' &&
        ['input', 'select', 'textarea'].includes(child.type)
          ? cloneElement(child as React.ReactElement<Record<string, unknown>>, {
              id,
              'aria-describedby': hint ? id + '-hint' : undefined,
            })
          : child
      )}
      {hint && <small id={id + '-hint'}>{hint}</small>}
    </div>
  );
}
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />;
}
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function External({ href, children }: { href: string; children: ReactNode }) {
  return href && isSafeHttpUrl(href) ? (
    <a className="external" href={href} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight size={13} />
    </a>
  ) : (
    <span className="muted">出典URLなし</span>
  );
}
export function ProductIcon({ category, large = false }: { category: string; large?: boolean }) {
  const Icon = category === '腕時計' ? Watch : category === '筆記具' ? PenTool : Camera;
  return (
    <div className={`product-icon ${large ? 'large' : ''}`}>
      <Icon strokeWidth={1.3} />
    </div>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-symbol">
        <Search size={24} strokeWidth={1.5} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function SectionHead({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function Panel({
  title,
  children,
  action,
  className = '',
}: {
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {title && (
        <div className="panel-head">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Steps() {
  return (
    <div className="steps">
      {['商品を記録', '同じ商品か確認', '実売を比較', '利益を試算'].map((s, i) => (
        <div key={s}>
          <span>{i + 1}</span>
          {s}
          {i < 3 && <ChevronRight size={13} />}
        </div>
      ))}
    </div>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <Compass size={25} strokeWidth={1.5} />
      </div>
      <div>
        JAPAN TREASURE
        <span>
          HUNTER <b>·</b> RESEARCH DESK
        </span>
      </div>
    </div>
  );
}
export function CheckLine({ children, ok }: { children: ReactNode; ok: boolean }) {
  return (
    <div className={`check-line ${ok ? 'ok' : ''}`}>
      <span>{ok ? <Check size={12} /> : <span>·</span>}</span>
      {children}
    </div>
  );
}

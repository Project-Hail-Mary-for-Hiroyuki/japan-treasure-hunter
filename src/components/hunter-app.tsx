'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  Search,
  ListFilter,
  ArrowLeftRight,
  Bookmark,
  SlidersHorizontal,
  Database,
  Settings2,
  Plus,
  ChevronRight,
  ArrowUpRight,
  ArrowRight,
  Check,
  Menu,
  X,
  Compass,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { emptyProduct, type Dataset, type Product, type ProductInput, statuses } from '@/lib/model';
import { marketStats, nextResearchStep } from '@/lib/domain';
import { Brand, SectionHead, Panel, ProductIcon, Badge, Empty, yen, usd } from './ui';
import { ResearchDesk } from './research-desk';
import { DemandDesk } from './demand-desk';
import { DiscoveryDesk } from './discovery-desk';
import { MarketLibrary } from './market-library';
import { ProductForm } from './product-form';
import { ProductDetail } from './product-detail';
import { WatchlistInbox } from './watchlist-inbox';
import { SellerWatch } from './seller-watch';
import { EbayConnections } from './ebay-panel';
import { SettingsView, BackupView } from './settings-view';
import { SourceIntelligence, TreasureList } from './intelligence-views';
const nav = [
  {
    key: 'demand',
    label: '探す',
    icon: Compass,
    help: '海外需要を確認し、国内検索・候補の取り込み・価格差の確認へ進みます。',
  },
  {
    key: 'seller-watch',
    label: 'セラー分析',
    icon: Search,
    help: 'セラーの現在出品と、証拠を確認した販売実績を分けて分析します。',
  },
  {
    key: 'candidates',
    label: '候補一覧',
    icon: ListFilter,
    help: 'eBay受信箱から商品調査へ進み、監視・仕入れ・販売の状態を管理します。',
  },
  {
    key: 'markets',
    label: '海外相場',
    icon: ArrowLeftRight,
    help: '型番別のSold資料と、再仕入れしたい型番をまとめて確認します。',
  },
];
const workspaceTabs = {
  demand: [
    ['demand', '海外需要を探す'],
    ['discover', '国内の価格差候補'],
    ['research', '検索結果を取り込む'],
  ],
  candidates: [
    ['candidates', 'すべての商品'],
    ['ebay-watchlist', 'eBay受信箱'],
    ['watch', 'WATCH・監視中'],
    ['inventory', '仕入れ・販売'],
    ['compare', '価格を比較'],
  ],
  markets: [
    ['markets', '型番別相場'],
    ['treasures', '再仕入れしたい型番'],
  ],
} as const;
function workspaceGroup(view: string) {
  if (['demand', 'discover', 'research', 'research-detail', 'dashboard'].includes(view))
    return 'demand';
  if (
    [
      'candidates',
      'ebay-watchlist',
      'watch',
      'inventory',
      'compare',
      'product',
      'new',
      'sources',
    ].includes(view)
  )
    return 'candidates';
  if (['markets', 'treasures'].includes(view)) return 'markets';
  return view;
}
const settingsNav = [
  {
    key: 'settings',
    label: '利益計算設定',
    icon: SlidersHorizontal,
    help: '為替・eBay手数料・送料・安全余裕など、利益計算の前提を設定します。',
  },
  {
    key: 'connections',
    label: '接続設定',
    icon: Settings2,
    help: 'eBay APIの接続と、現在利用できるデータ取得方法を確認します。',
  },
  {
    key: 'backup',
    label: 'データとバックアップ',
    icon: Database,
    help: 'JTHのデータを書き出したり、バックアップから復旧したりします。',
  },
];
export function HunterApp() {
  const [data, setData] = useState<Dataset | null>(null),
    [view, setView] = useState('demand'),
    [selected, setSelected] = useState(''),
    [editing, setEditing] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [mobile, setMobile] = useState(false),
    [newCategory, setNewCategory] = useState<ProductInput['category']>('腕時計'),
    [hoverHelp, setHoverHelp] = useState<{
      text: string;
      top: number;
      left: number;
      side: 'left' | 'right';
    } | null>(null);
  const request = useCallback(async (path: string, input?: unknown): Promise<unknown> => {
    const r = await fetch(
      '/api' + path,
      input === undefined
        ? { cache: 'no-store' }
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-JTH-Request': '1' },
            body: JSON.stringify(input),
          }
    );
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || '通信できませんでした');
    return j;
  }, []);
  const refresh = useCallback(async () => {
    setData((await request('/data')) as Dataset);
  }, [request]);
  useEffect(() => {
    void refresh().catch((e) => setError(e.message));
    const sync = () => {
      const [v, id] = window.location.hash.slice(1).split('/');
      if (v) {
        setView(v);
        setSelected(id ?? '');
        setEditing(false);
      }
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [refresh]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 5000);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (error) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [error]);
  function go(key: string, id = '') {
    setView(key);
    setSelected(id);
    setEditing(false);
    setMobile(false);
    setError('');
    window.location.hash = key + (id ? '/' + id : '');
    window.scrollTo(0, 0);
  }
  async function mutate(path: string, input: unknown, message = '保存しました') {
    setBusy(true);
    setError('');
    try {
      await request(path, input);
      await refresh();
      setMessage(message);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存に失敗しました');
      return false;
    } finally {
      setBusy(false);
    }
  }
  const group = workspaceGroup(view);
  const tabs = workspaceTabs[group as keyof typeof workspaceTabs];
  const p = data?.products.find((p) => p.id === selected);
  const start = (category?: ProductInput['category']) => {
    setNewCategory(category ?? '腕時計');
    go('new');
  };
  const helpTarget = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return null;
    const explicit = target.closest('[data-help]') as HTMLElement | null;
    if (explicit) return explicit;
    const interactive = target.closest('button,select,summary,a') as HTMLElement | null;
    return interactive?.closest('.main-wrap') ? interactive : null;
  };
  const inferHelp = (el: HTMLElement) => {
    if (el.dataset.help) return el.dataset.help;
    const label = (el.getAttribute('aria-label') || el.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (el.tagName === 'SELECT') {
      const field = el.closest('.field'),
        fieldLabel = field?.querySelector('label span')?.textContent?.trim();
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
    if (/削除/.test(label))
      return `「${label}」を実行します。削除対象を確認してから進めてください。`;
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
  };
  const showHelp = (el: HTMLElement) => {
    const text = inferHelp(el);
    if (!text) return;
    const rect = el.getBoundingClientRect(),
      showLeft = rect.left > window.innerWidth * 0.62,
      width = 245,
      gap = 10;
    setHoverHelp({
      text,
      top: rect.top + rect.height / 2,
      left: showLeft
        ? Math.max(8, rect.left - width - gap)
        : Math.min(window.innerWidth - width - 8, rect.right + gap),
      side: showLeft ? 'left' : 'right',
    });
  };
  const onHelpOver = (target: EventTarget | null) => {
    const el = helpTarget(target);
    if (el) showHelp(el);
  };
  const onHelpOut = (target: EventTarget | null, related: EventTarget | null) => {
    const from = helpTarget(target),
      to = helpTarget(related);
    if (from && from !== to) setHoverHelp(null);
  };
  function productValue(p: Product): ProductInput {
    return {
      ...Object.fromEntries(Object.keys(emptyProduct).map((k) => [k, p[k as keyof ProductInput]])),
      catalogId: p.catalogId,
      cameraState: p.cameraState,
    } as ProductInput;
  }
  return (
    <div
      className="app-shell"
      onMouseOverCapture={(e) => onHelpOver(e.target)}
      onMouseOutCapture={(e) => onHelpOut(e.target, e.relatedTarget)}
      onFocusCapture={(e) => onHelpOver(e.target)}
      onBlurCapture={(e) => onHelpOut(e.target, e.relatedTarget)}
    >
      <aside className={`sidebar ${mobile ? 'open' : ''}`} onScroll={() => setHoverHelp(null)}>
        <Brand />
        <button className="sidebar-new" onClick={() => start()}>
          <Plus size={17} />
          新しい発見を記録
        </button>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(({ key, label, icon: Icon, help }) => (
            <button
              key={key}
              className={group === key ? 'active' : ''}
              data-help={help}
              onClick={() => go(key)}
            >
              <Icon size={17} strokeWidth={1.7} />
              {label}
              {key === 'watch' && !!data?.products.filter((p) => p.status === '監視中').length && (
                <span className="nav-count">
                  {data.products.filter((p) => p.status === '監視中').length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="nav-label">PREFERENCES</div>
        <nav>
          {settingsNav.map(({ key, label, icon: Icon, help }) => (
            <button
              key={key}
              className={view === key ? 'active' : ''}
              data-help={help}
              onClick={() => go(key)}
            >
              <Icon size={17} strokeWidth={1.7} />
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-pill">
            <span />
            ローカルで保存中
          </div>
          <p>
            あなたの発見は、
            <br />
            あなたのMacに。
          </p>
          <span className="version">JTH / RESEARCH EDITION 0.14</span>
        </div>
      </aside>
      {hoverHelp && (
        <div
          className={`app-floating-help ${hoverHelp.side === 'left' ? 'help-left' : 'help-right'}`}
          style={{ top: hoverHelp.top, left: hoverHelp.left }}
          role="tooltip"
        >
          {hoverHelp.text}
        </div>
      )}
      <div className="main-wrap">
        <header className="topbar">
          <div>
            <button
              className="mobile-toggle"
              aria-label="メニュー"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={20} />
            </button>
            <span className="breadcrumb">ワークスペース</span>
            <ChevronRight size={12} />
            <span>
              {[...nav, ...settingsNav].find(
                (x) => x.key === (view === 'research-detail' ? 'research' : view)
              )?.label ??
                nav.find((x) => x.key === group)?.label ??
                '商品の調査'}
            </span>
          </div>
          <div className="topbar-right">
            <span className="local-label">
              <span /> LOCAL FIRST
            </span>
            <span className="top-date">
              {new Date().toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' })}
            </span>
            <div className="avatar">J</div>
          </div>
        </header>
        <main>
          {error && (
            <div role="alert" className="notice error">
              <span>{error}</span>
              <button aria-label="エラーを閉じる" onClick={() => setError('')}>
                <X size={16} />
              </button>
            </div>
          )}
          {message && (
            <div role="status" className="toast">
              <Check size={16} />
              {message}
            </div>
          )}
          {!data ? (
            <div className="loading">
              <Compass size={36} />
              <h2>リサーチデスクを開いています</h2>
              {error && (
                <button
                  className="button secondary"
                  onClick={() => void refresh().catch((e) => setError(e.message))}
                >
                  <RefreshCw size={16} />
                  再読み込み
                </button>
              )}
            </div>
          ) : (
            <>
              {tabs && (
                <nav className="workspace-tabs tabs" aria-label="作業の切り替え">
                  {tabs.map(([key, label]) => (
                    <button
                      key={key}
                      aria-current={
                        view === key || (key === 'research' && view === 'research-detail')
                          ? 'page'
                          : undefined
                      }
                      className={
                        view === key || (key === 'research' && view === 'research-detail')
                          ? 'active'
                          : ''
                      }
                      onClick={() => go(key)}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
              )}
              {group === 'demand' && view !== 'dashboard' && (
                <section className="workspace-progress" aria-label="調査の進み具合">
                  <span>
                    調査中{' '}
                    {
                      data.products.filter(
                        (p) => !['見送り', '販売済み', '返品・キャンセル'].includes(p.status)
                      ).length
                    }
                    件
                  </span>
                  <span>
                    同定の確認待ち {data.products.filter((p) => p.identity !== '確認済み').length}件
                  </span>
                  <span>監視中 {data.products.filter((p) => p.status === '監視中').length}件</span>
                  <button className="text-button" onClick={() => go('candidates')}>
                    続きの調査へ
                  </button>
                </section>
              )}
              {view === 'ebay-watchlist' && (
                <WatchlistInbox
                  data={data}
                  request={request}
                  refresh={refresh}
                  go={go}
                  focusId={selected}
                />
              )}
              {view === 'seller-watch' && (
                <SellerWatch data={data} request={request} refresh={refresh} go={go} />
              )}
              {view === 'demand' && (
                <DemandDesk data={data} request={request} refresh={refresh} go={go} />
              )}
              {view === 'dashboard' && <Dashboard data={data} go={go} start={start} />}
              {['research', 'research-detail'].includes(view) && (
                <ResearchDesk
                  openDetail={view === 'research-detail'}
                  key={view + selected}
                  focusId={selected}
                  data={data}
                  request={request}
                  refresh={refresh}
                  go={go}
                />
              )}
              {view === 'discover' && (
                <DiscoveryDesk data={data} go={go} request={request} refresh={refresh} />
              )}
              {view === 'markets' && (
                <MarketLibrary
                  key={selected || 'list'}
                  data={data}
                  selectedId={selected}
                  request={request}
                  refresh={refresh}
                  go={go}
                />
              )}
              {view === 'treasures' && (
                <TreasureList data={data} request={request} refresh={refresh} go={go} />
              )}
              {view === 'sources' && (
                <SourceIntelligence data={data} request={request} refresh={refresh} go={go} />
              )}
              {view === 'new' && (
                <>
                  <div className="research-shortcut">
                    <div>
                      <strong>何件も調べるなら、まとめて取り込み</strong>
                      <p>検索結果を貼り付け、一覧で有望な商品だけ絞れます。</p>
                    </div>
                    <button className="button primary" onClick={() => go('research')}>
                      まとめて調査へ
                      <ArrowRight size={16} />
                    </button>
                  </div>
                  <ProductForm
                    key={'new-' + newCategory}
                    category={newCategory}
                    busy={busy}
                    onCancel={() => go('dashboard')}
                    onSave={async (value, importId) => {
                      setBusy(true);
                      setError('');
                      try {
                        const p = (await request(
                          importId ? `/screenshot/${importId}/register` : '/products',
                          importId ? { product: value, reviewed: true } : value
                        )) as Product;
                        await refresh();
                        setMessage('商品を登録しました');
                        go('product', p.id);
                        return true;
                      } catch (e) {
                        setError(e instanceof Error ? e.message : '登録に失敗しました');
                        return false;
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </>
              )}
              {['candidates', 'compare', 'watch', 'inventory'].includes(view) && (
                <CandidateList data={data} view={view} go={go} />
              )}
              {view === 'product' &&
                (p ? (
                  editing ? (
                    <ProductForm
                      key={p.id + 'edit'}
                      initial={productValue(p)}
                      images={data.sources
                        .filter((x) => x.productId === p.id && x.fileHash)
                        .map((x) => ({
                          url: '/api/images/' + x.fileHash,
                          description: '登録済みの商品画像',
                        }))}
                      busy={busy}
                      onCancel={() => setEditing(false)}
                      onSave={async (value) => {
                        const ok = await mutate(`/products/${p.id}/edit`, {
                          product: value,
                          revision: p.revision,
                        });
                        if (ok) setEditing(false);
                        return ok;
                      }}
                    />
                  ) : (
                    <ProductDetail
                      key={p.id}
                      product={p}
                      data={data}
                      onBack={() => go('candidates')}
                      onEdit={() => setEditing(true)}
                      mutate={mutate}
                      busy={busy}
                      request={request}
                      refresh={refresh}
                    />
                  )
                ) : (
                  <Empty
                    title="商品が見つかりません"
                    description="一覧から選び直してください。"
                    action={
                      <button className="button primary" onClick={() => go('candidates')}>
                        候補一覧へ
                      </button>
                    }
                  />
                ))}
              {view === 'settings' && (
                <SettingsView
                  settings={data.settings}
                  onSave={(v) => mutate('/settings', v, '利益計算の設定を保存しました')}
                  busy={busy}
                />
              )}
              {view === 'connections' && <EbayConnections request={request} />}
              {view === 'backup' && <BackupView request={request} refresh={refresh} />}
            </>
          )}
        </main>
        <footer className="app-footer">
          <span>JAPAN TREASURE HUNTER</span>
          <span>証拠を集めて、確かな一歩を。</span>
        </footer>
      </div>
    </div>
  );
}

function MapArtwork() {
  return (
    <div className="map-art" aria-hidden="true">
      <svg viewBox="0 0 380 255" fill="none">
        <defs>
          <pattern id="map-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M24 0H0V24" stroke="#bec4b5" strokeWidth=".45" />
          </pattern>
        </defs>
        <rect x="20" y="12" width="345" height="228" fill="url(#map-grid)" />
        <ellipse cx="196" cy="126" rx="143" ry="91" stroke="#b9c1af" />
        <ellipse cx="196" cy="126" rx="96" ry="91" stroke="#b9c1af" />
        <ellipse cx="196" cy="126" rx="46" ry="91" stroke="#b9c1af" />
        <path d="M55 126H338M68 88H324M70 166H322" stroke="#b9c1af" />
        <path
          d="M128 173C167 37 248 53 288 98"
          stroke="#bd653e"
          strokeWidth="1.5"
          strokeDasharray="4 5"
        />
        <circle cx="128" cy="173" r="8" fill="#d6dbcc" />
        <circle cx="128" cy="173" r="3.5" fill="#69765e" />
        <circle cx="288" cy="98" r="8" fill="#e9c6ae" />
        <circle cx="288" cy="98" r="3.5" fill="#ba5a31" />
        <rect x="80" y="190" width="97" height="28" rx="4" fill="#fffdf5" stroke="#d9ddce" />
        <text x="100" y="208" fill="#505d4a" fontSize="10" letterSpacing="2">
          JAPAN
        </text>
        <rect x="237" y="53" width="96" height="28" rx="4" fill="#fffdf5" stroke="#d9ddce" />
        <text x="254" y="71" fill="#505d4a" fontSize="10" letterSpacing="2">
          WORLD
        </text>
        <path d="M180 118l31-10-8 32-7-15-16-7z" fill="#cc6a42" stroke="#fbf4e3" strokeWidth="4" />
        <circle cx="340" cy="217" r="17" fill="#fcfaf1" stroke="#bbc2b1" />
        <path d="M340 205v24m-12-12h24m-16 4 4-12 4 12-4-4z" stroke="#6e7961" strokeWidth="1" />
      </svg>
      <div className="map-coordinate">
        35°40′ N &nbsp; 139°45′ E <span>→ EVERYWHERE</span>
      </div>
    </div>
  );
}
function Dashboard({
  data,
  go,
  start,
}: {
  data: Dataset;
  go: (v: string, id?: string) => void;
  start: (c?: ProductInput['category']) => void;
}) {
  const ps = data.products,
    unverified = ps.filter((p) => p.identity !== '確認済み').length;
  const metrics = [
    {
      label: '調査中の候補',
      value: ps.filter((p) => !['見送り', '販売済み', '返品・キャンセル'].includes(p.status))
        .length,
      unit: '件',
      hint: 'ひとつずつ、丁寧に。',
      icon: Search,
    },
    {
      label: '同定の確認待ち',
      value: unverified,
      unit: '件',
      hint: '型番と仕様をチェック',
      icon: ShieldCheck,
    },
    {
      label: '監視している商品',
      value: ps.filter((p) => p.status === '監視中').length,
      unit: '件',
      hint: '次の機会を待つ',
      icon: Bookmark,
    },
    {
      label: '今月の目標利益',
      value: yen(Number(data.settings.monthlyTarget)),
      unit: '',
      hint: '少数の仕入れからスタート',
      icon: Compass,
    },
  ];
  return (
    <>
      <SectionHead
        eyebrow="YOUR RESEARCH DESK"
        title="小さな発見を、確かな選択に。"
        description="日本で見つけた価値を、世界の実売データと比べてみましょう。"
        action={
          <button className="button primary" onClick={() => start()}>
            <Plus size={16} />
            新規商品調査
          </button>
        }
      />
      <section className="hero">
        <div className="hero-content">
          <Badge tone="olive">
            <span className="tiny-dot" /> DISCOVER WITH EVIDENCE
          </Badge>
          <h2>
            「見つけた」の先を、
            <br />
            根拠と数字で。
          </h2>
          <p>
            型番を確かめる。実売を調べる。費用を引く。
            <br />
            ひとつずつの確認が、納得できる仕入れにつながります。
          </p>
          <button className="hero-link" onClick={() => start()}>
            最初のリサーチをはじめる
            <ArrowRight size={17} />
          </button>
        </div>
        <MapArtwork />
      </section>
      <div className="metrics dashboard-metrics">
        {metrics.map(({ label, value, unit, hint, icon: Icon }) => (
          <div className="metric" key={label}>
            <div className="metric-label">
              <span>{label}</span>
              <Icon size={16} />
            </div>
            <strong>
              {value}
              <span>{unit}</span>
            </strong>
            <small>{hint}</small>
          </div>
        ))}
      </div>
      <div className="dashboard-columns">
        <div className="stack">
          <Panel
            title="リサーチノート"
            action={
              <button className="text-button" onClick={() => go('candidates')}>
                すべて見る
                <ArrowUpRight size={14} />
              </button>
            }
          >
            {ps.length ? (
              <ProductTable
                products={[...ps]
                  .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                  .slice(0, 5)}
                data={data}
                go={go}
              />
            ) : (
              <Empty
                title="まだ見つかっていない、お宝へ。"
                description="気になる商品の名前やURLを登録するところから。実売事例や確認事項は、あとから追加できます。"
                action={
                  <button className="button secondary" onClick={() => start()}>
                    <Plus size={15} />
                    1件目の商品を登録
                  </button>
                }
              />
            )}
          </Panel>
          <div className="category-section">
            <div className="section-mini">
              <h2>探すカテゴリー</h2>
              <span className="eyebrow">START SMALL</span>
            </div>
            <div className="category-cards">
              {[
                ['腕時計', 'SEIKO · CITIZEN', '型番と文字盤を、丁寧に。'],
                ['筆記具', 'PILOT · SAILOR · Uni', '刻印に眠る、小さな価値。'],
                ['カメラ・レンズ', 'Canon · Nikon · Olympus', '仕様と状態の違いを見る。'],
              ].map(([cat, brands, desc]) => (
                <button
                  key={cat}
                  className="category-card"
                  onClick={() => start(cat as ProductInput['category'])}
                >
                  <div>
                    <ProductIcon category={cat} />
                    <ArrowUpRight size={16} />
                  </div>
                  <h3>{cat}</h3>
                  <small>{brands}</small>
                  <p>{desc}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
        <aside className="stack">
          <Panel title="調査の進め方" className="guide-panel">
            <ol>
              {[
                ['同じ商品かを確かめる', '型番・仕様・状態を照合します。'],
                ['「売れた価格」を集める', '希望価格と成約価格を分けます。'],
                ['費用を入れて試算する', '送料と手数料も忘れずに。'],
                ['根拠と一緒に判断を残す', '迷う商品は監視リストへ。'],
              ].map(([title, desc], i) => (
                <li key={title}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3>{title}</h3>
                    <p>{desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
          <div className="field-note">
            <span className="eyebrow">A NOTE FOR HUNTERS</span>
            <h3>
              実売が見つからない。
              <br />
              それも、大切な情報です。
            </h3>
            <p>
              売れていないのか、市場にほとんど出ないのか。データがなければ「不明」のまま残しましょう。
            </p>
            <span className="note-sign">
              焦らず、ひとつずつ。 <Compass size={19} />
            </span>
          </div>
        </aside>
      </div>
    </>
  );
}
function ProductTable({
  products,
  data,
  go,
  showNextAction = false,
}: {
  products: Product[];
  data: Dataset;
  go: (v: string, id?: string) => void;
  showNextAction?: boolean;
}) {
  return (
    <div className="table-scroll">
      <table className="product-table">
        <thead>
          <tr>
            <th>商品</th>
            <th>国内価格</th>
            <th>実売中央値</th>
            <th>確認・状態</th>
            {showNextAction && <th>次にやること</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {products.map((p) => {
            const m = marketStats(p, data.comparables),
              step = showNextAction ? nextResearchStep(p, data.comparables) : null;
            return (
              <tr key={p.id}>
                <td>
                  <button className="product-cell" onClick={() => go('product', p.id)}>
                    <ProductIcon category={p.category} />
                    <div>
                      <strong>{p.name}</strong>
                      <small>
                        {p.brand || 'メーカー未確認'} · {p.model || '型番未確認'}
                      </small>
                    </div>
                  </button>
                </td>
                <td className="numeric">{p.price === null ? '未確認' : yen(Number(p.price))}</td>
                <td className="numeric">
                  {usd(m.median)}
                  <small>{m.count}件 / 90日</small>
                </td>
                <td>
                  <Badge tone={p.identity === '確認済み' ? 'green' : 'amber'}>{p.identity}</Badge>
                  <small>{p.status}</small>
                </td>
                {step && (
                  <td>
                    <button className="text-button" onClick={() => go('product', p.id)}>
                      {step.label}
                    </button>
                    <small>{step.hint}</small>
                  </td>
                )}
                <td>
                  <button
                    className="icon-button"
                    aria-label={p.name + 'を開く'}
                    onClick={() => go('product', p.id)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
function CandidateList({
  data,
  view,
  go,
}: {
  data: Dataset;
  view: string;
  go: (v: string, id?: string) => void;
}) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('すべて'),
    [status, setStatus] = useState('すべて'),
    [sort, setSort] = useState('更新が新しい順');
  const title =
    view === 'watch'
      ? '待つ時間も、調査のうち。'
      : view === 'compare'
        ? '国内と海外、同じ条件で。'
        : view === 'inventory'
          ? '仕入れから、販売まで。'
          : '発見を、ひとつずつ育てる。';
  const desc =
    view === 'watch'
      ? '監視中にした商品をまとめて見直します。自動巡回や価格通知はまだ行いません。'
      : view === 'inventory'
        ? '購入・出品・販売の状態を記録します。売上や会計上の実利益の集計は次段階で追加します。'
        : '名前・型番・状態で絞り込み、根拠を確かめて次の一歩へ。';
  let products = data.products.filter(
    (p) =>
      (view !== 'watch' || p.status === '監視中') &&
      (view !== 'inventory' ||
        ['仕入れ済み', 'eBay出品準備中', '出品中', '販売済み', '返品・キャンセル'].includes(
          p.status
        )) &&
      (category === 'すべて' || p.category === category) &&
      (status === 'すべて' || p.status === status) &&
      [p.name, p.model, p.brand].join(' ').toLowerCase().includes(query.toLowerCase())
  );
  products = [...products].sort((a, b) =>
    sort === '価格が低い順'
      ? (a.price === null ? Infinity : Number(a.price)) -
        (b.price === null ? Infinity : Number(b.price))
      : b.updatedAt.localeCompare(a.updatedAt)
  );
  return (
    <>
      <SectionHead
        eyebrow={
          view === 'watch'
            ? 'WATCHLIST'
            : view === 'compare'
              ? 'MARKET COMPARISON'
              : view === 'inventory'
                ? 'INVENTORY JOURNAL'
                : 'DISCOVERIES'
        }
        title={title}
        description={desc}
        action={
          <button className="button primary" onClick={() => go('new')}>
            <Plus size={16} />
            商品を追加
          </button>
        }
      />
      <div className="filterbar">
        <div className="search-input">
          <Search size={16} />
          <input
            aria-label="候補を検索"
            placeholder="商品名・型番を検索"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label="カテゴリーで絞り込み"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          {['すべて', '腕時計', '筆記具', 'カメラ・レンズ'].map((x) => (
            <option key={x} value={x}>
              {x === 'すべて' ? 'すべてのカテゴリー' : x}
            </option>
          ))}
        </select>
        <select
          aria-label="状態で絞り込み"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {['すべて', ...statuses].map((x) => (
            <option key={x} value={x}>
              {x === 'すべて' ? 'すべての状態' : x}
            </option>
          ))}
        </select>
        <select aria-label="並べ替え" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option>更新が新しい順</option>
          <option>価格が低い順</option>
        </select>
      </div>
      <Panel
        title={`${products.length}件の${view === 'watch' ? '監視商品' : '商品'}`}
        action={<Badge>Mac内に保存</Badge>}
      >
        {products.length ? (
          <ProductTable
            products={products}
            data={data}
            go={go}
            showNextAction={view === 'candidates'}
          />
        ) : (
          <Empty
            title={view === 'watch' ? '監視中の商品はありません' : '該当する商品はありません'}
            description={
              view === 'watch'
                ? '商品詳細から状態を「監視中」にすると、ここに表示されます。'
                : '条件を変えるか、新しい商品を登録してください。'
            }
            action={
              <button
                className="button secondary"
                onClick={() => go(view === 'watch' ? 'candidates' : 'new')}
              >
                {view === 'watch' ? '候補一覧を開く' : '商品を登録'}
              </button>
            }
          />
        )}
      </Panel>
      {view === 'compare' && (
        <p className="comparison-footnote">
          <ShieldCheck size={16} />
          表示する中央値は直近90日・USD・確認済み同一商品の商品価格です。送料は別に比較します。詳細画面で採用・除外の理由を確認できます。
        </p>
      )}
    </>
  );
}

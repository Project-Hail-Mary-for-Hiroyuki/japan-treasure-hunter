# JTH 0.14 操作ガイド

## 何も登録していない場合

1. 「探す」で海外需要の根拠を集めます。自然言語Web検索は候補探しの補助で、販売件数を確定する機能ではありません。
2. セラーを起点にするなら「セラー分析」にIDを登録します。「最新情報を取得」は現在の出品を取得します。
3. セラーカードの「販売実績を分析」を選び、「販売資料を追加」を押します。
4. Sold資料を貼り付けて「資料を読み取る」→「この資料を確認する」。抽出結果を修正します。チェック欄は人間が確認後に選びます。
5. 成約価格や販売数量が不明なら空欄で保存します。販売日不明の資料は元資料の行IDを記録し、未確認資料として保持します。
6. 型番別一覧のメルカリ検索から同じ商品を探し、国内候補を取り込みます。
7. 「候補一覧」のeBay受信箱から調査開始、または「商品を追加」で登録します。国内価格・送料は後から補足できます。
8. 商品詳細で型番・状態を確認し、同条件のSold資料を追加します。販売実績分析の資料だけで商品が自動的に確認済みになることはありません。
9. 費用と為替を設定し、商品別送料がある場合は確認します。実売中央値と保守的価格で試算します。
10. BUY/WATCH/SKIPと理由を確認し、人間が状態を変更します。購入・出品は自動実行しません。

## 4つのメニュー

|メニュー|できること|
|---|---|
|探す|海外需要、国内の価格差候補、検索結果の取り込み|
|セラー分析|現在出品の変化、確認した成約資料、価格帯、販売ペース、主力型番|
|候補一覧|調査中の商品、eBay受信箱、WATCH、仕入れ・販売、価格比較|
|海外相場|型番別のSold資料、再仕入れしたい型番|

利益計算設定・接続設定・データとバックアップは設定グループにあります。古いURLも引き続き使用できます。

## 販売資料の読み方

- 掲載消失は成約ではありません。出品価格は成約価格ではありません。
- 「確認済み成約資料」は収集した行数です。販売数量とは別です。
- 30日換算は対象期間の確認済み資料数÷日数×30です。収集漏れを含むため、市場全体やセラー全体の販売ペースではありません。
- 価格は商品1点の実際の成約単価です。送料・購入者税を含めません。中央値と平均は行ごとの単価で、数量による重み付けはしません。
- 数量が分かる資料の売上は単価×数量です。数量不明を1点と仮定しません。通貨は分けます。
- 主力型番は成約・セラー・商品同定の確認済み部分だけです。状態やセット内容の違いを別に扱います。
- 「確認・修正」で価格訂正や集計除外ができます。除外理由と修正前の証拠は残ります。
- 同じ資料の二重保存は拒否します。同一商品が同日に複数売れた場合は、確認できる元資料の行・取引IDで区別してください。

## 判断と仕入上限

BUYでも購入を自動実行しません。型番の未確認、費用未確認、古い為替、未確認送料、十分でないSold資料ではBUYを出しません。目標利益は入力価格と保守的価格の両方で確認します。

仕入上限は目標利益を残す商品本体の価格です。損益分岐とは違います。旧Treasureは「相場を再集計」で新しい基準の上限に更新してください。過去の保存試算は変更しません。

## 保全・復旧

改修前のソースとSQLite・画像のコピーを別フォルダに保全しています。通常は「データとバックアップ」でJSONを保存します。接続キーはキーチェーンにあり、JSONには含みません。

DB形式10は旧テーブルを残した追加変更です。旧JSONバックアップを検証・復旧できますが、0.14の販売資料を含むDBやJSONを0.13へ直接渡すことはできません。戻す場合は改修前のアプリとDBコピーを使い、新しい販売資料は別に保存してください。

## 検証結果（2026-10-10）

- typecheck・本番ビルド・差分の空白チェック：成功。
- unit tests：28ファイル、371件成功。
- 関連E2Eを含む全ブラウザテスト：28件成功。外部APIはテスト用の応答を使用し、実市場の売買を実行していません。
- lint：エラーなし。既存の未使用変数など37件の警告が残っています。
- 実保存データ：20テーブルの全行を改修前SQLiteコピーと照合して一致。DB形式9から10へ移行、整合性検査成功、外部キー違反なし。
- デスクトップ幅1440pxとスマートフォン幅390pxで実画面を確認。

改修前コピー：`../jth-pre-redesign-2026-10-10T07-49-38-874Z/`。GitHubへの反映状況はGit履歴で確認できます。

## 今回変更・追加したファイル

以下は作業開始時の保全コピーとの差分です。それ以前からあった変更は含みません。

- `README.md`
- `docs/redesign-guide.md`
- `e2e/intelligence.spec.ts`
- `e2e/reference-sellers.spec.ts`
- `e2e/reorganized-workspace.spec.ts`
- `e2e/seller-sales.spec.ts`
- `e2e/seller-watch.spec.ts`
- `e2e/sold-import.spec.ts`
- `e2e/watchlist.spec.ts`
- `e2e/workflow.spec.ts`
- `package-lock.json`
- `package.json`
- `src/app/api/[...path]/route.ts`
- `src/app/globals.css`
- `src/components/hunter-app.tsx`
- `src/components/intelligence-views.tsx`
- `src/components/product-detail.tsx`
- `src/components/research-desk.tsx`
- `src/components/seller-sales-panel.tsx`
- `src/components/seller-watch.tsx`
- `src/lib/domain.ts`
- `src/lib/intelligence.ts`
- `src/lib/research.ts`
- `src/lib/seller-sales-schema.ts`
- `src/lib/seller-sales.ts`
- `src/lib/seller-watch-schema.ts`
- `src/server/db.ts`
- `src/server/intelligence.ts`
- `src/server/repository.ts`
- `src/server/seller-sales.ts`
- `src/server/seller-watch.ts`
- `tests/demand-migration.test.ts`
- `tests/domain.test.ts`
- `tests/intelligence.test.ts`
- `tests/purchase-decision.test.ts`
- `tests/research.test.ts`
- `tests/seller-research-migration.test.ts`
- `tests/seller-sales-v9-migration.test.ts`
- `tests/seller-sales.test.ts`

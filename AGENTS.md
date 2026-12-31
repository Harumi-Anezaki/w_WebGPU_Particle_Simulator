# AGENTS.md

AI エージェントと開発者のための共通規約です。コードや資料を変える前に、このファイルと `docs/` を必ず確認してください。

---

## 1. Project Core（地図と絶対制約）

### プロジェクト概要
- **名称**：WebGPU Particle Simulator
- **種別**：`standard`（ブラウザだけで動く粒子シミュレーションの Web アプリ）
- **技術スタック**：TypeScript（`strict`）+ Vite。描画と計算は WebGPU（WGSL）、使えない環境では WebGL2（GLSL ES 3.00）
- **依存パッケージ**：実行時はなし。開発用は `typescript` と `vite` だけ
- **外部通信**：なし（API キー・サーバー・CDN を使わない）

### ディレクトリ構成
```text
.
├── AGENTS.md                  # このファイル
├── README.md / README.ja.md / README.zh-CN.md  # 英・日・中の README（内容は同じ）
├── index.html                 # アプリの入口
├── verify.html                # 自動検証用のページ（本番ビルドには入らない）
├── package.json / tsconfig.json / vite.config.ts  # 依存パッケージ、型チェック、ビルドの設定
├── docs/
│   ├── SPEC.md                # 実装済みの機能・設定・GPU データの仕様
│   ├── DECISIONS.md           # 設計判断、Non-Goals、バックログ
│   ├── VERIFY.md              # 変更後の確認手順
│   ├── demo/                  # README 用デモの録画シナリオ
│   └── images/                # README に載せるデモ GIF
├── scripts/
│   ├── verify.mjs             # npm run verify の本体（画面操作と、非対応環境の再現）
│   ├── verify-page.ts         # verify.html で動く、シェーダーと計算結果の検証
│   ├── verify-load.ts         # 粒子数の上限と、負荷の判定の検証
│   ├── checks.ts              # 検証結果の記録
│   └── chrome.mjs             # PC の Chrome / Edge を操作する道具
└── src/
    ├── main.ts                # 起動処理
    ├── core/                  # バックエンドに依存しない処理
    │   ├── constants.ts       # CPU とシェーダーで共有する定数の正本
    │   ├── params.ts          # シェーダーへ渡す uniform の並びの正本
    │   ├── shader-header.ts   # 上の2つから、WGSL と GLSL の宣言を作る
    │   ├── presets.ts         # プリセットの一覧
    │   ├── themes.ts          # 色テーマの一覧
    │   ├── settings.ts        # 設定値の正本（SettingsStore）と粒子数の上限
    │   ├── simulator.ts       # 毎フレームの進行と、負荷への対応
    │   ├── load-guard.ts      # FPS の集計と負荷の判定
    │   ├── world.ts           # 時間・視点・銀河の核を進め、uniform の値を組み立てる
    │   ├── galaxy-orbit.ts    # 銀河の核2つの軌道
    │   ├── camera.ts          # 視点の計算
    │   └── pointer.ts         # ドラッグ操作を引力・斥力に変換
    ├── backends/
    │   ├── types.ts           # 両バックエンド共通の形（SimulationBackend）と診断の記録
    │   ├── select.ts          # WebGPU → WebGL2 の順に試して選ぶ
    │   ├── webgpu/            # create.ts（起動と診断）、renderer.ts（毎フレームの処理）、
    │   │   └── shaders/       #   pipelines.ts、resources.ts、*.wgsl
    │   └── webgl2/            # create.ts、renderer.ts、programs.ts、resources.ts、
    │       └── shaders/       #   *.glsl（webgpu/shaders/ と同じ計算）
    └── ui/
        ├── hud.ts / hud.css               # 左上の常時表示と警告
        ├── panel.ts / panel.css           # 右上のコントロールパネル
        ├── diagnostics.ts / dialog.css    # 診断画面と停止の案内
        ├── dom.ts                         # HTML 要素の組み立て
        └── style.css                      # 色・余白の変数と画面の土台
```

### 詳しい資料
- **機能・設定・GPU データの仕様**：`docs/SPEC.md`
- **設計判断・実装しない機能（Non-Goals）・バックログ**：`docs/DECISIONS.md`
- **変更後の確認手順**：`docs/VERIFY.md`

### 絶対禁止事項
1. **秘密情報を書かない**：API キー・トークン・パスワードを、ソースコード・設定・資料に書かない。
2. **個人パスを書かない**：ユーザー名を含む絶対パスなど、特定の PC にしかないパスを書かない。
3. **`.agents/`・`.claude/` を作らない**：リポジトリは、そのまま公開できる構成を保つ。
4. **Non-Goals を無断で実装しない**：`docs/DECISIONS.md` で実装しないと決めた機能は、ユーザーの指示なしに加えない。
5. **粒子を CPU で計算しない**：位置と速度の更新は必ずシェーダーで行う。JavaScript で粒子ごとのループを書いてよいのは、検証（`scripts/verify-page.ts`）だけ。
6. **負荷対策を弱めない**：粒子数の上限、自動削減、未完了フレームの制限を、実測せずに緩めたり外したりしない。
7. **WGSL と GLSL の片方だけを変えない**：計算の変更は、必ず両方に同じ内容で入れる（`npm run verify` の「両者の一致」で確かめられる）。
8. **資料を同期する**：機能・画面・操作・設定を変えたら、完了前に `docs/SPEC.md` と3言語の README を更新する。

---

## 2. Coding & UI Conventions（実装規約）

### 命名規則
| 対象 | Do | Don't |
|---|---|---|
| ファイル名 | `kebab-case`（例：`load-guard.ts`） | `loadGuard.ts`、`LoadGuard.ts` |
| シェーダーのファイル名 | WGSL は `役割.wgsl`、GLSL は `役割.vert.glsl` / `役割.frag.glsl`、共有部品は `役割.glsl` | 段階（vert / frag）の分からない名前 |
| 型・クラス | `PascalCase`（例：`SettingsStore`） | 接頭辞 `I`・`T` |
| 関数・変数 | `camelCase`（例：`renderFrame`）。シェーダー内も同じ | `snake_case` |
| 定数 | `UPPER_SNAKE_CASE`（例：`MAX_PENDING_FRAMES`）。意味と単位をコメントに書く | 数値の直書き |
| クラスの内部 | `#` 付きの private（例：`#tick`） | `_` で始まる名前、`private` 修飾子 |
| CSS クラス | `kebab-case` で、部品名から始める（例：`hud-fps`、`panel-toggle`） | 部品名のない `title` や `text` |

### 状態管理の正本
| 状態 | 正本 | 決まり |
|---|---|---|
| 設定値 | `SettingsStore`（`src/core/settings.ts`） | UI も自動の負荷対策も、必ず `update()` で変える。上限と下限は中で適用される |
| 粒子の位置と速度 | GPU のバッファ | CPU 側に写しを持たない。`readParticles()` は検証専用 |
| 時間・視点・銀河の核 | `World`（`src/core/world.ts`） | 値を進めるのは `advance()` だけ |
| シェーダーと共有する定数 | `src/core/constants.ts` | シェーダーに同じ値を直書きしない |
| uniform の並び | `src/core/params.ts` の `PARAM_FIELDS` | 項目を足す時は、この表に1行足す。WGSL と GLSL の宣言は自動で作られる |

### プリセットや色テーマを足す時
- **プリセット**：`presets.ts` に1件足し、WGSL と GLSL の `spawn`・`integrate`・`draw` に同じ計算を足す。`scripts/verify.mjs` の画面の検証にも加える（計算の検証には自動で加わる）。
- **色テーマ**：`themes.ts` に1件足すだけでよい。

### UI のトーン
- **見た目**：粒子が主役。UI は暗い半透明の面に置き、飾りを増やさない。
- **色**：`src/ui/style.css` の変数（`--text`、`--surface`、`--warning` など）を使う。`--accent` と `--backdrop` は色テーマに連動するので、固定の色を書かない。
- **余白**：パネルの外側は 16px、項目の間は 12px、部品の中は 4px の倍数を基本にする。
- **文言**：短い日本語。専門用語だけで終わらせず、利用者が次にできることを添える（例：「粒子数を減らすと軽くなります」）。
- **操作の邪魔をしない**：左上の常時表示は `pointer-events: none` にし、上からでもドラッグできるようにする。

### コメント
- 日本語で、コードから読み取れない理由・単位・式の意味を書く。処理の言い換えは書かない。

### ファイル分割の目安
- 1ファイル **300行** を目安にする。超えそうな時は、役割で分ける（例：起動と診断は `create.ts`、毎フレームの処理は `renderer.ts`）。

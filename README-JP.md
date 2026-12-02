# RCS テストコンソール (Phase 1)

**Vonage Messages API** を使って、エージェント側の Web UI から RCS テキストおよびリッチメディアを送信し、カスタマーからの返信を **Webhook** で受け取るテストアプリケーションです。

Phase 1 はエージェント ↔ カスタマーの双方向テキスト／リッチメディアメッセージングが対象です。Phase 2 では Google Gemini などの LLM を組み込み、チャットボットへ発展させる予定です。

---

## 概要

- **目的**: 本番チャットボット開発の前に、実機テスト端末で RCS の送受信挙動をエンドツーエンドで確認する。
- **エージェント側**: ログイン、会話ビュー、メッセージ入力、顧客番号設定、Webhook ログを備えた React 製 Web コンソール。
- **カスタマー側**: RCS 対応の実機テスト端末（Sender ID とテスト端末は Vonage ダッシュボードで準備済みという前提）。
- **Webhook 公開**: ローカル開発時は Cloudflare Tunnel で公開 HTTPS URL を発行。

主な機能:

- ブラウザから RCS テキストを送信（最大 3072 文字）。
- ブラウザから RCS 画像（JPG/PNG）、動画（MP4/WebM/M4V）、PDF を添付送信。
- 受信した画像・動画・音声・ファイルを会話ビューにインライン表示。
- Vonage の Inbound Message Webhook で受信メッセージを受け取り。
- Message Status Webhook で配送ステータス（`submitted` → `delivered`、`rejected` など）を追跡。
- 顧客の宛先番号を UI から設定・変更（`.env` にハードコード不要）。
- 実機がない場合の受信シミュレーション（`ENABLE_INBOUND_SIMULATION=true`）。
- スモークテスト用の自動エコー返信（`AUTO_REPLY_ON_INBOUND=true`）。
- エージェントコンソールの Cookie ベース簡易ログイン（`DEMO_GATE_USER` / `DEMO_GATE_PASS`）。

---

## アーキテクチャ

```
┌──────────────────────┐     HTTPS (Webhook)          ┌──────────────────────┐
│ カスタマー RCS 端末   │ ───────────────────────────▶ │  Cloudflare Tunnel   │
└──────────────────────┘                              └──────────┬───────────┘
           ▲                                                     │
           │ RCS (Vonage Messages API)                           │ 転送
           │                                                     ▼
┌──────────┴───────────┐     送信 / 受信            ┌──────────────────────┐
│ Vonage Messages API  │ ◀────────────────────────▶ │ Express サーバー      │
└──────────────────────┘                            │ (Node.js, port 3000) │
                                                    │                      │
┌──────────────────────┐      JSON API / ポーリング  │  /api/*              │
│ エージェント Web UI   │ ◀────────────────────────▶ │  /webhooks/*         │
│ (React + Vite)       │                            │  /_/health           │
└──────────────────────┘                            └──────────────────────┘
```

### コンポーネント

| レイヤー | パス | 役割 |
| --- | --- | --- |
| バックエンド起点 | `server/index.js` | Express アプリ、`dist/` の静的配信、`/_/health`、VCR ポート対応 |
| 設定 | `server/config.js` | `.env` 読み込み、番号の正規化、秘密鍵パス解決、Webhook URL 生成 |
| Vonage クライアント | `server/vonageClient.js` | JWT 認証クライアント（Application ID + 秘密鍵） |
| 送信 | `server/send.js` | Messages API で RCS テキスト／メディアを送信し、送信メッセージを記録 |
| メディア | `server/media.js` | アップロード検証（MIME/拡張子）、`uploads/` への保存、公開 `/media/*` URL |
| Webhook | `server/routes/webhooks.js` | `POST /webhooks/inbound-message` と `POST /webhooks/message-status` を処理 |
| API | `server/routes/api.js` | 認証、設定、メッセージ、メディアのアップロード／送信、受信メディアプロキシ、顧客番号 |
| 認証 | `server/auth.js` | メモリ上の Cookie セッション（`rcs_session`、8 時間 TTL） |
| 署名検証 | `server/verifySignature.js` | 署名シークレット設定時の Webhook JWT 検証（任意） |
| ストア | `server/store.js` | メモリ上のメッセージ（最大 300 件）と生イベント（最大 100 件） |
| フロントエンド | `src/App.jsx`, `src/styles.css` | ログイン、チャット UI、メディア入力、顧客番号パネル、Webhook ログ |
| 開発プロキシ | `vite.config.js` | Vite (5173) から Express (3000) へ `/api`、`/webhooks`、`/media` をプロキシ |

### データフロー

**送信（Outbound）**

1. エージェントが React UI でメッセージを入力し **Send RCS** をクリック。
2. `POST /api/messages` → `sendRcsText()` → Vonage Messages API。
3. メッセージがステータス `submitted` でメモリストアに追加される。
4. Vonage が Status Webhook（`POST /webhooks/message-status`）を呼び、保存済みステータスが更新される。

**送信（メディア）**

1. エージェントが画像／動画／PDF を選択し **Send media** をクリック。
2. `POST /api/media` が `uploads/` に保存し、公開 `/media/<file>` URL を返す。
3. `POST /api/messages/media` → `sendRcsMedia()` → Vonage Messages API（`image` / `video` / `file`）。
4. Vonage が公開メディア URL を取得するため、HTTPS で到達可能である必要があります（`PUBLIC_BASE_URL` または VCR の URL）。

**受信（Inbound）**

1. カスタマーが RCS 端末から返信。
2. Vonage が `POST /webhooks/inbound-message` を呼ぶ。
3. ペイロードを正規化（`server/normalize.js`）して保存。メディアのメタデータも保持。
4. React UI が 2 秒ごとに `GET /api/messages` をポーリングし、テキストまたはメディアを描画。
5. Vonage の受信メディアは `GET /api/media/inbound` 経由でプロキシされ、Enhanced Inbound Media Security にも対応。

> **Webhook の HTTP メソッド: Inbound Message と Message Status はどちらも `POST` です。** `server/routes/webhooks.js` で `router.post(...)` として登録しており、Vonage が再送しないよう `200` と `{ "ok": true }` を返します。

### リッチメディアの注意点

- 送信可能な種別: `image`（JPG/PNG）、`video`（MP4/WebM/M4V）、`file`（PDF）。RCS の `audio` は Vonage Messages API では**受信専用**です。
- アップロード先は `UPLOAD_DIR`（既定 `./uploads`）、公開パスは `/media/<file>`、上限は `MAX_UPLOAD_MB`（既定 25 MB）。
- Vonage は公開 HTTPS のメディア URL を取得します。ローカルでは `PUBLIC_BASE_URL` に Cloudflare Tunnel の URL を設定するか、VCR にデプロイしてください。
- VCR のローカルファイルシステムは一時的です。再デプロイ／再起動でアップロード済みメディアは消えます。永続化する場合は S3/GCS などのオブジェクトストレージに保存し、公開 URL を送信してください。
- 受信メディアは `/api/media/inbound?url=...` でプロキシします。HTTPS の `*.vonage.com` / `*.nexmo.com` のみ許可し、必要に応じて JWT/Basic 認証を付与します。

---

## 動作要件

- Node.js 24（または最近の LTS）
- Vonage アカウント:
  - **Messages** キャパビリティを有効化したアプリケーション
  - RCS Sender ID の準備
  - RCS 対応のテスト端末
- [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)（`cloudflared`）

---

## セットアップ

### 1. 依存関係のインストール

```bash
npm install
```

### 2. `.env` の作成

```bash
cp .env.example .env
```

ダッシュボードで確認した値を設定します：

```dotenv
# サーバー
PORT=3000
PUBLIC_BASE_URL=https://your-tunnel.trycloudflare.com

# Vonage アプリケーション / Messages API
VONAGE_APPLICATION_ID=00000000-0000-0000-0000-000000000000
VONAGE_API_KEY=12345678
VONAGE_API_SECRET=your_api_secret
# VONAGE_API_SIGNATURE_SECRET=your_signature_secret

# private.key のパス（プロジェクトルートからの相対パス、または絶対パス）
VONAGE_PRIVATE_KEY_PATH=./keys/private.key

# RCS Sender ID（顧客番号の初期値は任意）
RCS_SENDER_ID=YourAgentName
# CUSTOMER_NUMBER=819012345678

# デモ用 Cookie 認証（両方設定するとログインが必要）
DEMO_GATE_USER=demo
DEMO_GATE_PASS="change-me"
# SESSION_COOKIE_NAME=rcs_session

# 開発用フラグ
ENABLE_INBOUND_SIMULATION=true
AUTO_REPLY_ON_INBOUND=false
```

補足:

- `CUSTOMER_NUMBER` は任意です。顧客番号は Web UI から設定でき、メモリ上に保持されます。`.env` は初期値としてのみ使用されます。
- `DEMO_GATE_USER` と `DEMO_GATE_PASS` は**両方**設定した場合のみログイン画面が有効になります。どちらかが空だとコンソールはオープン状態になります（起動時に警告が出力されます）。
- パスワードに `#` が含まれる場合は必ずクォートで囲んでください。例: `DEMO_GATE_PASS="your#password"`。`dotenv` はクォートされていない `#` 以降をコメントとして扱うため、未クォートの `your#password` は `your` として読み込まれます。
- `VONAGE_API_SIGNATURE_SECRET` を設定すると Webhook 署名検証が有効になります。未設定の場合は検証をスキップします。

### 3. private.key の配置

```bash
mkdir -p keys
# ダッシュボードでダウンロードした秘密鍵を keys/private.key に配置
```

`.env`、`keys/`、`private.key` は `.gitignore` で除外されています。**Git リモートへ絶対に Push しないでください。**

### 4. アプリの起動

開発モード（Express + Vite HMR）:

```bash
npm run dev
```

- UI: <http://localhost:5173>
- API / Webhook: <http://localhost:3000>

本番相当のビルド:

```bash
npm run build
npm start
# UI も http://localhost:3000 で配信されます
```

---

## Cloudflare Tunnel を使ったテスト

Vonage の Webhook は公開された **HTTPS** URL に到達できる必要があります。Cloudflare Tunnel でローカルサーバーを公開します。

### 1. アプリの起動

```bash
npm run dev
# または: npm run build && npm start
```

Express がポート `3000` で待ち受けていることを確認してください（`PORT` を変更した場合はトンネル URL も合わせます）。

### 2. Cloudflare Tunnel の起動

別ターミナルで:

```bash
cloudflared tunnel --url http://localhost:3000
```

以下のような行が表示されます:

```
Your quick Tunnel has been created! Visit it at:
https://random-words-1234.trycloudflare.com
```

> クイックトンネルは起動ごとにランダムな URL になります。URL が変わった場合は `PUBLIC_BASE_URL` と Vonage ダッシュボードの Webhook の両方を更新してください。

### 3. Vonage ダッシュボードで Webhook を登録

1. <https://dashboard.vonage.com> → **Applications** → 対象アプリケーションを開く。
2. **Messages** キャパビリティを有効化。
3. 2 つの Webhook URL を設定（**どちらも `POST`**）:

| フィールド | URL |
| --- | --- |
| Inbound URL | `https://random-words-1234.trycloudflare.com/webhooks/inbound-message` |
| Status URL | `https://random-words-1234.trycloudflare.com/webhooks/message-status` |

4. アプリケーションを保存。

同じ URL は UI の **Webhook setup** にも表示されます（`PUBLIC_BASE_URL` から生成）。

### 4. 疎通確認

```bash
# トンネル経由のヘルスチェック
curl https://random-words-1234.trycloudflare.com/_/health
# => {"status":"ok"}

# Vonage の POST を模して受信 Webhook を叩く
curl -X POST https://random-words-1234.trycloudflare.com/webhooks/inbound-message \
  -H 'Content-Type: application/json' \
  -d '{"channel":"rcs","message_type":"text","from":"819012345678","to":"YourAgentName","text":"hello from curl","message_uuid":"test-1","timestamp":"2026-01-01T00:00:00.000Z"}'
# => {"ok":true}
```

### 5. エンドツーエンドのテスト手順

1. UI を開き（例: <http://localhost:3000> または Vite の URL）、`DEMO_GATE_USER` / `DEMO_GATE_PASS` でサインイン。
2. サイドパネルの **Customer number** に E.164 形式（`+` や `00` を付けない。例: `819012345678`）で顧客番号を入力し **Save**。
3. メッセージを入力して **Send RCS** をクリック。テスト端末に届くことを確認。
4. Status Webhook の受信に伴い、ステータスバッジが `submitted` → `delivered` に変わることを確認。
5. テスト端末から返信。**Conversation** に表示され、**Webhook log** に生のペイロードが出ることを確認。
6. 実機がない場合は **Simulate inbound**（`ENABLE_INBOUND_SIMULATION=true` が必要）でダミーのカスタマー返信を注入できます。

### トラブルシューティング

| 症状 | 確認ポイント |
| --- | --- |
| 受信 Webhook が来ない | トンネルは起動中か？ ダッシュボードの URL は一致しているか？ メソッドは `POST` か？ |
| `401 invalid_signature` | `VONAGE_API_SIGNATURE_SECRET` がダッシュボードの署名シークレットと一致しているか。ローカルテスト中は未設定にして検証をスキップ可能。 |
| ステータスが更新されない | Status URL を登録したか？ `/webhooks/message-status` が `200` を返しているか？ |
| 秘密鍵エラーで送信できない | `VONAGE_PRIVATE_KEY_PATH` は正しいか？ ファイルは存在するか？ |
| ログイン画面が出ない | `DEMO_GATE_USER` と `DEMO_GATE_PASS` の両方を設定したか？ `.env` 編集後はサーバーを再起動したか？ |
| `invalid_credentials` | ユーザー名/パスワードの入力ミスがないか確認。パスワードに `#` を含む場合は `.env` で `DEMO_GATE_PASS="your#password"` のようにクォートし、サーバーを再起動。 |

---

## Vonage Cloud Runtime (VCR) へのデプロイ

リポジトリには VCR 用の `vcr.yml`、ビルドスクリプト `build.sh`、`.vcrignore`（`.env` / `keys/` / `node_modules/` を除外）が含まれています。

### 前提

- VCR CLI をインストール済み（`vcr --version`）で、`vcr configure` 済みであること。
- `vcr.yml` の `application-id` が Messages API で使用している Vonage Application と一致していること。

### アプリケーションの認証情報

VCR は `VCR_PORT`、`VCR_PRIVATE_KEY`、`VCR_API_APPLICATION_ID`、`VCR_API_ACCOUNT_ID`、`VCR_API_ACCOUNT_SECRET`、`VCR_INSTANCE_PUBLIC_URL` を自動注入します。アプリは `VCR_PRIVATE_KEY` を読むため、秘密鍵をシークレットとして登録する必要はありません（`PRIVATE_KEY` は VCR マニフェストの予約名です）。

デプロイ時に `apiApplicationId: credentials not found for application` が出た場合、その Application は VCR 以外で作成されています。一度だけ鍵を生成してください:

```bash
vcr app generate-keys --app-id 12eaadf6-6888-4057-8d1e-03368c3811c5
```

その後、再デプロイします。通常管理するシークレットはコンソールのパスワードのみです:

```bash
vcr secret create --name DEMO_GATE_PASS --value "your-console-password"
# 既に存在する場合
vcr secret update --name DEMO_GATE_PASS --value "your-console-password"
```

> `vcr app generate-keys` は Application の鍵ペアをローテーションするため、ローカルの `private.key` では JWT 認証が通らなくなります。ローカル開発を継続するには `.env` で `VONAGE_AUTH_MODE=api_key` を設定する（`VONAGE_API_KEY` / `VONAGE_API_SECRET` を使用）か、新しい鍵ペアを発行してローカルと VCR の両方を更新してください。VCR 上は既定の JWT モードのままです。

### デプロイ

```bash
vcr deploy --project-name rcs-test-app --instance-name dev
```

VCR は `NODE_ENV=production` でビルドするため、`build.sh` は `npm ci --include=dev` で devDependencies を強制的に導入し、`npm run build` の後に実行時イメージから dev 依存を削除します。

### デプロイ後

1. デプロイ出力のインスタンス URL を控える（例: `https://rcs-test-app-dev.<region>.runtime.vonage.cloud`）。
2. Vonage ダッシュボードの Webhook を更新（どちらも `POST`）:
   - Inbound URL: `https://<vcr-url>/webhooks/inbound-message`
   - Status URL: `https://<vcr-url>/webhooks/message-status`
3. 疎通確認:
   ```bash
   curl https://<vcr-url>/_/health
   # => {"status":"ok"}
   ```
4. コンソールにログインし、顧客番号を設定して Cloudflare の手順と同じ E2E テストを実行します。

> VCR では `PUBLIC_BASE_URL` は不要です。アプリが自動注入される `VCR_INSTANCE_PUBLIC_URL` にフォールバックするため、UI に表示される Webhook URL も VCR の URL に追従します。

### VCR 上の PoC 制約

- セッション、メッセージ、顧客番号は**メモリ内**に保持されます。再起動/再デプロイで消え、複数レプリカでは状態が分かれます（`vcr.yml` で `max-scale: 1` に設定）。
- `DEMO_GATE_PASS` は平文比較です。本番前に Plan 2 のセキュリティ強化チェックリストを実施してください。
- VCR は `API_ACCOUNT_ID` / `API_ACCOUNT_SECRET` も注入しますが、アプリは設定表示にのみ使用し、Messages API の認証はアプリケーション ID + 秘密鍵 JWT で行います。

---

## API

| メソッド | パス | 認証 | 説明 |
| --- | --- | --- | --- |
| GET | `/api/config` | 公開 | 非機密の設定、Webhook URL、認証状態 |
| GET | `/api/auth/me` | 公開 | 現在のセッション状態 |
| POST | `/api/auth/login` | 公開 | `{ "user", "pass" }` → セッション Cookie を発行 |
| POST | `/api/auth/logout` | 公開 | セッションを破棄 |
| GET | `/api/messages` | 公開 | メッセージ履歴と生の Webhook イベント |
| POST | `/api/messages` | 必須 | `{ "text": "..." }` → RCS テキスト送信 |
| POST | `/api/media` | 必須 | `multipart/form-data` の `file` → 保存して `{ url, path, type, ... }` を返す |
| POST | `/api/messages/media` | 必須 | `{ "url", "type", "fileName", "mimeType", "size" }` → RCS メディア送信 |
| GET | `/api/media/inbound` | 必須 | Vonage の受信メディアをプロキシ（`?url=https://...vonage.com/...`） |
| GET | `/api/customer` | 公開 | 現在の顧客番号 |
| POST | `/api/customer` | 必須 | `{ "customerNumber": "..." }` → 宛先を設定 |
| POST | `/api/simulate-inbound` | 公開（フラグ制御） | `{ "text": "..." }` → ダミー受信メッセージを注入 |
| POST | `/webhooks/inbound-message` | Vonage | Inbound Message Webhook |
| POST | `/webhooks/message-status` | Vonage | Message Status Webhook |
| GET | `/_/health` | 公開 | ヘルスチェック（Vonage Cloud Runtime 対応） |

---

## セキュリティ上の注意

本アプリは**デモ用**です。本番利用の際は以下を検討してください:

- パスワードは単純比較ではなくハッシュ化（bcrypt / argon2）する。
- セッションは共有ストア（Redis など）に永続化し、シークレットをローテーションする。
- Cookie 認証された状態変更エンドポイントには CSRF 対策を入れる。
- レート制限と厳格な入力バリデーションを追加する。
- `.env`、`keys/`、`private.key` は常にバージョン管理外に保つ。

---

## メモ

- メッセージはメモリ内に保持されるため、サーバー再起動で消去されます。
- アップロードしたメディアはローカルディスク（`uploads/`）に保存されます。VCR では一時的なため、永続化にはオブジェクトストレージを使用してください。
- `AUTO_REPLY_ON_INBOUND=true` にすると、受信したテキストメッセージをエコー返信します（スモークテスト用）。
- Vonage Cloud Runtime では `VCR_PORT`、`VCR_PRIVATE_KEY`、`VCR_API_APPLICATION_ID`、`VCR_API_ACCOUNT_ID`、`VCR_API_ACCOUNT_SECRET`、`VCR_INSTANCE_PUBLIC_URL` が自動注入され、`VONAGE_*` が未設定の場合に使用されます。
- **Phase 2**: `server/routes/webhooks.js` の受信処理と `server/send.js` の送信処理の間に LLM 応答生成を挿入します（例: Google Gemini を呼び出し、`sendRcsText(reply)` で返信）。

# RCS Test Console (Phase 1)

Vonage Messages API を使って、エージェント側 Web UI から RCS テキストを送信し、カスタマーからの返信を Webhook で受け取るテストアプリケーションです。

## 構成

- Backend: Node.js + Express (`server/`)
- Frontend: React + Vite (`src/`)
- RCS: Vonage Messages API (`@vonage/server-sdk`)
- Webhook 公開: Cloudflare Tunnel（ローカル開発）

## セットアップ

### 1. 依存関係のインストール

```bash
npm install
```

### 2. 環境変数

```bash
cp .env.example .env
```

`.env` に以下を設定します（値はダッシュボードで確認してください）:

- `VONAGE_APPLICATION_ID`
- `VONAGE_API_KEY`
- `VONAGE_PRIVATE_KEY_DIR` / `VONAGE_PRIVATE_KEY_FILE`（例: `./keys` + `private.key`）
- `RCS_SENDER_ID`（RCS エージェントの Sender ID）
- `CUSTOMER_NUMBER`（E.164、先頭の `+` / `00` は不要）
- `PUBLIC_BASE_URL`（後述の Cloudflare Tunnel URL）
- 任意: `VONAGE_API_SIGNATURE_SECRET`（設定すると webhook JWT を検証します）

### 3. private.key の配置

```bash
mkdir -p keys
# ダッシュボードでダウンロードした秘密鍵を keys/private.key に配置
```

`.env` と `private.key` は `.gitignore` により Git 管理対象外です。リモートへ Push しないでください。

### 4. Webhook の公開

```bash
cloudflared tunnel --url http://localhost:3000
```

表示された `https://xxxx.trycloudflare.com` を `PUBLIC_BASE_URL` に設定し、Vonage Dashboard のアプリケーション → Messages capability に以下を登録します。

- **Inbound URL**: `https://xxxx.trycloudflare.com/webhooks/inbound-message`
- **Status URL**: `https://xxxx.trycloudflare.com/webhooks/message-status`

同じ URL が UI 右上の `Webhook setup` にも表示されます。

## 起動

```bash
npm run dev
```

- UI: <http://localhost:5173>
- API / Webhook: <http://localhost:3000>

本番ビルドを確認する場合:

```bash
npm run build
npm start
# http://localhost:3000 で UI も配信されます
```

## Phase 1 のテスト手順

1. 画面右の `Simulate inbound` で適当な文字列を投入し、受信表示を確認します（実機待ちの開発用）。
2. 画面中央の入力欄からメッセージを送信します。
3. 登録済みのテスト端末で RCS メッセージが届くことを確認します。
4. テスト端末から返信し、`Webhook log` と会話一覧に反映されることを確認します。
5. 送信メッセージのステータスが `submitted` → `delivered` に更新されることを確認します。

## API

| Method | Path | 説明 |
| --- | --- | --- |
| GET | `/api/config` | 非機密の設定と Webhook URL |
| GET | `/api/messages` | メッセージ履歴と Webhook ログ |
| POST | `/api/messages` | `{ "text": "..." }` で RCS テキスト送信 |
| POST | `/api/simulate-inbound` | `{ "text": "..." }` で受信をシミュレート（`ENABLE_INBOUND_SIMULATION=true` のときのみ） |
| POST | `/webhooks/inbound-message` | Vonage Inbound Message Webhook |
| POST | `/webhooks/message-status` | Vonage Message Status Webhook |
| GET | `/_/health` | ヘルスチェック（Vonage Cloud Runtime 対応） |

## メモ

- メッセージはメモリ内に保持するため、サーバー再起動で消去されます。
- `AUTO_REPLY_ON_INBOUND=true` にすると、受信メッセージをエコー返信します。
- Vonage Cloud Runtime では `VCR_PORT` / `PRIVATE_KEY` / `API_APPLICATION_ID` が自動注入され、ローカルの `.env` 設定より優先されます。
- Phase 2 で LLM を追加する際は、`server/routes/webhooks.js` の受信処理と `server/send.js` の送信処理の間に応答生成を挿入してください。

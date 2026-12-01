# テスト実行手順書（PoC / Plan 1）

本ドキュメントは、RCS テストコンソール（Plan 1 / PoC）の動作検証手順をまとめたものです。
手順に沿って実行し、エージェント UI からの送信とカスタマー端末からの受信が正しく動作することを確認します。

---

## 0. 前提条件

以下の準備が完了していることを前提とします。

| 項目 | 内容 |
| --- | --- |
| Node.js 環境 | Node.js 24 または最近の LTS バージョンがインストール済み |
| Cloudflare Tunnel | `cloudflared` コマンドが利用可能（`/opt/homebrew/bin/cloudflared` または `PATH` に通っていること） |
| Vonage アカウント | Messages 機能が有効なアプリケーション、RCS Sender ID、RCS 対応テスト端末が準備済み |
| `.env` の作成 | `.env.example` をコピーし、必要な環境変数（`VONAGE_APPLICATION_ID`, `VONAGE_API_KEY`, `VONAGE_PRIVATE_KEY_PATH`, `RCS_SENDER_ID` など）を設定済み |
| 秘密鍵の配置 | `keys/private.key` にダッシュボードでダウンロードした秘密鍵を配置済み |

> `.env` と `keys/private.key` は Git 管理対象外です。リポジトリに含めないでください。

> `DEMO_GATE_PASS` に `#` を含む場合はクォートで囲んでください（例: `DEMO_GATE_PASS="your#password"`）。未クォートの場合、`dotenv` は `#` 以降をコメントとして扱い、実際のパスワードが短く読み込まれます。

---

## ステップ 1: アプリケーションの起動

プロジェクトのルートディレクトリで以下を実行します。

```bash
npm run dev
```

出力を確認し、以下の URL にアクセスできることを確認します。

- フロントエンド UI: <http://localhost:5173>
- バックエンド API: <http://localhost:3000>

### 確認ポイント

- ブラウザで <http://localhost:5173> にアクセスし、ログイン画面またはコンソール画面が表示されること。
- `.env` に `DEMO_GATE_USER` / `DEMO_GATE_PASS` が設定されている場合、ログイン画面が表示され、サインイン後にコンソール画面へ遷移すること。
- ターミナルに `RCS test console listening on http://0.0.0.0:3000` などのログが出力されていること。

---

## ステップ 2: Cloudflare Tunnel による HTTPS 公開

Vonage の Webhook は公開された **HTTPS** URL に到達できる必要があります。

別ターミナルで以下を実行します。

```bash
cloudflared tunnel --url http://localhost:3000
```

表示されるクイックトンネル URL をコピーします。

```
Your quick Tunnel has been created! Visit it at:
https://random-words-1234.trycloudflare.com
```

> クイックトンネルは起動するたびにランダムな URL が発行されます。URL が変わった場合は、次の手順で再設定してください。

---

## ステップ 3: Vonage ダッシュボードでの Webhook 登録

1. <https://dashboard.vonage.com> にログインします。
2. **Applications** → **Your applications** → 対象アプリケーション を選択します。
3. **Messages** キャパビリティが **ON** であることを確認します。
4. **Inbound URL** と **Status URL** を以下のように設定します（**両方とも `POST`**）。

| フィールド | 設定値（例） |
| --- | --- |
| Inbound URL | `https://random-words-1234.trycloudflare.com/webhooks/inbound-message` |
| Status URL | `https://random-words-1234.trycloudflare.com/webhooks/message-status` |

5. 設定を保存します。

### UI での確認

アプリの UI 右上または **Webhook setup** パネルに、`PUBLIC_BASE_URL` から生成された Webhook URL が表示されます。

---

## ステップ 4: エンドツーエンド (E2E) テスト

ブラウザでコンソール UI を開き、以下の手順を順に実行します。

### 4.1 サインイン（認証が有効な場合）

- `DEMO_GATE_USER` / `DEMO_GATE_PASS` でログインします。
- コンソール画面に遷移し、トップに「Sign out」ボタンが表示されることを確認します。

### 4.2 顧客番号の設定

サイドパネルの **Customer number** に、RCS 対応テスト端末の電話番号（E.164 形式、先頭の `+` や `00` は不要、例: `819012345678`）を入力して **Save** をクリックします。

### 4.3 送信テスト（Agent → Customer）

1. 中央のメッセージ入力欄にテキストを入力します。
2. **Send RCS** をクリックします。
3. テスト端末にメッセージが届くことを確認します。
4. UI のメッセージリストに送信メッセージが表示され、ステータスが `submitted` になることを確認します。

### 4.4 ステータス更新テスト（Message Status Webhook）

1. Vonage から Status Webhook が届くと、UI のメッセージステータスが `delivered`、`read`、`rejected` などに更新されることを確認します。
2. `Webhook log` パネルに `status` イベントとしてペイロードが記録されることを確認します。

### 4.5 受信テスト（Customer → Agent）

1. テスト端末から RCS メッセージを返信します。
2. UI の **Conversation** パネルに受信メッセージが表示されることを確認します。
3. `Webhook log` パネルに `inbound` イベントとして生のペイロードが記録されることを確認します。

---

## ステップ 5: 受信シミュレーション（実機がない場合）

実機テスト端末が不在の場合、`ENABLE_INBOUND_SIMULATION=true` の設定下で擬似受信を検証できます。

1. サイドパネルの **Simulate inbound** に適当なテキストを入力します。
2. **Inject** をクリックします。
3. UI に受信メッセージが表示されることを確認します。

> シミュレーションはローカル開発専用です。本番運用では利用しません。

---

## トラブルシューティング

| 現象 | 確認ポイント |
| --- | --- |
| Webhook が届かない | - `cloudflared` は起動しているか？<br>- Vonage ダッシュボードの URL と実際のトンネル URL が一致しているか？<br>- Webhook の HTTP メソッドは `POST` か？<br>- `/_/health` が `200 OK` を返すか？ |
| `401 invalid_signature` | `VONAGE_API_SIGNATURE_SECRET` が正しく設定されているか。ローカル検証時は未設定（検証スキップ）でも動作します。 |
| `invalid_credentials` | ユーザー名/パスワードの入力ミスがないか確認。パスワードに `#` を含む場合は `.env` で `DEMO_GATE_PASS="your#password"` のようにクォートし、サーバーを再起動。 |
| 送信エラー | `VONAGE_PRIVATE_KEY_PATH` と `keys/private.key` の存在、および Vonage Application ID の正しさを確認。 |
| 顧客番号が保存されない | 認証が有効な場合はサインイン済みか確認。また `POST /api/customer` が `200` を返しているか確認。 |

---

## テスト完了後の終了手順

1. テストを終えたら、`cloudflared` プロセスを停止します（`Ctrl + C`）。
2. アプリケーションサーバーも停止します（`Ctrl + C` または `npm` プロセスの終了）。
3. `.env` や `keys/private.key` はローカルに保持し、リポジトリに含めないでください。

---

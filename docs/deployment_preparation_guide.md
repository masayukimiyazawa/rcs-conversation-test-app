# デプロイ準備ガイド（Plan 2 への移行準備）

本ドキュメントは、現在の PoC 構成（Plan 1）から、本番運用を見据えた構成（Plan 2）へ移行するためのチェックリストと手順をまとめたものです。

---

## 1. 概要

PoC フェーズ（Plan 1）では、速度と検証の容易さを優先し、以下の構成を採用しています。
- データの揮発性（メモリ内保存）
- 簡易的な認証（平文パスワード比較、Cookie セッション）
- 検証用 Webhook 公開（Cloudflare Tunnel / Vonage Cloud Runtime）

本番環境（Plan 2）への移行では、**「永続化」「セキュリティの強化」「スケーラビリティ」**を目標とします。

---

## 2. セキュリティ強化チェックリスト (Plan 2 必須項目)

本番環境へデプロイする前に、以下のセキュリティ対策を実装する必要があります。

| 項目 | 現状 (Plan 1) | 推奨アクション (Plan 2) |
| --- | --- | --- |
| **パスワード管理** | `.env` 内の平文比較 | `bcrypt` または `argon2` を使用したハッシュ化と比較 |
| **CSRF 対策** | 未実装 | CSRF トークンの発行、または `SameSite: Strict` の活用 |
| **認証情報の保護** | `DEMO_GATE_USER/PASS` | セキュリティレベルに応じたユーザー管理システムの導入 |
| **Webhook 署名検証** | 設定時のみ有効 | 本番環境では必ず有効にし、署名が不正な場合は即時拒否 |
| **API 認可** | メッセージ履歴が公開 | `/api/messages` 等の取得系エンドポイントにも認証を適用 |
| **機密情報の除外** | `.gitignore` で対応済み | CI/CD パイプラインにおいても `.env` や `keys/` が含まれないよう徹底 |
| **メディアアップロード** | MIME/拡張子検証、サイズ上限、Vonage ホスト限定プロキシ | ウイルススキャン、署名付き URL、オブジェクトストレージのアクセス制御を追加 |

---

## 3. データの永続化 (Plan 2 必須項目)

サーバーの再起動でデータが失われないよう、以下の構成への移行が必要です。

| データ種別 | 現状 (Plan 1) | 推奨ストレージ |
| --- | --- | --- |
| **メッセージ履歴** | `server/store.js` (メモリ) | PostgreSQL, MySQL, MongoDB 等の RDB/NoSQL |
| **Webhook 受信イベント** | `server/store.js` (メモリ) | PostgreSQL, MongoDB 等 |
| **顧客番号設定** | `server/store.js` (メモリ) | データベース、または環境変数/構成管理サービス |
| **アップロードメディア** | `uploads/` (ローカルディスク) | S3 / GCS などのオブジェクトストレージ（公開 HTTPS URL で配信） |
| **ユーザーセッション** | `server/auth.js` (メモリ) | Redis などの分散型インメモリストア |

---

## 4. デプロイメント戦略

デプロイ先に応じた準備事項を以下に示します。

### A. Vonage Cloud Runtime (VCR) へのデプロイ

VCR は、Vonage のインフラ上でサーバーレス的に動作する環境です。本リポジトリには `vcr.yml`、`build.sh`、`.vcrignore` を同梱しています。

#### A-1. CLI の準備

```bash
vcr configure
vcr app list    # 対象アプリケーションの UUID を確認
```

`vcr.yml` の `application-id` には、Messages API で使用している Vonage Application の UUID を設定します（`vcr deploy --app-id <uuid>` で上書きも可能）。

#### A-2. アプリケーションの認証情報とシークレット

VCR は `VCR_PRIVATE_KEY`、`VCR_API_APPLICATION_ID`、`VCR_API_ACCOUNT_ID`、`VCR_API_ACCOUNT_SECRET`、`VCR_INSTANCE_PUBLIC_URL` を自動注入します。アプリは `VCR_PRIVATE_KEY` を読むため、秘密鍵のシークレット登録は不要です（`PRIVATE_KEY` は予約名のため `environment` に指定できません）。

VCR 以外で作成した Application では、初回デプロイ時に `credentials not found for application` が発生します。以下で鍵を生成してから再デプロイします。

```bash
vcr app generate-keys --app-id <application-id>
```

コンソールのパスワードのみシークレットとして管理します。

```bash
vcr secret create --name DEMO_GATE_PASS --value "your-console-password"
# 既に登録済みの場合
vcr secret update --name DEMO_GATE_PASS --value "your-console-password"
```

`vcr app generate-keys` は Application の鍵ペアをローテーションするため、ローカルの `private.key` では JWT 認証が通らなくなります。ローカル開発を続ける場合は `.env` に `VONAGE_AUTH_MODE=api_key` を設定してください（`VONAGE_API_KEY` / `VONAGE_API_SECRET` で Basic 認証）。VCR 上は既定の JWT モードです。

`vcr.yml` では以下のように参照します。

```yaml
environment:
    - name: DEMO_GATE_PASS
      secret: DEMO_GATE_PASS
secrets:
    - DEMO_GATE_PASS
```

#### A-3. デプロイ

```bash
vcr deploy --project-name rcs-test-app --instance-name dev
```

- `build.sh`: `NODE_ENV=production` 環境でも Vite を導入できるよう `npm ci --include=dev` → `npm run build` → `npm prune --omit=dev`
- `entrypoint`: `node server/index.js`
- `health-check-path`: `/_/health`
- `scaling`: `min-scale: 1` / `max-scale: 1`（メモリ内状態のため単一レプリカ）

#### A-4. 環境変数

VCR によって以下が自動注入されます。アプリは `VONAGE_*` を優先し、未設定時にこれらへフォールバックします。

| VCR 注入変数 | アプリ内の解決先 |
| --- | --- |
| `VCR_PORT` | 待受ポート |
| `VCR_PRIVATE_KEY` | JWT 署名用秘密鍵 |
| `VCR_API_APPLICATION_ID` | `VONAGE_APPLICATION_ID` |
| `VCR_API_ACCOUNT_ID` | `VONAGE_API_KEY` |
| `VCR_API_ACCOUNT_SECRET` | `VONAGE_API_SECRET` |
| `VCR_INSTANCE_PUBLIC_URL` | `PUBLIC_BASE_URL` |

`vcr.yml` で `RCS_SENDER_ID`、`DEMO_GATE_USER`、`DEMO_GATE_PASS` を設定します。

#### A-5. Webhook の切り替え

デプロイ後に払い出される URL を使って、Vonage ダッシュボードの Inbound/Status URL を更新します（どちらも `POST`）。

- `https://<vcr-url>/webhooks/inbound-message`
- `https://<vcr-url>/webhooks/message-status`

`PUBLIC_BASE_URL` は不要です。未設定時は `VCR_INSTANCE_PUBLIC_URL` が使われ、UI の Webhook setup 表示も自動で追従します。

#### A-6. 制約

- セッション、メッセージ履歴、顧客番号はメモリ内保持です。再起動/再デプロイで消去され、複数レプリカでは共有されません。
- `DEMO_GATE_PASS` は平文比較です。本番運用前にセクション 2 の強化を実施してください。
- `.env` と `keys/` は `.vcrignore` でデプロイ対象から除外されます。実値は VCR のシークレット/環境変数で管理してください。

### B. 一般的なクラウド環境 (VPS, PaaS, Container)

Docker や AWS/GCP などの環境にデプロイする場合の手順です。

1. **ビルドプロセス**:
   - `npm run build` を実行し、`dist/` ディレクトリを生成します。
   - 本番環境では `npm run dev` ではなく `npm start` を使用して、ビルド済みの静的ファイルと Express サーバーを起動します。
2. **リバースプロキシの設定**:
   - Nginx や Apache 等を使用して、HTTPS 化およびポート 80/443 からのルーティングを行ってください。
3. **環境変数の注入**:
   - `.env` ファイルを直接配置するのではなく、プラットフォームの環境変数管理機能（AWS Secrets Manager, Heroku Config Vars 等）を使用して、機密情報を安全に注入してください。
4. **Webhook 公開**:
   - 公開 URL (HTTPS) を取得し、Vonage ダッシュボードに登録してください。

---

## 5. デプロイ後の検証項目

デプロイ完了後、以下の項目が正常であることを確認してください。

- [ ] **ヘルスチェック**: `https://<your-domain>/_/health` が `200 OK` を返すこと。
- [ ] **認証**: ログイン画面が表示され、正しい資格情報でコンソールへアクセスできること。
- [ ] **メッセージ送信**: エージェント UI から RCS 送信ができ、実機に届くこと。
- [ ] **ステータス更新**: 送信したメッセージのステータスが `delivered` 等に変化すること。
- [ ] **メッセージ受信**: 実機からの返信が UI に反映されること。
- [ ] **Webhook ログ**: UI の Webhook Log に受信ペイロードが正しく表示されること。
- [ ] **(Plan 2 の場合) 永続化**: サーバーを再起動しても、メッセージ履歴や設定が保持されていること。

---

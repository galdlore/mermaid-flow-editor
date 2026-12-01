# API連携クライアント設計書

[TOC]

## 1. システム構成と基本方針

本設計書では、外部APIとのデータ同期に使うクライアントモジュールの構成を定義します。タイムアウト値やリトライ回数は、環境変数から読み込む構成を採用しています。

> [!TIP]
> 右上のアウトラインボタンから見出し階層へ移動できるほか、冒頭の`[TOC]`記述によってプレビュー画面に目次が自動生成されます。

## 2. クライアント設定と認証処理

通信クライアントの初期化には、認証トークンとベースURLを指定します。設定値の==キャッシュ有効期限は300秒==を既定値とし、再試行の上限は3回^1^に制限しています。

### 2.1 TypeScriptによる初期化コード

```typescript
export interface ApiClientConfig {
  baseUrl: string;
  timeoutMs: number;
  retryCount: number;
}

export async function fetchSpecDocument(config: ApiClientConfig): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetch(`${config.baseUrl}/v1/documents`, {
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}
```

### 2.2 環境設定とヘルスチェック

サーバー側の接続確認は、次のコマンドで動作を検証できます。

```bash
# ローカル起動後のヘルスチェックを実行する
curl -fsS http://127.0.0.1:8080/healthz
```

#### パラメータの既定値一覧

| 設定キー | 型 | 既定値 | 説明 |
|---|---|---|---|
| `timeoutMs` | number | `5000` | 通信打ち切り時間 |
| `retryCount` | number | `3` | 再試行の上限回数 |
| `cacheSec` | number | `300` | 応答キャッシュ保持秒数 |

## 3. エラー応答とフォールバック仕様

<details>
<summary>エラーコード別の復旧フローを確認する</summary>

1. ステータス`429`を受信した場合は、`Retry-After`ヘッダを待って再送します。
2. ステータス`5xx`が連続した場合は、ローカル保存済みの旧互換キャッシュ（v~1~）を参照して画面表示を維持します。
3. 認証エラー`401`では再ログイン画面へ誘導し、保持中のトークンを破棄します。

</details>

### 3.1 監査ログの保存先

エラー発生時のトレースIDは、日次ローテーション付きのローカルログファイルへ出力します。詳細は運用手順書の「障害一次切り分け」を参照してください。

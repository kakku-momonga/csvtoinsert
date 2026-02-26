# CSV/TSV to SQL INSERT Generator

テーブル名とCSV/TSVデータを貼り付けるだけで、対応するSQLのINSERT文を瞬時に生成するReactアプリケーションです。開発者の日常的なデータ移行やテストデータ作成の作業を大幅に効率化します。

## Features

* **自動パースと区切り文字推論:** ペーストされたデータからCSV（カンマ区切り）かTSV（タブ区切り）かを自動で判別します。
* **データ型の最適化:** 数値、文字列、NULLなどのデータ型を推測し、SQLの文法に合わせて自動でクォーテーションを付与します。
* **バルクインサート対応:** 大量データの挿入に配慮し、複数行を1つのINSERT文にまとめるバルクインサート（一括挿入）形式で出力します。
* **安全なエスケープ処理:** データに含まれるシングルクォーテーションなどの特殊文字を適切にエスケープし、構文エラーを防ぎます。

## Demo

[ここにデモページのURLを記載してください]

*(デモ画像のスクリーンショットなどをここに配置するとより効果的です)*

## Tech Stack

* React
* TypeScript
* Vite

## Getting Started

ローカル環境で開発・実行するための手順です。

```bash
# リポジトリのクローン
git clone [https://github.com/your-username/csv-to-sql-generator.git](https://github.com/your-username/csv-to-sql-generator.git)

# ディレクトリへの移動
cd csv-to-sql-generator

# 依存パッケージのインストール
npm install

# 開発サーバーの起動
npm run dev
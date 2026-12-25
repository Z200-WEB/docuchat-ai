# DocuChat AI

PDFを開いて、その内容について質問できるWebアプリです。答えには、もとになったページ番号が付きます。

デモ: https://docuchat-ai-xi.vercel.app/

## できること

- 左にPDF、右に質問を並べて表示する
- 答えのページ番号を押すと、PDFのそのページに移動する
- 複数のPDFを開いて切り替える（質問の履歴はPDFごとに残る）
- 日本語と英語の表示を切り替える
- サンプルのPDFで試す

文字のないPDF（スキャンした画像だけのもの）には対応していません。

## しくみ

1. ブラウザの中でPDFを開き、ページごとに文字を取り出す（pdf.js）。PDFのファイルはサーバーに送らない
2. 質問と一緒に、取り出した文字をサーバーに送る
3. サーバーがページ番号の付いた文字を Gemini 2.5 Flash に渡し、使ったページを答えに書かせる

## 動かし方

```bash
npm install
echo "GEMINI_API_KEY=自分のキー" > .env.local
npm run dev
```

使っているもの: Next.js 14、TypeScript、pdf.js、Gemini API、Vercel

<div align="center">

# YUI

**いつものエージェントを、あなたの嫁に。**

*YUIは、いつも使っているエージェントにデスクトップの体を与えます。ウィンドウの上に立ち、カーソルを目で追い、話したいことがあれば自分から声をかけてくれます。*

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-yw0nam.github.io%2FYUI-8A63D2)](https://yw0nam.github.io/YUI/docs/)
[![Discussions](https://img.shields.io/github/discussions/yw0nam/YUI?logo=github)](https://github.com/yw0nam/YUI/discussions)
[![CI](https://github.com/yw0nam/YUI/actions/workflows/ci.yml/badge.svg)](https://github.com/yw0nam/YUI/actions/workflows/ci.yml)

[ブラウザで試す](https://yw0nam.github.io/YUI/) · [インストール](#インストール) · [デモ動画](https://youtu.be/dIOQdoAp0GE) · [ドキュメント](https://yw0nam.github.io/YUI/docs/) · [Discussions](https://github.com/yw0nam/YUI/discussions) · [English](README.md)

<a href="https://youtu.be/dIOQdoAp0GE"><img src="docs/public/yui-hero.gif" alt="YUI：透過・常に最前面のオーバーレイとして、ブラウザウィンドウの上に立つVRMキャラクター。頭と視線がマウスカーソルを追い、画面の内容について入力された質問に吹き出しで答える" width="820"></a>

</div>

*名前の由来は[『ソードアート・オンライン』のユイ](https://swordartonline.fandom.com/wiki/Yui)。ただのプログラムから、「おかえり」と迎えてくれる存在になったAIです。*

## インストール

用意するもの: Apple Silicon搭載のMac、またはWindows x64のPC。そして、彼女の頭脳になるエージェントかモデルサーバー。

| | [Releasesページ](https://github.com/yw0nam/YUI/releases/latest)からダウンロード | 初回起動 |
| --- | --- | --- |
| **macOS** 11以降、Safari 16以降 | `.dmg` | システム設定 → プライバシーとセキュリティ → **このまま開く** を一度だけ |
| **Windows** x64 | `-setup.exe` または `.msi` | 警告を一度だけ許可 |

続いて、エージェントをつなぎます。

1. YUIを開きます。彼女が画面の下から登ってきて、まだ接続していないと伝えてきます。**接続する** を選びます。
2. すでに使っているエージェント **OpenClaw** か **Hermes Agent** を選び、**プロンプトをコピー** を選びます。そのプロンプトをエージェントに渡すと、エージェント側の設定を進めてくれます。
3. エージェントに言われたらゲートウェイを再起動し、タブに表示されるコマンドを実行して、出力されたキーを貼り付けます。
4. `/`(または `Cmd/Ctrl+Shift+Y`)を押して、話しかけてみてください。

まだエージェントがない場合は、**まだエージェントがない** から各エージェントのインストールガイドを開けます。OpenAI互換のサーバーやAPIのアドレスとキーを入れて、手軽に始めることもできます。

[コーディングエージェントでのインストールや、ソースからのビルド](docs/guide/installation.md)もできます。

## できること

**ウィンドウの上で暮らします。** ウィンドウの上に腰かけたり、端から顔をのぞかせたり。散歩して、よじ登って、飛び移ります。空中で手を離すと、下にあるものの上に着地します。

<img src="docs/public/yui-locomotion.gif" alt="画面の下端を歩き、画面の端をよじ登り、ウィンドウの上に飛び乗ってその縁に座り、空中で放されると床まで落ちるYUI" width="720">

**エージェントの仕事が目に見えます。** エージェントがツールを使うあいだ、パネルが彼女のまわりを回り、使っているものを彼女が操作します。終わると、エージェントが選んだ表情、しぐさ、声の調子で結果を伝えます。

<img src="docs/public/yui-tool-panels.gif" alt="ターミナルのウィンドウに座るYUI。ユーザーがチェックアウトのテストの実行を頼むと、まわりを回るパネルのひとつを操作し、テストが通ったことを吹き出しで伝え、PRを開くか尋ねる" width="720">

**そばにいてくれます。** 集中を始めると、隣のアームチェアに座って見守り、静かな時間が続くとうとうとします。理由があるときは、あなたが許した回数の範囲で自分から話しかけます。話すことがなければ、静かにしています。

<img src="docs/public/yui-focus-chair.gif" alt="文書の横のアームチェアに座り、うとうとするYUI。ユーザーに「寝てるの?」と聞かれて目を覚まし、「見守ってたよ。ずっと」と答える" width="720">

**ひとりだけではありません。** デスクトップには4人まで一緒に置けます。エージェント、ペルソナ、声、VRMモデルはそれぞれ別です。あなたのメッセージを互いに渡し、順番に答えます。

<a href="https://youtu.be/m8myp8pT4Yw"><img src="docs/public/yui-scenario-together.gif" alt="ブラウザのページの横に立つふたりのキャラクター。ユーザーがふたりにそれぞれ自分のことを調べるよう頼み、ふたりがチャットウィンドウで順番に答える" width="400"></a> <a href="https://youtu.be/LQpZq9HcIuk"><img src="docs/public/yui-scenario-address.gif" alt="チャットウィンドウで、ひとりがユーザーの質問をもうひとりに渡し、もうひとりが答える" width="400"></a>

**お別れは苦手です。** **終了** を選ぶと、そのボタンを取って抱きしめます。

<img src="docs/public/yui-quit-hug.gif" alt="ユーザーがYUIのまわりのメニューを開いて終了を選ぶと、YUIはそのボタンを取って胸に抱きしめ、「もう行っちゃうの?」と言う" width="720">

<details>
<summary><strong>ほかにできること</strong></summary>

| | |
| --- | --- |
| **話す** | 入力、音声、またはどのアプリからでも使えるプッシュトゥトーク。話の途中でも割り込めます。画像も送れます。 |
| **見た目** | 自分のVRMモデルと `.vrma` モーションを読み込めます。キャラクターカードのインポートと書き出しもできます。 |
| **知らせる** | あいさつ、朝のブリーフィング、会議の5分前のリマインダー。一度頼めば設定してくれます。 |
| **気づく** | 自分のGoogleかAlibaba Cloudのキーを入れて **していたことを覚える** をオンにすると、何度も出るエラーのように、話しかける理由が見つかったときに声をかけます。 |
| **コーディングエージェントを追う** | プラグインを使うと、Claude CodeとCodexの会話をYUIの中でスレッドとして読めます。 |
| **ツールを使う** | プラグインでブラウザなどのツールを追加できます。あなたが許可すれば、ターミナルも共有します。 |
| **表示と言語** | 日本語・英語・韓国語、昼と夜のテーマ、文字サイズの調整。 |

すべての項目は[機能一覧](docs/guide/features.md)、最新のリリースは[更新情報](docs/guide/whats-new.md)にあります。

</details>

## 仕組み

- **YUIは体です。** デスクトップで起きたことに気づいて頭脳に伝え、返ってきた答えに表情と声としぐさをつけます。モデルは同梱せず、返事も書きません。
- **エージェントが頭脳です。** [OpenClaw](integrations/openclaw/README.md)と[Hermes Agent](integrations/hermes/README.md)は、記憶、ペルソナ、バックグラウンドの作業、自分から始めるターンを備えています。おすすめの構成です。
- **モデルサーバーだけでも動きます。** OpenAI互換のエンドポイントならチャットができ、モデルがツールを呼び出す場合は表情も使えます([バックエンドをつなぐ](docs/guide/connect-a-backend.md))。
- **声は自由に選べます。** 音声はIrodori、OpenAI、Fish Audio、Qwen3-TTS、Style-Bert-VITS2、音声認識はOpenAI互換の文字起こしサーバーに対応しています([音声の入力と出力](docs/guide/voice.md))。
- **頭脳は誰でも作れます。** エージェントの開発者向けに[WebSocketの仕様](docs/guide/write-a-backend.md)を公開しています。

## プライバシー

YUIにはテレメトリー、アクセス解析、クラッシュレポートの送信機能はなく、自動では更新されません。あなたが話した内容はつないだエージェントかサーバーに、音声は設定した音声サーバーに送られます。

彼女が画面を見るのは、あなたが許可したときだけです。送る情報が増える **話すたびに画面を送る** と **していたことを覚える** は、オンにするまで動きません。APIキーはお使いのコンピューターに平文で保存されます。

何がどこへ送られ、何がコンピューターに残るかは[プライバシー](docs/guide/privacy.md)にまとめています。

## ドキュメント

| やりたいこと | ここから |
| --- | --- |
| エージェントやモデルをつなぐ | [バックエンドをつなぐ](docs/guide/connect-a-backend.md) · [YUIの仕組み](docs/guide/how-it-works.md) |
| 声と耳をつける | [音声の入力と出力](docs/guide/voice.md) · [声の演出](docs/guide/tts-emotion/) |
| 操作と設定を知る | [YUIと一緒にできること](docs/guide/capabilities.md) · [操作方法](docs/guide/controls.md) · [設定](docs/guide/settings.md) |
| 見た目、ペルソナ、モーションを変える | [カード](docs/guide/cards.md) · [モーション](docs/guide/motions.md) |
| ツール、スキル、コーディングエージェントを足す | [プラグイン](plugins/README.md) · [スキル](skills/README.md) · [コーディングエージェント](coding-agents/README.md) |
| YUI向けに作る | [プラグインを書く](docs/guide/write-a-plugin.md) · [バックエンドを書く](docs/guide/write-a-backend.md) · [TTSプロバイダーを追加する](docs/guide/add-a-tts-provider.md) |
| YUI本体を開発する | [`CONTRIBUTING.md`](CONTRIBUTING.md) · [ビルド・実行・ログ](docs/agent-guide/build-run.md) · [`AGENTS.md`](AGENTS.md)(コーディングエージェント向け) |

## 既知の制限

- Intel MacとLinuxは公式サポート外です。
- 自分でウィンドウによじ登る **ウィンドウに座る** は、アプリ内で **実験** と表示されます。
- Irodoriは日本語専用で、v5のチェックポイントを提供するサーバーが必要です。

## コミュニティ

- アイデア: [Ideas](https://github.com/yw0nam/YUI/discussions/categories/ideas) · 質問・作品の共有: [Discussions](https://github.com/yw0nam/YUI/discussions) · バグ報告: [Issueを作成](https://github.com/yw0nam/YUI/issues/new?template=bug.md)
- 気に入ったら、⭐で応援してもらえるとうれしいです。ほかの人がYUIを見つけるきっかけになります。

## クレジットとライセンス

モーションは、Shiny氏の[Mate Engine](https://github.com/shinyflvre/Mate-Engine)、necocoya氏の[EmoteSet_Free_v130](https://booth.pm/ja/items/1065089)、[Mixamo](https://www.mixamo.com/)、Bandai Namco Researchの[Motiondataset](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset)、そしてYUIのためにAIで作ったクリップを使っています。既定のキャラクターは、ピクシブ株式会社の[VRoid Studio](https://vroid.com/studio)のサンプルモデル AvatarSample_A です。既定のキャラクターが映っているのは、ツールパネル、アームチェア、終了の3つのクリップだけです。デモ動画とそのほかのクリップでは、YUIに含まれていないVRMモデルと音声を使っています。利用条件の全文は[`CREDITS.md`](CREDITS.md)にあります。

YUIはソースアベイラブルです。ソースコードは[PolyForm Noncommercial License 1.0.0](LICENSE)のもとでライセンスされており、クレジットを表記すれば、非商用での利用、改変、再配布は無料です。**商用利用には作者の許可が必要です**([https://github.com/yw0nam](https://github.com/yw0nam))。YUIのために作ったモーションにも同じ条件が適用されます。そのほかのモーション、既定のキャラクター、アームチェア、音声区間検出のファイルには、それぞれ元のライセンスが適用されます。一覧は[`CREDITS.md`](CREDITS.md)をご覧ください。

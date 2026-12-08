<div align="center">

# YUI

**あなただけの「嫁」と、デスクトップで一緒に暮らそう。**

*画面の中のチャットボットではなく、デスクトップに「いる」キャラクター。ウィンドウの上に立ち、カーソルを目で追い、話したいことがあれば自分からそっと声をかけてくれます。*

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-yw0nam.github.io%2FYUI-8A63D2)](https://yw0nam.github.io/YUI/docs/)
[![Discussions](https://img.shields.io/github/discussions/yw0nam/YUI?logo=github)](https://github.com/yw0nam/YUI/discussions)
[![CI](https://github.com/yw0nam/YUI/actions/workflows/ci.yml/badge.svg)](https://github.com/yw0nam/YUI/actions/workflows/ci.yml)

[ブラウザで試す](https://yw0nam.github.io/YUI/) · [クイックスタート](#クイックスタート) · [デモ動画](https://youtu.be/dIOQdoAp0GE) · [ドキュメント](https://yw0nam.github.io/YUI/docs/) · [Discussions](https://github.com/yw0nam/YUI/discussions) · [English](README.md)

<a href="https://youtu.be/dIOQdoAp0GE"><img src="docs/public/yui-hero.gif" alt="YUI — 透過・常に最前面のオーバーレイとして、ブラウザウィンドウの上に立つVRMキャラクター。頭と視線がマウスカーソルを追い、画面の内容について入力された質問に吹き出しで答える" width="820"></a>

</div>

- **デスクトップで暮らす。** お気に入りのVRMキャラクターがウィンドウの上に立ち、カーソルを目で追いかけます。ウィンドウの上を歩いたり、縁にちょこんと腰かけたり、別のウィンドウへ飛び移ったりも。
- **「頭脳」は自由に選べる。** ローカルモデル、クラウドのAPI、自作のエージェントまで。彼女のペルソナはアプリで書いても、エージェントが持ってきてもかまいません。何を話すかを決めるのは頭脳です。
- **自分から、控えめに話しかける。** あいさつやちょっとした声かけは自分から。話すことがないときは、静かに見守ってくれます。

*名前の由来は[『ソードアート・オンライン』のユイ](https://swordartonline.fandom.com/wiki/Yui)。ただのプログラムから、「おかえり」と迎えてくれる存在になったAIです。*

## クイックスタート

用意するもの: Apple Silicon搭載のMac、またはWindows x64のPC。ターミナルもコーディングエージェントも要りません。

1. [Releasesページ](https://github.com/yw0nam/YUI/releases/latest)からインストーラーをダウンロードします。macOSは `.dmg`（macOS 11以降・Safari 16以降が必要です。画面の表示にはシステムのWebKitを使います）、Windowsは `-setup.exe` か `.msi` です。macOS版はアドホック署名なので、初回起動時にシステム設定 → プライバシーとセキュリティ → このまま開く を選んでください。
2. YUIを開きます。画面にキャラクターが現れて、まだ接続していないと伝えてきます。**接続する** を選びます。
3. **接続** ページで、すでに使っているエージェント **OpenClaw** か **Hermes Agent** を選び、**プロンプトをコピー** を選びます。そのプロンプトをエージェントに渡すと、エージェント側の設定を進めてくれます。OpenClawは、エージェントに言われたらゲートウェイを再起動し、ページに表示されるコマンドを実行して出てきたキーを貼り付けます。Hermes Agentは、エージェントに言われたらゲートウェイを再起動し、ページに表示されるコマンドを実行して出てきたキーを貼り付けます。
   - まだエージェントがない場合は **まだない** を選び、**エージェントを使わない場合は、無料の Gemini キーではじめる** を選びます。Google AI StudioでGoogle Geminiの無料キーを作って貼り付け、**接続する** を選びます。無料枠には1日の上限があり、送った内容はGoogleがサービス改善に使うことがあります。
4. `/`(または `Cmd/Ctrl+Shift+Y`)を押して、話しかけてみてください。無料キーでつないだときは、会話がまだ始まっていなければ彼女のほうからあいさつしてくれます。OpenClaw や Hermes Agent ではペルソナがエージェント側にあるので、あなたの最初のひとことを待っています。

いちばんのおすすめは、Pushでつなぐエージェントです。永続的な記憶やバックグラウンドの作業を持てるうえ、Askカードやバックエンドのコマンドが使え、エージェントのほうから話しかけることもできます。無料のGeminiキーとOpenAI互換のサーバーは、手軽に始めたい人向けです。チャットができ、ツール呼び出しに対応したモデルなら表情やYUIのツールも使えます。

コーディングエージェントにインストールを任せたい場合や、ソースからビルドする場合は[インストール](docs/guide/installation.md)を見てください。

- 別のモデルやサーバーを使うには、同じ画面の **手動で設定** を選びます(キャラクターを右クリックして **設定** を選び、**接続** へ)。
- 声で話すには、**声** ページの **音声サーバー** と、**聞き取りと吹き出し** の音声認識サーバーを設定します。そのうえで **設定 → 声** で声(話者)を選んでください。
- Chat Completions方式のサーバーでは、ツール呼び出し(tool calling)に対応したモデルを使います。たとえばOpenAIなら `gpt-5-mini`、Groqなら `llama-3.3-70b-versatile` が使えます。

## できること

### ウィンドウの上で暮らす

<img src="docs/public/yui-locomotion.gif" alt="画面の下端を歩き、画面の端をよじ登り、ウィンドウの上に飛び乗ってその縁に座り、空中で放されると床まで落ちるYUI" width="720">

ウィンドウの上に腰かけたり、端からひょっこり顔をのぞかせたり。床やウィンドウの上を散歩して、ウィンドウからウィンドウへ飛び移ります。空中で手を離すと、下にあるウィンドウや画面の下端まで落ちて着地します。

### 表情・しぐさ・声で反応する

<img src="docs/public/yui-feature-cues.jpg" alt="口元に手を添え、目を閉じたうれしそうな表情で笑うYUI。その下の吹き出しには「The build passed. Want me to open the pull request for review?」と表示されている" width="360">

つないだAIが、返事に合わせて表情やしぐさ、声の調子を選びます。文字を返すだけでなく、笑ったり、すねたり、照れたり。しゃべると口が動き、つついたりなでたりすると反応します。

### 自分から、控えめに話しかける

<img src="docs/public/yui-feature-proactive.png" alt="Proactive設定ページ。話しかける頻度（少なめ・ふつう・多い）の下に、反応するものごとのスイッチ：しばらく静かなとき、時間帯のあいさつ、画面の変化、スレッドリアクション、外部シグナル" width="400">

決まった時間のあいさつ、しばらく手が止まったときの声かけ、オンにすればアプリを切り替えたときの反応も。自分から話しかける回数や間隔は設定で調整できます。話すことがなければ、静かに見守ってくれます。

### 何人ものキャラクターを、ひとつの会話で

キャラクターはそれぞれ、頭脳、ペルソナ、声、VRMモデル、履歴を自分だけのものとして持ちます。デスクトップには4人まで一緒に置けます。

会話はひとつのウィンドウにまとまり、一度にひとりのセリフだけが表示されます。話す相手は、ひとり、全員、または `@名前` で選べます。声で話しかけたときも同じ相手に届きます。キャラクターどうしでメッセージを渡すこともできます。

<a href="https://youtu.be/m8myp8pT4Yw"><img src="docs/public/yui-scenario-together.gif" alt="ブラウザのページの横に立つYangyangとSuisui。ユーザーがふたりにそれぞれ自分のことを調べるよう頼み、ふたりがチャットウィンドウで順番に答える" width="400"></a> <a href="https://youtu.be/LQpZq9HcIuk"><img src="docs/public/yui-scenario-address.gif" alt="チャットウィンドウで、Yangyangがユーザーの質問をSuisuiに渡し、Suisuiが彼女に答える" width="400"></a>

### プラグインとスキル

プラグインは、調べものに使うブラウザのような新しいツールを彼女に与えます。スキルは、毎日のブリーフィングのような新しい仕事を頭脳に教えます。コーディングエージェント用プラグインは、コーディングエージェントの会話を、あなたが読むスレッドとして届け、コーディングエージェントにプラグインの作り方を教えます。詳しくは[プラグイン](plugins/README.md)、[スキル](skills/README.md)、[コーディングエージェント](coding-agents/README.md)をご覧ください。

ほかにも:

- キャラクター: 自分のVRMモデル、Tavernカードのインポートと書き出し、キャラクターがあなたやほかのキャラクターに抱く気持ち。
- チャット: 話の途中でも声で割り込める音声会話、画像の添付、会話履歴、右クリックで開くキャラクターメニュー、エージェントの頭脳からのAskカードと `/` コマンド。
- アプリ: エージェントと共有するターミナル(最初の読み書きの前にあなたの許可を求めます)、エージェントがPC上で使えるツール、文字サイズ、DawnとHearthのテーマ、日本語・英語・韓国語のUI。

詳しくは[機能一覧](docs/guide/features.md)をご覧ください。

## 仕組み

YUIは「体」、つないだモデルやエージェントが「頭脳」です。メッセージを送ったとき、しばらく操作しなかったとき、アプリを切り替えたとき。そんな出来事をYUIが拾って、つないだAIに伝えます。話すかどうか、何を話すかを決めるのはAIのほうです。その返事に、YUIが表情と声としぐさをつけます。

## 「頭脳」をつなぐ

YUI自体はモデルを内蔵していません。何ができるかで頭脳を選んでください。

設定、Threads、ターミナル、プラグインは`yui_run`という一つのツールを通り、頭脳が短いスクリプトを書いて使います。画面を見るのは別のツール`yui_look_screen`です。スクリプトを書くため、モデルのツール呼び出しとコードを書く力が問われます。Hermes Agent経由のClaude Sonnet 5.5は、私たちの40回のテストですべて正しく使えました。GPT-OSS-120BやGemma-4-26Bなどのモデルは、結果を取りこぼしたり存在しない呼び出しを作ったりすることがあり、これらの機能の信頼性が下がります。

### オープンソースのエージェント(おすすめ)

記憶、エージェント自身のペルソナ、会話履歴の検索、そのほか多くの機能がエージェントに備わっています。そのため、あなたの嫁にはこちらをおすすめします。

現在YUIが対応しているのは[OpenClaw](integrations/openclaw/README.md)と[Hermes Agent](integrations/hermes/README.md)です。ほかのエージェントも、OpenClaw channel pluginやHermes platform pluginと同じく[pushの通信仕様](docs/reference/push-transport.md)を実装すればつながります。リクエストに答えるだけの構成なら、Responses APIでつなぐこともできます。

### OpenAI互換の任意のエンドポイント

手軽に始められます。チャット、アプリで書くペルソナ、ツール呼び出しに対応したモデルなら表情も付きます。

ただし、YUIの全機能をまかなうには足りません。記憶にはエージェントが必要です。頭脳が自分から始めるターン、Askカード、バックエンドのコマンドは、そのエージェントがpushで話すことも必要です。

### プロバイダー

プロバイダーは **設定 → 接続** で選びます。

| | プロバイダー |
| --- | --- |
| チャット | [OpenClaw](integrations/openclaw/README.md) · [Hermes Agent](integrations/hermes/README.md) · OpenAI互換の任意のエンドポイント(OpenAI · Ollama · LM Studio · Groq · Google Gemini) |
| 音声合成(TTS) | [Irodori](https://github.com/Aratako/Irodori-TTS-Server)(日本語) · OpenAI · [Fish Audio](https://fish.audio/) |
| 音声認識(STT) | OpenAI互換の文字起こしエンドポイント · Groq |

<details>
<summary>プロバイダーの詳細</summary>

#### チャット

| プロバイダー | プロトコル(`chat_api`) | 実行環境 | モデル例 |
| --- | --- | --- | --- |
| [OpenClaw](integrations/openclaw/README.md) | `push` | セルフホスト | エージェント側で使用するモデル |
| [Hermes Agent](integrations/hermes/README.md) | `push`, `responses` | セルフホスト | エージェント側で使用するモデル |
| OpenAI | `chat_completions` | クラウド(APIキー) | `gpt-5-mini` |
| Ollama | `chat_completions` | ローカル | `qwen3` |
| LM Studio | `chat_completions` | ローカル | ツール呼び出し対応の任意のモデル |
| Groq | `chat_completions` | クラウド(APIキー) | `llama-3.3-70b-versatile` |
| Google Gemini | `chat_completions` | クラウド(APIキー、無料枠) | `models/gemini-3.5-flash-lite` |
| カスタムエンドポイント | `chat_completions`, `responses`, `push` | 該当プロトコルに対応した任意のサーバー | `chat_completions` ではツール呼び出し対応モデル |

#### TTS

| プロバイダー | 実行環境 | 既定のモデル | ボイス |
| --- | --- | --- | --- |
| [Irodori](https://github.com/Aratako/Irodori-TTS-Server) | セルフホスト | `irodori-tts` | サーバーのボイスとインポートした参照音声、日本語のみ |
| OpenAI | クラウド(APIキー) | `gpt-4o-mini-tts` | 内蔵ボイス13種 |
| [Fish Audio](https://fish.audio/) | クラウド(APIキー) | `s2.1-pro-free` | アカウントのボイスモデル、インポートした音声、ライブラリの任意のボイスID |

#### STT

| プロバイダー | 実行環境 | 設定 |
| --- | --- | --- |
| OpenAI互換の任意の文字起こしエンドポイント(`/audio/transcriptions`) | ローカルまたはクラウド | `stt_base_url` |
| Groq | クラウド(APIキー) | `stt_base_url` と `stt_model`(例: `whisper-large-v3-turbo`) |

それぞれのセットアップ手順は[接続ガイド](docs/guide/connect-a-backend.md)にあります。使いたいプロバイダーが見当たらなければ、[Discussions](https://github.com/yw0nam/YUI/discussions)で気軽に相談するか、PRを送ってください。

</details>

## 既知の制限

- Intel MacとLinuxは公式サポート外です。
- ウィンドウの側面や上のモニターへのよじ登りは、アプリ内で「開発中」と表示されます。
- Irodori TTSは日本語専用です。

## ドキュメント

**はじめる**

- [インストール](docs/guide/installation.md) · [コーディングエージェントでインストール](docs/guide/install.md) · [バックエンドをつなぐ](docs/guide/connect-a-backend.md) · [音声の入力と出力](docs/guide/voice.md)

**使う**

- [YUIと一緒にできること](docs/guide/capabilities.md) · [機能一覧](docs/guide/features.md) · [操作方法](docs/guide/controls.md) · [設定](docs/guide/settings.md) · [カード](docs/guide/cards.md) · [プラグイン](docs/guide/plugins.md)

**拡張する**

- [プラグインを書く](docs/guide/write-a-plugin.md) · [プラグインを公開する](docs/guide/contribute-a-plugin.md) · [TTSプロバイダーを追加する](docs/guide/add-a-tts-provider.md) · [プロデューサーからシグナルを送る](docs/guide/signals-producer.md) · [モーション](docs/guide/motions.md) · [声の演出](docs/guide/tts-emotion/)

**開発する人向け**

- [ビルド・実行・ログ](docs/agent-guide/build-run.md) · [プロジェクト構成](docs/agent-guide/project-structure.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md)
- [`AGENTS.md`](AGENTS.md)(コーディングエージェント向け) · [`GLOSSARY.md`](GLOSSARY.md)(用語集) · [バックエンド連携の仕様](docs/reference/client-context.md)

## コミュニティ

- 質問・アイデア・作品の共有: [GitHub Discussions](https://github.com/yw0nam/YUI/discussions)
- バグ報告・機能要望: [Issueを作成](https://github.com/yw0nam/YUI/issues/new/choose)
- 気に入ったら、⭐で応援してもらえるとうれしいです。ほかの人がYUIを見つけるきっかけになります。

## クレジット

モーションはShiny氏の[Mate Engine](https://github.com/shinyflvre/Mate-Engine)、necocoya氏の[EmoteSet_Free_v130](https://booth.pm/ja/items/1065089)、[Mixamo](https://www.mixamo.com/)、そしてYUIのためにAIで作ったクリップのものを使っています。既定のキャラクターは、ピクシブ株式会社の[VRoid Studio](https://vroid.com/studio)のサンプルモデル **AvatarSample_A** です。

デモ動画とGIFでは、YUIに含まれていない別のVRMモデルと音声を使っています。自分のVRMを読み込んで使えます。

<details>
<summary>アセットのクレジットと利用条件の全文</summary>

モーションアセット(`public/motions/*.vrma`)は、次の3つの提供元のものを使っています。

大半のクリップは、Shiny氏の[Mate Engine](https://github.com/shinyflvre/Mate-Engine)プロジェクトから抽出したもので、Mate Engineの非商用条件のもとで使用しています。Shiny氏のクレジットを表記すれば、個人利用、学習目的、収益を伴わない利用は無料です。商用利用にはShiny氏から別途許可を得る必要があります。

necocoya氏のクリップは、アンテナショップねここや氏の`Emote詰め合わせ(無料版)` / EmoteSet_Free_v130([https://necocoya.booth.pm/](https://necocoya.booth.pm/))に含まれるものです。`suneru.vrma`(`sulk`)のほか、16本(`hi_01`、`hi_02`、`bow`、`excited`、`banzai`、`peace_01`、`peace_02`、`flustered`、`startled`、`stretch`、`gaow`、`peek_in`、`orz`、`shy_01`、`shy_02`、`sleep`)を使っています。配布時には製品名、サークル名、このBoothリンクを表記します。改変、変換、クレジットを表記したうえでの同梱は許可されています。元ファイル単体での再販売は禁止されています。

移動系のクリップ `walk`、`jump`、`falling`、`landing`、よじ登る・降りる動作のモーション一式(`climb_up`、`climb_up_done`、`climb_down`、`climb_down_landing`)は[Mixamo](https://www.mixamo.com/)のもので、Mixamoの規約に基づきロイヤリティフリーです。

同梱している既定のVRMモデル(`resources/vrms/AvatarSample_A.vrm`)は **AvatarSample_A** です。ピクシブ株式会社の[AvatarSample利用条件](https://vroid.pixiv.help/hc/ja/articles/4402394424089)のもとで配布されています。CC0ではありません。クレジット表記は不要です。表記の全文は[`resources/vrms/AvatarSample_A.PROVENANCE.md`](resources/vrms/AvatarSample_A.PROVENANCE.md)をご覧ください。

`public/vad/`にある音声区間検出(VAD)のファイルは、[@ricky0123/vad-web](https://github.com/ricky0123/vad)(ISCライセンス)、[Silero VAD](https://github.com/snakers4/silero-vad)のモデル(MITライセンス)、[ONNX Runtime Web](https://www.npmjs.com/package/onnxruntime-web)(MITライセンス)のものです。著作権表示とライセンス本文は[`public/vad/LICENSE-VAD.txt`](public/vad/LICENSE-VAD.txt)にあります。

</details>

## ライセンス

YUIはソースアベイラブルです。ソースコードは[PolyForm Noncommercial License 1.0.0](LICENSE)のもとでライセンスされており、クレジットを表記すれば、非商用での利用、改変、再配布は無料です。**商用利用には作者の許可が必要です**([https://github.com/yw0nam](https://github.com/yw0nam))。

同梱のモーションアセット(`public/motions/*.vrma`)は、このライセンスの対象には**含まれません**。それぞれ原作者の条件に従います。上の[クレジット](#クレジット)をご覧ください。`public/vad/`の音声区間検出ファイルも、このライセンスの対象には**含まれません**。それぞれ原ライセンスに従い、[クレジット](#クレジット)に挙げています。

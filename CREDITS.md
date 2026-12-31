# Credits

YUI's source code is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). It also covers the motion clips [made for YUI](#made-for-yui). Every other asset below follows its own terms.

## Motions

The bundled clips are in `public/motions/*.vrma`. [Motions](docs/guide/motions.md) names the source of every clip.

### Mate Engine

`calm`, `drag`, `embarrassed`, `happy`, `laugh`, `peek`, `sheepish`, the `idle_*` clips except `idle_14`, and the `dance_*`, `sit_*` and `suwari*` clips are extracted from the [Mate Engine](https://github.com/shinyflvre/Mate-Engine) project by Shiny, used under Mate Engine's non-commercial terms: free for personal, study, and non-revenue use with attribution to Shiny; commercial use requires separate permission from Shiny.

`talk_01`, `talk_02` and `talk_03` are built over Mate Engine clips, so these terms apply to them too.

### necocoya

The necocoya clips are from `Emote詰め合わせ(無料版)` / EmoteSet_Free_v130 by the circle アンテナショップねここや ([https://necocoya.booth.pm/](https://necocoya.booth.pm/)): `suneru.vrma` as `sulk`, and sixteen more (`hi_01`, `hi_02`, `bow`, `excited`, `banzai`, `peace_01`, `peace_02`, `flustered`, `startled`, `stretch`, `gaow`, `peek_in`, `orz`, `shy_01`, `shy_02`, `sleep`). Distribution names the product, the circle and this Booth link. Modification, conversion and bundling with that credit are permitted; standalone resale of the raw file is prohibited.

### Mixamo

The locomotion clips `walk`, `jump`, `falling`, `landing` and the climb set (`climb_up`, `climb_up_done`, `climb_down`, `climb_down_landing`) are from [Mixamo](https://www.mixamo.com/), royalty-free under the Mixamo terms.

### Bandai Namco Research

`guide_normal`, `talk_01` and `talk_02` are modified from [Bandai-Namco-Research-Motiondataset-1](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset) by Bandai Namco Research Inc., licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).

### 八ツ橋まろん

`idle_14` is from the [サンプルモーションパック](https://booth.pm/ja/items/1570252) by 八ツ橋まろん, which permits private and commercial use and redistribution.

### Made for YUI

The remaining clips were made for YUI with AI: the launch entrance (`entrance_*`), the tool panels (`tool_*`), the Quit button (`quit_*`), the Notepad (`note_*`), the armchair (`chair_*`) and the window push (`window_*`).

They are under the [PolyForm Noncommercial License 1.0.0](LICENSE), as YUI's source code is: free for noncommercial use, modification and redistribution with attribution. Commercial use requires permission from the author. Every copy, changed or not, carries this credit:

> Required Notice: Copyright © 2026 YoungWoo Nam (https://github.com/yw0nam/YUI)

## Default character

The bundled default VRM model (`resources/vrms/AvatarSample_A.vrm`) is AvatarSample_A, a sample model of [VRoid Studio](https://vroid.com/en/studio) by pixiv Inc., distributed under pixiv's [AvatarSample conditions of use](https://vroid.pixiv.help/hc/ja/articles/4402394424089). It is not CC0; no credit is required. See [`resources/vrms/AvatarSample_A.PROVENANCE.md`](resources/vrms/AvatarSample_A.PROVENANCE.md) for the full notice.

## Armchair

The armchair she sits in during a Focus is [Arm Chair 01](https://polyhaven.com/a/ArmChair_01) by Kirill Sannikov (CC0), with [Cloud Plush Cushion](https://sketchfab.com/3d-models/cloud-plush-cushion-01cebe814ca34b60867fe50d44ee023a) by Rosbergen Designs ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), reshaped to fit the chair). See [`public/props/armchair.PROVENANCE.md`](public/props/armchair.PROVENANCE.md) for the changes.

## Voice-activity detection

The voice-activity detection files in `public/vad/` come from [@ricky0123/vad-web](https://github.com/ricky0123/vad) (ISC License), the [Silero VAD](https://github.com/snakers4/silero-vad) model (MIT License), and [ONNX Runtime Web](https://www.npmjs.com/package/onnxruntime-web) (MIT License). Their copyright lines and license texts are in [`public/vad/LICENSE-VAD.txt`](public/vad/LICENSE-VAD.txt).

## Landing page

The [landing page](https://yw0nam.github.io/YUI/) shows the default character with a smaller copy of her model, and the motions above under their own terms (with `settle.vrma` trimmed from frames 132 to 166 of `public/motions/tool_solved.vrma`).

- Her voice there is synthesized with [Irodori-TTS-v5-Small](https://huggingface.co/Aratako/Irodori-TTS-v5-Small) by Chihiro Arata (MIT License) from a written description. No recording of a person was used.
- The terminal shows text captured from [Hermes Agent v1.0.0](https://github.com/NousResearch/hermes-agent) by Nous Research ([MIT License](https://github.com/NousResearch/hermes-agent/blob/v1.0.0/LICENSE), Copyright (c) 2025 Nous Research).
- The film she finds is *His Girl Friday* (1940). Only its title is shown.

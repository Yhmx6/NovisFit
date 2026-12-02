# NovisFit 的授权与署名

生产包内的 `third-party-licenses.txt` 收录浏览器运行时代码的第三方许可。Windows 便携包附带与其中 node.exe 对应的 Node.js 许可及第三方声明，见 `runtime/LICENSE.txt`。

体测报告在本机用 Mozilla PDF.js 读取 PDF，用 Tesseract.js 及 Tesseract.js Core 识别图像，这些项目按 Apache-2.0 分发。简体中文数据取自 `@tesseract.js-data/chi_sim@1.0.0` 的 `4.0.0_best_int` 整数化 LSTM 文件。NPM 包标注 MIT，训练数据的上游 Tessdata Best 标注 Apache-2.0。构建只复制所需的语言文件与识别引擎。[PDF.js](https://github.com/mozilla/pdf.js) · [Tesseract.js](https://github.com/naptha/tesseract.js) · [语言包说明](https://github.com/naptha/tessdata) · [上游数据许可](https://github.com/tesseract-ocr/tessdata_best/blob/main/LICENSE)

本项目原创应用代码采用 [Apache License 2.0](LICENSE)。原创中文动作卡和原创教练文案采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，署名为“初练项目”。引用的指南、型号手册与上游记录依各自许可，详见[知识卡来源](docs/知识卡来源.md)和[知识库审核](docs/知识库审核.md)。应用离线包收录原创卡片、来源链接和下列摄影素材。

首页摄影为 Nenad Stojković（Shixart1985）的 [Workout equipment arranged on the floor in a gym area](https://commons.wikimedia.org/wiki/File:Workout_equipment_arranged_on_the_floor_in_a_gym_area.jpg)，按 [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) 使用。分发文件为 `public/training-floor.webp`，调整了尺寸、编码和页面显示色调。这张照片用于展示场地氛围。

界面图标使用 [Lucide](https://lucide.dev/license)，许可为 ISC，部分源自 Feather（MIT）。React、React DOM 与其他软件依赖保留各自的许可声明。生产构建会同时生成第三方依赖的许可文件。

## 器械线描与动作插画

- `public/equipment/diagrams/` 的 12 张器械、替代器材和场地图由初练项目绘制，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 开放，署名“初练项目”。
- `public/workout-guide/` 的三幅参考坐姿图来自 Bryl Lim 的 Workout Guide，保持 CC BY-SA 4.0。推胸和腿屈伸包含 Everkinetic 派生图形。原始文件、作者、变更历史和许可逐项保存。[三幅图的署名](public/workout-guide/ATTRIBUTION.md) · [上游许可](https://github.com/bryllim/workout-guide/blob/aac599224bb9780305239607ef98540b7e0ce389/LICENSES.md)

## 到馆器械比对图

- `public/equipment/chest-press.webp` 取自美国疾病控制与预防中心（CDC）2017 年发布的 *Muscle Strengthening at the Gym – Chest Press*。原片按美国联邦雇员职务作品标为美国公有领域。本项目截取第 4 秒的无人器械画面，去除上下黑边并转为 WebP。CDC 免费公开原片；使用截图和链接不代表 CDC、ATSDR、HHS 或美国政府为本项目背书。[原片与权利说明](https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_the_Gym_-_Chest_Press.webm) · [CDC 原发布频道上的视频](https://www.youtube.com/watch?v=my6FFKJD_VY) · [CDC 材料使用说明](https://www.cdc.gov/other/agencymaterials.html)
- `public/equipment/treadmill.webp` 为 Wikideas1 摄于 2026 年的 *Treadmills*。作者以 CC0 1.0 释出。本项目缩小尺寸并重新编码为 WebP。[照片与作者](https://commons.wikimedia.org/wiki/File:Treadmills.webp) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- `public/equipment/dumbbells.webp` 为 Dajo767 摄于 2017 年的 *A pair of dumbbells*。作者将照片在全球释入公有领域，在不允许放弃权利的司法管辖区另行授权任何人用于任何目的。本项目裁去多余地面，缩小尺寸并转为 WebP。[照片与作者授权](https://commons.wikimedia.org/wiki/File:A_pair_of_dumbbells.jpeg)
- `public/equipment/seated-row.webp`、`leg-press.webp`、`wall.webp` 分别截取 CDC 公开教学片的第 2、4、30 秒，去除上下黑边并转为 WebP。前两幅显示配重式器械，第三幅显示该片中的靠墙练习。三个原片均标注美国联邦雇员职务作品，在美国属公有领域，CDC 免费公开原片。引用不代表 CDC、ATSDR、HHS 或美国政府为本项目背书。[坐姿划船原片与权利说明](https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_the_Gym_-_Row_Machine.webm) · [坐姿腿举原片与权利说明](https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_the_Gym_-_Seated_Leg_Press.webm) · [俯卧撑原片与权利说明](https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_Home_-_Push-ups.webm) · [CDC 材料使用说明](https://www.cdc.gov/other/agencymaterials.html)
- `public/equipment/chair.webp` 取自 Antonio Borrillo 2011 年的照片 *Chair*，`walk.webp` 取自 D Coetzee 2012 年的照片 *People walking along winding sidewalk in park*。两位作者各自以 CC0 1.0 释出。本项目缩小图片并转为 WebP。[椅子照片与授权](https://commons.wikimedia.org/wiki/File:Chair.JPG) · [步道照片与授权](https://commons.wikimedia.org/wiki/File:People_walking_along_winding_sidewalk_in_park_(6967962252).jpg) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- `public/equipment/pec-fly.webp` 取自 Aliva Sahoo 2025 年的照片 *Pec deck Fly*。本项目缩小并转为 WebP，改制图沿用 CC BY-SA 4.0。[照片与署名](https://commons.wikimedia.org/wiki/File:Pec_deck_Fly.jpg) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- `public/equipment/lat-pulldown.webp` 取自 2005 年的 *PulldownMachineExercise*，Commons 据原版权记录列作者 GeorgeStepanek，示范者 Emily。本项目选择 CC BY-SA 3.0 Unported，保留原先两帧，转为 WebP。改制图沿用该许可。[照片、署名与可选许可](https://commons.wikimedia.org/wiki/File:PulldownMachineExercise.JPG) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
- `public/equipment/leg-extension.webp` 截取 CDC 公开教学片 *Muscle Strengthening at the Gym – Leg Extension* 第 32 秒，去除上下黑边并转为 WebP。原片标注美国联邦雇员职务作品，在美国属公有领域。CDC 免费公开原片。引用不代表 CDC、ATSDR、HHS 或美国政府为本项目背书。[原片与权利说明](https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_the_Gym_-_Leg_Extension.webm) · [CDC 材料使用说明](https://www.cdc.gov/other/agencymaterials.html)
- `public/equipment/recumbent-bike.webp` 取自 Baron Maddock 2022 年的实拍 *Hilton Santa Monica fitness center*，作者以 CC BY 4.0 许可。本项目截取前景的卧式固定单车，可见靠背、座椅滑轨、前置踏板和控制台，缩小并转为 WebP。[原照与署名](https://commons.wikimedia.org/wiki/File:Hilton_Santa_Monica_fitness_center.jpg) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

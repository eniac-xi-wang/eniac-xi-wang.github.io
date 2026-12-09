---
title: Code2Audio：声音也能用代码谱写吗
slug: code2audio
date: 2026-11-17
author: Qinian Wang
category: 项目
summary: 看多了Vibe视频之后，总有个疑问，为啥画面千姿百态，音效却总是平平无奇的几种？于是我们挑了一段白噪音雨声，让Agent自己去分析，看看能不能用代码把它还原出来。
cover: assets/original_analysis.png
draft: false
demo: false
links:
  - "[GitHub](https://github.com/eniac-xi-wang/Code2Audio)"
  - "[雨声示例](https://github.com/eniac-xi-wang/Code2Audio/tree/main/examples/rain)"
featured: true
status: ongoing
sidebar_order: 100
sidebar_only: false
sidebar_title: Code2Audio
sidebar_summary: 让 Agent 用 Python 还原现实音效，先从一段雨声开始。
---
## 从8位机到AI视频制作：时尚是个轮回
自从Claude Opus 5.5发布之后，我忽然发现，多模态大模型竟然进步如此之快，一时间，代码从程序员的语言，扩展到了2D图形、3D建模、CAD绘制等领域，并在短时间内，取得了巨大进步；AI视频终于变得“能看”了。Vibe视频一度占据了我的视频首页。然而，看多了Vibe视频之后，总有个疑问：为啥音效如此乏味呢？视频内容千姿百态，从2D到3D（当然，也很粗糙就是），然而音效似乎总是平平无奇的几种，搭配那简单的画面，总是让我想起《魂斗罗》。
## Agent 能还原音效吗

先从一个现实音效开始。模型既然能够分析代码，自己也能写出一些拟合音效的代码，那就让 Agent 分析一段音效，再试着用代码把它还原出来。出于偏好，我们挑了这段 [白噪音雨声](https://www.bilibili.com/video/BV1aio9B2EBD/)，用 GPT 6 Astra 做第一次尝试。
### 解析流程
得益于Agent强大的背景知识与科学分析能力，它很快就画出了频谱图和时频图。

![参考雨声的频谱与时频图](assets/original_analysis.png)

分析了平均功率谱、各频段能量、短时音量包络、峰度和左右声道后，Agent建立了第一版模型：“随机底噪+随机冲击”。这部分非本人所写，按下细节不表。总之，第一版虽然在统计上接近原版，但由于未考虑到冲击的随机性，得到的声音较为刺耳。在提示“像沙沙音”后，Agent又修正了一版。
### 效果展示
参考雨声（8 秒）

![原雨声](./assets/rain_origin.wav)

合成雨声（30 秒）

![合成声音](./assets/rain_synthetic.wav)

就我自己听，这版已经挺像原来的雨声了。后来我们在 [Code2Audio](https://github.com/eniac-xi-wang/Code2Audio) 里放了一组可以自己跑的 8 秒示例，用这份 [Python 程序](https://github.com/eniac-xi-wang/Code2Audio/blob/main/examples/rain/program.py) 就能合成。对着同一组雨声描述，CLAP 给原声打了 0.4485，给示例里的合成音打了 0.4466。[验证记录](https://github.com/eniac-xi-wang/Code2Audio/blob/main/examples/rain/verification.json)

### 推广中的坎坷
在一个音效上，只给一次提示就有这样的效果，不由得让我遐想（瞎想），是不是可以推广到其他音效？然而，接下来的推广却遇到了很多坎坷。
从建模错误，到忽略关键因素，再到反复调整后效果反而变差，虽然在多轮提示后，总会收敛到一个尚可的位置，然而这本身就背离了我们让Agent自己优化的初衷，我们急需一种方法，让Agent自己去解决自己的问题。
### 自我迭代与优化
从视觉的经验来看，这似乎并非难事，模型自己就能够发现问题；问题就在于，当前的主流模型一般采用视觉多模态而非全模态感知，模型难以发现自己的问题，需要模型不断迭代与优化自身，因此，需要一个可行的判别器，判断合成效果，以及它和原声的差别。
一个或许可行的构造是，通过MLLM分别给参考音频和合成音频生成Caption，一般而言参考和合成中会带有gt的caption，通过比较gt caption和其他caption，进一步找到优化方向。
然而，在实际使用中会发现，模型判断以及相似度计算都不能客观地反映合成的优劣，甚至在迭代中还会出现hacking的问题，这或许意味着，就目前的MLLM技术，还难以做好音频的鉴别与处理。
## 这是个数据问题？
试了几轮，Agent自己还是听不太准。不过回头一看，我们手里倒是攒下了些成对的东西：一段原声，一份能把它还原个大概的代码。这样的例子多了，Agent再碰到新的音效，会不会也更有办法？

至少在我们有限的搜索中，这次Vibe Coding井喷之前，少有人尝试用Python等编程语言去复刻现实音效。我猜，Agent做音效的本事，或许也受限于它见过多少这样的例子。那为什么不从手头这几对开始，试着做个数据集呢？我们后来把代码、参数和生成的音频放进同一条记录，整理成了这份[数据格式](https://github.com/eniac-xi-wang/Code2Audio/blob/main/docs/dataset.md)。
### 面临的困难
标准化：由于上文的Agent还原音效，是为了复刻一个音效，所以在过程中，我们采用了多种模型去拟合不同的音效；同时，在完全用Code生成Audio的领域，尚未有一个统一的格式，导致我们难以像SVG一样去简单建立一个scalable的数据集。
难以评价：正如在上面的自我迭代过程中一样，我们尚未找到一个尚可的评价指标，人在环路的评价效果如何，也尚未验证。


未完待续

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
## 从 8 位机到 AI 视频制作：时尚是个轮回

Claude Opus 5.5 发布之后，代码生成的能力很快从传统程序扩展到了 2D 图形、3D 建模和 CAD 绘制，AI 生成的视频也开始变得“能看”了。那段时间，各种 Vibe Coding 做的视频刷满了我的首页。

但看多了之后，我总觉得哪里不太对劲：画面已经千姿百态，音效却始终只有平平无奇的那几种。粗糙的 3D 画面配上单调的电子合成音，总让人有种回到 8 位机《魂斗罗》的错觉。于是问题自然就来了——既然画面能靠代码画出来，声音能不能也用代码谱写？

## 让 Agent 用代码还原一段雨声

我们先从一个具体的现实音效开始试水。既然模型既能读懂分析脚本，也能自己写音频合成代码，不如直接让 Agent 先分析一段真实音频，再试着用 Python 把它还原出来。出于偏好，我们挑了这段[白噪音雨声](https://www.bilibili.com/video/BV1aio9B2EBD/)，用 GPT 6 Astra 做了第一次尝试。

Agent 先画出了参考音频的频谱图和时频图：

![参考雨声的频谱与时频图](assets/original_analysis.png)

统计了平均功率谱、各频段能量、短时音量包络、峰度和左右声道分布之后，它给出了第一版模型：“随机底噪 + 随机冲击”。这一版在统计特征上已经很接近原声，但由于没有处理好冲击出现的随机性，实际听起来比较刺耳。我们只补充了一句提示——“像沙沙音”，Agent 就很快调出了第二版。

下面分别是 8 秒的参考原声和 30 秒的合成结果：

参考雨声（8 秒）

![原雨声](./assets/rain_origin.wav)

合成雨声（30 秒）

![合成声音](./assets/rain_synthetic.wav)

单从听感来说，这一版已经相当接近原版雨声。后来我们在 [Code2Audio](https://github.com/eniac-xi-wang/Code2Audio) 里放了一组可直接运行的 8 秒示例，通过这份 [Python 程序](https://github.com/eniac-xi-wang/Code2Audio/blob/main/examples/rain/program.py) 就能本地合成。对着同一组雨声描述，CLAP 给原声打了 0.4485，给示例里的合成音频打了 0.4466（详见[验证记录](https://github.com/eniac-xi-wang/Code2Audio/blob/main/examples/rain/verification.json)）。

## 推广到更多音效，为什么卡住了？

只给一次提示就能还原出雨声，很容易让人以为这套流程能直接推广到各种音效。但真往其他声音上试，坎坷很快就来了：有时模型会把物理建模的假设写偏，有时会漏掉关键的声学因素，甚至在多轮修改之后越调越差。虽然靠人一轮轮给反馈最终也能收敛到一个过得去的结果，但这背离了“让 Agent 自己把音效调对”的初衷。

问题卡在哪里？在视觉任务里，模型可以自己看一眼渲染结果，发现哪里画歪了再去改代码；但目前主流的多模态模型大多偏重视觉而非全模态感知，面对音频时，模型很难靠自己“听”出合成音哪里刺耳、哪里假。

为了补上这个反馈回路，我们试着给它外挂判别器——比如让 MLLM 分别给参考音频和合成音频生成 caption，再对照 ground-truth caption 找出差异，指导下一轮修改。但实际跑下来，无论是模型打分还是特征相似度，都很难客观反映真实听感的优劣，迭代过程中甚至会出现“指标刷上去了、声音却更怪了”的 reward hacking。

## 这是个数据问题吗？

几轮折腾下来，Agent 自己还是听不太准。不过回头一看，我们在复刻这些音效的过程中，手里倒是攒下了一批成对的样本：一段参考原声，加上一份能把它还原个大概的 Python 代码。

在这次 Vibe Coding 井喷之前，很少有人拿 Python 这类编程语言去系统性地复刻现实音效。Agent 写不好音效代码，很大程度上或许也受限于它根本没见过多少“声音到代码”的对照样本。既然如此，不如就从手头这几对开始，试着搭一个数据集——我们把代码、参数和生成的音频放进同一条记录，整理成了这份[数据格式](https://github.com/eniac-xi-wang/Code2Audio/blob/main/docs/dataset.md)。

当然，真要把这件事做成可扩展的数据集，眼前还有两个没解决的难题：

- **难以标准化**：为了还原不同音效，过程中用到了五花八门的合成思路和模型。在纯代码生成音频这个方向上，目前还没有像 SVG 那样统一的描述格式，很难直接铺开成 scalable 的数据集。
- **缺少可靠评价**：和自我迭代时遇到的困境一样，目前依然没有一个贴合真实听感的自动评价指标；而引入人在环路（human-in-the-loop）来做筛选和评估，成本与效果也还没有验证清楚。

## 总结

和许多 RSI（自我迭代优化）方向的探索一样，我们本质上是把一个“创作问题”转化成了一个“优化问题”。只要有人在环路里不断给反馈、指方向，模型就能一轮轮把代码修到听感过关；但一旦脱离人类反馈，受限于当前模型的听觉感知能力，又缺少一条可靠的 verify pipeline，这套闭环就很难自己跑出令人满意的结果。
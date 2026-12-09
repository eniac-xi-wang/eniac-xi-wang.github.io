---
title: "StreamTeller: Prediction-Guided Visual Memory for Streaming Video Understanding"
slug: streamteller
date: 2026-04-07
author: Qinian Wang
category: 研究手记
summary: 一段视频里，如果只能留下很少的视觉 token，该留哪几个？我们试着让 V-JEPA 先猜一遍，把预算多留给那些从前面几帧猜不出来的地方。
cover: assets/streamteller-teaser.png
links:
  - "[GitHub](https://github.com/eniac-xi-wang/StreamTeller)"
  - "[Project page](https://eniac-xi-wang.github.io/StreamTeller/)"
draft: false
demo: false
featured: true
status: ongoing
sidebar_order: 100
sidebar_only: false
sidebar_title: StreamTeller
sidebar_url: https://eniac-xi-wang.github.io/StreamTeller/
---
![左侧为 StreamTeller 的打分、编码流程与 token 保留率曲线。右侧按时间对齐机械臂抓放方块的七帧画面、预测误差与保留的 patch。此片段早期、近期与末尾的平均保留率分别为 14%、39% 和 100%。](assets/streamteller-teaser.png)

## Why Prediction Error?

在流式视频理解中，随着新的视频帧不断输入，视觉 token 的数量也在持续增长。如果不对历史 token 做压缩，模型的显存开销和推理延迟都会越来越大。因此，FluxMem 这类流式视频理解方法都需要解决一个核心问题：在有限的 memory budget 下，应该保留哪些视觉 token？

当历史 token 的保留比例降到 10% 时，这个问题变得尤为棘手。视频中的信息并不是均匀分布的——有时连续几秒画面几乎静止，有时关键动作只发生在极短的瞬间。如果对每组视频帧采用固定的保留比例，静止背景会占用大量名额，短暂的动作却容易被挤掉。

于是我们换了一个思路：能不能用预测误差来衡量一段视觉信息是否值得保留？直觉上，如果一个区域的视觉表征可以根据过去的画面准确预测，它提供的新信息就比较有限；反过来，如果实际表征和预测结果差异很大，往往意味着这里发生了值得关注的变化。我们正是利用这种差异来筛选历史视觉 token。

## Prediction-Guided Visual Memory

V-JEPA 的训练方式恰好提供了这种能力：根据可见的视频区域，预测被遮挡区域的特征表征。每当新的两帧视频到来时，我们将其作为 masked region，让 V-JEPA 根据历史画面预测这两帧的 patch-level feature，再与 target encoder 提取的实际特征进行比较。由此得到的 prediction error map，反映了各个空间位置有多难被历史信息预测。

拿到误差图后，可以直接用来筛选 Qwen 的视觉 token。这得益于一个自然的网格对齐：V-JEPA 和 Qwen 在时间维度上都以两帧为一组进行处理；在空间维度上，只需将 V-JEPA 输入的高和宽分别设为 Qwen 的一半，V-JEPA 的 patch grid 就能与 Qwen 经过 spatial merge 后的视觉 token grid 一一对应。整个过程无需额外训练，也不需要引入新的特征对齐模块。

在时间维度上如何分配 token budget，则交给 t-digest 来解决。我们不为每组视频帧设定固定的保留比例，而是用 t-digest 在线估计历史 prediction error 的分布——例如目标历史保留比例为 10% 时，就取历史误差的第 90 百分位作为动态阈值，只保留高于该阈值的 token。这样不同时刻留下的 token 数量会随内容自适应变化：静止画面只占极少名额，动作密集的时刻则可以保留更多。至于距离当前最近的几帧，仍然完整保留，最后与筛选后的历史 token 一起输入语言模型。

## Seeing What Gets Kept

在相同 token 预算下，人物挥手时，FluxMem 选出的位置较为分散，不少落在了背景里；而 StreamTeller 将预算集中在运动的手臂附近，甚至能大致勾勒出双手的轮廓。

![挥手时的 token 选择。下排左侧为 StreamTeller，右侧为 FluxMem。](assets/wave.gif)

机械臂叠方块时也是如此：StreamTeller 把更多 token 留给了夹爪与方块接触的局部交互区域，而不是静态桌面或底座——当后续问题涉及抓取或堆叠是否成功时，这片极小的区域往往比整幅背景更关键。

![机械臂叠方块时，StreamTeller 与 FluxMem 在相同预算下保留的位置。](assets/stack.gif)

Prediction error 并不直接衡量一个 token 对下游问题的重要性，但从这些结果来看，它确实能把预算留给视频中真正发生变化的局部区域。尽可能保留动态的信息

## Experimental Results

我们在 OVO-Bench 上评估了 StreamTeller，分别以 Qwen3.5 和 Qwen3-VL 作为底座模型，与 FluxMem、HERMES 和 SimpleStream 进行比较。

![OVO-Bench 各子任务准确率，含 FluxMem、HERMES、SimpleStream 和两种 StreamTeller 配置。](assets/ovo-bench.png)

从结果来看，StreamTeller 的提升主要体现在实时感知和部分历史记忆任务上。在实时感知任务中，两个配置的 Real-Time Avg 分别达到 71.79% 和 70.23%，优于 FluxMem（67.95%）和 HERMES（66.10%）；其中基于 Qwen3.5 的版本在 OJR 上达到 78.22%（比 FluxMem 高出 14.09 个百分点），基于 Qwen3-VL 的版本在 ATR 上达到 77.39%。在历史记忆相关的任务中，Qwen3.5 版本在 EPM 上达到 56.57%（FluxMem 为 50.84%），Qwen3-VL 版本在 ASI 上达到 68.24%，两项均为对比方法中的最高分。

这与前面的可视化现象是一致的：当任务依赖具体动作、物体状态变化或短暂交互时，基于 prediction error 的筛选更容易保住关键的视觉信息。

不过，这种优势并未覆盖所有任务。两个配置的 Overall 分别为 63.50% 和 62.13%，高于 FluxMem（61.05%）和 HERMES（59.97%），但仍低于 SimpleStream（66.43%）；其中 HLD 任务只有 16.67% 和 17.74%，拉低了 Backward Avg 的整体表现。

## Trade-offs

StreamTeller 的一个特点是，memory selection 与语言模型本身是解耦的。V-JEPA 负责评估视觉信息的可预测性，多模态语言模型负责理解和回答问题。两部分都可以直接使用预训练权重，因此在更换底座模型时，不需要重新训练 token selection 模块。

当然，引入 V-JEPA 也带来了额外的计算开销。虽然历史视觉 token 数量的减少能够降低语言模型的 prefill 开销，但每次处理新的视频帧时，都需要额外进行 V-JEPA 推理。因此，实际的效率收益还需要结合端到端延迟来评估。

另一方面，HLD 上的结果也反映出 prediction error 作为 memory selection criterion 的局限性。一个区域容易被预测，并不意味着它对未来的问题不重要。大量信息的缺失，似乎确实会引发较高的幻觉率。

可以说，Prediction error 更擅长压缩的是「视频中发生了什么变化」，而不是「未来的问题需要什么信息」。如何在有限的 memory budget 下同时保留动态变化和长期稳定的视觉信息，是这套方法接下来值得探索的方向。

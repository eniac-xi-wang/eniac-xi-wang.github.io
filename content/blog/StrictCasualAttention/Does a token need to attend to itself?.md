---
title: "Strict Causal Attention: Does a token need to attend to itself?"
slug: strict-causal-attention
date: 2026-11-17
author: Qinian Wang
category: 研究手记
summary: 如果把自回归 Transformer 的因果掩码收紧为严格下三角（j < t），禁止 token 注意自身，会发生什么？本文从这一简单改动出发，追踪了它在多尺度语言建模上的表现、对隐式门控与 BOS Attention Sink 的影响，以及 Attention 与 FFN 的功能分工；并进一步借由经典 Transformer 中 Cross-Attention 的读写分离视角，探讨了 Q/KV 解耦、多模态参数共享与 Looped Attention 等延伸方向。
cover: assets/causal-attention-masks.svg
links:
  - "[GitHub](https://github.com/eniac-xi-wang/strict-causal-attention)"
  - "[Project page](https://eniac-xi-wang.github.io/strict-causal-attention/)"
draft: false
demo: false
featured: true
status: ongoing
sidebar_order: 100
sidebar_only: false
sidebar_title: Strict Causal Attention
---
## Does a token need to attend to itself?

在 Transformer 里，一个 token 真的有必要 attend to itself 吗？

我们对下图所示的 causal attention mask 都很熟悉：每个 token 可以看到自己和之前的所有 token，但不能看到未来。不能看未来很好理解，但为什么一定要看到自己？

![[causal-attention-masks.svg]]

Transformer 本身就有 residual connection。当前 token 的信息本来就在 residual stream 里，attention 只需要负责从历史中取回有用的信息就够了。

基于这个直觉，我们做了一个极简的改动：把 causal mask 的对角线也去掉。原来的 attention 范围是 $j\leq t$，现在变成 $j<t$，我们称之为 **strict causal attention**。

除此之外，模型结构保持不变。当前位置仍然产生 query，仍然保留自己的 residual，也仍然负责预测下一个 token；唯一的区别是，它不能再读取自己的 key 和 value。另外，每个文档窗口的第一个 token 没有历史可读，实现中会在输出投影之后将该位置的 attention 分支置零（连同投影 bias 一起清掉），只保留 residual path。

这个改动几乎不改变模型结构，也不需要专门实现新的 attention kernel：

- **FlashAttention**：对于长度为 $T$ 的序列，只需取 $Q$ 为位置 $2, \dots, T$，$K, V$ 为位置 $1, \dots, T-1$（保留各自原有的 position encoding），在这两个序列上直接做标准的 causal attention，等价于原序列的 strict causal mask。实际训练采用 FlashAttention 的右下角对齐：每个文档窗口保留全部 $T$ 个 query，只提供前 $T-1$ 个 KV，同一序列内的各个窗口互不干扰。
- **Linear Attention**：在未归一化的点积形式下，用状态矩阵 $S_t$ 累加前 $t$ 个位置的 KV：
  $$
  S_0=0,\qquad S_t=S_{t-1}+v_t k_t^\top.
  $$
  两种写法只差一个状态下标：
  $$
  \begin{aligned}
  A_t^{\mathrm{van}} &= S_t q_t = \sum_{j=1}^{t}(q_t^\top k_j)v_j,\\
  A_t^{\mathrm{strict}} &= S_{t-1}q_t = \sum_{j=1}^{t-1}(q_t^\top k_j)v_j.
  \end{aligned}
  $$
  只需把原本的“先写后读”改为“先读后写”，就能直接切换为 strict causal attention。

改动比较简单，但实验结果比预想的更有意思。

## What do we lose by removing the diagonal?

在看实验结果之前，我们先从数学上分析，去掉 self-attention 里的“self”到底损失了什么。

假设当前位置的 residual stream 是 $x_t$，经过 normalization 后得到 $h_t$，然后照常计算 Q、K、V：

$$
q_t=W_Qh_t,\qquad k_t=W_Kh_t,\qquad v_t=W_Vh_t.
$$

记 $s_{tj}$ 为 query 和 key 之间最终进入 softmax 的分数（对于标准 scaled dot-product attention 即 $q_t^\top k_j/\sqrt{d_k}$，实验中使用了 QK-Norm，但不影响以下推导）。固定同一个 attention head 的输入和参数，只改变 mask。设普通 attention 分给当前位置自身的权重为 $g_t$：

$$
g_t=
\frac{\exp(s_{tt})}
{\exp(s_{tt})+\sum_{j<t}\exp(s_{tj})}.
$$

只要前面至少有一个历史 token，vanilla 分给历史的总权重就是 $1-g_t$。对任意历史位置 $j<t$，去掉对角线后的 softmax 权重变为：

$$
a_{tj}^{\mathrm{strict}} =
\frac{\exp(s_{tj})}{\sum_{i<t}\exp(s_{ti})}
= \frac{a_{tj}^{\mathrm{van}}}{1-g_t}.
$$

所有历史位置除以同一个归一化常数，它们之间的相对权重保持不变。因此，vanilla attention 的输出可以写成：

$$
A_t^{\mathrm{van}}
=g_tv_t+(1-g_t)A_t^{\mathrm{strict}},
$$

两者的差值为：

$$
A_t^{\mathrm{van}}-A_t^{\mathrm{strict}}
=g_t(v_t-A_t^{\mathrm{strict}}).
$$

这个分解揭示了一个关键事实：vanilla attention 隐式地做了一个 gating——当前 token 可以根据自身和上下文，动态决定有多少输出取自自己，多少取自历史。

而 strict attention 失去了这个选择权，必须把全部 attention weight 分配给历史。以序列的第二个 token 为例：在 strict attention 下，它只能看到第一个 token，无论 query 是什么，softmax 结果恒为 1，读到的永远是 $v_1$；而在 vanilla attention 中，它至少还能在 $v_1$ 和 $v_2$ 之间权衡。

尽管 residual connection 会把当前 token 的信息保留下来：

$$
z_t=x_t+W_OA_t,
$$

但“保留 $x_t$”和“在 attention 内部按上下文门控混合当前与历史信息”并不是一回事。从单头局部表达能力来看，strict attention 确实丢失了一项能力，因此我们原本预期它会掉点。

## Unexpected results

我们在 FineWeb-Edu 上从头训练了五档 GPT-2 风格的模型，采用 Chinchilla 配置，上下文长度均为 2048；参照 Qwen3 预训练设置，在 Q 和 K 前额外加入了 RMSNorm 以增强训练稳定性。

结果出乎意料：在 FineWeb-Edu 验证集上，跨多个随机种子与模型尺度，strict 的 PPL 反而略低于 vanilla；迁移到未训练过的 C4 验证集上也是如此。以 1.6B 模型为例，FineWeb-Edu 上的 PPL 从 12.201 降至 12.180，C4 上从 20.236 降至 20.211。

![五个模型尺度上，strict 相对 vanilla 的 PPL 降幅。FineWeb-Edu 和 C4 的所有配对降幅都在 0 到 0.83% 之间。|677](assets/validation-ppl.svg)

*纵轴为相对 vanilla 的 PPL 降幅，分别展示在 FineWeb-Edu 与 C4 上的验证结果。*

这一差距会随着训练推进不断缩小。以 800M 模型为例，训练到 5 亿 token 时，vanilla 的验证 PPL 比 strict 高 0.46；到 157.7 亿 token 时，差值收窄到 0.024——即使考虑整体 loss 的自然下降，这一相对优势依然在持续收敛。五个尺度上的整体趋势也呈现同样的收敛特征。

![五个模型尺度在 FineWeb-Edu 上的验证 PPL 差值随训练 token 数的变化，横纵轴均为对数刻度。](assets/multiscale-delta-ppl-loglog.svg)

*从 5 亿训练 token 起，每个点取同一步的验证 PPL 差值（vanilla - strict）。为在运行中段进行检查额外增加了若干验证点*

在下游任务上，我们在 HellaSwag、PIQA、ARC-Easy、ARC-Challenge、WinoGrande 和 BoolQ 上进行了 zero-shot 评测（六项等权，两颗种子取平均）。从 100M 到 800M，strict 相比 vanilla 的分数变化依次为 −0.30、+0.35、−0.53 和 +0.35 个百分点，没有呈现出一致的方向性差异。

一个从局部表达能力来看更受限的 attention，在实际训练中不仅没有变差，PPL 反而略有改善。这背后的机制是什么？

## Functional Division and Attention Sink

### Exclusive Self Attention (XSA)

[Exclusive Self Attention (XSA)](https://arxiv.org/html/2603.09078v1#S3) 提供了一个直接的理论视角。XSA 的作者观察到，attention output 往往与当前位置的 value 向量具有较高的余弦相似度，并由此提出：Transformer 的 attention 与 FFN 应当有更明确的分工——attention 负责 contextual modeling，FFN 负责 point-wise feature transformation。

XSA 没有修改 mask，而是从 attention output 中投影掉沿自身 value 方向的分量。对非零的 $v_t$，定义投影矩阵

$$
P_t=\frac{v_tv_t^\top}{\lVert v_t\rVert_2^2}.
$$

将前面对 vanilla attention 的分解代入 XSA 的公式：

$$
\begin{aligned}
A_t^{\mathrm{XSA}}
&=(I-P_t)A_t^{\mathrm{van}}\\
&=(I-P_t)
\left\lbrack g_tv_t+(1-g_t)A_t^{\mathrm{strict}}\right\rbrack\\
&=(1-g_t)(I-P_t)A_t^{\mathrm{strict}}.
\end{aligned}
$$

两者都消除了 attention output 中直接来自当前位置的 $g_tv_t$：strict attention 从信息来源侧直接切断对角线，XSA 则在输出空间中将其投影剔除。区别在于，XSA 还会移除历史信息中与 $v_t$ 平行的分量，同时保留了原始 softmax 的缩放系数 $1-g_t$；strict attention 则保留历史信息的全部方向，并重新归一化其权重。

XSA 在多个尺度上同样观察到了语言建模性能的提升。结合我们的实验，两条路径共同印证了同一个结论：Transformer 并不需要 attention 承担过多的 point-wise transformation，这类计算交给 residual stream 和 FFN 更为合适。

### Attention Sink

然而，拿掉对角线不仅剔除了 $v_t$，也拿掉了原本由 $1-g_t$ 承担的隐式 gate。模型是如何补上这个门控功能的？

我们在训练早期的 50M 和 100M 模型上观察了 attention pattern。两类模型都出现了明显的 attention sink，但程度不同：在 100M 模型中，从位置 1 到 31，strict attention 分配给 BOS token 的平均权重始终高于 vanilla。

![100M 模型中，strict 分给 BOS 的注意力曲线在位置 1 到 31 都高于 vanilla。下方是对应的两张注意力热力图。](assets/bos-attention-32.svg)

*同一批 64 篇 FineWeb-Edu 文档，各取前 32 个位置，对所有层和 attention heads 取平均。*

将输出按 BOS 与其余历史位置拆开：

$$
b_tv_{\mathrm{BOS}}
+
(1-b_t)A_t^{\mathrm{history}\setminus\mathrm{BOS}},
$$

其中第二项是除 BOS 外其余历史位置重新归一化后的加权平均。当 BOS 的 value 经过输出投影后接近零时，$1-b_t$ 就近似充当了一个控制历史信息注入强度的 gate。

这一点也与 XSA 形成呼应——XSA 保留了对角线权重却移除了自身 value 方向的输出，本质上也是把自身位置当作了隐式的 attention sink。这说明 Self-Attention 的对角线原本就在充当信息门控通路；直接丢弃对角线后，模型会通过向 BOS 分配更高权重来重建这一门控机制，从而表现出更强的 Attention Sink。

## From Classic Transformer to Cross-Attention

Strict causal attention 本身只是一个极小的改动，但它带来的视角转换更有启发意义。要看清这一点，不妨回到最经典的 Encoder-Decoder Transformer 架构：

![经典的 Encoder-Decoder Transformer 架构（源自 Attention Is All You Need）。](assets/transformer-architecture.png)

在经典结构中，左侧的 Encoder 负责把输入序列编码为表示，右侧的 Decoder 则通过 Masked Self-Attention 读取已生成部分，再通过 Cross-Attention 从 Encoder 中提取上下文。

而在 vanilla Decoder-Only 模型中，每个 token 既要产生 query 去读 KV，又要产生自己的 KV 供自己和未来读取——自读与他读混在了一起。一旦去掉对角线，这种混合就被打破了：当前位置的 query 只负责读取过去，而当前位置产生的 key 和 value 只负责写给未来。将这一层的 Q、K、V 视为独立变量，就有：

$$
\frac{\partial A_t^{\mathrm{strict}}}{\partial k_t}=0,
\qquad
\frac{\partial A_t^{\mathrm{strict}}}{\partial v_t}=0.
$$

当前位置的 attention 输出不再直接依赖它自己产生的 KV（自身 KV 仅通过未来 token 的读取获得梯度，当前信息则通过 query 和 residual 参与预测）。这直接引出一个值得深入验证的优化问题：当同一个位置既要读自己的 KV、又要为未来生成 KV 时，两个目标之间是否存在梯度干扰？将读写彻底分离，是否能让模型更高效地组织历史信息？

从架构视角看，strict causal attention 实质上把 Self-Attention 还原成了一种特殊的 **Cross-Attention**：**Query 来自当前位置（Decode），KV 来自同一条序列的历史编码（Encode）**。

在这个视角下，经典架构中 Encoder 与 Decoder 在单层结构上的界限被统一起来了——传统的 Decoder-Only 架构表面上只有 Decoder，实际上是把 Encode 和 Decode 压进了同一套复用参数里同步进行。近年来如 YOCO 等探索 Q 与 KV 分离的工作，也正是顺着这条“读写分离”的脉络走出来的。

从这个“Cross-Attention”出发，两个延伸方向也就自然而然地浮现出来。

### Rethinking Multimodal Attention

回顾多模态大模型的两条主流路线，恰好能对应上前面讨论的两种 Transformer 形态：Flamingo 像经典 Encoder-Decoder 一样，额外引入 Cross-Attention 层让文本去读取视觉特征；LLaVA 则像标准 Decoder-Only 一样，把视觉 token 直接拼进语言模型的 causal 序列里。

站在 strict causal 即 Cross-Attention 的视角下，一个参数共享的折中方案变得非常自然：**Visual Token 不必进入 Causal 序列，只需作为无因果约束的 token，直接通过原生 FFN 编码到每一层的 KV 中，再由文本 Query 通过 Cross-Attention 去提取视觉信息。** 这样既保留了全参数共享的简洁性，又避免了把图像 patch 硬塞进自回归序列带来的冗余计算。

近期工作 [StreamChat](https://arxiv.org/abs/2412.08646) 也采取了类似的思路，通过 cross-attention 让语言模型在 decoding 过程中不断读取新到达的视觉信息；区别在于 StreamChat 使用了独立的 visual FFN 来更新视觉表示，而上述方案直接复用了语言模型自身的 FFN。

### Looped Attention

另一个直接受益于“读写分离”的方向是 Looped Attention。在传统 Looped Transformer 中，随着网络在层间循环，不断更新的历史 KV 该如何覆盖或保留一直是个棘手的问题。

在 Strict Causal Attention 下，这个问题迎刃而解：既然历史 KV 本质上是已经编码好的“Encoder 状态”，而当前位置的 Query 只是读取请求，我们就可以先把历史 KV 固定下来——当前位置用自己的 query 读一次历史、更新自身表示，再用更新后的表示生成新的 query，去读同一份历史 KV。整个过程就像先提出一个问题，根据拿到的线索，再决定下一个问题应该问什么。

我们用一个 12 层的 Looped Transformer 做了初步验证，将中间 4 层分别设为只走 1 轮、用同一组参数走 4 轮（共用第一轮写下的历史 KV），以及走 4 轮且每轮各自维护一份历史 KV。三组模型均在去重版 The Pile 上训练了 4B token：

- **验证 PPL**：单轮为 10.68；四轮共用历史降至 10.50；四轮各自维护历史进一步降至 10.34。
- **下游任务**：我们在 11 个数据集、共 26,447 道题上做了 zero-shot 评测（各任务等权，ARC-Easy 与 ARC-Challenge 先取平均后合算一项）：

| 任务（%）         |    单轮 | 四轮，共用历史 | 四轮，各自维护历史 |
| ------------- | ----: | ------: | --------: |
| 任务平均          | 42.59 |   43.74 |     44.31 |
| COPA          | 63.00 |   67.00 |     68.00 |
| HellaSwag     | 31.56 |   32.48 |     32.50 |
| LAMBADA       | 32.60 |   34.60 |     34.91 |
| OpenBookQA    | 28.40 |   28.00 |     29.00 |
| PIQA          | 62.62 |   63.44 |     64.53 |
| RACE          | 29.00 |   28.23 |     28.90 |
| SciQ          | 61.00 |   62.90 |     65.10 |
| ARC-Easy      | 38.80 |   38.80 |     39.52 |
| ARC-Challenge | 22.44 |   22.95 |     23.38 |
| Social IQa    | 36.80 |   38.54 |     38.13 |
| WinoGrande    | 50.28 |   51.38 |     50.59 |

从单轮到四轮，即便一直读取第一轮写下的静态历史，平均分依然提升了 1.16 个百分点；而每轮各自维护历史又额外提升了 0.57 个百分点（各任务表现有升有降，例如 SciQ 从 62.90% 升至 65.10%，WinoGrande 则从 51.38% 回落到 50.59%；两种四轮设置的平均分差按题配对抽样得到的 95% 置信区间为 −0.24 到 +1.38 个百分点）。这表明“深层次的历史编码”与“多轮查询计算”各自带来了独立的增益。

## Summary

拿掉 causal mask 的对角线是一个几乎零成本的改动——无论是 FlashAttention 的 Q/KV 错位还是 Linear Attention 的先读后写，都无需定制新算子。尽管它在局部上拿掉了对自身 value 的隐式门控，但在多个尺度上的实验表明，strict causal attention 不仅没有损害语言建模性能，反而带来了轻微且稳定的 PPL 改善。结合 XSA 与 BOS Attention Sink 的观察，这验证了 Transformer 中 Attention 专注上下文检索、FFN 与残差流承担局部变换的功能分工，也揭示了 Attention Sink 作为隐式门控的代偿作用。

更进一步，strict causal attention 让自注意力回归了经典 Transformer 中 Cross-Attention 的本质：Query 负责向过去提问，KV 负责为未来编码。正是这种“读写分离”的视角，让我们能够更自然地重新审视 Q/KV 解耦、参数共享的多模态编码，以及无需纠结历史状态覆写的 Looped Attention。

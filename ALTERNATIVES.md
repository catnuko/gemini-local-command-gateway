# 其它方案与适用场景

本次会话评估过但**未采用**的方案。记录它们各自适合什么场景，方便将来按需求切换。

---

## 1. 桥接方案（让云端 AI 连本机 MCP）

| 方案 | 适用场景 | 为什么不采用 |
|---|---|---|
| **MCP SuperAssistant 扩展**（当前所用底座） | 浏览器内直接注入工具卡片；ego/Chrome 侧边栏 | 企业版 Gemini UI 选择器失效，需打补丁；但作为 proxy 底座可用 |
| **LocalMCP** (`ssesweb/local-mcp`, 369⭐) | 想要带 GUI 权限开关、自助隧道、多 agent 编排的成品；对 shell 只需受控子集 | 自带护栏默认 `ALLOW_SHELL/SHELL disabled`，写/shell 工具是空壳；需 Node≥24；整套体系与自建 proxy 重复 |
| **GemBridge** (`mingzi206-gh/GemBridge`, 719⭐) | 走 OAuth 2.1 + DCR 动态注册、2min 配对码的个人版 Gemini 场景 | 只支持 DCR，无静态 client 预注册；`/mcp` 强制 Bearer，无匿名模式；与企业 admin 静态配置不匹配 |
| **Gemini-Bridge / gemini-web-mcp** | 用浏览器扩展读取 Gemini 网页内容、存图、跑 prompt（AI 当 client） | 方向相反——它们把 Gemini 包装成 MCP server 给别人调，我们要的是 Gemini 调本机工具 |
| **agx 类反代** | — | 用户明确排除反代类方案 |

### 关键区分：谁调用谁

- **本项目**：Gemini（client）→ 本机 MCP（server）。
- **gemini-web-mcp / Gemini-Bridge**：外部 agent（client）→ Gemini 网页（被包装成 server）。

方向相反，不可互换。

---

## 2. 认证方案（解决公网裸奔）

| 方案 | 适用场景 | 为什么不采用 |
|---|---|---|
| **无认证 + 随机子域**（当前） | 个人使用、能接受风险、靠日志事后追溯 | 挡批量扫描，挡不住定向；持 URL 者可完全控制本机 |
| **Cloudflare Access 邮箱 PIN** | 浏览器交互式登录场景 | Gemini 是服务端连接，完不成交互登录，会把自己挡死 |
| **CF Access Service Token** | 支持自定义 header 的 MCP 客户端 | Gemini 连接器只有「无 / OAuth 2.0」，**没有自定义 header 选项**，Service Token 用不了 |
| **自建 OAuth 2.0 网关**（大阪 1核1G 小机） | 真正需要认证；小机做 client_credentials 签发 + Bearer 校验，CF 只信托小机 IP | 用户暂选不加认证；留作方案 B，需小机 SSH + 系统信息 |
| **`@imajeure/mcp-shell`** | 想要自带 Bearer token + 默认拒绝命令白名单的 shell server | 换成它会改变工具契约（工具名/参数），需重配 Gemini；当前用自建裸管道 |

> 认证方式的硬约束：Gemini admin 连接器只支持「无」和「OAuth 2.0」两种。任何依赖自定义 header 的认证（Service Token、API Key）都不可行。

---

## 3. Shell 执行器方案

| 方案 | 适用场景 | 为什么不采用 |
|---|---|---|
| **自建 `shell-server.mjs`**（当前） | 只需单条命令执行；要完全掌控日志与行为；不引新依赖 | — |
| **`g0t4/mcp-server-commands`** (181⭐) | 想要社区成熟实现、支持 stdin | 自带安全策略与我们要的"公网全开"冲突；需重配工具 |
| **`@mako10k/mcp-shell-server`** | 要 PTY 终端会话、超时、输出上限、Bubblewrap 沙箱 | 18 个工具太重；Bubblewrap 是 Linux 机制，Windows 用不上 |
| **`super-shell-mcp`** | 要命令白名单 + 审批机制、跨平台 | 审批流与 Gemini 全自动调用冲突 |
| **LocalMCP 自带 shell** | 见上 | 服务端默认禁用 |

> 自建的代价：只有单条命令执行，没有终端会话/输出上限/沙箱。对当前用法（echo / 脚本）基本无感。

---

## 4. Agent 安全运行时

| 方案 | 适用场景 | 为什么不采用 |
|---|---|---|
| **OpenShell** (`ai-openshell/openshell`, Apache-2.0, CNCF, Rust) | 在**你控制的宿主**上跑 Claude Code / Codex 等自主 agent，用 YAML 策略 + 内核沙箱 + Supervisor 管文件/网络/进程/MCP 出站 | 见下方调查结论——**能对接但代价大**，且会与"全盘"目标冲突 |

### 4.1 OpenShell 对接调查（2026-12-21）

早前判断"方向反了、用不上"是**错误的**，查证仓库后修正：

| 早前说法 | 事实 |
|---|---|
| 不暴露 exec 工具给外部 MCP 客户端 | ❌ Gateway 提供 `/mcp`，CLI 有 `openshell mcp serve` |
| agent 只能当 client，方向反了 | ❌ 有 TS/Python/Go/Rust SDK，宿主程序可直接 `client.sandbox.exec(name, ['/bin/sh','-c',cmd])` |
| 只是 agent 运行时不是工具 | ❌ 两者都是：既是运行时，也能当 MCP server 被外部调用 |

**唯一对接点**：把 `shell-server.mjs` 从裸 `exec` 改薄成 SDK 客户端。Gemini 调 `shell.run_command` → 命令在 Linux 沙箱执行，而非 Windows 本机。隔离靠内核：Landlock 管文件白名单、网络默认拒绝（binary + endpoint 双匹配）、非 root 进程 + seccomp。

**三个硬约束**：

1. **与"全盘"目标冲突**：策略明确拒绝 `read_write: [/]`，必须写白名单，全目录不可写。
2. **只覆盖 shell 半边**：`test-fs.*` 是独立 filesystem server 直读 `C:/`，不走 OpenShell。全覆盖需把整个 proxy 搬进沙箱。
3. **重量级**：需 Docker/Podman + WSL2（Windows 上标 experimental）+ gateway + OIDC token + policy YAML。

**定位**：它解决"调用后能干什么"（爆炸半径），不解决"谁能调用"（入口）。公网无认证端点仍在，任何人仍可调用——只是被调用后困在沙箱里。与认证（OAuth 网关）互补，不替代。

| 选项 | 做法 | 评价 |
|---|---|---|
| A | 只把 shell 执行塞进 OpenShell 沙箱，fs 保持现状 | 中等改动，覆盖最危险的一半；放弃"全盘" |
| B | proxy + fs + shell 全搬进沙箱 | 全覆盖，最接近正解；改动最大 |
| C | 先做大阪 OAuth 网关堵入口，OpenShell 暂缓 | 最小改动，性价比最高 |
| D | C + A 组合 | 完整方案，工作量叠加 |

当前选择：**C 先行**。入口是最大风险，先堵入口；OpenShell 是纵深防御第二层，入口收住后再上。

---

## 5. 隐藏地址方案

| 方案 | 适用场景 | 效果 |
|---|---|---|
| **随机长子域**（当前，`mcp-<hex>.<domain>`） | 挡批量扫描器 | 大幅降低被扫到的概率；挡不住针对性攻击 |
| **旧地址返回 404**（当前） | 让泄露的旧链接失效 | 已配；彻底干净需删 DNS 记录（需 CF API token） |
| **删 DNS 记录** | 想从被动 DNS 里清除 | cloudflared 只能增不能删，需 CF API token 或控制台 |

> 地址会出现在证书透明日志（CT）和被动 DNS，换地址是纵深防御一环，不是根治。

---

## 6. 决策速查

| 需求 | 推荐 |
|---|---|
| 只是个人用，能接受风险 | 当前方案（随机子域 + 日志） |
| 要真正认证 | 方案 B：大阪机 OAuth 网关 |
| 要终端会话/沙箱（且换工具契约 OK） | `@mako10k/mcp-shell-server` 或 OpenShell |
| 要成品 + GUI 权限开关 | LocalMCP（但要接受它的护栏） |
| 要跑自己的 agent 集群 | NVIDIA OpenShell |
| 要把 Gemini 当 MCP server 用 | gemini-web-mcp / Gemini-Bridge（方向相反） |

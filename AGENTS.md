# AGENTS.md — 给所有会话与 Agent 的项目速览

> 任何 agent 接手本项目，**先读完本文件**，再看具体代码。目标是让 Google 企业版 Gemini 通过公网 MCP 端点调用本机 shell / 文件系统。

## 1. 一句话定位

把本机 MCP 工具（shell 执行 + 全盘文件读写）通过 Cloudflare 命名隧道暴露成公网 MCP 端点，供企业版 Gemini 原生连接器调用，并全程记审计日志。

**安全现实**：这是一个**公网 + 无认证 + 全盘读写 + shell** 的端点。任何拿到 URL 的人可完全控制本机。日志只做事后追溯，不拦人。改动前务必意识到这一点。

## 2. 架构与数据流

```
Gemini 会话 (企业版)
   │ 工具调用
   ▼
连接器 LocalCommand-GW  (Gemini admin 配置，指向公网 URL)
   │  https://<MCP_HOSTNAME>/mcp
   ▼
Cloudflare 边缘  ──注入 cf-connecting-ip / cf-ray / cf-ipcountry──┐
   │                                                            │
   ▼                                                            ▼
命名隧道 your-tunnel  →  http://[::1]:3006        access.jsonl (IP/UA)
   │
   ▼
mcp-superassistant-proxy 0.1.9 (streamableHttp, 已打补丁)
   │ tools/call                          ──► operations.jsonl (工具名/参数/结果)
   ▼
config.json 中两个 server:
   ├─ test-fs  → @modelcontextprotocol/server-filesystem 2.4.3  (C:/ 全盘, 无 --read-only)
   └─ shell    → shell-server.mjs  →  shell.run_command  ──► shell.jsonl (命令/退出码)
```

## 3. 组件清单（本仓库内容）

| 路径 | 作用 | 是否第三方 |
|---|---|---|
| `gateway/shell-server.mjs` | 自建 stdio MCP server，暴露 `shell.run_command` | 自研 |
| `gateway/lib/auditLog.js` | 审计日志写入（access / operations） | 自研 |
| `gateway/autostart.js` | 开机自启：detached 拉起 proxy + cloudflared，带防重 | 自研 |
| `gateway/config.template.json` | proxy 的 MCP server 配置模板（含占位符） | 模板 |
| `gateway/start-gateway.vbs.template` | 静默启动脚本模板 | 模板 |
| `cloudflared/config.template.yml` | 隧道 ingress 模板 | 模板 |
| `scripts/setup.js` | 用环境变量渲染上述模板为实际配置 | 自研 |
| `patches/proxy-1-access-log.patch` | 给 proxy 注入 HTTP 访问日志中间件 | 补丁 |
| `patches/proxy-2-operation-log.patch` | 给 proxy 注入 tools/call 操作日志 | 补丁 |
| `patches/extension-enterprise-gemini.patch` | 让 SuperAssistant 扩展适配企业版 Gemini UI + 默认 streamable-http | 补丁 |

## 4. 依赖的第三方组件（不在本仓库，由 npm 安装）

| 组件 | 版本 | 来源 | 备注 |
|---|---|---|---|
| MCP SuperAssistant Proxy | 0.1.9 | `@srbhptl39/mcp-superassistant-proxy` | 需打 proxy-1 / proxy-2 补丁 |
| MCP Filesystem Server | 2.4.3 | `@modelcontextprotocol/server-filesystem` | 独立装到 `fs-runtime/` |
| MCP SDK | 1.32.3 | `@modelcontextprotocol/sdk` | shell-server 用 |
| MCP SuperAssistant 扩展 | — | `MCP-SuperAssistant` (商店版/源码) | 需打 extension 补丁并构建 `dist/` |
| cloudflared | 2026.10.7 | `C:\Program Files (x86)\cloudflared\` | 系统已装 |
| Node | 22.x | WorkBuddy 内置 | 路径见 `MCPGW_NODE` |

## 5. 关键机制（agent 必须理解）

1. **链路两端不同 IP**：本地 proxy 看到的 `req.ip` 永远是 `::1`（隧道落地）。真实来源靠 CF 注入的 `cf-connecting-ip` / `cf-ipcountry` / `cf-ray`。
2. **cf-connecting-ip 是 Google 服务端出口 IP**，不是组织里某个具体用户。组织所有用户共用，无法定位个人。
3. **工具名格式**：`<config key>.<tool name>`。`config.json` 的 key `shell` + 工具 `run_command` = `shell.run_command`。
4. **工具权限坑（踩过）**：Gemini admin 里新工具默认「继承 = 拒绝」。连接器重建或工具数变化后，必须到「管理访问权限」把全部工具设为纯「允许」并保存。「安全时允许」仍会 403 / 退出码 4。
5. **连接器 URL 不可原地改**：详情页 `edit_params` 禁用。改 URL 只能重置/删除后重建，会短暂断链 + 需重配工具权限。
6. **组织级停用优先于群组**：admin 里停用连接器后，群组权限无法覆盖，用户侧直接看不到连接器，只能重建。
7. **proxy 只监听 IPv6 loopback** `[::1]:3006`。隧道 ingress 必须写 `http://[::1]:3006`（不是 127.0.0.1）。
8. **端口检测不能用 `netstat -p tcp`**：不显示 IPv6。用 Node socket 探测（见 `autostart.js`）。

## 6. 审计日志（`logs/`，均 append-only JSONL）

| 文件 | 内容 | 写入方 |
|---|---|---|
| `access.jsonl` | 每个 HTTP 请求的 remoteIp / cfConnectingIp / cfIpCountry / cfRay / UA / mcpMethod / mcpTool | proxy-1 补丁 |
| `operations.jsonl` | 每次 tools/call 或 resources/read 的 tool / args / ok / durationMs / resultPreview | proxy-2 补丁 |
| `shell.jsonl` | 每条命令的 command / cwd / ok / exitCode / stdout 长度 / 耗时 | shell-server.mjs |

排查入口：找 `access.jsonl` 里非 Google IP 或非 `sobi-remote-cli` / `google-adk` UA 的请求，比对 `operations.jsonl` 的命令。

> 注意：`sobi-remote-cli` 和 `google-adk/*` UA 是 Gemini 自己的客户端，不是攻击者。非法 protocolVersion（如 `2026-07-28`）是 Gemini 试新版本号被老 SDK 拒绝后回退，属正常。

## 7. 敏感信息（绝不入库）

- Cloudflare tunnel credentials JSON（`~/.cloudflared/<uuid>.json`）—— 隧道私钥
- `.env` 里的 Firebase API key / PostHog / GA secret（扩展仓库的）
- `logs/*.jsonl` 真实访问日志（含 IP、命令、stdout）
- 真实 `config.json` / `config.yml`（含本机路径、tunnel UUID、hostname）

本仓库只放**模板 + 占位符 + 补丁 + 自研源码**。部署时用 `scripts/setup.js` 生成实际配置。

## 8. 常见操作

| 想做什么 | 怎么做 |
|---|---|
| 改 shell 行为 | 改 `gateway/shell-server.mjs`，重启 proxy（它作为子进程被拉起） |
| 改文件访问范围 | 改 `gateway/config.template.json` 的 `{{FS_ROOT}}`，重跑 setup + 重启 proxy |
| 换公网地址 | 改 CF DNS + `config.template.yml` 的 `{{MCP_HOSTNAME}}` → 重建连接器 → 重配工具权限 |
| 加新工具 | 实现新 MCP server → 加进 config → 重跑 setup → **admin 里把新工具设为允许** |
| 排查谁调了什么 | 看 `logs/access.jsonl` + `logs/operations.jsonl` + `logs/shell.jsonl` |
| 完整重启 | 停 node/cloudflared 进程 → `node gateway/autostart.js`（或重新登录触发 HKCU Run） |

## 9. 开机自启

`HKCU\Software\Microsoft\Windows\CurrentVersion\Run` → `MCPGateway` = `"<node>" "<root>/autostart.js"`。
`autostart.js` 用 detached spawn 拉起 proxy 和 cloudflared，端口/进程防重。

## 10. 其它方案为何没采用

见 `ALTERNATIVES.md`——LocalMCP、GemBridge、OpenShell（第 4.1 节有对接调查）、OAuth 网关、CF Access 等的适用场景与取舍。

## 11. 许可证

本项目原创内容采用 **MITNC-1.0**（MIT + NO CLAUDE，排除 Anthropic 及其关联方，保留 TDM 权利）。SPDX：`LicenseRef-MITNC-1.0`。属 source-available，非 OSI 开源。第三方依赖遵循各自上游许可，本仓库的 patch 不改动上游许可声明。

## 12. 决策原则（给 agent）

- **先对齐再动手**：破坏性/外部动作（重建连接器、改 ingress、重启隧道）先说明方案再执行。
- **最小改动**：只改要求的部分，不主动重构。
- **日志优先**：任何链路问题先看 `logs/`，日志是客观证据。
- **不主动 push**：用户要求才 push；commit 只落本地。
- **中文回复**：用户是中文环境，结论先行、表格化。

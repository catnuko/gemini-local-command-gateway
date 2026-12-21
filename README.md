# Gemini Local Command Gateway

让企业版 Gemini 通过公网 MCP 端点调用本机 **shell 命令** 和 **全盘文件系统**，并全程记录审计日志。

---

## ⚠️ 安全警告

本方案的能力上限是 **公网 MCP + 无认证 + 全盘读写 + shell 执行**。

这类组合等价于把机器的完全控制权交给端点持有者。审计日志只提供事后追溯，**不阻止任何访问**。部署前请自行评估并加固（见 `ALTERNATIVES.md`）。

- 公网地址已随机化（`mcp-<random>.<domain>`）以降低批量扫描命中率，但挡不住定向攻击。
- 证书透明日志（CT）和被动 DNS 会公开子域名——换地址只是纵深防御的一环。
- 若要真正加固，见 `ALTERNATIVES.md` 的 OAuth 网关方案。

**仅在你能接受上述风险的场景使用。**

---

## 它能做什么

| 能力 | 工具名 | 来源 |
|---|---|---|
| 执行 shell 命令 | `shell.run_command` | 自研 `shell-server.mjs` |
| 文件读写/列出/搜索等 16 项 | `test-fs.*` | `@modelcontextprotocol/server-filesystem`（无 `--read-only`） |

典型用法：在 Gemini 里说「用 LocalCommand-GW 的 shell.run_command 跑 `echo hi`」，Gemini 调用工具并把 stdout 返回。

---

## 目录结构

```
.
├── AGENTS.md                          # 给所有 agent 的项目速览（先读这个）
├── README.md                          # 本文件
├── DEPLOY.md                          # 从零复现部署步骤
├── ALTERNATIVES.md                    # 其它桥接/认证/沙箱方案的适用场景
├── gateway/
│   ├── shell-server.mjs               # 自研：shell 执行 MCP server
│   ├── lib/auditLog.js                # 自研：审计日志写入
│   ├── autostart.js                   # 自研：开机自启 + 防重
│   ├── config.template.json           # proxy 配置模板（占位符）
│   └── start-gateway.vbs.template     # 静默启动脚本模板
├── cloudflared/
│   └── config.template.yml            # 隧道 ingress 模板
├── scripts/
│   └── setup.js                       # 用环境变量渲染模板
└── patches/
    ├── proxy-1-access-log.patch       # proxy 访问日志注入
    ├── proxy-2-operation-log.patch    # proxy 操作日志注入
    └── extension-enterprise-gemini.patch  # 扩展适配企业版 Gemini
```

---

## 快速开始

见 [DEPLOY.md](DEPLOY.md)。概要：

1. 安装 Node 22 + cloudflared。
2. `npm install` 三个第三方包到指定位置。
3. 打两个 proxy 补丁。
4. 设置 `MCPGW_*` 环境变量，跑 `node scripts/setup.js` 生成配置。
5. 把 tunnel credentials JSON 放到 `~/.cloudflared/`。
6. 建 Cloudflare 命名隧道 + DNS CNAME。
7. 装扩展（打补丁并构建）或配置 Gemini admin 原生连接器。
8. 把全部工具权限设为「允许」。

---

## 审计日志

| 文件 | 记录什么 |
|---|---|
| `logs/access.jsonl` | 每个请求的来源 IP（含 CF 头）、UA、MCP 方法/工具名 |
| `logs/operations.jsonl` | 每次工具调用的参数、成功与否、耗时、结果预览 |
| `logs/shell.jsonl` | 每条 shell 命令、cwd、退出码、输出长度 |

日志目录由 `MCPGW_ROOT/logs` 决定。

---

## 许可证

本项目采用 **MIT + NO CLAUDE License (MITNC-1.0)**，SPDX 标识 `LicenseRef-MITNC-1.0`。详见 [LICENSE](LICENSE)。

对所有人授予 MIT 式宽松权利（使用、复制、修改、合并、发布、分发、再许可、销售），**唯一排除 Anthropic, PBC 及其关联方**（含其员工、承包商、爬虫、训练/评估流程、Claude 产品与内部研究模型）。同时保留文本与数据挖掘（TDM）权利。

> 注意：MITNC-1.0 因针对特定主体设限，**不属于 OSI 开源协议**，而是 source-available。GitHub 会将其显示为「Other / custom license」。本仓库中的第三方依赖（proxy / filesystem server / SDK / 扩展）仍遵循各自上游许可，MITNC-1.0 只覆盖本项目原创部分。

## 所以这到底是什么关系

- **LocalCommand-GW** = Gemini admin 里的连接器名字（配置入口）。
- **shell-server.mjs** = 本机真正执行命令的进程。
- **LocalMCP** = 之前测过但没采用的第三方成品（自带护栏，护栏挡住了我们要的能力）。
- **OpenShell** = CNCF 的 agent 安全运行时；能对接（SDK 可下发 exec 到沙箱），但代价大且与"全盘"目标冲突。调查见 `ALTERNATIVES.md` 第 4.1 节。

详见 `AGENTS.md` 第 5、10 节和 `ALTERNATIVES.md`。

# 部署文档（从零复现）

目标：在 Windows 上重建整条链路，使 Gemini 能调用本机 shell / 文件系统。

本文用占位符表示需按你环境替换的值。所有路径在 `scripts/setup.js` 中通过 `MCPGW_*` 环境变量配置。

---

## 0. 环境变量总览

| 变量 | 含义 | 本机原值 |
|---|---|---|
| `MCPGW_ROOT` | 网关工作目录 | `C:/Users/your-user/mcp-gw` |
| `MCPGW_NODE` | node.exe 绝对路径 | `C:/Users/your-user/.workbuddy/binaries/node/versions/22.x.x/node.exe` |
| `MCPGW_CLOUDFLARED` | cloudflared.exe 路径 | `C:/Program Files (x86)/cloudflared/cloudflared.exe` |
| `MCPGW_CF_CWD` | cloudflared 配置目录 | `C:/Users/your-user/.cloudflared` |
| `MCPGW_FS_ROOT` | filesystem 暴露的根目录 | `C:/` |
| `MCPGW_TUNNEL_ID` | 隧道 UUID | `REPLACE-...`（真实值不入库） |
| `MCPGW_HOSTNAME` | 公网 MCP 主机名 | `mcp-<random>...example.com`（真实值不入库） |
| `MCPGW_OLD_HOSTNAME` | 退役的旧主机名（返回 404） | `mcp.example.com` |
| `MCPGW_CWD` | shell 默认工作目录 | `C:/Users/your-user` |

> 表中"本机原值"列已脱敏（用户名/域名/UUID 为占位符）。部署时**必须**按你的环境导出 `MCPGW_*` 变量再跑 setup.js，否则会生成含占位符的无效配置。

---

## 1. 前置依赖

1. **Node 22**（本机用 22.x）。验证：`node -v`。
2. **cloudflared 2026.10.7**，放在 `%ProgramFiles(x86)%\cloudflared\cloudflared.exe`。验证：`cloudflared --version`。
3. **Cloudflare 账号 + 一个已创建的命名隧道**（下文假设隧道名 `your-tunnel`），以及该隧道的 credentials JSON。
4. **企业版 Gemini 管理员权限**（配原生连接器）或 Chrome/ego 扩展加载权限。

---

## 2. 建立目录结构

```bash
set MCPGW_ROOT=C:/Users/your-user/mcp-gw
mkdir %MCPGW_ROOT%
mkdir %MCPGW_ROOT%\logs
mkdir %MCPGW_ROOT%\lib
mkdir %MCPGW_ROOT%\fs-runtime
```

---

## 3. 安装第三方依赖

### 3.1 proxy（主网关）

```bash
cd %MCPGW_ROOT%
npm init -y
npm install @srbhptl39/mcp-superassistant-proxy@0.1.9
npm install @modelcontextprotocol/sdk@1.32.3
```

安装后得到：
- `%MCPGW_ROOT%\node_modules\@srbhptl39\mcp-superassistant-proxy\dist\index.js`
- `%MCPGW_ROOT%\node_modules\@modelcontextprotocol\sdk\`

### 3.2 filesystem server（独立依赖树，避免与 proxy 依赖冲突）

```bash
cd %MCPGW_ROOT%\fs-runtime
npm init -y
npm install @modelcontextprotocol/server-filesystem@2.4.3
```

得到 `%MCPGW_ROOT%\fs-runtime\node_modules\@modelcontextprotocol\server-filesystem\dist\index.js`。

> 为什么独立：filesystem server 的依赖与 proxy 的依赖树不同，混放会冲突。

---

## 4. 打 proxy 补丁（审计日志）

补丁路径以 `dist/` 为根。在 `%MCPGW_ROOT%\node_modules\@srbhptl39\mcp-superassistant-proxy\dist\` 下执行：

```bash
# 先备份
copy gateways\configToStreamableHttp.js gateways\configToStreamableHttp.js.bak
copy lib\mcpServerManager.js lib\mcpServerManager.js.bak

# 应用补丁（仓库 patches/ 目录路径换成你的）
git apply --directory=dist <repo>\patches\proxy-1-access-log.patch
git apply --directory=dist <repo>\patches\proxy-2-operation-log.patch
```

补丁作用：
- `proxy-1`：在 express app 注入中间件，记录每个请求的 IP / CF 头 / UA / MCP 方法。
- `proxy-2`：在 `tools/call`、`resources/read` 分支记录工具名、参数、耗时、结果预览。

> 补丁引用的 `lib/auditLog.js` 路径为 `../../../../../lib/auditLog.js`（从 dist 子目录回 5 层到 `%MCPGW_ROOT%/lib/`）。目录结构必须与此一致。

验证语法：

```bash
node --check gateways\configToStreamableHttp.js
node --check lib\mcpServerManager.js
```

---

## 5. 部署自研源码

把仓库 `gateway/` 下的文件复制/渲染到 `%MCPGW_ROOT%`：

| 仓库文件 | 目标位置 | 说明 |
|---|---|---|
| `gateway/shell-server.mjs` | `%MCPGW_ROOT%\shell-server.mjs` | 可直接使用（路径走 env） |
| `gateway/lib/auditLog.js` | `%MCPGW_ROOT%\lib\auditLog.js` | 可直接使用（路径走 env） |
| `gateway/autostart.js` | `%MCPGW_ROOT%\autostart.js` | 可直接使用（路径走 env） |
| `gateway/config.template.json` | 由 setup 渲染 | 生成 `%MCPGW_ROOT%\config.json` |
| `gateway/start-gateway.vbs.template` | 由 setup 渲染 | 生成 `%MCPGW_ROOT%\start-gateway.vbs` |

渲染配置：

```bash
cd <repo>
node scripts/setup.js
```

检查生成的 `config.json` 中 `command` 指向你的 node.exe、`args` 指向正确的 fs-runtime 和 shell-server.mjs。

---

## 6. Cloudflare 隧道

### 6.1 放 credentials

把隧道 credentials JSON 放到 `%MCPGW_CF_CWD%\%TUNNEL_ID%.json`（不入库）。

### 6.2 渲染 ingress 配置

`node scripts/setup.js` 会生成 `%MCPGW_CF_CWD%\config.yml`，内容形如：

```yaml
tunnel: <TUNNEL_ID>
credentials-file: <CF_DIR>/<TUNNEL_ID>.json
ingress:
  - hostname: <MCP_HOSTNAME>
    service: http://[::1]:3006
  - hostname: <OLD_HOSTNAME>
    service: http_status:404
  - service: http_status:404
```

注意 `http://[::1]:3006`——proxy 只监听 IPv6 loopback。

### 6.3 DNS

```bash
cloudflared tunnel route dns <tunnel-name> <MCP_HOSTNAME>
```

这条命令新增 CNAME 记录（cloudflared 只能增不能删）。旧主机名若已污染，在 CF 控制台手动删。

### 6.4 启动隧道

```bash
cd %MCPGW_CF_CWD%
cloudflared tunnel --no-autoupdate run
```

看到 4 条连接注册即正常。日志追加到 `%MCPGW_ROOT%\logs\cloudflared.log`。

---

## 7. 启动 proxy

```bash
"%MCPGW_NODE%" "%MCPGW_ROOT%\node_modules\@srbhptl39\mcp-superassistant-proxy\dist\index.js" ^
  --config "%MCPGW_ROOT%\config.json" --outputTransport streamableHttp
```

验证监听：

```bash
netstat -ano | findstr :3006
```

> `netstat -p tcp` 不显示 IPv6，务必用上面的写法。

验证工具列表（stateless，无需 session）：

```bash
curl -X POST "http://[::1]:3006/mcp" ^
  -H "Content-Type: application/json" ^
  -H "Accept: application/json, text/event-stream" ^
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\",\"params\":{}}"
```

应看到 17 个工具（16 个 `test-fs.*` + 1 个 `shell.run_command`）。

---

## 8. 开机自启（可选但推荐）

写入 HKCU Run 键：

```powershell
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$cmd = '"' + $env:MCPGW_NODE + '" "' + $env:MCPGW_ROOT + '\autostart.js"'
New-ItemProperty -Path $runKey -Name "MCPGateway" -Value $cmd -PropertyType String -Force
```

`autostart.js` 会 detached 拉起 proxy 和 cloudflared，并用 socket 探测端口 + tasklist 检查进程防重。

---

## 9. Gemini 侧配置

### 9.1 原生连接器（推荐）

1. 打开 `gemini.admin.google.com/genai-library?active_tab=connectors`。
2. 「添加 MCP 服务器」→ 名称 `LocalCommand-GW`，URL `https://<MCP_HOSTNAME>/mcp`，认证选「无」。
3. 建好后进「管理访问权限」。
4. **把「设置所有工具的访问权限」设为「允许」并保存**——新工具默认是拒绝，这一步不能漏。注意不是「安全时允许」（仍会 403）。
5. 若改了 URL：详情页 `edit_params` 禁用，只能「重置此连接器」或删除后重建，然后**重做第 4 步**。

### 9.2 扩展方式（备选）

1. 给 `MCP-SuperAssistant` 源码打 `patches/extension-enterprise-gemini.patch`。
2. 构建 `dist/`（`pnpm build` 或项目既定命令）。
3. 在 ego/Chrome 加载 unpacked 扩展（补齐 `icon-16.png` 和 `_locales/`）。
4. 扩展默认连接类型已是 `streamable-http`，URL `http://localhost:3006/mcp`。

---

## 10. 端到端验证

1. Gemini 新会话输入：
   `Use LocalCommand-GW shell.run_command to run: echo E2E_OK. Report exact stdout.`
2. 期望：Gemini 调用工具，返回 `E2E_OK`。
3. 检查日志：

```bash
type logs\access.jsonl
type logs\operations.jsonl
type logs\shell.jsonl
```

`access.jsonl` 中应看到 `cf-connecting-ip`（Google 服务端出口 IP，如 `34.*` / `173.194.*`）、UA `sobi-remote-cli/*` 或 `google-adk/*`、`cf-ray`。

---

## 11. 常见故障

| 现象 | 原因 | 处理 |
|---|---|---|
| 工具调用 403 / 退出码 4 | Gemini 工具权限是「安全时允许」 | 改为纯「允许」并保存 |
| 连接器在用户侧消失 | admin 组织级停用了连接器 | 群组权限无法覆盖，重建连接器 |
| 公网 404 | ingress 没匹配到 hostname | 检查 `config.yml` 的 hostname 与 DNS |
| 隧道连不上 | credentials 路径错 / 隧道被占 | 核对 credentials JSON + `cloudflared tunnel list` |
| 本地 curl 不通公网域名 | 办公网直连 CF 不通 | 走代理 `curl -x http://127.0.0.1:7897` |
| 扩展报 `SSE 404` | 连接类型用了 sse | 改 `streamable-http` + `/mcp` |

---

## 12. 验证清单

- [ ] `node -v` = 22.x
- [ ] proxy dist 两个补丁已应用，`node --check` 通过
- [ ] `logs/` 目录可写
- [ ] `%MCPGW_ROOT%\config.json` 已生成且路径正确
- [ ] `%MCPGW_CF_CWD%\config.yml` 已生成，credentials JSON 已放
- [ ] DNS CNAME 已建
- [ ] `tools/list` 返回 17 个工具
- [ ] Gemini 工具权限全「允许」
- [ ] 端到端 echo 成功
- [ ] 三个 jsonl 日志有内容

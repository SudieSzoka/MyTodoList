# GitHub 同步配置

## 推荐权限

优先创建 fine-grained personal access token：

1. 打开 GitHub Settings。
2. 进入 Developer settings > Personal access tokens > Fine-grained tokens。
3. 只选择需要同步的目标仓库。
4. 在 Repository permissions 中授予 `Contents: Read and write`。
5. 生成并复制 Token。

应用不再使用 `repository_dispatch`，因此不需要 Actions 或 Workflow 写入权限。

## 在网站中配置

1. 点击右上角“设置”。
2. 填写“GitHub 用户名或组织名”。
3. 填写仓库名。
4. 粘贴 Token。
5. 仅在私人设备上使用时，才勾选“在此设备记住 Token”。
6. 保存后点击“拉取”。

公开仓库在拉取时可不填 Token，但同步写入始终需要有 Contents 写权限的 Token。私有仓库的拉取也需要 Token。

## 同步行为

- “拉取”通过 GitHub Contents API 读取 `todo.json`。
- “同步”直接创建或更新 `todo.json`。
- 更新已有文件时使用远端 SHA，降低覆盖并发更新的风险。
- 若远端文件在同步前发生变化，会提示先拉取最新数据。
- 自动同步失败时，可下载或复制 JSON 手动保存。

## 安全说明

这是纯前端静态网站，Token 会在浏览器中用于请求 GitHub API，无法达到服务端密钥的保密级别。

- 默认仅把 Token 放在 `sessionStorage`，关闭浏览器会话后失效。
- 勾选“记住 Token”后，Token 会进入 `localStorage`。
- 不要在公共电脑或不可信浏览器扩展环境中保存 Token。
- 只授予目标仓库的最小权限，并设置合理有效期。
- 公开仓库中的 `todo.json` 任何人都能读取，私人任务请放在私有仓库。

## 常见问题

### 401：Token 无效或已过期

重新生成 Token，并在设置中替换。

### 403：没有访问权限

确认 Token 已授权目标仓库，并具有 Contents 读写权限。

### 404：找不到仓库或文件

确认用户名、组织名和仓库名正确。若仓库存在但还没有 `todo.json`，第一次同步会自动创建。

### 提示远端文件已变化

说明其他设备或用户刚刚修改过文件。先拉取并确认远端内容，再合并本地改动后同步。

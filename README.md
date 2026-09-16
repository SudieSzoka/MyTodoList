# 我的 TODO

一个无需后端的轻量任务工具。任务优先保存在浏览器本地，也可以通过 GitHub Contents API 拉取和同步 `todo.json`。

## 主要功能

- 快速新增：输入标题后按 Enter，连续录入时自动保持焦点
- 任务详情：点击标题查看完整备注、时间、优先级和子任务数量
- 层级任务：最多支持 3 级子任务
- 搜索筛选：按标题、备注和优先级快速查找
- 安全撤销：完成、恢复或删除后可在提示条中撤销
- 仓库切换：用户名、仓库名和 Token 均在设置中配置
- 本地优先：刷新页面不会再用仓库文件静默覆盖未同步内容
- 响应式布局：支持桌面和移动端，并尊重系统深浅色模式

## 快速使用

1. 直接打开网站即可使用，本地改动会自动保存。
2. 点击右上角“设置”，填写 GitHub 用户名或组织名、仓库名和 Token。
3. 点击“拉取”读取仓库中的 `todo.json`。
4. 修改任务后点击“同步”，写回目标仓库。

完整配置说明见 [GITHUB_SETUP.md](GITHUB_SETUP.md)，快捷操作见 [USAGE.md](USAGE.md)。

## 快捷键

- `N`：聚焦新任务输入框
- `/`：聚焦搜索框
- `Enter`：在新任务标题框中提交
- `Esc`：关闭当前对话框

## 数据与隐私

- 每个 `owner/repo` 使用独立的浏览器本地数据空间。
- Token 默认只保存在当前浏览器会话；只有勾选“在此设备记住 Token”后才会写入本地存储。
- 静态前端无法像后端一样完全隐藏 Token，请仅在可信设备使用，并优先选择只授权目标仓库的 fine-grained PAT。
- 如果仓库公开，`todo.json` 中的任务内容也会公开。涉及隐私时请使用私有仓库。

## 技术栈

- HTML5
- CSS3
- 原生 JavaScript
- GitHub Contents API

## 文件结构

```
MyTodoList/
├── index.html
├── main.js
├── style.css
├── todo.json
├── README.md
├── USAGE.md
└── GITHUB_SETUP.md
```

## 许可证

MIT License

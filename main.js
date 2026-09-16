const LEGACY_TODO_KEY = 'my_todo_list';
const CONFIG_KEY = 'my_todo_github_config_v2';
const TOKEN_KEY = 'my_todo_github_token_v2';
const DATA_KEY_PREFIX = 'my_todo_data_v2';
const DIRTY_KEY_PREFIX = 'my_todo_dirty_v2';
const COLLAPSE_KEY_PREFIX = 'my_todo_collapse_v2';

let todos = [];
let config = { owner: '', repo: '' };
let currentTab = 'active';
let searchQuery = '';
let priorityFilter = 'all';
let dirty = false;
let collapsedIds = new Set();
let childComposerFor = null;
let toastTimer = null;

function workspaceId(targetConfig = config) {
  if (!targetConfig.owner || !targetConfig.repo) return 'local';
  return `${targetConfig.owner}/${targetConfig.repo}`.toLowerCase();
}

function storageKey(prefix, targetConfig = config) {
  return `${prefix}:${workspaceId(targetConfig)}`;
}

function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
    config = {
      owner: typeof saved.owner === 'string' ? saved.owner.trim() : '',
      repo: typeof saved.repo === 'string' ? saved.repo.trim() : ''
    };
  } catch {
    config = { owner: '', repo: '' };
  }

  const legacyToken = localStorage.getItem('github_token');
  if (legacyToken && legacyToken !== 'ghp_xxx' && !localStorage.getItem(TOKEN_KEY)) {
    sessionStorage.setItem(TOKEN_KEY, legacyToken);
    localStorage.removeItem('github_token');
  }
}

function getToken() {
  return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
}

function setToken(token, remember) {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  if (!token) return;
  (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
}

function normalizeTodo(todo, level = 1) {
  if (!todo || typeof todo !== 'object') return null;
  const title = typeof todo.title === 'string' ? todo.title.trim() : '';
  if (!title) return null;
  const priority = ['high', 'medium', 'low'].includes(todo.priority) ? todo.priority : 'medium';
  const children = Array.isArray(todo.children)
    ? todo.children.map(child => normalizeTodo(child, level + 1)).filter(Boolean)
    : [];
  return {
    id: typeof todo.id === 'string' && todo.id ? todo.id : genId(),
    title,
    desc: typeof todo.desc === 'string' ? todo.desc : '',
    priority,
    createdAt: Number.isFinite(Number(todo.createdAt)) ? Number(todo.createdAt) : Date.now(),
    completedAt: todo.completedAt ? Number(todo.completedAt) : null,
    children,
    level
  };
}

function normalizeTodos(value) {
  if (!Array.isArray(value)) throw new Error('todo.json 的内容不是任务数组');
  return value.map(todo => normalizeTodo(todo)).filter(Boolean);
}

function cleanTodos(list = todos, level = 1) {
  return list.map(todo => ({
    id: todo.id,
    title: todo.title,
    desc: todo.desc || '',
    priority: todo.priority,
    createdAt: todo.createdAt,
    completedAt: todo.completedAt || null,
    children: cleanTodos(todo.children || [], level + 1),
    level
  }));
}

async function loadInitialTodos() {
  const activeKey = storageKey(DATA_KEY_PREFIX);
  let stored = localStorage.getItem(activeKey);

  if (!stored) {
    const legacy = localStorage.getItem(LEGACY_TODO_KEY);
    if (legacy) {
      stored = legacy;
      localStorage.setItem(activeKey, legacy);
    }
  }

  if (stored) {
    try {
      todos = normalizeTodos(JSON.parse(stored));
    } catch (error) {
      console.warn('本地任务数据损坏，改为加载初始数据。', error);
      todos = await loadBundledTodos();
    }
  } else {
    todos = await loadBundledTodos();
    persistTodos(false);
  }

  dirty = localStorage.getItem(storageKey(DIRTY_KEY_PREFIX)) === 'true';
  loadCollapseState();
}

async function loadBundledTodos() {
  try {
    const response = await fetch('todo.json', { cache: 'no-store' });
    if (!response.ok) return [];
    return normalizeTodos(await response.json());
  } catch {
    return [];
  }
}

function persistTodos(markDirty = true) {
  localStorage.setItem(storageKey(DATA_KEY_PREFIX), JSON.stringify(cleanTodos()));
  if (markDirty) setDirty(true);
}

function setDirty(nextDirty) {
  dirty = nextDirty;
  localStorage.setItem(storageKey(DIRTY_KEY_PREFIX), String(nextDirty));
  renderConnectionState();
}

function loadCollapseState() {
  try {
    collapsedIds = new Set(JSON.parse(localStorage.getItem(storageKey(COLLAPSE_KEY_PREFIX)) || '[]'));
  } catch {
    collapsedIds = new Set();
  }
}

function saveCollapseState() {
  localStorage.setItem(storageKey(COLLAPSE_KEY_PREFIX), JSON.stringify([...collapsedIds]));
}

function render() {
  const list = document.getElementById('todo-list');
  list.replaceChildren();

  const visible = todos.filter(todo => {
    const matchesTab = currentTab === 'active' ? !todo.completedAt : Boolean(todo.completedAt);
    return matchesTab && matchesTodoTree(todo);
  });

  visible.forEach(todo => list.appendChild(renderTodoItem(todo, 1)));
  if (!visible.length) list.appendChild(renderEmptyState());

  const counts = countByStatus(todos);
  document.getElementById('active-count').textContent = counts.active;
  document.getElementById('completed-count').textContent = counts.completed;

  const totalVisible = countTodos(visible);
  const stats = document.getElementById('todo-stats');
  if (searchQuery || priorityFilter !== 'all') {
    stats.textContent = `找到 ${totalVisible} 个匹配任务`;
  } else {
    stats.textContent = currentTab === 'active'
      ? `${counts.active} 个任务待推进，点击任务标题查看完整信息`
      : `${counts.completed} 个任务已完成`;
  }

  renderConnectionState();
}

function renderConnectionState(stateOverride, textOverride) {
  const label = document.getElementById('repo-label');
  const indicator = document.getElementById('sync-indicator');
  if (!label || !indicator) return;

  const configured = Boolean(config.owner && config.repo);
  label.textContent = configured ? `${config.owner}/${config.repo} · todo.json` : '尚未连接 GitHub 仓库';

  let state = stateOverride || (dirty ? 'dirty' : configured ? 'synced' : 'local');
  let text = textOverride || (dirty ? '有未同步更改' : configured ? '本地已保存' : '仅本地');
  indicator.dataset.state = state;
  indicator.textContent = text;

  document.getElementById('pull-btn').disabled = !configured;
}

function matchesTodoTree(todo) {
  const ownText = `${todo.title} ${todo.desc || ''}`.toLowerCase();
  const matchesSearch = !searchQuery || ownText.includes(searchQuery);
  const matchesPriority = priorityFilter === 'all' || todo.priority === priorityFilter;
  if (matchesSearch && matchesPriority) return true;
  return (todo.children || []).some(matchesTodoTree);
}

function countTodos(list) {
  return list.reduce((sum, todo) => sum + 1 + countTodos(todo.children || []), 0);
}

function countByStatus(list) {
  const result = { active: 0, completed: 0 };
  function walk(items) {
    items.forEach(todo => {
      result[todo.completedAt ? 'completed' : 'active'] += 1;
      walk(todo.children || []);
    });
  }
  walk(list);
  return result;
}

function renderTodoItem(todo, level) {
  const item = document.createElement('article');
  item.className = `todo-item${todo.completedAt ? ' completed' : ''}`;
  item.dataset.priority = todo.priority;
  item.dataset.level = String(level);

  const row = document.createElement('div');
  row.className = 'todo-row';

  const collapseButton = document.createElement('button');
  collapseButton.type = 'button';
  collapseButton.className = 'collapse-button';
  const hasChildren = Boolean(todo.children && todo.children.length);
  const isCollapsed = collapsedIds.has(todo.id);
  collapseButton.textContent = hasChildren ? (isCollapsed ? '›' : '⌄') : '';
  collapseButton.disabled = !hasChildren;
  if (hasChildren) {
    collapseButton.setAttribute('aria-label', `${isCollapsed ? '展开' : '收起'} ${todo.title} 的子任务`);
    collapseButton.setAttribute('aria-expanded', String(!isCollapsed));
  } else {
    collapseButton.setAttribute('aria-hidden', 'true');
  }
  collapseButton.addEventListener('click', () => {
    isCollapsed ? collapsedIds.delete(todo.id) : collapsedIds.add(todo.id);
    saveCollapseState();
    render();
  });

  const summary = document.createElement('button');
  summary.type = 'button';
  summary.className = 'todo-summary';
  summary.setAttribute('aria-label', `查看任务详情：${todo.title}`);
  summary.addEventListener('click', () => openDetail(todo.id));

  const titleLine = document.createElement('div');
  titleLine.className = 'todo-title-line';
  const title = document.createElement('span');
  title.className = 'todo-title';
  title.textContent = todo.title;
  const priority = document.createElement('span');
  priority.className = 'priority-label';
  priority.textContent = priorityText(todo.priority);
  titleLine.append(title, priority);
  summary.appendChild(titleLine);

  if (todo.desc) {
    const preview = document.createElement('p');
    preview.className = 'todo-preview';
    preview.textContent = todo.desc;
    summary.appendChild(preview);
  }

  const meta = document.createElement('div');
  meta.className = 'todo-meta';
  const childText = hasChildren ? ` · ${todo.children.length} 个子任务` : '';
  meta.textContent = todo.completedAt
    ? `完成于 ${formatRelativeDate(todo.completedAt)}${childText}`
    : `持续 ${formatDuration(Date.now() - todo.createdAt)}${childText}`;
  summary.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'todo-actions';
  const primaryAction = makeActionButton(todo.completedAt ? '恢复' : '完成', 'primary', () => toggleTodoComplete(todo.id));
  const detailAction = makeActionButton('详情', '', () => openDetail(todo.id));
  actions.append(primaryAction, detailAction);
  if (level < 3 && !todo.completedAt) {
    actions.appendChild(makeActionButton('子任务', '', () => {
      childComposerFor = childComposerFor === todo.id ? null : todo.id;
      render();
      requestAnimationFrame(() => document.querySelector(`[data-child-form="${CSS.escape(todo.id)}"] input`)?.focus());
    }));
  }

  row.append(collapseButton, summary, actions);
  item.appendChild(row);

  if (childComposerFor === todo.id) item.appendChild(renderChildForm(todo, level));

  if (hasChildren && !isCollapsed) {
    const children = document.createElement('div');
    children.className = 'todo-children';
    todo.children.filter(child => !searchQuery && priorityFilter === 'all' ? true : matchesTodoTree(child))
      .forEach(child => children.appendChild(renderTodoItem(child, level + 1)));
    item.appendChild(children);
  }

  return item;
}

function makeActionButton(label, extraClass, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `todo-action ${extraClass}`.trim();
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}

function renderChildForm(parentTodo, parentLevel) {
  const form = document.createElement('form');
  form.className = 'inline-form';
  form.dataset.childForm = parentTodo.id;

  const title = document.createElement('input');
  title.name = 'title';
  title.placeholder = '子任务标题';
  title.required = true;
  title.maxLength = 120;

  const priority = createPrioritySelect('medium');
  const note = document.createElement('input');
  note.className = 'inline-note';
  note.name = 'desc';
  note.placeholder = '备注（可选）';
  note.maxLength = 300;

  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'button button-primary';
  submit.textContent = '添加';

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'button button-quiet';
  cancel.textContent = '取消';
  cancel.addEventListener('click', () => {
    childComposerFor = null;
    render();
  });

  form.append(title, priority, note, submit, cancel);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const childTitle = title.value.trim();
    if (!childTitle) return title.focus();
    parentTodo.children.push(createTodo(childTitle, note.value.trim(), priority.value, parentLevel + 1));
    childComposerFor = null;
    persistTodos();
    render();
    showToast('子任务已添加');
  });
  return form;
}

function renderEmptyState() {
  const wrapper = document.createElement('div');
  wrapper.className = 'empty-state';
  const content = document.createElement('div');
  const title = document.createElement('h3');
  const body = document.createElement('p');

  if (searchQuery || priorityFilter !== 'all') {
    title.textContent = '没有匹配的任务';
    body.textContent = '换一个关键词或优先级试试。';
  } else if (currentTab === 'active') {
    title.textContent = '当前没有待办';
    body.textContent = '在上方输入一个明确、可执行的任务，按 Enter 添加。';
  } else {
    title.textContent = '还没有已完成任务';
    body.textContent = '完成的任务会保留在这里，随时可以恢复。';
  }
  content.append(title, body);
  wrapper.appendChild(content);
  return wrapper;
}

function createTodo(title, desc, priority, level = 1) {
  return {
    id: genId(),
    title,
    desc,
    priority,
    createdAt: Date.now(),
    completedAt: null,
    children: [],
    level
  };
}

function genId() {
  if (crypto.randomUUID) return `t${crypto.randomUUID()}`;
  return `t${Math.random().toString(36).slice(2)}${Date.now()}`;
}

function priorityText(priority) {
  return priority === 'high' ? '优先' : priority === 'low' ? '稍后' : '普通';
}

function formatDate(timestamp) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).format(new Date(timestamp));
}

function formatRelativeDate(timestamp) {
  const date = new Date(timestamp);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(date);
  }
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(date);
}

function formatDuration(milliseconds) {
  const value = Math.max(0, milliseconds);
  if (value < 60000) return '不到 1 分钟';
  if (value < 3600000) return `${Math.floor(value / 60000)} 分钟`;
  if (value < 86400000) return `${Math.floor(value / 3600000)} 小时`;
  return `${Math.floor(value / 86400000)} 天`;
}

function findTodo(id, list = todos) {
  for (const todo of list) {
    if (todo.id === id) return todo;
    const child = findTodo(id, todo.children || []);
    if (child) return child;
  }
  return null;
}

function removeTodoById(id, list = todos) {
  const index = list.findIndex(todo => todo.id === id);
  if (index >= 0) {
    list.splice(index, 1);
    return true;
  }
  return list.some(todo => removeTodoById(id, todo.children || []));
}

function snapshotTodos() {
  return JSON.stringify(cleanTodos());
}

function restoreSnapshot(snapshot) {
  todos = normalizeTodos(JSON.parse(snapshot));
  persistTodos();
  render();
}

function toggleTodoComplete(id) {
  const todo = findTodo(id);
  if (!todo) return;
  const before = snapshotTodos();
  const wasCompleted = Boolean(todo.completedAt);
  todo.completedAt = wasCompleted ? null : Date.now();
  persistTodos();
  render();
  showToast(wasCompleted ? '任务已恢复' : '任务已完成', '撤销', () => restoreSnapshot(before));
}

function deleteTodo(id) {
  const todo = findTodo(id);
  if (!todo) return;
  const before = snapshotTodos();
  removeTodoById(id);
  persistTodos();
  render();
  showToast(`已删除“${todo.title}”`, '撤销', () => restoreSnapshot(before));
}

function openDetail(id, editMode = false) {
  const todo = findTodo(id);
  if (!todo) return;
  const dialog = document.getElementById('detail-dialog');
  const content = document.getElementById('detail-content');
  content.replaceChildren();

  if (editMode) {
    renderDetailEditor(todo, content, dialog);
  } else {
    renderDetailView(todo, content, dialog);
  }

  if (!dialog.open) dialog.showModal();
}

function renderDetailView(todo, content, dialog) {
  const header = document.createElement('div');
  header.className = 'dialog-header';
  const headingWrap = document.createElement('div');
  const kicker = document.createElement('p');
  kicker.className = 'dialog-kicker';
  kicker.textContent = priorityText(todo.priority);
  const heading = document.createElement('h2');
  heading.textContent = todo.title;
  headingWrap.append(kicker, heading);
  const close = makeDialogCloseButton(dialog);
  header.append(headingWrap, close);

  const description = document.createElement('p');
  description.className = 'detail-description';
  description.textContent = todo.desc || '暂无备注';

  const meta = document.createElement('div');
  meta.className = 'detail-meta-grid';
  meta.append(
    makeMetaItem('创建时间', formatDate(todo.createdAt)),
    makeMetaItem(todo.completedAt ? '总用时' : '已持续', formatDuration((todo.completedAt || Date.now()) - todo.createdAt)),
    makeMetaItem('子任务', `${todo.children.length} 个`)
  );

  const actions = document.createElement('div');
  actions.className = 'dialog-actions';
  const deleteButton = document.createElement('button');
  deleteButton.type = 'button';
  deleteButton.className = 'button button-danger-quiet';
  deleteButton.textContent = '删除任务';
  deleteButton.addEventListener('click', () => {
    dialog.close();
    deleteTodo(todo.id);
  });

  const right = document.createElement('div');
  right.className = 'dialog-actions-right';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'button button-quiet';
  edit.textContent = '编辑';
  edit.addEventListener('click', () => openDetail(todo.id, true));
  const complete = document.createElement('button');
  complete.type = 'button';
  complete.className = 'button button-primary';
  complete.textContent = todo.completedAt ? '恢复任务' : '标记完成';
  complete.addEventListener('click', () => {
    dialog.close();
    toggleTodoComplete(todo.id);
  });
  right.append(edit, complete);
  actions.append(deleteButton, right);
  content.append(header, description, meta, actions);
}

function renderDetailEditor(todo, content, dialog) {
  const header = document.createElement('div');
  header.className = 'dialog-header';
  const headingWrap = document.createElement('div');
  const kicker = document.createElement('p');
  kicker.className = 'dialog-kicker';
  kicker.textContent = '编辑任务';
  const heading = document.createElement('h2');
  heading.textContent = todo.title;
  headingWrap.append(kicker, heading);
  header.append(headingWrap, makeDialogCloseButton(dialog));

  const form = document.createElement('form');
  form.className = 'detail-edit-form';
  const titleField = makeField('任务标题', 'text', todo.title);
  titleField.input.maxLength = 120;
  titleField.input.required = true;
  const noteField = makeField('备注', 'textarea', todo.desc || '');
  noteField.input.maxLength = 300;
  const priorityField = document.createElement('div');
  priorityField.className = 'field';
  const priorityLabel = document.createElement('label');
  priorityLabel.textContent = '优先级';
  const prioritySelect = createPrioritySelect(todo.priority);
  priorityLabel.htmlFor = prioritySelect.id;
  priorityField.append(priorityLabel, prioritySelect);

  const actions = document.createElement('div');
  actions.className = 'dialog-actions';
  const spacer = document.createElement('span');
  const right = document.createElement('div');
  right.className = 'dialog-actions-right';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'button button-quiet';
  cancel.textContent = '取消';
  cancel.addEventListener('click', () => openDetail(todo.id));
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'button button-primary';
  save.textContent = '保存修改';
  right.append(cancel, save);
  actions.append(spacer, right);

  form.append(titleField.wrapper, noteField.wrapper, priorityField, actions);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const nextTitle = titleField.input.value.trim();
    if (!nextTitle) return titleField.input.focus();
    todo.title = nextTitle;
    todo.desc = noteField.input.value.trim();
    todo.priority = prioritySelect.value;
    persistTodos();
    render();
    openDetail(todo.id);
    showToast('任务已更新');
  });
  content.append(header, form);
  requestAnimationFrame(() => titleField.input.focus());
}

function makeDialogCloseButton(dialog) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button';
  button.textContent = '关闭';
  button.addEventListener('click', () => dialog.close());
  return button;
}

function makeMetaItem(label, value) {
  const item = document.createElement('div');
  item.className = 'detail-meta-item';
  const labelElement = document.createElement('span');
  labelElement.textContent = label;
  const valueElement = document.createElement('strong');
  valueElement.textContent = value;
  item.append(labelElement, valueElement);
  return item;
}

function makeField(labelText, type, value) {
  const wrapper = document.createElement('div');
  wrapper.className = 'field';
  const id = `field-${Math.random().toString(36).slice(2)}`;
  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = labelText;
  const input = type === 'textarea' ? document.createElement('textarea') : document.createElement('input');
  input.id = id;
  if (type !== 'textarea') input.type = type;
  input.value = value;
  wrapper.append(label, input);
  return { wrapper, input };
}

function createPrioritySelect(selected) {
  const select = document.createElement('select');
  select.id = `priority-${Math.random().toString(36).slice(2)}`;
  select.name = 'priority';
  [['medium', '普通'], ['high', '优先'], ['low', '稍后']].forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    option.selected = value === selected;
    select.appendChild(option);
  });
  return select;
}

function showToast(message, actionLabel, action) {
  const toast = document.getElementById('toast');
  const messageNode = document.getElementById('toast-message');
  const actionButton = document.getElementById('toast-action');
  clearTimeout(toastTimer);
  messageNode.textContent = message;
  actionButton.hidden = !action;
  actionButton.textContent = actionLabel || '';
  actionButton.onclick = action ? () => {
    action();
    toast.hidden = true;
  } : null;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, action ? 6000 : 3200);
}

function openSettings() {
  const dialog = document.getElementById('settings-dialog');
  document.getElementById('github-owner').value = config.owner;
  document.getElementById('github-repo').value = config.repo;
  document.getElementById('github-token').value = getToken();
  document.getElementById('remember-token').checked = Boolean(localStorage.getItem(TOKEN_KEY));
  document.getElementById('settings-error').hidden = true;
  dialog.showModal();
  requestAnimationFrame(() => document.getElementById('github-owner').focus());
}

function validateRepository(owner, repo) {
  if (!owner || !repo) return '请填写 GitHub 用户名和仓库名';
  if (/[/\\\s]/.test(owner) || /[/\\\s]/.test(repo)) return '用户名和仓库名不能包含空格或斜杠';
  return '';
}

function switchWorkspace(nextConfig) {
  const previousConfig = { ...config };
  const previousWorkspace = workspaceId(previousConfig);
  const migratingLocalData = previousWorkspace === 'local';
  persistTodos(false);

  config = nextConfig;
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  const nextWorkspace = workspaceId(config);
  if (previousWorkspace === nextWorkspace) return;

  const nextData = localStorage.getItem(storageKey(DATA_KEY_PREFIX));
  if (nextData) {
    try {
      todos = normalizeTodos(JSON.parse(nextData));
    } catch {
      todos = [];
    }
  } else if (migratingLocalData) {
    persistTodos(false);
    localStorage.setItem(storageKey(DIRTY_KEY_PREFIX), 'true');
  } else {
    todos = [];
    persistTodos(false);
  }
  dirty = localStorage.getItem(storageKey(DIRTY_KEY_PREFIX)) === 'true';
  loadCollapseState();
  childComposerFor = null;
}

function githubHeaders(includeJson = false) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (includeJson) headers['Content-Type'] = 'application/json';
  return headers;
}

function githubContentUrl() {
  const owner = encodeURIComponent(config.owner);
  const repo = encodeURIComponent(config.repo);
  return `https://api.github.com/repos/${owner}/${repo}/contents/todo.json`;
}

async function parseGitHubError(response, fallback) {
  let message = fallback;
  try {
    const body = await response.json();
    if (body.message) message = body.message;
  } catch {}
  if (response.status === 401) return new Error('Token 无效或已过期');
  if (response.status === 403) return new Error('没有访问权限，请检查 Token 的 Contents 权限');
  if (response.status === 409 || response.status === 422) return new Error('远端文件已变化，请先拉取最新数据后再同步');
  return new Error(`${fallback}：${message}`);
}

async function getRemoteFile() {
  const response = await fetch(githubContentUrl(), { headers: githubHeaders() });
  if (response.status === 404) return null;
  if (!response.ok) throw await parseGitHubError(response, '读取仓库失败');
  return response.json();
}

function decodeBase64Utf8(value) {
  const binary = atob(value.replace(/\s/g, ''));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeBase64Utf8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

async function pullFromGitHub() {
  if (!config.owner || !config.repo) return openSettings();
  if (dirty && todos.length && !confirm('本地有未同步更改。继续拉取会用远端数据替换当前列表，确定继续吗？')) return;

  setBusy('pull-btn', true, '拉取中');
  renderConnectionState('local', '正在拉取');
  try {
    const file = await getRemoteFile();
    if (!file) {
      showToast('仓库中还没有 todo.json，同步时会自动创建');
      renderConnectionState();
      return;
    }
    todos = normalizeTodos(JSON.parse(decodeBase64Utf8(file.content)));
    localStorage.setItem(storageKey(DATA_KEY_PREFIX), JSON.stringify(cleanTodos()));
    setDirty(false);
    render();
    showToast('已拉取仓库中的最新任务');
  } catch (error) {
    renderConnectionState('error', '拉取失败');
    showToast(error.message);
  } finally {
    setBusy('pull-btn', false, '拉取');
  }
}

async function syncToGitHub() {
  if (!config.owner || !config.repo) return openSettings();
  if (!getToken()) {
    openSettings();
    const error = document.getElementById('settings-error');
    error.textContent = '同步写入需要 Token';
    error.hidden = false;
    return;
  }

  setBusy('sync-btn', true, '同步中');
  renderConnectionState('local', '正在同步');
  const data = JSON.stringify(cleanTodos(), null, 2);

  try {
    const existing = await getRemoteFile();
    const body = {
      message: 'Sync todo data from web app',
      content: encodeBase64Utf8(data)
    };
    if (existing?.sha) body.sha = existing.sha;

    const response = await fetch(githubContentUrl(), {
      method: 'PUT',
      headers: githubHeaders(true),
      body: JSON.stringify(body)
    });
    if (!response.ok) throw await parseGitHubError(response, '同步失败');
    setDirty(false);
    renderConnectionState('synced', '已同步');
    showToast('任务已同步到 GitHub');
  } catch (error) {
    renderConnectionState('error', '同步失败');
    showToast(error.message);
    openManualSync(data);
  } finally {
    setBusy('sync-btn', false, '同步');
  }
}

function setBusy(buttonId, busy, label) {
  const button = document.getElementById(buttonId);
  button.disabled = busy;
  button.textContent = label;
}

function openManualSync(data) {
  document.getElementById('manual-sync-data').value = data;
  document.getElementById('manual-sync-dialog').showModal();
}

function setupEvents() {
  document.getElementById('add-todo').addEventListener('submit', event => {
    event.preventDefault();
    const titleInput = document.getElementById('new-todo-title');
    const noteInput = document.getElementById('new-todo-desc');
    const priorityInput = document.getElementById('new-todo-priority');
    const error = document.getElementById('title-error');
    const title = titleInput.value.trim();
    if (!title) {
      error.hidden = false;
      titleInput.focus();
      return;
    }
    error.hidden = true;
    todos.push(createTodo(title, noteInput.value.trim(), priorityInput.value));
    persistTodos();
    titleInput.value = '';
    noteInput.value = '';
    priorityInput.value = 'medium';
    currentTab = 'active';
    syncTabState();
    render();
    titleInput.focus();
    showToast('任务已添加');
  });

  document.getElementById('new-todo-title').addEventListener('input', event => {
    if (event.target.value.trim()) document.getElementById('title-error').hidden = true;
  });

  document.getElementById('tab-active').addEventListener('click', () => setTab('active'));
  document.getElementById('tab-completed').addEventListener('click', () => setTab('completed'));
  document.querySelector('.tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    setTab(currentTab === 'active' ? 'completed' : 'active');
    document.getElementById(`tab-${currentTab}`).focus();
  });

  document.getElementById('search-input').addEventListener('input', event => {
    searchQuery = event.target.value.trim().toLowerCase();
    render();
  });
  document.getElementById('priority-filter').addEventListener('change', event => {
    priorityFilter = event.target.value;
    render();
  });

  document.getElementById('settings-btn').addEventListener('click', openSettings);
  document.getElementById('pull-btn').addEventListener('click', pullFromGitHub);
  document.getElementById('sync-btn').addEventListener('click', syncToGitHub);

  document.getElementById('settings-form').addEventListener('submit', event => {
    event.preventDefault();
    const owner = document.getElementById('github-owner').value.trim();
    const repo = document.getElementById('github-repo').value.trim();
    const token = document.getElementById('github-token').value.trim();
    const remember = document.getElementById('remember-token').checked;
    const message = validateRepository(owner, repo);
    const error = document.getElementById('settings-error');
    if (message) {
      error.textContent = message;
      error.hidden = false;
      return;
    }
    switchWorkspace({ owner, repo });
    setToken(token, remember);
    document.getElementById('settings-dialog').close();
    render();
    showToast('设置已保存。可点击“拉取”读取仓库数据');
  });

  document.getElementById('toggle-token-btn').addEventListener('click', event => {
    const input = document.getElementById('github-token');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    event.currentTarget.textContent = show ? '隐藏' : '显示';
  });

  document.getElementById('clear-config-btn').addEventListener('click', () => {
    persistTodos(false);
    config = { owner: '', repo: '' };
    localStorage.removeItem(CONFIG_KEY);
    setToken('', false);
    localStorage.setItem(storageKey(DATA_KEY_PREFIX), JSON.stringify(cleanTodos()));
    localStorage.setItem(storageKey(DIRTY_KEY_PREFIX), 'true');
    dirty = true;
    document.getElementById('settings-dialog').close();
    renderConnectionState();
    showToast('GitHub 配置已清除，本地任务仍然保留');
  });

  document.querySelectorAll('[data-close-dialog]').forEach(button => {
    button.addEventListener('click', () => document.getElementById(button.dataset.closeDialog).close());
  });

  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
  });

  document.getElementById('copy-data-btn').addEventListener('click', async () => {
    const value = document.getElementById('manual-sync-data').value;
    try {
      await navigator.clipboard.writeText(value);
      showToast('数据已复制');
    } catch {
      const textarea = document.getElementById('manual-sync-data');
      textarea.select();
      document.execCommand('copy');
      showToast('数据已复制');
    }
  });

  document.getElementById('download-data-btn').addEventListener('click', () => {
    const value = document.getElementById('manual-sync-data').value;
    const url = URL.createObjectURL(new Blob([value], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'todo.json';
    link.click();
    URL.revokeObjectURL(url);
  });

  document.addEventListener('keydown', event => {
    const element = event.target;
    const typing = element.matches('input, textarea, select, [contenteditable="true"]');
    if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '/' ) {
      event.preventDefault();
      document.getElementById('search-input').focus();
    }
    if (event.key.toLowerCase() === 'n') {
      event.preventDefault();
      document.getElementById('new-todo-title').focus();
    }
  });
}

function setTab(tab) {
  currentTab = tab;
  syncTabState();
  render();
}

function syncTabState() {
  ['active', 'completed'].forEach(tab => {
    const button = document.getElementById(`tab-${tab}`);
    const selected = tab === currentTab;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  loadConfig();
  await loadInitialTodos();
  setupEvents();
  syncTabState();
  render();
});

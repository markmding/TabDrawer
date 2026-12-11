# TabDrawer

把标签页收进一个有结构、可迁移、不丢名字的本地链接库。

## 功能

- 一键收纳当前窗口未固定标签页，默认进入「未分类」。
- 分类树（可嵌套）+ 标签组 + 标签页，页也可直挂分类。
- 拖拽移动与排序、搜索、回收站（30 天）。
- JSON 无损导出/导入，OneTab HTML 与 `URL | 标题` 列表导入。
- 中英文界面，Chrome 与 Firefox Manifest V3 同源。

## 构建

需要 Node.js >= 22.12。

```bash
npm ci
npm run build
```

产物在 `dist/`，直接加载即可。

### Chrome / Edge

1. 打开 `chrome://extensions`
2. 开启开发者模式
3. 选择「加载已解压的扩展程序」，指向 `dist/`

### Firefox

1. 打开 `about:debugging#/runtime/this-firefox`
2. 选择「临时载入附加组件」
3. 选择 `dist/manifest.json`

Chrome 读取 `background.service_worker`，Firefox 读取 `background.scripts`；同一份 `dist/` 两端共用。

## 权限与数据

仅使用 `tabs`、`storage`、`unlimitedStorage`、`contextMenus`。不申请主机权限，不读取页面内容，不上传数据，无账号与云同步；所有数据保存在本机。

## 许可证

ISC，见 `LICENSE`。

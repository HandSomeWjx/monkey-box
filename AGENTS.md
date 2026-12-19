这是个人项目。

- 脚本放在 `scripts/<英文名>.user.js`。直接修改原文件，文件名固定，不另存带版本号的副本。
- 新脚本的 `@updateURL` 和 `@downloadURL` 都填 `https://raw.githubusercontent.com/HandSomeWjx/userscripts/main/scripts/<英文名>.user.js`。
- 已发布脚本保持文件名、`@name`、`@namespace`、两个更新地址及 `localStorage` 键不变。每次修改递增 `@version`，同步正文中的版本常量。
- 新增或修改都要更新 CHANGELOG.md（日期、版本、用途或变化）和 README.md（版本、简介、操作与安装链接）。
- 提交前运行 `node scripts/check.mjs` 并检查全部差异。严禁提交个人隐私、凭据或本地配置，保留第三方许可。

# monkey-box

个人长期维护的小工具，用于视频调速、网盘直开及授权 Bot 测试。可在 Edge、Chrome、Safari 中配合 [Tampermonkey](https://www.tampermonkey.net/) 使用。

## 一键安装

先安装并启用 Tampermonkey，点击下表中的「安装」，在弹出的页面确认，再刷新目标网站。每个浏览器首次使用都要安装一次。保持自动更新开启，后续由 Tampermonkey 定期检查新版本。

| 脚本 | 版本 | 网站 | 浏览器 | 用途 | 安装 |
| --- | --- | --- | --- | --- | --- |
| YouTube 倍速滑条 | 2.8.8 | YouTube | Edge / Chrome / Safari | 分别设置平时和长按时的播放速度，恢复 Home/End 页面滚动 | [安装](https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/youtube-speed-wheel.user.js) |
| Gamer520 百度网盘直开 | 1.4.3 | gamer520.com、gamers520.com 及子域名 | Edge / Chrome / Safari | 在电脑上点击二维码打开网盘 | [安装](https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/gamer520-baidu-direct.user.js) |
| B站播放器倍速 | 1.1.11 | www.bilibili.com | Edge / Chrome / Safari | 增加 2.5×、3.0×，W 切换网页全屏，E 切换宽屏 | [安装](https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/bilibili-speed.user.js) |
| Telegram Bot 测试助手 | 1.0.0 | Telegram Web K | Edge / Chrome | 授权测试 Bot 的轻量探测、等待与自动停止 | [安装](https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/telegram-bot-test.user.js) |

**从旧版迁移**　请用上表链接重新安装一次，确认使用新地址。B 站的 Edge 和 Safari 版已合并，请先停用旧版，只启用统一版，避免快捷键重复响应。

## 常用操作

- **YouTube**　点击播放器旁的倍速按钮，拖动玻璃质感滑条或用加减按钮调速。按住 → 临时变速，同时按 ↑ 或 ↓ 换挡，松开 → 恢复。普通视频和直播页面按 Home 回到页面顶部、End 回到页面底部，不再跳转视频进度；全屏、Shorts、输入框、滑条及组合快捷键保持原有行为。
- **Gamer520**　点页面中识别出的百度网盘二维码或悬浮按钮。脚本会尝试从附近文字中找到提取码并带到网盘链接里。
- **B 站**　在播放器原生倍速菜单选择 2.5× 或 3.0×。按住 → 临时变速，配合 ↑ 或 ↓ 换挡，按 W 切换网页全屏，按 E 切换宽屏。W 和 E 不再触发原生投币、收藏快捷键，仍可点击对应按钮；输入文字和浏览器组合快捷键不受影响。在网页全屏下先按 W 退出，再按 E 切换宽屏。保留清透玻璃界面，浏览图片时方向键仍可翻图。

- **Telegram Bot 测试**　打开 Web K 页面，点击右下角「Bot 测试」，配置有权测试的 Bot 和无敏感测试消息。点击打开目标并启动，支持维护间隔、回复等待时间、停止按钮和次数上限。不会处理资格审核、付费操作或链接。

## 更新与回滚

查看[更新记录](CHANGELOG.md)。如需回滚，维护者把旧版逻辑恢复到原文件，保留更新地址，将版本号提高到当前发布版以上，再检查并发布。例如 2.8.8 有问题，可将修复后的旧逻辑发布为 2.8.9。

## 源码与许可

源码公开可查。B 站脚本的玻璃光学效果改编自 [Meapri/liquid-glass-web](https://github.com/Meapri/liquid-glass-web)，原作者的版权声明和 MIT 许可全文保留在[脚本](scripts/bilibili-speed.user.js)中。仓库其余代码未另行声明开源许可。

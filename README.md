# 老陶记麻辣烫线上点单 (微信小程序)

基于微信小程序原生开发 + 微信云开发 (wxCloud) 的线上点单系统。

## 最新版本
**v1.01 (2026-08-03) — 纯外卖模式改造**

## 功能特性
- **纯外卖模式**：精简了充值、桌码点单等线下功能，适配纯外卖场景。
- **微信支付与退款**：支持订单取消并自动实现微信支付原路退款。
- **消费统计**：用户端展示“已消费金额”而非余额。
- **管理后台**：内置管理员校验逻辑，支持菜品管理、订单处理等。

## 部署说明
1. **环境准备**：
   - 微信开发者工具。
   - 开通微信小程序云开发。
2. **配置环境 ID**：
   - 在 `miniprogram/app.js` 中修改 `wx.cloud.init` 的 `env`。
   - 在各云函数的 `index.js` 中修改 `cloud.init` 的 `env`。
3. **数据库初始化**：
   - 需在云数据库中建立以下集合：`user`, `admin`, `order`, `dish`, `category`, `shopSettings`。
4. **管理员配置**：
   - 修改 `cloudfunctions/adminAccess/index.js` 中的 `APPROVED_ADMINS` 数组，添加管理员的 OpenID。

## 技术栈
- 微信小程序原生框架
- [Vant Weapp](https://vant-contrib.gitee.io/vant-weapp/) 组件库
- 微信云开发 (Cloud Functions, Cloud Database)

## 开源协议
MIT

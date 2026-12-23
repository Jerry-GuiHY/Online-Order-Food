// pages/myhome/myhome.js
const app = getApp()
const db = wx.cloud.database()
const SERVICE_PHONE = '13514916382'
const ADMIN_POLICY_VERSION = 'admin-allowlist-20260810-v3'

Page({
  data: {
    userInfo: null, // 用户信息
    showAuthModal: false, // 显示授权弹窗
    // 管理员相关
    clickCount: 0, // 连续点击次数
    clickTimer: null, // 点击计时器
    showPasswordModal: false, // 显示密码输入框
    adminPassword: '', // 管理员密码
    isFirstTime: false, // 是否首次登录
    spentAmount: '0.00',
    version: '' // 版本号
  },

  onLoad() {
    this.userInfoChangeHandler = (userInfo) => {
      this.applyUserInfo(userInfo)
    }
    if (typeof app.onUserInfoChange === 'function') {
      app.onUserInfoChange(this.userInfoChangeHandler)
    }
    if (app.globalData.userInfo) {
      this.applyUserInfo(app.globalData.userInfo)
    }
    this.loadUserInfo()
    this.loadSpentAmount()
    this.getVersion()
  },

  onShow() {
    if (app.globalData.userInfo) {
      this.applyUserInfo(app.globalData.userInfo)
    }
    this.loadUserInfo()
    this.loadSpentAmount()
  },

  onUnload() {
    if (typeof app.offUserInfoChange === 'function' && this.userInfoChangeHandler) {
      app.offUserInfoChange(this.userInfoChangeHandler)
    }
  },

  applyUserInfo(userInfo) {
    if (!userInfo) return
    this.setData({
      userInfo: {
        ...(this.data.userInfo || {}),
        ...userInfo
      }
    })
  },

  // 加载用户信息
  async loadUserInfo() {
    try {
      const openid = app.globalData.openid
      const res = await db.collection('user').where({
        _openid: openid
      }).get()
      
      if (res.data && res.data.length > 0) {
        const user = res.data[0]
        this.applyUserInfo(user)
        
        // 同时更新全局数据，确保其他页面也能获取最新信息
        if (typeof app.setUserInfo === 'function') {
          app.setUserInfo(user)
        } else {
          app.globalData.userInfo = user
        }
      }
    } catch (err) {
      console.error('获取用户信息失败', err)
    }
  },

  async loadSpentAmount() {
    try {
      const openid = app.globalData.openid
      if (!openid) return

      const _ = db.command
      const $ = db.command.aggregate
      const res = await db.collection('order')
        .aggregate()
        .match({
          _openid: openid,
          type: 'order',
          pay_status: true,
          status: _.neq(3)
        })
        .group({
          _id: null,
          total: $.sum('$finalPrice'),
          refunded: $.sum('$refundedAmount')
        })
        .end()

      const summary = res.list && res.list.length > 0 ? res.list[0] : {}
      const total = Number(summary.total || 0) - Number(summary.refunded || 0)
      this.setData({
        spentAmount: (Number.isFinite(total) ? total : 0).toFixed(2)
      })
    } catch (err) {
      console.error('获取已消费金额失败', err)
    }
  },

  // 显示授权弹窗
  showAuthModal() {
    this.setData({
      showAuthModal: true
    })
  },

  // 用户信息保存成功回调
  onUserInfoSaved(e) {
    const userInfo = e.detail && (e.detail.userInfo || e.detail)
    this.applyUserInfo(userInfo)
    // 刷新用户信息
    this.loadUserInfo()
  },

  // 跳转到订单页面
  goToOrder(e) {
    const status = e.currentTarget.dataset.status
    wx.switchTab({
      url: '/pages/myorder/myorder'
    })
  },

  // 联系客服
  // 联系客服
  contactService() {
    wx.makePhoneCall({
      phoneNumber: SERVICE_PHONE
    })
  },

  // 管理员入口触发
  onAdminTrigger() {
    this.data.clickCount++
    
    // 清除之前的计时器
    if (this.data.clickTimer) {
      clearTimeout(this.data.clickTimer)
    }

    // 如果达到5次点击，弹出密码输入框
    if (this.data.clickCount >= 5) {
      this.data.clickCount = 0
      this.checkAdminFirstTime()
    } else {
      // 1秒内未继续点击则重置计数
      this.data.clickTimer = setTimeout(() => {
        this.data.clickCount = 0
      }, 1000)
    }
  },

  // 检查是否首次设置管理员
  async checkAdminFirstTime() {
    try {
      wx.showLoading({ title: '检查中...' })
      const accessRes = await wx.cloud.callFunction({
        name: 'adminAccess',
        data: { action: 'check' }
      })
      const result = accessRes.result || {}
      wx.hideLoading()

      if (
        !result.success ||
        !result.allowed ||
        result.policyVersion !== ADMIN_POLICY_VERSION
      ) {
        wx.showToast({
          title: result.policyVersion && result.error
            ? result.error
            : '管理员权限版本不一致，请重新部署',
          icon: 'none'
        })
        return
      }

      this.setData({
        showPasswordModal: true,
        isFirstTime: Boolean(result.needsPasswordSetup),
        adminPassword: ''
      })
    } catch (err) {
      wx.hideLoading()
      console.error('检查管理员失败', err)
      wx.showToast({
        title: '管理员权限检查失败',
        icon: 'none'
      })
    }
  },

  // 关闭密码弹窗
  closePasswordModal() {
    this.setData({
      showPasswordModal: false,
      adminPassword: ''
    })
  },

  // 空函数，用于拦截遮罩点击，防止穿透到下层
  noop() {},

  // 阻止冒泡
  stopPropagation() {},

  // 密码输入
  onPasswordInput(e) {
    this.setData({
      adminPassword: e.detail.value
    })
  },

  // 验证密码或设置密码
  async verifyPassword() {
    const password = this.data.adminPassword.trim()
    
    if (!password) {
      wx.showToast({
        title: '请输入密码',
        icon: 'none'
      })
      return
    }

    if (password.length < 6) {
      wx.showToast({
        title: '密码长度不能少于6位',
        icon: 'none'
      })
      return
    }

    try {
      wx.showLoading({ title: this.data.isFirstTime ? '设置中...' : '验证中...' })
      const accessRes = await wx.cloud.callFunction({
        name: 'adminAccess',
        data: {
          action: this.data.isFirstTime ? 'setupPassword' : 'verifyPassword',
          password
        }
      })
      const result = accessRes.result || {}
      wx.hideLoading()

      if (
        !result.success ||
        !result.allowed ||
        result.policyVersion !== ADMIN_POLICY_VERSION
      ) {
        wx.showToast({
          title: result.policyVersion && result.error
            ? result.error
            : '管理员权限版本不一致，请重新部署',
          icon: 'none'
        })
        return
      }

      wx.showToast({
        title: this.data.isFirstTime ? '密码设置成功' : '验证成功',
        icon: 'success'
      })
      app.globalData.adminVerified = true
      wx.navigateTo({
        url: '/pages/admin/admin'
      })
      this.closePasswordModal()
    } catch (err) {
      wx.hideLoading()
      console.error('操作失败', err)
      wx.showToast({
        title: '操作失败，请重试',
        icon: 'none'
      })
    }
  },

  // 获取版本号
  getVersion() {
    this.setData({
      version: '1.02'
    })
  }
})

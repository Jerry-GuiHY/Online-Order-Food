// pages/settle/settle.js
const app = getApp()
const db = wx.cloud.database()
const MIN_ORDER_AMOUNT = 10
const {
  buildDeliveryOptions,
  calculateDeliveryFee
} = require('../../utils/deliveryRules')
const {
  DEFAULT_SHOP_SETTINGS,
  loadShopSettings
} = require('../../utils/shopSettings')

Page({
  data: {
    orderGoods: [],
    totalPrice: 0,
    deliveryFee: 0,
    finalPrice: 0,
    remark: '',
    recipientName: '',
    recipientPhone: '',
    recipientAddress: '',
    deliveryOptions: [],
    deliveryIndex: 0,
    deliveryTime: '',
    deliveryArea: DEFAULT_SHOP_SETTINGS.deliveryArea,
    userInfo: null,
    submitting: false,
    canSubmit: false,
    showAuthModal: false
  },

  onLoad() {
    this.initializeDeliveryOptions()
    this.loadCartData()
    this.loadUserInfo()
    this.loadDeliveryArea()
  },

  async loadDeliveryArea() {
    const settings = await loadShopSettings(db)
    this.setData({ deliveryArea: settings.deliveryArea })
  },

  initializeDeliveryOptions() {
    const deliveryOptions = buildDeliveryOptions()
    const deliveryTime = deliveryOptions[0] || ''
    const deliveryFee = deliveryTime ? calculateDeliveryFee(deliveryTime) : 0
    this.setData({
      deliveryOptions,
      deliveryIndex: 0,
      deliveryTime,
      deliveryFee,
      finalPrice: this.calculateFinalPrice(this.data.totalPrice, deliveryFee)
    })
  },

  calculateFinalPrice(totalPrice, deliveryFee) {
    return Math.round((Number(totalPrice || 0) + Number(deliveryFee || 0) + Number.EPSILON) * 100) / 100
  },

  onShow() {
    this.loadUserInfo()
    this.updateCanSubmit()
  },

  loadCartData() {
    try {
      const cartData = wx.getStorageSync('settleCartData')
      if (!cartData) {
        wx.showToast({
          title: '购物车为空',
          icon: 'none'
        })
        setTimeout(() => {
          wx.navigateBack()
        }, 1500)
        return
      }

      const goodsList = []
      for (let cartKey in cartData.cart) {
        const item = cartData.cart[cartKey]
        let tagsArray = []

        if (item.tagLabels && Array.isArray(item.tagLabels)) {
          tagsArray = item.tagLabels
        } else if (item.tags && typeof item.tags === 'object') {
          Object.keys(item.tags).forEach(tagId => {
            const value = item.tags[tagId]
            if (Array.isArray(value)) {
              tagsArray.push(...value)
            } else if (value) {
              tagsArray.push(value)
            }
          })
        }

        const sku = item.sku || {
          id: 'default',
          name: '默认规格',
          price: item.info.price
        }
        const unitPrice = Number(sku.price || item.info.price || 0)
        const count = Number(item.count || 0)
        const subtotal = (unitPrice * count).toFixed(2)

        goodsList.push({
          cartKey,
          dishId: item.dishId || item.info._id,
          dishName: item.info.name,
          dishImage: item.info.image,
          skuId: sku.id || 'default',
          skuName: sku.name || '默认规格',
          price: unitPrice,
          count,
          tags: tagsArray,
          subtotal
        })
      }

      const totalPrice = Number(cartData.totalPrice) || 0
      const deliveryFee = this.data.deliveryTime
        ? calculateDeliveryFee(this.data.deliveryTime)
        : 0

      this.setData({
        orderGoods: goodsList,
        totalPrice,
        deliveryFee,
        finalPrice: this.calculateFinalPrice(totalPrice, deliveryFee)
      })

      wx.removeStorageSync('settleCartData')
      this.updateCanSubmit()
    } catch (err) {
      console.error('加载购物车数据失败', err)
      wx.showToast({
        title: '加载失败',
        icon: 'none'
      })
      setTimeout(() => {
        wx.navigateBack()
      }, 1500)
    }
  },

  async loadUserInfo() {
    try {
      const userInfo = app.globalData.userInfo
      if (userInfo) {
        this.setData({
          userInfo,
          recipientName: userInfo.nickName || '',
          recipientPhone: userInfo.phoneNumber || ''
        })
        this.updateCanSubmit()
      } else {
        await this.loadUserInfoFromDB()
      }
    } catch (err) {
      console.error('加载用户信息失败', err)
    }
  },

  async loadUserInfoFromDB() {
    try {
      const openid = app.globalData.openid
      const res = await db.collection('user').where({
        _openid: openid
      }).get()

      if (res.data && res.data.length > 0) {
        const user = res.data[0]
        this.setData({
          userInfo: user,
          recipientName: user.nickName || '',
          recipientPhone: user.phoneNumber || ''
        })

        app.globalData.userInfo = user

        this.updateCanSubmit()
      }
    } catch (err) {
      console.error('从数据库加载用户信息失败', err)
    }
  },

  onRecipientNameInput(e) {
    this.setData({ recipientName: e.detail.value })
    this.updateCanSubmit()
  },

  onRecipientPhoneInput(e) {
    this.setData({ recipientPhone: e.detail.value })
    this.updateCanSubmit()
  },

  onRecipientAddressInput(e) {
    this.setData({ recipientAddress: e.detail.value })
    this.updateCanSubmit()
  },

  onRemarkInput(e) {
    this.setData({
      remark: e.detail.value
    })
  },

  onDeliveryTimeChange(e) {
    const deliveryIndex = Number(e.detail.value) || 0
    const deliveryTime = this.data.deliveryOptions[deliveryIndex] || ''
    const deliveryFee = deliveryTime ? calculateDeliveryFee(deliveryTime) : 0
    this.setData({
      deliveryIndex,
      deliveryTime,
      deliveryFee,
      finalPrice: this.calculateFinalPrice(this.data.totalPrice, deliveryFee)
    })
    this.updateCanSubmit()
  },

  updateCanSubmit() {
    const { recipientName, recipientPhone, recipientAddress, orderGoods, totalPrice, deliveryTime } = this.data
    let canSubmit = true

    if (!orderGoods || orderGoods.length === 0) {
      canSubmit = false
    }

    if (!recipientName || !recipientName.trim()) {
      canSubmit = false
    }

    if (!recipientPhone || !recipientPhone.trim()) {
      canSubmit = false
    }

    if (!recipientAddress || !recipientAddress.trim()) {
      canSubmit = false
    }

    if (Number(totalPrice) < MIN_ORDER_AMOUNT || !deliveryTime) {
      canSubmit = false
    }

    this.setData({ canSubmit })
  },

  async submitOrder() {
    if (this._submitOrderInFlight || this.data.submitting) {
      return
    }

    if (Number(this.data.totalPrice) < MIN_ORDER_AMOUNT) {
      wx.showToast({ title: `菜品满${MIN_ORDER_AMOUNT}元才可下单`, icon: 'none' })
      return
    }

    if (!this.data.deliveryTime) {
      wx.showToast({ title: '今日已停止接单', icon: 'none' })
      return
    }

    if (!this.data.canSubmit) {
      return
    }

    const name = (this.data.recipientName || '').trim()
    const phone = (this.data.recipientPhone || '').trim()
    const address = (this.data.recipientAddress || '').trim()

    if (!name) {
      wx.showToast({ title: '请填写收货人姓名', icon: 'none' })
      return
    }
    if (!phone) {
      wx.showToast({ title: '请填写手机号', icon: 'none' })
      return
    }
    if (!/^1\d{10}$/.test(phone)) {
      wx.showToast({ title: '请填写正确的手机号', icon: 'none' })
      return
    }
    if (!address) {
      wx.showToast({ title: '请填写收货地址', icon: 'none' })
      return
    }

    // setData 是异步的，使用页面实例锁同步阻止快速重复点击
    this._submitOrderInFlight = true
    this.setData({ submitting: true })

    try {
      await this.loadUserInfoFromDB()
    } catch (err) {
      console.error('加载用户信息失败', err)
    }

    const userInfo = this.data.userInfo
    if (!userInfo || !userInfo.avatarUrl || !userInfo.nickName || !userInfo.phoneNumber) {
      this.setData({
        showAuthModal: true,
        submitting: false
      })
      this._submitOrderInFlight = false
      return
    }

    const actualFinalPrice = Number(this.data.finalPrice) || 0

    wx.showLoading({ title: '下单中...' })

    try {
      const doBuyRes = await wx.cloud.callFunction({
        name: 'doBuy',
        data: {
          orderGoods: this.data.orderGoods,
          totalPrice: this.data.totalPrice,
          finalPrice: actualFinalPrice,
          payWithBalance: false,
          deliveryAddress: {
            name,
            phone,
            address
          },
          deliveryTime: this.data.deliveryTime,
          remark: this.data.remark || ''
        }
      })

      if (!doBuyRes.result || !doBuyRes.result.success) {
        const errorMsg = doBuyRes.result?.error || '下单失败'
        throw new Error(errorMsg)
      }

      const orderId = doBuyRes.result.orderId

      wx.hideLoading()
      wx.showLoading({ title: '拉起支付中...' })

      const nonceStr = Math.random().toString(36).substr(2, 15) + Date.now().toString(36)

      const payRes = await wx.cloud.callFunction({
        name: 'pay',
        data: {
          body: `外卖订单支付¥${actualFinalPrice.toFixed(2)}`,
          outTradeNo: orderId,
          totalFee: actualFinalPrice,
          nonceStr
        }
      })

      const payment = payRes.result && payRes.result.payment

      if (!payRes.result || payRes.result.success === false) {
        throw new Error(payRes.result?.error || '发起支付失败')
      }

      if (!payment ||
          !payment.timeStamp ||
          !payment.nonceStr ||
          typeof payment.package !== 'string' ||
          !payment.package.startsWith('prepay_id=') ||
          !payment.signType ||
          !payment.paySign) {
        throw new Error(payRes.result?.error || '微信支付参数不完整')
      }

      wx.hideLoading()
      await wx.requestPayment({
        ...payment,
        timeStamp: String(payment.timeStamp),
        nonceStr: String(payment.nonceStr),
        signType: String(payment.signType)
      })

      wx.showToast({ title: '支付成功', icon: 'success' })
      this.clearCart()

      setTimeout(() => {
        wx.switchTab({
          url: '/pages/myorder/myorder'
        })
      }, 1500)
    } catch (err) {
      wx.hideLoading()

      const errorMessage = (err && (err.errMsg || err.message)) || ''
      if (errorMessage.includes('requestPayment:fail cancel')) {
        wx.showToast({ title: '已取消支付', icon: 'none' })
        return
      }

      console.error('创建订单失败', err)
      wx.showToast({
        title: errorMessage || '下单失败',
        icon: 'none'
      })
    } finally {
      this._submitOrderInFlight = false
      this.setData({ submitting: false })
    }
  },

  editOrder() {
    wx.navigateBack()
  },

  clearCart() {
    const pages = getCurrentPages()
    const indexPage = pages.find(page => page.route === 'pages/index/index')
    if (indexPage) {
      indexPage.updateCart({})
    }
  },

  async onUserInfoSaved() {
    this.setData({
      showAuthModal: false
    })

    try {
      await this.loadUserInfoFromDB()
    } catch (err) {
      console.error('刷新用户信息失败', err)
    }

    setTimeout(() => {
      this.submitOrder()
    }, 300)
  }
})

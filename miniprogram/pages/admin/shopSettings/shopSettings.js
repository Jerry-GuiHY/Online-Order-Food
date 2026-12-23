const db = wx.cloud.database()
const {
  DEFAULT_SHOP_SETTINGS,
  loadShopSettings,
  saveShopSettings
} = require('../../../utils/shopSettings')

Page({
  data: {
    shopName: DEFAULT_SHOP_SETTINGS.shopName,
    welcomeText: DEFAULT_SHOP_SETTINGS.welcomeText,
    shopAddress: DEFAULT_SHOP_SETTINGS.shopAddress,
    deliveryArea: DEFAULT_SHOP_SETTINGS.deliveryArea,
    servicePhone: DEFAULT_SHOP_SETTINGS.servicePhone,
    shopAnnouncement: DEFAULT_SHOP_SETTINGS.shopAnnouncement,
    shopLatitude: DEFAULT_SHOP_SETTINGS.shopLatitude,
    shopLongitude: DEFAULT_SHOP_SETTINGS.shopLongitude,
    shopLocationName: DEFAULT_SHOP_SETTINGS.shopLocationName,
    hasShopLocation: false,
    loading: false,
    saving: false
  },

  onLoad() {
    this.loadSettings()
  },

  async loadSettings() {
    if (this.data.loading) {
      return
    }

    this.setData({ loading: true })

    try {
      const settings = await loadShopSettings(db)
      this.setData({
        ...settings,
        hasShopLocation: Number.isFinite(settings.shopLatitude) && Number.isFinite(settings.shopLongitude)
      })
    } finally {
      this.setData({ loading: false })
    }
  },

  onShopNameInput(e) {
    this.setData({
      shopName: e.detail.value
    })
  },

  onWelcomeTextInput(e) {
    this.setData({
      welcomeText: e.detail.value
    })
  },

  onShopAddressInput(e) {
    this.setData({
      shopAddress: e.detail.value
    })
  },

  onDeliveryAreaInput(e) {
    this.setData({
      deliveryArea: e.detail.value
    })
  },

  onServicePhoneInput(e) {
    this.setData({
      servicePhone: e.detail.value
    })
  },

  onShopAnnouncementInput(e) {
    this.setData({
      shopAnnouncement: e.detail.value
    })
  },

  chooseShopLocation() {
    const options = {
      success: (res) => {
        this.setData({
          shopLatitude: res.latitude,
          shopLongitude: res.longitude,
          shopLocationName: res.name || res.address || this.data.shopAddress,
          hasShopLocation: true
        })
      },
      fail: (err) => {
        if (!String(err.errMsg || '').includes('cancel')) {
          wx.showToast({ title: '选择门店位置失败', icon: 'none' })
        }
      }
    }

    if (this.data.hasShopLocation) {
      options.latitude = this.data.shopLatitude
      options.longitude = this.data.shopLongitude
    }

    wx.chooseLocation(options)
  },

  async saveSettings() {
    if (this.data.saving) {
      return
    }

    const shopName = String(this.data.shopName || '').trim()
    const welcomeText = String(this.data.welcomeText || '').trim()
    const shopAddress = String(this.data.shopAddress || '').trim()
    const deliveryArea = String(this.data.deliveryArea || '').trim()
    const servicePhone = String(this.data.servicePhone || '').trim()
    const shopAnnouncement = String(this.data.shopAnnouncement || '').trim()

    if (!shopName) {
      wx.showToast({
        title: '请输入店铺名称',
        icon: 'none'
      })
      return
    }

    if (!welcomeText) {
      wx.showToast({
        title: '请输入欢迎词',
        icon: 'none'
      })
      return
    }

    if (!shopAddress || !deliveryArea) {
      wx.showToast({
        title: '请填写门店地址和配送范围',
        icon: 'none'
      })
      return
    }

    if (!servicePhone || !shopAnnouncement) {
      wx.showToast({
        title: '请填写联系电话和商家公告',
        icon: 'none'
      })
      return
    }

    this.setData({ saving: true })
    wx.showLoading({ title: '保存中...' })

    try {
      const settings = await saveShopSettings(db, {
        shopName,
        welcomeText,
        shopAddress,
        deliveryArea,
        servicePhone,
        shopAnnouncement,
        shopLatitude: this.data.shopLatitude,
        shopLongitude: this.data.shopLongitude,
        shopLocationName: this.data.shopLocationName
      })

      this.setData({
        ...settings,
        hasShopLocation: Number.isFinite(settings.shopLatitude) && Number.isFinite(settings.shopLongitude)
      })
      wx.showToast({
        title: '店铺设置已保存',
        icon: 'success'
      })
    } catch (err) {
      console.error('保存店铺设置失败', err)
      wx.showToast({
        title: err.message || '保存失败，请重试',
        icon: 'none'
      })
    } finally {
      wx.hideLoading()
      this.setData({ saving: false })
    }
  }
})

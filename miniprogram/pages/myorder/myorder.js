// pages/myorder/myorder.js
const app = getApp()
const db = wx.cloud.database()
Page({
  data: {
    tabs: ['外卖订单'],
    currentTab: 0,
    orderList: [], // 订单列表
    // 分页相关
    orderPage: 0,
    orderPageSize: 20,
    orderHasMore: true,
    loadingOrders: false
  },

  onLoad() {
    this.loadOrders()
  },

  onShow() {
    this.loadUserInfo()
    this.loadOrders()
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
        this.setData({
          userInfo: user
        })
      }
    } catch (err) {
      console.error('获取用户信息失败', err)
    }
  },
  // 切换标签
  switchTab(e) {
    const index = e.currentTarget.dataset.index
    this.setData({
      currentTab: index,
      // 重置分页状态
      orderPage: 0,
      orderHasMore: true,
      orderList: []
    })
    this.loadOrders()
  },

  // 加载订单列表
  async loadOrders(append = false) {
    if (this.data.loadingOrders) {
      return
    }

    if (!append) {
      wx.showLoading({ title: '加载中...' })
    }
    
    try {
      this.setData({ loadingOrders: true })

      const openid = app.globalData.openid
      const _ = db.command
      
      let query = {
        _openid: openid,
        pay_status: true,
        type: 'order'
      }
      
      const pageSize = this.data.orderPageSize
      const page = append ? this.data.orderPage + 1 : 0
      const skip = page * pageSize
      
      const res = await db.collection('order')
        .where(query)
        .orderBy('createTime', 'desc')
        .skip(skip)
        .limit(pageSize)
        .get()

      // 格式化时间，避免界面显示 [object Object]
      const formatTime = (time) => {
        if (!time) return ''
        const date = time instanceof Date ? time : new Date(time)
        const pad = (n) => (n < 10 ? '0' + n : n)
        const y = date.getFullYear()
        const m = pad(date.getMonth() + 1)
        const d = pad(date.getDate())
        const hh = pad(date.getHours())
        const mm = pad(date.getMinutes())
        return `${y}-${m}-${d} ${hh}:${mm}`
      }

      const list = (res.data || []).map(order => {
        const refundedAmount = Number(order.refundedAmount || 0)
        const netPaidAmount = Math.max(0, Number(order.finalPrice || 0) - refundedAmount)
        const deliveryFee = Number(order.deliveryFee || 0)
        return {
          ...order,
          deliveryFee,
          deliveryFeeText: deliveryFee.toFixed(2),
          createTimeText: order.createTime ? formatTime(order.createTime) : '',
          canCancel: order.status === undefined || order.status === 0 || order.status === 4,
          statusText: this.getOrderStatusText(order),
          refundedAmountText: refundedAmount.toFixed(2),
          netPaidAmountText: netPaidAmount.toFixed(2)
        }
      })
      
      const newList = append ? this.data.orderList.concat(list) : list
      const hasMore = list.length === pageSize
      
      this.setData({
        orderList: newList,
        orderPage: page,
        orderHasMore: hasMore
      })
    } catch (err) {
      console.error('加载订单失败', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      wx.hideLoading()
      this.setData({ loadingOrders: false })
    }
  },

  // 触底加载更多
  onReachBottom() {
    if (this.data.orderHasMore && !this.data.loadingOrders) {
      this.loadOrders(true)
    }
  },

  // 获取订单状态文本
  getOrderStatusText(order) {
    if (order.status === undefined || order.status === 0) {
      return '待支付'
    }
    if (order.status === 4) {
      return '已支付，等待商家确认'
    }
    if (order.status === 1) {
      return '制作中'
    }
    if (order.status === 2) {
      return '已完成'
    }
    if (order.status === 3) {
      return '已取消'
    }
    return '处理中'
  },

  // 查看订单详情
  viewOrderDetail(e) {
    const order = e.currentTarget.dataset.order

    let goodsInfo = ''
    order.goods.forEach(item => {
      const skuName = item.skuName && item.skuName !== '默认规格' ? `（${item.skuName}）` : ''
      goodsInfo += `${item.dishName || item.goodsName || '未知菜品'}${skuName} x${item.count} ¥${item.price}\n`
    })

    let content = `订单商品：\n${goodsInfo}\n菜品金额：¥${order.totalPrice}`
    content += `\n配送费：${Number(order.deliveryFee || 0) > 0 ? `¥${order.deliveryFee}` : '免费'}`
    content += `\n实付：¥${order.finalPrice}\n状态：${this.getOrderStatusText(order)}`
    if (Number(order.refundedAmount || 0) > 0) {
      content += `\n已退款：¥${order.refundedAmountText}\n退款后实付：¥${order.netPaidAmountText}`
    }
    if (order.deliveryAddress) {
      content += `\n收货人：${order.deliveryAddress.name}\n电话：${order.deliveryAddress.phone}\n地址：${order.deliveryAddress.address}`
    }
    if (order.deliveryTime) {
      content += `\n配送时间：${order.deliveryTime}`
    }
    if (order.remark) {
      content += `\n备注：${order.remark}`
    }

    wx.showModal({
      title: '订单详情',
      content: content,
      showCancel: false
    })
  },

  // 取消订单
  cancelOrder(e) {
    const order = e.currentTarget.dataset.order

    if (order.status !== undefined && order.status !== 0 && order.status !== 4) {
      wx.showToast({ title: '该订单无法取消', icon: 'none' })
      return
    }
    
    wx.showModal({
      title: '确认取消',
      content: '是否确定取消？如餐品已经开始制作将无法退单；如有问题请致电13514916382。',
      success: async (res) => {
        if (res.confirm) {
          await this.doCancelOrder(order)
        }
      }
    })
  },

  // 执行取消订单
  async doCancelOrder(order) {
    wx.showLoading({ title: '处理中...' })
    
    try {
      const res = await wx.cloud.callFunction({
        name: 'cancelOrder',
        data: {
          orderId: order._id
        }
      })

      if (!res.result || !res.result.success) {
        throw new Error(res.result?.error || '取消失败')
      }
      
      wx.hideLoading()
      wx.showToast({ title: '已取消并退款', icon: 'success' })
      
      // 刷新订单列表
      setTimeout(() => {
        this.loadOrders()
      }, 1500)
      
    } catch (err) {
      console.error('取消订单失败', err)
      wx.hideLoading()
      wx.showToast({ title: '未退款成功，请电话联系', icon: 'none' })
    }
  }
})

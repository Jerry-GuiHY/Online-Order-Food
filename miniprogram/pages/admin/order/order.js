// pages/admin/order/order.js
const db = wx.cloud.database()

Page({
  data: {
    orders: [],
    // 分页相关
    orderPage: 0,
    orderPageSize: 20,
    orderHasMore: true,
    loadingOrders: false,
    refundingOrderId: ''
  },

  onLoad() {
    this.loadOrders()
  },

  onShow() {
    this.startAutoRefresh()
  },

  onHide() {
    this.clearAutoRefresh()
  },

  onUnload() {
    this.clearAutoRefresh()
  },

  // 加载订单列表
  async loadOrders(append = false) {
    if (this.data.loadingOrders) {
      return
    }

    if (!append) {
      wx.showLoading({ title: '加载中...' })
    }

    this.setData({ loadingOrders: true })

    try {
      let where = {
        pay_status: true,
        type: 'order'
      }
      
      const pageSize = this.data.orderPageSize
      const page = append ? this.data.orderPage + 1 : 0
      const skip = page * pageSize
      
      const res = await db.collection('order')
        .where(where)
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

      // 处理订单数据，格式化时间并处理标签显示
      const list = (res.data || []).map(order => {
        const refundedAmount = Number(order.refundedAmount || 0)
        const remainingRefundAmount = Math.max(0, Number(order.finalPrice || 0) - refundedAmount)
        const deliveryFee = Number(order.deliveryFee || 0)
        const orderData = {
          ...order,
          deliveryFee,
          deliveryFeeText: deliveryFee.toFixed(2),
          createTimeText: order.createTime ? formatTime(order.createTime) : '',
          statusText: this.getOrderStatusText(order),
          refundedAmountText: refundedAmount.toFixed(2),
          remainingRefundAmount,
          remainingRefundAmountText: remainingRefundAmount.toFixed(2),
          canStartPreparation: order.status === 4 || order.status === 0 || order.status === undefined,
          canComplete: order.status === 1,
          canPartialRefund: order.status !== 3 && remainingRefundAmount >= 0.01
        }

        // tags 现在直接是字符串数组，不需要额外处理

        return orderData
      })

      const newOrders = append ? this.data.orders.concat(list) : list
      const hasMore = list.length === pageSize

      this.setData({
        orders: newOrders,
        orderPage: page,
        orderHasMore: hasMore
      })
    } catch (err) {
      console.error('加载订单失败', err)
      if (!append) {
        wx.showToast({
          title: '加载失败',
          icon: 'none'
        })
      }
    } finally {
      if (!append) {
        wx.hideLoading()
      }
      this.setData({ loadingOrders: false })
    }
  },

  getOrderStatusText(order) {
    if (order.status === 4) return '已支付，等待确认'
    if (order.status === 1) return '正在制作'
    if (order.status === 2) return '已完成'
    if (order.status === 3) return '已取消并退款'
    return order.pay_status ? '已支付，等待确认' : '待支付'
  },

  updateOrderStatus(e) {
    const order = e.currentTarget.dataset.order
    const targetStatus = Number(e.currentTarget.dataset.status)
    const actionText = targetStatus === 1 ? '开始制作' : '标记完成'

    wx.showModal({
      title: actionText,
      content: targetStatus === 1
        ? '开始制作后，顾客将不能自行取消订单。是否继续？'
        : '确认餐品已经制作完成？',
      success: async (res) => {
        if (!res.confirm) return

        try {
          wx.showLoading({ title: '处理中...', mask: true })
          const updateRes = await wx.cloud.callFunction({
            name: 'updateOrderStatus',
            data: { orderId: order._id, targetStatus }
          })
          if (!updateRes.result || !updateRes.result.success) {
            throw new Error(updateRes.result?.error || '操作失败')
          }
          wx.showToast({ title: '状态已更新', icon: 'success' })
          this.loadOrders()
        } catch (err) {
          console.error('更新订单状态失败', err)
          wx.showToast({ title: err.message || '操作失败', icon: 'none' })
        } finally {
          wx.hideLoading()
        }
      }
    })
  },

  partialRefund(e) {
    const order = e.currentTarget.dataset.order
    if (this.data.refundingOrderId) return

    wx.showModal({
      title: '漏加食材退款',
      content: `剩余可退 ¥${order.remainingRefundAmountText}，请输入本次退款金额`,
      editable: true,
      placeholderText: '例如：2.00',
      success: async (res) => {
        if (!res.confirm) return

        const refundAmount = Number(res.content)
        const refundAmountInCents = Math.round(refundAmount * 100)
        const remainingAmountInCents = Math.round(Number(order.remainingRefundAmount) * 100)
        if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmountInCents / 100 !== refundAmount || refundAmountInCents > remainingAmountInCents) {
          wx.showToast({ title: '请输入不超过剩余金额的两位小数', icon: 'none' })
          return
        }

        const requestId = `pr${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
        this.setData({ refundingOrderId: order._id })

        try {
          wx.showLoading({ title: '退款中...', mask: true })
          const refundRes = await wx.cloud.callFunction({
            name: 'partialRefund',
            data: { orderId: order._id, requestId, refundAmount }
          })
          if (!refundRes.result || !refundRes.result.success) {
            throw new Error(refundRes.result?.error || '部分退款失败')
          }
          wx.showToast({ title: `已退款¥${refundAmount.toFixed(2)}`, icon: 'success' })
          this.loadOrders()
        } catch (err) {
          console.error('部分退款失败', err)
          wx.showToast({ title: err.message || '退款失败', icon: 'none' })
        } finally {
          wx.hideLoading()
          this.setData({ refundingOrderId: '' })
        }
      }
    })
  },

  // 手动刷新
  refreshOrders() {
    this.loadOrders()
    wx.showToast({
      title: '已刷新',
      icon: 'none'
    })
  },

  // 启动自动刷新
  startAutoRefresh() {
    this.clearAutoRefresh()
    // 立即加载一次
    this.loadOrders()
    // 每 10 秒刷新一次
    this.refreshTimer = setInterval(() => {
      this.loadOrders()
    }, 10000)
  },

  // 清除自动刷新
  clearAutoRefresh() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }
  },

  // 触底加载更多
  onReachBottom() {
    if (this.data.orderHasMore && !this.data.loadingOrders) {
      this.loadOrders(true)
    }
  },


  // 阻止冒泡
  stopPropagation() {},
  
  // 删除订单
  deleteOrder(e) {
    const order = e.currentTarget.dataset.order

    wx.showModal({
      title: '确认删除',
      content: '确定要删除这个订单吗？',
      success: async (res) => {
        if (res.confirm) {
          try {
            wx.showLoading({ title: '删除中...' })

            await db.collection('order').doc(order._id).remove()

            wx.hideLoading()
            wx.showToast({
              title: '删除成功',
              icon: 'success'
            })

            this.loadOrders()
          } catch (err) {
            wx.hideLoading()
            console.error('删除失败', err)
            wx.showToast({
              title: '删除失败',
              icon: 'none'
            })
          }
        }
      }
    })
  }
})

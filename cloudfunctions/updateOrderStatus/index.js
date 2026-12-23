const cloud = require('wx-server-sdk')

cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})

const db = cloud.database()
const ADMIN_OPENIDS = new Set([
  'oLwc93Qe5SKWxmPE5dzHgrZ0Vn-E',
  'oLwc93WxPfE6HEamv_EmPjmHnTcE'
])

exports.main = async (event) => {
  const { OPENID: openid } = cloud.getWXContext()
  const orderId = String(event.orderId || '').trim()
  const targetStatus = Number(event.targetStatus)

  if (!orderId || ![1, 2].includes(targetStatus)) {
    return { success: false, error: '订单状态参数无效' }
  }

  try {
    if (!ADMIN_OPENIDS.has(openid)) {
      return { success: false, error: '仅管理员可以更新订单状态' }
    }

    await db.runTransaction(async transaction => {
      const orderRes = await transaction.collection('order').doc(orderId).get()
      const order = orderRes.data
      if (!order || !order.pay_status || order.status === 3) {
        throw new Error('订单不存在或当前状态不可更新')
      }

      const canStart = targetStatus === 1 && (order.status === 4 || order.status === 0 || order.status === undefined)
      const canComplete = targetStatus === 2 && order.status === 1
      if (!canStart && !canComplete) {
        throw new Error('订单状态已变化，请刷新后重试')
      }

      await transaction.collection('order').doc(orderId).update({
        data: targetStatus === 1
          ? { status: 1, preparationTime: db.serverDate() }
          : { status: 2, completeTime: db.serverDate() }
      })
    })

    return { success: true }
  } catch (err) {
    console.error('更新订单状态失败', err)
    return { success: false, error: err.message || '更新订单状态失败' }
  }
}

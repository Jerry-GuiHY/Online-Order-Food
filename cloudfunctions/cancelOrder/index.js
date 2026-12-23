const cloud = require('wx-server-sdk')

cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})

const db = cloud.database()
const SUB_MCH_ID = '1116222815'

function buildNonceStr() {
  return `${Date.now()}${Math.random().toString(36).slice(2)}`.slice(0, 32)
}

function isRefundSuccessful(result) {
  const returnCode = result && (result.returnCode || result.return_code)
  const resultCode = result && (result.resultCode || result.result_code)
  return returnCode === 'SUCCESS' && resultCode === 'SUCCESS'
}

function getRefundError(result, fallback) {
  return (result && (
    result.errCodeDes ||
    result.err_code_des ||
    result.returnMsg ||
    result.return_msg ||
    result.errMsg ||
    result.message
  )) || fallback
}

async function saveRefundFailure(orderId, error) {
  const latestRes = await db.collection('order').doc(orderId).get()
  const latestOrder = latestRes.data
  if (latestOrder && latestOrder.status === 3 && latestOrder.refundStatus === 'success') {
    return true
  }

  await db.collection('order').doc(orderId).update({
    data: {
      refundStatus: 'failed',
      refundError: error,
      refundUpdateTime: db.serverDate(),
      refundProcessingRequestId: db.command.remove(),
      refundProcessingTime: db.command.remove()
    }
  })
  return false
}

async function playRefundVoice(outTradeNo) {
  try {
    const printerRes = await db.collection('printer').limit(1).get()
    if (!printerRes.data || printerRes.data.length === 0) {
      console.log('未绑定打印机，跳过取消订单语音提醒')
      return
    }

    const printRes = await cloud.callFunction({
      name: 'printManage',
      data: {
        $url: 'printNote',
        sn: printerRes.data[0].sn,
        voice: '5',
        voicePlayTimes: 1,
        voicePlayInterval: 3,
        expiresInSeconds: 7200,
        outTradeNo
      }
    })

    if (!printRes.result || !printRes.result.success) {
      console.error('取消订单语音提醒失败', printRes.result)
    }
  } catch (err) {
    console.error('取消订单语音提醒异常', err)
  }
}

exports.main = async (event) => {
  const { OPENID: openid } = cloud.getWXContext()
  const orderId = String(event.orderId || '').trim()

  if (!orderId) {
    return { success: false, error: '订单编号不能为空' }
  }

  try {
    const requestId = `cancel_${orderId}`
    const claim = await db.runTransaction(async transaction => {
      const orderRes = await transaction.collection('order').doc(orderId).get()
      const order = orderRes.data

      if (!order || order._openid !== openid || order.type !== 'order') {
        throw new Error('订单不存在')
      }
      if (!order.pay_status || !order.payTime || order.payWithBalance === true) {
        throw new Error('该订单没有可退的微信支付款项')
      }
      if (order.status === 3 && order.refundStatus === 'success') {
        return { alreadyRefunded: true }
      }
      if (order.status !== undefined && order.status !== 0 && order.status !== 4) {
        throw new Error('该订单当前状态无法取消')
      }
      if (
        order.refundProcessingRequestId &&
        order.refundProcessingRequestId !== requestId &&
        order.refundStatus !== 'failed'
      ) {
        throw new Error('订单有退款正在处理中，请稍后重试')
      }

      const totalFee = Math.round(Number(order.finalPrice) * 100)
      const refundFee = Math.round((Number(order.finalPrice) - Number(order.refundedAmount || 0)) * 100)
      if (!Number.isSafeInteger(totalFee) || totalFee <= 0 || !Number.isSafeInteger(refundFee) || refundFee <= 0) {
        throw new Error('订单退款金额无效')
      }

      const outRefundNo = order.outRefundNo || `refund_${orderId}`
      await transaction.collection('order').doc(orderId).update({
        data: {
          refundStatus: 'processing',
          refundProcessingRequestId: requestId,
          refundProcessingTime: db.serverDate(),
          outRefundNo,
          refundError: db.command.remove(),
          refundUpdateTime: db.serverDate()
        }
      })

      return { totalFee, refundFee, outRefundNo, finalPrice: Number(order.finalPrice) }
    })

    if (claim.alreadyRefunded) {
      return { success: true, alreadyRefunded: true }
    }

    let refundRes
    try {
      refundRes = await cloud.cloudPay.refund({
        sub_mch_id: SUB_MCH_ID,
        nonce_str: buildNonceStr(),
        out_trade_no: orderId,
        out_refund_no: claim.outRefundNo,
        total_fee: claim.totalFee,
        refund_fee: claim.refundFee
      })
    } catch (err) {
      const error = getRefundError(err, '微信退款接口调用失败')
      const alreadyRefunded = await saveRefundFailure(
        orderId,
        error
      )
      if (alreadyRefunded) {
        return { success: true, alreadyRefunded: true }
      }
      return { success: false, error }
    }

    if (!isRefundSuccessful(refundRes)) {
      console.error('微信退款申请未受理', refundRes)
      const error = getRefundError(refundRes, '微信退款申请失败')
      const alreadyRefunded = await saveRefundFailure(orderId, error)
      if (alreadyRefunded) {
        return { success: true, alreadyRefunded: true }
      }
      return { success: false, error }
    }

    await db.collection('order').doc(orderId).update({
      data: {
        status: 3,
        refundedAmount: claim.finalPrice,
        refundStatus: 'success',
        refundId: refundRes.refundId || refundRes.refund_id || '',
        refundTime: db.serverDate(),
        refundUpdateTime: db.serverDate(),
        refundError: db.command.remove(),
        refundProcessingRequestId: db.command.remove(),
        refundProcessingTime: db.command.remove()
      }
    })

    await playRefundVoice(claim.outRefundNo)

    return { success: true }
  } catch (err) {
    console.error('取消订单失败', err)
    return {
      success: false,
      error: err.message || '取消订单失败'
    }
  }
}

const cloud = require('wx-server-sdk')

cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})

const db = cloud.database()
const SUB_MCH_ID = '1116222815'
const ADMIN_OPENIDS = new Set([
  'oLwc93Qe5SKWxmPE5dzHgrZ0Vn-E',
  'oLwc93WxPfE6HEamv_EmPjmHnTcE'
])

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

function toCents(value) {
  return Math.round(Number(value) * 100)
}

async function clearProcessing(orderId, error) {
  await db.collection('order').doc(orderId).update({
    data: {
      refundProcessingRequestId: db.command.remove(),
      refundProcessingTime: db.command.remove(),
      partialRefundError: error,
      refundUpdateTime: db.serverDate()
    }
  })
}

async function playRefundVoice(outTradeNo) {
  try {
    const printerRes = await db.collection('printer').limit(1).get()
    if (!printerRes.data || printerRes.data.length === 0) {
      console.log('未绑定打印机，跳过退款语音提醒')
      return
    }

    const printRes = await cloud.callFunction({
      name: 'printManage',
      data: {
        $url: 'printNote',
        sn: printerRes.data[0].sn,
        voice: '6',
        voicePlayTimes: 1,
        voicePlayInterval: 3,
        expiresInSeconds: 7200,
        outTradeNo
      }
    })

    if (!printRes.result || !printRes.result.success) {
      console.error('退款语音提醒失败', printRes.result)
    }
  } catch (err) {
    console.error('退款语音提醒异常', err)
  }
}

exports.main = async (event) => {
  const { OPENID: openid } = cloud.getWXContext()
  const orderId = String(event.orderId || '').trim()
  const requestId = String(event.requestId || '').trim()
  const refundFee = toCents(event.refundAmount)

  if (!orderId || !/^[A-Za-z0-9_-]{8,20}$/.test(requestId)) {
    return { success: false, error: '退款请求参数无效' }
  }
  if (!Number.isSafeInteger(refundFee) || refundFee <= 0) {
    return { success: false, error: '请输入正确的退款金额' }
  }

  try {
    if (!ADMIN_OPENIDS.has(openid)) {
      return { success: false, error: '仅管理员可以部分退款' }
    }

    const claim = await db.runTransaction(async transaction => {
      const orderRes = await transaction.collection('order').doc(orderId).get()
      const order = orderRes.data
      if (!order || !order.pay_status || !order.payTime || order.status === 3) {
        throw new Error('订单不存在或当前状态不可退款')
      }

      const partialRefunds = Array.isArray(order.partialRefunds) ? order.partialRefunds : []
      const existing = partialRefunds.find(item => item.requestId === requestId)
      if (existing && existing.status === 'success') {
        return { alreadyRefunded: true, refundAmount: existing.amount }
      }

      if (
        order.refundProcessingRequestId &&
        order.refundProcessingRequestId !== requestId &&
        order.refundStatus !== 'failed'
      ) {
        throw new Error('该订单有退款正在处理中')
      }

      const totalFee = toCents(order.finalPrice)
      const refundedFee = toCents(order.refundedAmount || 0)
      const remainingFee = totalFee - refundedFee
      if (refundFee > remainingFee) {
        throw new Error('部分退款金额不能超过剩余可退金额')
      }

      await transaction.collection('order').doc(orderId).update({
        data: {
          refundProcessingRequestId: requestId,
          refundProcessingTime: db.serverDate(),
          partialRefundError: db.command.remove(),
          ...(order.refundStatus === 'failed' ? {
            refundStatus: db.command.remove(),
            refundError: db.command.remove()
          } : {})
        }
      })

      return {
        alreadyRefunded: false,
        totalFee,
        refundFee,
        outRefundNo: `partial_${orderId}_${requestId}`
      }
    })

    if (claim.alreadyRefunded) {
      return { success: true, alreadyRefunded: true, refundAmount: claim.refundAmount }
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
      await clearProcessing(orderId, error)
      return { success: false, error }
    }

    if (!isRefundSuccessful(refundRes)) {
      console.error('微信部分退款申请未受理', refundRes)
      const error = getRefundError(refundRes, '微信退款申请失败')
      await clearProcessing(orderId, error)
      return { success: false, error }
    }

    const refundAmount = claim.refundFee / 100
    await db.runTransaction(async transaction => {
      const orderRes = await transaction.collection('order').doc(orderId).get()
      const order = orderRes.data
      const partialRefunds = Array.isArray(order.partialRefunds) ? order.partialRefunds : []
      if (partialRefunds.some(item => item.requestId === requestId && item.status === 'success')) {
        return
      }

      await transaction.collection('order').doc(orderId).update({
        data: {
          refundedAmount: Math.round((Number(order.refundedAmount || 0) + refundAmount) * 100) / 100,
          partialRefunds: partialRefunds.concat([{
            requestId,
            outRefundNo: claim.outRefundNo,
            refundId: refundRes.refundId || refundRes.refund_id || '',
            amount: refundAmount,
            reason: '漏加食材',
            status: 'success',
            createTime: new Date()
          }]),
          refundProcessingRequestId: db.command.remove(),
          refundProcessingTime: db.command.remove(),
          partialRefundError: db.command.remove(),
          refundUpdateTime: db.serverDate()
        }
      })
    })

    await playRefundVoice(claim.outRefundNo)

    return { success: true, refundAmount }
  } catch (err) {
    console.error('部分退款失败', err)
    return { success: false, error: err.message || '部分退款失败' }
  }
}

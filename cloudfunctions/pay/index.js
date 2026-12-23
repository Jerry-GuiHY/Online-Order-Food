const cloud = require('wx-server-sdk')
cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})

const db = cloud.database()
const WECHAT_PAY_SUB_MCH_ID = '1116222815'

function getPaymentError(result) {
  if (!result) return '微信支付下单无返回结果'
  return result.errCodeDes ||
    result.err_code_des ||
    result.returnMsg ||
    result.return_msg ||
    result.errMsg ||
    result.message ||
    '微信支付下单失败'
}

function isValidPayment(payment) {
  return !!(
    payment &&
    payment.timeStamp &&
    payment.nonceStr &&
    typeof payment.package === 'string' &&
    payment.package.startsWith('prepay_id=') &&
    payment.signType &&
    payment.paySign
  )
}

exports.main = async (event, context) => {
  const { OPENID: openid } = cloud.getWXContext()
  const orderId = String(event.outTradeNo || '').trim()

  const orderRes = await db.collection('order').doc(orderId).get()
  const order = orderRes.data
  if (!order || order._openid !== openid || order.type !== 'order') {
    return { success: false, error: '订单不存在' }
  }
  if (order.pay_status) {
    return { success: false, error: '订单已支付' }
  }

  const totalFee = Math.round(Number(order.finalPrice) * 100)
  if (!Number.isSafeInteger(totalFee) || totalFee <= 0) {
    return { success: false, error: '订单金额无效' }
  }

  const res = await cloud.cloudPay.unifiedOrder({
    "body": `外卖订单支付¥${Number(order.finalPrice).toFixed(2)}`,
    "outTradeNo" : orderId, //不能重复，否则报错
    "spbillCreateIp" : "127.0.0.1", //就是这个值，不要改
    "subMchId" : WECHAT_PAY_SUB_MCH_ID,
    "totalFee" : totalFee,  //单位为分
    "envId": "cloud1-d6gu2pmoobc6bd28a",
    "functionName": "pay_success",  //支付成功的回调云函数
    "nonceStr":event.nonceStr,  //随便弄的32位字符串，建议自己生成
    "tradeType":"JSAPI"   //默认是JSAPI
  })

  if (!isValidPayment(res && res.payment)) {
    console.error('[pay] 微信支付统一下单失败', {
      returnCode: res && (res.returnCode || res.return_code),
      resultCode: res && (res.resultCode || res.result_code),
      errCode: res && (res.errCode || res.err_code),
      error: getPaymentError(res)
    })
    return {
      success: false,
      error: getPaymentError(res)
    }
  }

  return {
    success: true,
    payment: res.payment
  }
}

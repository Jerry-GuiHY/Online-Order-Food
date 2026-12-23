
const cloud = require('wx-server-sdk')

cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})

const db = cloud.database({
  throwOnNotFound: false
})
const DEFAULT_SHOP_NAME = '老陶记麻辣烫'

// 生成打印内容
function generatePrintContent(order) {
  const orderTypeText = '外卖配送'
  
  // 处理时间：如果 createTime 是服务器时间对象，需要特殊处理
  let date = new Date()
  if (order.createTime) {
    if (order.createTime instanceof Date) {
      date = order.createTime
    } else if (typeof order.createTime === 'object' && order.createTime.getTime) {
      date = new Date(order.createTime.getTime())
    } else {
      date = new Date(order.createTime)
    }
  }
  
  const formatDate = (d) => {
    // 转换为北京时间（UTC+8）
    const beijingTime = new Date(d.getTime() + 8 * 60 * 60 * 1000)
    const pad = (n) => (n < 10 ? '0' + n : n)
    // 使用UTC方法获取转换后的时间
    return `${beijingTime.getUTCFullYear()}-${pad(beijingTime.getUTCMonth() + 1)}-${pad(beijingTime.getUTCDate())} ${pad(beijingTime.getUTCHours())}:${pad(beijingTime.getUTCMinutes())}`
  }
  
  // 计算字符串的显示宽度（中文字符占2个宽度，英文数字占1个宽度）
  const getStringWidth = (str) => {
    if (!str) return 0
    let width = 0
    for (let i = 0; i < str.length; i++) {
      const char = str.charAt(i)
      // 判断是否为中文字符（包括中文标点）
      if (/[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef]/.test(char)) {
        width += 2
      } else {
        width += 1
      }
    }
    return width
  }
  
  // 生成指定宽度的空格字符串
  const generateSpaces = (count) => {
    return ' '.repeat(count)
  }
  
  // 转义HTML特殊字符
  const escapeHtml = (str) => {
    if (!str) return ''
    return String(str).replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
  
  // 隐藏电话号码中间4位
  const hidePhoneNumber = (phone) => {
    if (!phone) return ''
    const phoneStr = String(phone)
    // 如果是11位手机号，隐藏中间4位（第4-7位）
    if (phoneStr.length === 11) {
      return phoneStr.substring(0, 3) + '****' + phoneStr.substring(7)
    }
    // 如果不是11位，返回原值
    return phoneStr
  }
  let content = `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C><font# bolder=1 height=2 width=2>${orderTypeText}订单</font#></C><BR>`
  content += `<C><font# bolder=1 height=2 width=2>${escapeHtml(DEFAULT_SHOP_NAME)}</font#></C><BR>`
  content += `<BR>`
  
  // 订单编号和时间
  content += `<C>********************************</C><BR>`
  content += `<LEFT>订单编号: ${escapeHtml(order._id)}</LEFT><BR>`
  content += `<LEFT>下单时间: ${formatDate(date)}</LEFT><BR>`
  
  // 配送地址（如果有）
  if (order.deliveryAddress) {
    content += `<LEFT>收货人: ${escapeHtml(order.deliveryAddress.name || '')}</LEFT><BR>`
    content += `<LEFT>电话: ${escapeHtml(order.deliveryAddress.phone || '')}</LEFT><BR>`
    content += `<LEFT>地址: ${escapeHtml(order.deliveryAddress.address || '')}</LEFT><BR>`
  }
  if (order.deliveryTime) {
    content += `<LEFT>配送时间: ${escapeHtml(order.deliveryTime)}</LEFT><BR>`
  }
  
  content += `<C>--------------商品--------------</C><BR>`
  
  // 商品列表
  if (order.goods && order.goods.length > 0) {
    order.goods.forEach(item => {
      const skuName = item.skuName && item.skuName !== '默认规格' ? ` (${item.skuName})` : ''
      const dishName = escapeHtml(`${item.dishName || item.goodsName || '未知菜品'}${skuName}`)
      const count = item.count || 1
      // 确保价格格式正确，避免小数点0换行
      const price = parseFloat(item.price || 0).toFixed(2)
      // 格式化商品行：商品名称 + 空格填充 + 数量 × 价格
      // 总宽度32个字符，自动计算空格数（减少1个空格避免价格最后一个0换行）
      const rightPart = `×${count}  ￥${price}`
      const dishNameWidth = getStringWidth(dishName)
      const rightPartWidth = getStringWidth(rightPart)
      const totalWidth = 31 // 总宽度31个字符（减少1个避免换行）
      const spacesNeeded = totalWidth - dishNameWidth - rightPartWidth
      const spaces = spacesNeeded > 0 ? generateSpaces(spacesNeeded) : ' '
      content += `<LEFT><font# bolder=0 height=2 width=1>${dishName}${spaces}${rightPart}</font#></LEFT><BR>`
      
      // 打印标签（如果有）
      if (item.tags && Array.isArray(item.tags) && item.tags.length > 0) {
        const tagsText = item.tags.map(tag => escapeHtml(tag)).join(' ')
        content += `<LEFT><font# bolder=0 height=2 width=1>  ${tagsText}</font#></LEFT><BR>`
      }
    })
  }
  
  // 价格信息
  const deliveryFee = Number(order.deliveryFee || 0)
  const finalPrice = (order.finalPrice || 0).toFixed(2)
  
  // 添加分隔线隔开菜品
  content += `<C>--------------------------------</C><BR>`
  content += `<RIGHT>配送费  ${deliveryFee > 0 ? `￥${deliveryFee.toFixed(2)}` : '免费'}</RIGHT><BR>`
  
  // 实付价格，居右显示
  content += `<RIGHT><font# bolder=0 height=2 width=1>实付  ￥${finalPrice}</font#></RIGHT><BR>`
  
  // 显示支付方式
  content += `<LEFT>支付方式: 微信支付</LEFT><BR>`
  
  content += `<C>--------------------------------</C><BR>`
  if (order.userPhone) {
    const hiddenPhone = hidePhoneNumber(order.userPhone)
    content += `<LEFT><font# bolder=1 height=1 width=1>客户电话: ${escapeHtml(hiddenPhone)}</font#></LEFT><BR>`
  }
  if (order.remark) {
    content += `<LEFT><font# bolder=1 height=1 width=1>备注: ${escapeHtml(order.remark)}</font#></LEFT><BR>`
  }
  
  content += `<C>**************<font# bolder=1 height=2 width=1>完</font#><font# bolder=0 height=1 width=1>**************</font#></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  content += `<C></C><BR>`
  return content
}

// 异步打印订单（不阻塞主流程）
async function printOrderAsync(orderId, orderData) {
  try {
    // 1. 查询打印机信息
    const printerRes = await db.collection('printer').limit(1).get()
    if (!printerRes.data || printerRes.data.length === 0) {
      console.log('未绑定打印机，跳过打印')
      return
    }
    
    const printer = printerRes.data[0]
    
    // 2. 生成打印内容
    const printContent = generatePrintContent(orderData)
    
    // 3. 调用打印接口
    // 大趋设备音源：18-自营外卖新订单
    const voice = '18'
    
    const printRes = await cloud.callFunction({
      name: 'printManage',
      data: {
        $url: 'printNote',
        sn: printer.sn,
        voice: voice,
        voicePlayTimes: 1,
        voicePlayInterval: 3,
        content: printContent,
        copies: 1,
        expiresInSeconds: 7200, // 2小时
        outTradeNo: orderId
      }
    })
    
    if (printRes.result && printRes.result.success) {
      console.log('打印订单成功', printRes.result)
    } else {
      console.error('打印订单失败', printRes.result)
    }
  } catch (err) {
    console.error('打印订单异常', err)
    // 不抛出异常，避免影响支付回调
  }
}



// 云函数入口函数
exports.main = async (event, context) => {
  const orderId = event.outTradeNo
  const returnCode = event.returnCode

  if (returnCode !== 'SUCCESS') {
    return { errcode: 1, errmsg: '支付未成功' }
  }

  try {
    const result = await db.runTransaction(async transaction => {
      // 1. 查询订单
      const orderRes = await transaction.collection('order').doc(orderId).get()
      const order = orderRes.data

      if (!order) {
        await transaction.rollback('订单不存在')
      }

      const shouldPrint = order.type === 'order' && !order.pay_status

      // 2. 更新订单支付状态（幂等处理：即使多次回调也只会保持为已支付）
      await transaction.collection('order').doc(orderId).update({
        data: {
          pay_status: true,
          status: order.pay_status ? order.status : 4,
          payTime: db.serverDate()
        }
      })

      return {
        success: true,
        shouldPrint,
        order
      }
    })

    if (result.success) {
      if (result.shouldPrint) {
        await printOrderAsync(orderId, result.order)
      }
      // 需要返回该字段，否则云支付会一直回调
      return { errcode: 0, errmsg: '支付成功' }
    }

    return { errcode: 1, errmsg: '事务执行失败' }
  } catch (e) {
    console.error('支付结果事务处理失败', e)
    return {
      errcode: 1,
      errmsg: '服务器异常'
    }
  }
}

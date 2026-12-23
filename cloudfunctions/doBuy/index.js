// 云函数入口文件
const cloud = require('wx-server-sdk')
cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})


const db = cloud.database()
const DEFAULT_SHOP_NAME = '老陶记麻辣烫'
const MIN_ORDER_AMOUNT = 10
const {
  calculateDeliveryFee,
  isValidDeliveryTime
} = require('./deliveryRules')

function getBeijingMinutes(date = new Date()) {
  const beijingTime = new Date(date.getTime() + 8 * 60 * 60 * 1000)
  return beijingTime.getUTCHours() * 60 + beijingTime.getUTCMinutes()
}

function toNumber(value, fallback = 0) {
  if (value === undefined || value === null || value === '') {
    return fallback
  }
  const num = Number(value)
  return Number.isNaN(num) ? fallback : num
}

function roundMoney(value) {
  return Math.round((toNumber(value) + Number.EPSILON) * 100) / 100
}

function normalizeSkus(dish = {}) {
  const source = Array.isArray(dish.skus) && dish.skus.length > 0
    ? dish.skus
    : [{
      id: 'default',
      name: '默认规格',
      price: dish.price,
      status: 1,
      sort: 0
    }]

  return source.map((sku, index) => ({
    id: sku.id || `sku_${index + 1}`,
    name: sku.name || (index === 0 ? '默认规格' : `规格${index + 1}`),
    price: roundMoney(toNumber(sku.price, toNumber(dish.price, 0))),
    status: sku.status === 0 ? 0 : 1,
    sort: Number(sku.sort) || index
  })).sort((a, b) => a.sort - b.sort)
}

function assertPriceEqual(actual, expected) {
  return Math.abs(roundMoney(actual) - roundMoney(expected)) < 0.01
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) {
    return []
  }
  return tags
    .map(tag => String(tag || '').trim())
    .filter(Boolean)
    .slice(0, 20)
}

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
      if (/[一-龥　-〿＀-￯]/.test(char)) {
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
  let content = `<C>*</C><BR>`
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

  // 配送地址
  if (order.deliveryAddress) {
    content += `<LEFT>收货人: ${escapeHtml(order.deliveryAddress.name || '')}</LEFT><BR>`
    content += `<LEFT>电话: ${escapeHtml(hidePhoneNumber(order.deliveryAddress.phone || ''))}</LEFT><BR>`
    content += `<LEFT>地址: ${escapeHtml(order.deliveryAddress.address || '')}</LEFT><BR>`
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

// 打印订单
async function printOrder(orderId, orderData) {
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
    throw err
  }
}


// 云函数入口函数
exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID

  const {
    orderGoods,
    totalPrice,
    finalPrice,
    payWithBalance,
    deliveryAddress,
    deliveryTime,
    remark
  } = event

  try {
    if (payWithBalance) {
      throw new Error('仅支持微信支付')
    }

    if (event[['use', 'Mian', 'dan'].join('')] === true) {
      throw new Error('该支付方式已下线')
    }

    // 校验配送地址
    const finalDeliveryAddress = {
      name: String(deliveryAddress && deliveryAddress.name || '').trim().slice(0, 20),
      phone: String(deliveryAddress && deliveryAddress.phone || '').trim().slice(0, 20),
      address: String(deliveryAddress && deliveryAddress.address || '').trim().slice(0, 200)
    }

    if (!finalDeliveryAddress.name) {
      throw new Error('请填写收货人姓名')
    }
    if (!finalDeliveryAddress.phone) {
      throw new Error('请填写联系电话')
    }
    if (!/^1\d{10}$/.test(finalDeliveryAddress.phone)) {
      throw new Error('请填写正确的手机号')
    }
    if (!finalDeliveryAddress.address) {
      throw new Error('请填写收货地址')
    }

    const finalRemark = String(remark || '').trim().slice(0, 120)
    const finalDeliveryTime = String(deliveryTime || '').trim().slice(0, 20)
    if (!finalDeliveryTime) {
      throw new Error('请选择配送时间')
    }
    if (!isValidDeliveryTime(finalDeliveryTime, getBeijingMinutes())) {
      throw new Error('配送时间不在今日营业时段内')
    }

    const result = await db.runTransaction(async transaction => {
      // 1. 检查用户是否存在
      const userRes = await transaction.collection('user').where({
        _openid: openid
      }).get()

      if (!userRes.data || userRes.data.length === 0) {
        throw new Error('用户不存在')
      }

      const user = userRes.data[0]
      if (!Array.isArray(orderGoods) || orderGoods.length === 0) {
        throw new Error('订单商品不能为空')
      }

      const validatedGoods = []
      let recalculatedTotal = 0

      for (const item of orderGoods) {
        const dishId = item && item.dishId
        const count = Math.floor(Number(item && item.count) || 0)

        if (!dishId || count <= 0) {
          throw new Error('订单商品信息不完整')
        }

        const dishRes = await transaction.collection('dish').doc(dishId).get()
        const dish = dishRes.data

        if (!dish || dish.status !== 1) {
          throw new Error('部分菜品已下架，请重新选择')
        }

        const enabledSkus = normalizeSkus(dish).filter(sku => sku.status === 1)
        if (enabledSkus.length === 0) {
          throw new Error(`"${dish.name || '菜品'}"暂无可售规格`)
        }

        const skuId = item.skuId || 'default'
        const sku = enabledSkus.find(skuItem => skuItem.id === skuId) || (skuId === 'default' ? enabledSkus[0] : null)
        if (!sku) {
          throw new Error(`"${dish.name || '菜品'}"规格已下架，请重新选择`)
        }

        const subtotal = roundMoney(sku.price * count)
        recalculatedTotal = roundMoney(recalculatedTotal + subtotal)

        validatedGoods.push({
          dishId: dish._id,
          dishName: dish.name || item.dishName || '未知菜品',
          dishImage: dish.image || item.dishImage || '',
          skuId: sku.id,
          skuName: sku.name,
          price: sku.price,
          count,
          tags: normalizeTags(item.tags),
          subtotal
        })
      }

      if (!assertPriceEqual(totalPrice, recalculatedTotal)) {
        throw new Error('菜品价格已更新，请重新确认')
      }

      const deliveryFee = calculateDeliveryFee(finalDeliveryTime)
      const recalculatedFinalPrice = roundMoney(recalculatedTotal + deliveryFee)

      if (recalculatedTotal < MIN_ORDER_AMOUNT) {
        throw new Error(`菜品满${MIN_ORDER_AMOUNT}元才可下单`)
      }

      if (!assertPriceEqual(finalPrice, recalculatedFinalPrice)) {
        throw new Error('菜品价格已更新，请重新确认')
      }

      // 2. 创建订单
      const date = new Date() // 记录订单创建时间

      const orderData = {
        type: 'order',
        goods: validatedGoods,
        totalPrice: recalculatedTotal,
        deliveryFee,
        packingFee: 0,
        finalPrice: recalculatedFinalPrice,
        orderType: 'delivery',
        pay_status: false,
        status: 0,
        refundedAmount: 0,
        createTime: db.serverDate(),
        _openid: openid,
        // 用户信息
        userNickName: user.nickName || '',
        userAvatar: user.avatarUrl || '',
        userPhone: user.phoneNumber || '',
        // 配送地址
        deliveryAddress: finalDeliveryAddress,
        deliveryTime: finalDeliveryTime,
        remark: finalRemark
      }

      const orderRes = await transaction.collection('order').add({
        data: orderData
      })

      const orderId = orderRes._id
      // 添加 _id 和实际时间到订单数据中，用于打印
      const orderWithId = {
        ...orderData,
        _id: orderId,
        createTime: date // 使用实际的 Date 对象替代 db.serverDate()
      }

      return {
        success: true,
        orderId: orderId,
        order: orderWithId
      }
    })

    return result
  } catch (err) {
    console.error('下单失败', err)
    return {
      success: false,
      error: err.message || '下单失败'
    }
  }
}
